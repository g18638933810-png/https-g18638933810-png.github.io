// 全局状态：曲库、歌单、封面缓存、拼音首字母、工具函数
import { db } from './db.js';
import { engine } from './engine.js';

export const bus = new EventTarget();
export const emit = (n) => bus.dispatchEvent(new Event(n));

export const state = { tracks: [], playlists: [], settings: {} };

// ---- 拼音首字母（利用浏览器 ICU 拼音排序规则判断汉字声母） ----
const collator = new Intl.Collator('zh-Hans-u-co-pinyin');
const BOUNDS = [['A', '阿'], ['B', '芭'], ['C', '擦'], ['D', '搭'], ['E', '蛾'], ['F', '发'], ['G', '噶'], ['H', '哈'], ['J', '击'], ['K', '喀'], ['L', '垃'], ['M', '妈'], ['N', '拿'], ['O', '哦'], ['P', '啪'], ['Q', '期'], ['R', '然'], ['S', '撒'], ['T', '塌'], ['W', '挖'], ['X', '昔'], ['Y', '压'], ['Z', '匝']];
const initialCache = new Map();
export function initialOf(ch) {
  if (!ch) return '#';
  if (/[a-z]/i.test(ch)) return ch.toUpperCase();
  if (/[0-9]/.test(ch)) return '#';
  if (/[一-鿿]/.test(ch)) {
    if (initialCache.has(ch)) return initialCache.get(ch);
    let r = '#';
    for (const [l, b] of BOUNDS) { if (collator.compare(b, ch) <= 0) r = l; else break; }
    initialCache.set(ch, r);
    return r;
  }
  return '#';
}
export const initials = (s) => [...(s || '')].map(initialOf).filter((x) => x !== '#').join('').toLowerCase();
export const cmp = (a, b) => collator.compare(a || '', b || '');
export const groupLetter = (s) => initialOf([...(s || '').trim()][0]);

// ---- 封面 ----
const artUrls = new Map();
export async function artUrl(id) {
  if (artUrls.has(id)) return artUrls.get(id);
  const t = state.tracks.find((x) => x.id === id);
  if (!t || !t.hasArt) { artUrls.set(id, null); return null; }
  const blob = await db.get('blobs', 'art:' + id);
  const u = blob ? URL.createObjectURL(blob) : null;
  artUrls.set(id, u);
  return u;
}
export function dropArt(id) { const u = artUrls.get(id); if (u) URL.revokeObjectURL(u); artUrls.delete(id); }
const hue = (s) => { let h = 0; for (const c of s || '') h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
export const placeholderStyle = (key) => { const h = hue(key); return `--h:${h}`; };

const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    const el = e.target;
    io.unobserve(el);
    artUrl(el.dataset.art).then((u) => { if (u) { el.style.backgroundImage = `url("${u}")`; el.classList.add('has'); } });
  }
}, { rootMargin: '200px' }) : null;
export function lazyArt(root) {
  root.querySelectorAll('[data-art]:not(.seen)').forEach((el) => { el.classList.add('seen'); if (io) io.observe(el); });
}
export function coverHtml(track, cls = '') {
  const key = track ? (track.album || track.title) : '';
  return `<div class="cover ${cls}" style="${placeholderStyle(key)}" ${track && track.hasArt ? `data-art="${track.id}"` : ''}></div>`;
}

// ---- 曲库 ----
export async function reload() {
  state.tracks = await db.all('tracks');
  state.playlists = (await db.all('playlists')).sort((a, b) => a.createdAt - b.createdAt);
  engine.setLibrary(state.tracks);
  emit('library');
}
export const trackById = (id) => engine.tracks.get(id);
export const fmt = (s) => {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60), r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, '0')}`;
};

export function albums() {
  const m = new Map();
  for (const t of state.tracks) {
    const k = t.album + '\u0001' + (t.albumArtist || t.artist);
    if (!m.has(k)) m.set(k, { name: t.album, artist: t.albumArtist || t.artist, tracks: [] });
    m.get(k).tracks.push(t);
  }
  for (const a of m.values()) a.tracks.sort((x, y) => (x.discNo || 0) - (y.discNo || 0) || (x.trackNo || 999) - (y.trackNo || 999) || cmp(x.title, y.title));
  return [...m.values()].sort((a, b) => cmp(a.name, b.name));
}
export function artists() {
  const m = new Map();
  for (const t of state.tracks) { if (!m.has(t.artist)) m.set(t.artist, []); m.get(t.artist).push(t); }
  return [...m.entries()].map(([name, tracks]) => ({ name, tracks })).sort((a, b) => cmp(a.name, b.name));
}
export function genres() {
  const m = new Map();
  for (const t of state.tracks) { const g = t.genre || '未分类'; if (!m.has(g)) m.set(g, []); m.get(g).push(t); }
  return [...m.entries()].map(([name, tracks]) => ({ name, tracks })).sort((a, b) => cmp(a.name, b.name));
}
export const smart = {
  recent: () => state.tracks.slice().sort((a, b) => b.addedAt - a.addedAt).slice(0, 100),
  top: () => state.tracks.filter((t) => t.playCount > 0).sort((a, b) => b.playCount - a.playCount).slice(0, 100),
  fav: () => state.tracks.filter((t) => t.favorite).sort((a, b) => b.addedAt - a.addedAt),
};

export async function toggleFav(id) {
  const t = trackById(id); if (!t) return;
  t.favorite = t.favorite ? 0 : 1; await db.put('tracks', t); emit('library');
}
export async function deleteTrack(id) {
  await db.del('tracks', id); await db.del('blobs', 'audio:' + id); await db.del('blobs', 'art:' + id); await db.del('blobs', 'lrc:' + id);
  for (const p of state.playlists) { if (p.trackIds.includes(id)) { p.trackIds = p.trackIds.filter((x) => x !== id); await db.put('playlists', p); } }
  dropArt(id);
  await reload();
}
export async function newPlaylist(name, ids = []) {
  const p = { id: 'pl' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name, trackIds: ids, createdAt: Date.now(), updatedAt: Date.now() };
  await db.put('playlists', p); await reload(); return p;
}
export async function savePlaylist(p) { p.updatedAt = Date.now(); await db.put('playlists', p); await reload(); }
export async function deletePlaylist(id) { await db.del('playlists', id); await reload(); }

export async function getLyrics(id) { return (await db.get('blobs', 'lrc:' + id)) || ''; }
export async function setLyrics(id, text) {
  const t = trackById(id); if (!t) return;
  if (text) { await db.put('blobs', text, 'lrc:' + id); t.hasLyrics = true; } else { await db.del('blobs', 'lrc:' + id); t.hasLyrics = false; }
  await db.put('tracks', t); emit('lyrics'); emit('library');
}
export async function setArt(id, blob) {
  const t = trackById(id); if (!t) return;
  await db.put('blobs', blob, 'art:' + id); t.hasArt = true; dropArt(id);
  await db.put('tracks', t); emit('library'); emit('art');
}

// ---- 搜索（含拼音首字母与歌词） ----
let lyricIndex = null;
export async function buildLyricIndex() {
  lyricIndex = new Map();
  for (const t of state.tracks) if (t.hasLyrics) lyricIndex.set(t.id, (await getLyrics(t.id)).toLowerCase());
}
export function invalidateLyricIndex() { lyricIndex = null; }
export async function search(q) {
  q = q.trim().toLowerCase();
  if (!q) return null;
  if (!lyricIndex) await buildLyricIndex();
  const hit = (s) => { const l = (s || '').toLowerCase(); return l.includes(q) || initials(s).includes(q); };
  const songs = state.tracks.filter((t) => hit(t.title) || hit(t.artist) || hit(t.album));
  const albumsHit = albums().filter((a) => hit(a.name) || hit(a.artist));
  const artistsHit = artists().filter((a) => hit(a.name));
  const lyricsHit = state.tracks.filter((t) => lyricIndex.get(t.id) && lyricIndex.get(t.id).includes(q) && !songs.includes(t));
  const best = songs.find((t) => t.title.toLowerCase() === q) || songs[0] || null;
  return { best, songs, albums: albumsHit, artists: artistsHit, lyrics: lyricsHit };
}

// ---- 封面取色 ----
export async function palette(blobUrl) {
  try {
    const img = new Image();
    img.src = blobUrl;
    await img.decode();
    const c = document.createElement('canvas'); c.width = c.height = 24;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, 24, 24);
    const d = g.getImageData(0, 0, 24, 24).data;
    const buckets = new Map();
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], gg = d[i + 1], b = d[i + 2];
      const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
      const sat = mx ? (mx - mn) / mx : 0;
      const key = (r >> 5) + ',' + (gg >> 5) + ',' + (b >> 5);
      const e = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0, s: 0 };
      e.n++; e.r += r; e.g += gg; e.b += b; e.s += sat; buckets.set(key, e);
    }
    const arr = [...buckets.values()].map((e) => ({ c: [e.r / e.n, e.g / e.n, e.b / e.n], score: e.n * (0.35 + e.s / e.n) })).sort((a, b) => b.score - a.score);
    const out = [];
    for (const e of arr) {
      if (out.every((o) => Math.hypot(o[0] - e.c[0], o[1] - e.c[1], o[2] - e.c[2]) > 60)) out.push(e.c);
      if (out.length === 4) break;
    }
    while (out.length < 4) out.push(out[out.length - 1] || [60, 60, 80]);
    return out.map((c) => `rgb(${c.map((x) => Math.round(x)).join(',')})`);
  } catch (_) { return null; }
}
