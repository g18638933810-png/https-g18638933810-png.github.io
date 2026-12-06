// 元数据解析（ID3v2 / FLAC / MP4 / WAV INFO）与导入服务
import { db } from './db.js';

const AUDIO_EXT = ['mp3', 'm4a', 'aac', 'flac', 'wav', 'ogg', 'oga', 'opus', 'alac', 'caf', 'aif', 'aiff', 'mp4'];
export const extOf = (n) => (n.split('.').pop() || '').toLowerCase();
export const baseName = (n) => n.replace(/\.[^.]+$/, '');
export const isAudio = (f) => (f.type && f.type.startsWith('audio/')) || AUDIO_EXT.includes(extOf(f.name));
export const isLrc = (f) => extOf(f.name) === 'lrc' || extOf(f.name) === 'txt';
export const isImage = (f) => (f.type && f.type.startsWith('image/')) || ['jpg', 'jpeg', 'png', 'webp'].includes(extOf(f.name));

function decode(bytes, enc) {
  try {
    if (enc === 1) {
      if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
      if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
      return new TextDecoder('utf-16le').decode(bytes);
    }
    if (enc === 2) return new TextDecoder('utf-16be').decode(bytes);
    if (enc === 3) return new TextDecoder('utf-8').decode(bytes);
    return new TextDecoder('latin1').decode(bytes);
  } catch (_) { return ''; }
}
const clean = (s) => (s || '').replace(/\u0000/g, '').trim();
const syncsafe = (b, o) => (b[o] << 21) | (b[o + 1] << 14) | (b[o + 2] << 7) | b[o + 3];
const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

function parseId3(b) {
  if (b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return null;
  const ver = b[3];
  const size = syncsafe(b, 6);
  const out = {};
  let o = 10;
  const end = Math.min(10 + size, b.length);
  if (b[5] & 0x40) { const ext = ver === 4 ? syncsafe(b, o) : be32(b, o); o += ext + (ver === 3 ? 4 : 0); }
  while (o + 10 <= end) {
    const id = String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
    if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const fsize = ver === 4 ? syncsafe(b, o + 4) : be32(b, o + 4);
    const body = b.subarray(o + 10, o + 10 + fsize);
    o += 10 + fsize;
    if (!fsize) continue;
    const enc = body[0];
    if (id[0] === 'T' && id !== 'TXXX') {
      const v = clean(decode(body.subarray(1), enc));
      if (id === 'TIT2') out.title = v;
      else if (id === 'TPE1') out.artist = v;
      else if (id === 'TALB') out.album = v;
      else if (id === 'TPE2') out.albumArtist = v;
      else if (id === 'TCON') out.genre = v.replace(/^\(\d+\)/, '');
      else if (id === 'TRCK') out.trackNo = parseInt(v, 10) || undefined;
      else if (id === 'TPOS') out.discNo = parseInt(v, 10) || undefined;
      else if (id === 'TYER' || id === 'TDRC') out.year = parseInt(v, 10) || undefined;
    } else if (id === 'USLT') {
      // enc, lang(3), descriptor\0, text
      const rest = body.subarray(4);
      const wide = enc === 1 || enc === 2;
      let i = 0;
      while (i < rest.length - (wide ? 1 : 0)) { if (wide ? rest[i] === 0 && rest[i + 1] === 0 : rest[i] === 0) break; i += wide ? 2 : 1; }
      out.lyrics = clean(decode(rest.subarray(i + (wide ? 2 : 1)), enc));
    } else if (id === 'APIC') {
      let i = 1;
      while (body[i] !== 0 && i < body.length) i++;
      const mime = String.fromCharCode(...body.subarray(1, i));
      i += 2; // \0 + picture type
      const wide = enc === 1 || enc === 2;
      while (i < body.length) { if (wide ? body[i] === 0 && body[i + 1] === 0 : body[i] === 0) break; i += wide ? 2 : 1; }
      i += wide ? 2 : 1;
      if (!out.cover) out.cover = new Blob([body.slice(i)], { type: mime.includes('/') ? mime : 'image/' + (mime || 'jpeg') });
    } else if (id === 'TXXX') {
      const t = decode(body.subarray(1), enc);
      const m = t.match(/replaygain_track_gain\u0000?(.*)/i);
      if (m) out.replayGain = parseFloat(m[1]) || undefined;
    }
  }
  return out;
}

function parseFlac(b) {
  if (String.fromCharCode(b[0], b[1], b[2], b[3]) !== 'fLaC') return null;
  const out = {};
  let o = 4, last = false;
  while (!last && o + 4 <= b.length) {
    last = !!(b[o] & 0x80);
    const type = b[o] & 0x7f;
    const len = (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
    const body = b.subarray(o + 4, o + 4 + len);
    o += 4 + len;
    if (type === 0 && body.length >= 18) {
      const sr = (body[10] << 12) | (body[11] << 4) | (body[12] >> 4);
      const total = ((body[13] & 15) * 4294967296) + be32(body, 14);
      if (sr) out.duration = total / sr;
      out.sampleRate = sr;
    } else if (type === 4) {
      let p = 0;
      const vl = le32(body, p); p += 4 + vl;
      const n = le32(body, p); p += 4;
      for (let i = 0; i < n; i++) {
        const l = le32(body, p); p += 4;
        const s = new TextDecoder().decode(body.subarray(p, p + l)); p += l;
        const eq = s.indexOf('=');
        const k = s.slice(0, eq).toUpperCase(), v = s.slice(eq + 1);
        if (k === 'TITLE') out.title = v; else if (k === 'ARTIST') out.artist = v; else if (k === 'ALBUM') out.album = v;
        else if (k === 'ALBUMARTIST') out.albumArtist = v; else if (k === 'GENRE') out.genre = v;
        else if (k === 'TRACKNUMBER') out.trackNo = parseInt(v, 10) || undefined;
        else if (k === 'DATE') out.year = parseInt(v, 10) || undefined;
        else if (k === 'LYRICS' || k === 'UNSYNCEDLYRICS') out.lyrics = v;
        else if (k === 'REPLAYGAIN_TRACK_GAIN') out.replayGain = parseFloat(v) || undefined;
      }
    } else if (type === 6 && !out.cover) {
      let p = 4;
      const ml = be32(body, p); p += 4;
      const mime = new TextDecoder().decode(body.subarray(p, p + ml)); p += ml;
      const dl = be32(body, p); p += 4 + dl + 16;
      const pl = be32(body, p); p += 4;
      out.cover = new Blob([body.slice(p, p + pl)], { type: mime || 'image/jpeg' });
    }
  }
  return out;
}

function parseMp4(b) {
  if (String.fromCharCode(b[4], b[5], b[6], b[7]) !== 'ftyp') return null;
  const out = {};
  const T = (o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  const walk = (start, end, depth) => {
    let o = start;
    while (o + 8 <= end) {
      let size = be32(b, o);
      const type = T(o + 4);
      let hdr = 8;
      if (size === 1) { size = be32(b, o + 12); hdr = 16; }
      if (size < 8 || o + size > end) break;
      const bs = o + hdr, be = o + size;
      if (['moov', 'udta', 'ilst', 'trak', 'mdia'].includes(type)) walk(bs, be, depth + 1);
      else if (type === 'meta') walk(bs + 4, be, depth + 1);
      else if (type === 'mvhd') {
        const ver = b[bs];
        const ts = ver === 1 ? be32(b, bs + 20) : be32(b, bs + 12);
        const dur = ver === 1 ? be32(b, bs + 28) : be32(b, bs + 16);
        if (ts) out.duration = dur / ts;
      } else if (depth >= 2 && ['\xa9nam', '\xa9ART', '\xa9alb', 'aART', '\xa9gen', '\xa9day', 'covr', '\xa9lyr', 'trkn'].includes(type)) {
        let p = bs;
        while (p + 8 <= be) {
          const ds = be32(b, p);
          if (T(p + 4) === 'data') {
            const flags = be32(b, p + 8) & 0xffffff;
            const body = b.subarray(p + 16, p + ds);
            if (type === 'covr') out.cover = new Blob([body.slice()], { type: flags === 14 ? 'image/png' : 'image/jpeg' });
            else if (type === 'trkn') out.trackNo = (body[2] << 8) | body[3];
            else {
              const v = new TextDecoder().decode(body);
              if (type === '\xa9nam') out.title = v; else if (type === '\xa9ART') out.artist = v; else if (type === '\xa9alb') out.album = v;
              else if (type === 'aART') out.albumArtist = v; else if (type === '\xa9gen') out.genre = v;
              else if (type === '\xa9day') out.year = parseInt(v, 10) || undefined; else if (type === '\xa9lyr') out.lyrics = v;
            }
          }
          if (ds < 8) break;
          p += ds;
        }
      }
      o += size;
    }
  };
  walk(0, b.length, 0);
  return out;
}

function parseWav(b) {
  if (String.fromCharCode(b[0], b[1], b[2], b[3]) !== 'RIFF') return null;
  const out = {};
  let o = 12;
  while (o + 8 <= b.length) {
    const id = String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
    const sz = le32(b, o + 4);
    if (id === 'LIST' && String.fromCharCode(b[o + 8], b[o + 9], b[o + 10], b[o + 11]) === 'INFO') {
      let p = o + 12;
      const end = o + 8 + sz;
      while (p + 8 <= end) {
        const k = String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);
        const l = le32(b, p + 4);
        const v = clean(new TextDecoder().decode(b.subarray(p + 8, p + 8 + l)));
        if (k === 'INAM') out.title = v; else if (k === 'IART') out.artist = v; else if (k === 'IPRD') out.album = v;
        else if (k === 'IGNR') out.genre = v;
        p += 8 + l + (l & 1);
      }
    }
    o += 8 + sz + (sz & 1);
  }
  return out;
}

export async function readTags(file) {
  const head = new Uint8Array(await file.slice(0, Math.min(file.size, 4 * 1024 * 1024)).arrayBuffer());
  let tags = null;
  try {
    if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) {
      const size = syncsafe(head, 6) + 10;
      const buf = size > head.length ? new Uint8Array(await file.slice(0, size).arrayBuffer()) : head;
      tags = parseId3(buf);
    } else tags = parseFlac(head) || parseMp4(head) || parseWav(head);
    if (!tags && file.size > 128) {
      // ID3v1
      const t = new Uint8Array(await file.slice(file.size - 128).arrayBuffer());
      if (String.fromCharCode(t[0], t[1], t[2]) === 'TAG') {
        const s = (a, z) => clean(new TextDecoder('latin1').decode(t.subarray(a, z)));
        tags = { title: s(3, 33), artist: s(33, 63), album: s(63, 93) };
      }
    }
  } catch (e) { console.warn('tag parse failed', file.name, e); }
  return tags || {};
}

export function probeDuration(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const a = new Audio();
    a.preload = 'metadata';
    const done = (v) => { URL.revokeObjectURL(url); a.src = ''; resolve(v); };
    const t = setTimeout(() => done(0), 6000);
    a.onloadedmetadata = () => { clearTimeout(t); done(isFinite(a.duration) ? a.duration : 0); };
    a.onerror = () => { clearTimeout(t); done(-1); };
    a.src = url;
  });
}

export function canPlay(file) {
  const a = document.createElement('audio');
  const ext = extOf(file.name);
  const map = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg; codecs=opus', oga: 'audio/ogg' };
  const type = file.type || map[ext] || '';
  return !type || a.canPlayType(type) !== '';
}

// 指纹：首尾各 1MB + 大小
export async function fingerprint(file) {
  const M = 1024 * 1024;
  const head = new Uint8Array(await file.slice(0, M).arrayBuffer());
  const tail = file.size > M ? new Uint8Array(await file.slice(Math.max(M, file.size - M)).arrayBuffer()) : new Uint8Array();
  const size = new TextEncoder().encode(String(file.size));
  const all = new Uint8Array(head.length + tail.length + size.length);
  all.set(head); all.set(tail, head.length); all.set(size, head.length + tail.length);
  if (crypto.subtle) {
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', all));
    return [...d].map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  let h1 = 0x811c9dc5, h2 = 0xdeadbeef;
  for (let i = 0; i < all.length; i++) { h1 = Math.imul(h1 ^ all[i], 16777619); h2 = Math.imul(h2 ^ all[i], 2654435761); }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0') + size.length + file.size;
}

function fromFileName(name) {
  const b = baseName(name);
  const m = b.match(/^(.+?)\s+-\s+(.+)$/);
  return m ? { artist: m[1].trim(), title: m[2].trim() } : { title: b };
}
export const sortKey = (s) => (s || '').toLowerCase();

// 导入一批文件；返回汇总
export async function importFiles(files, { onProgress, provenance } = {}) {
  const list = [...files];
  const audio = list.filter(isAudio);
  const lrcs = list.filter(isLrc);
  const imgs = list.filter(isImage);
  const res = { imported: [], duplicates: 0, unsupported: [], failed: [], ignored: list.length - audio.length - lrcs.length - imgs.length };
  const existing = new Set((await db.all('tracks')).map((t) => t.id));
  let i = 0;
  for (const file of audio) {
    onProgress && onProgress({ done: i, total: audio.length, name: file.name });
    i++;
    try {
      if (!canPlay(file)) { res.unsupported.push(file.name); continue; }
      const id = await fingerprint(file);
      if (existing.has(id)) { res.duplicates++; continue; }
      const tags = await readTags(file);
      const dur = await probeDuration(file);
      if (dur < 0) { res.unsupported.push(file.name); continue; }
      const fn = fromFileName(file.name);
      const track = {
        id,
        title: tags.title || fn.title,
        artist: tags.artist || fn.artist || '未知艺人',
        album: tags.album || '未知专辑',
        albumArtist: tags.albumArtist,
        genre: tags.genre || '',
        year: tags.year,
        trackNo: tags.trackNo,
        duration: tags.duration && !dur ? tags.duration : dur,
        codec: extOf(file.name),
        size: file.size,
        replayGain: tags.replayGain,
        addedAt: Date.now() + i,
        playCount: 0,
        favorite: 0,
        hasArt: false,
        hasLyrics: false,
        provenance: provenance || undefined,
      };
      await db.put('blobs', file, 'audio:' + id);
      const base = baseName(file.name).toLowerCase();
      let cover = tags.cover;
      const img = imgs.find((f) => baseName(f.name).toLowerCase() === base);
      if (img) cover = img;
      if (cover) { await db.put('blobs', cover, 'art:' + id); track.hasArt = true; }
      let lyrics = tags.lyrics;
      const lrc = lrcs.find((f) => baseName(f.name).toLowerCase() === base);
      if (lrc) lyrics = await lrc.text();
      if (lyrics) { await db.put('blobs', lyrics, 'lrc:' + id); track.hasLyrics = true; }
      await db.put('tracks', track);
      existing.add(id);
      res.imported.push(track);
    } catch (e) {
      console.warn(e);
      res.failed.push(file.name);
    }
  }
  onProgress && onProgress({ done: audio.length, total: audio.length });
  return res;
}
