// IndexedDB 封装：曲库、歌单、设置、二进制（音频与封面）。
const NAME = 'aria';
const VERSION = 2;
let dbp = null;

export function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      const mk = (n, opts) => { if (!db.objectStoreNames.contains(n)) return db.createObjectStore(n, opts); return req.transaction.objectStore(n); };
      const tracks = mk('tracks', { keyPath: 'id' });
      for (const idx of ['album', 'artist', 'genre', 'addedAt', 'playCount', 'favorite']) {
        if (!tracks.indexNames.contains(idx)) tracks.createIndex(idx, idx);
      }
      mk('playlists', { keyPath: 'id' });
      mk('blobs');            // key: 'audio:<id>' | 'art:<id>' | 'lrc:<id>'
      mk('settings');         // key -> value
      mk('player');           // key 'snapshot'
      mk('discoverHistory', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then((v) => { out = v; }, reject);
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}
const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export const db = {
  all: (store) => tx(store, 'readonly', (s) => wrap(s.getAll())),
  get: (store, key) => tx(store, 'readonly', (s) => wrap(s.get(key))),
  put: (store, val, key) => tx(store, 'readwrite', (s) => wrap(key !== undefined ? s.put(val, key) : s.put(val))),
  del: (store, key) => tx(store, 'readwrite', (s) => wrap(s.delete(key))),
  clear: (store) => tx(store, 'readwrite', (s) => wrap(s.clear())),
  async setting(key, def) {
    const v = await this.get('settings', key);
    return v === undefined ? def : v;
  },
  setSetting(key, val) { return this.put('settings', val, key); },
};

export async function estimate() {
  try {
    if (navigator.storage && navigator.storage.estimate) return await navigator.storage.estimate();
  } catch (_) {}
  return {};
}
export async function persist() {
  try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (_) {}
  return false;
}
