import { db, estimate, persist } from './db.js';
import { engine, EQ_FREQS, EQ_PRESETS } from './engine.js';
import { animateSpring, drag, longPress } from './spring.js';
import { icons, esc, toast, sheet, actionSheet, promptSheet, NavStack } from './ui.js';
import * as S from './store.js';
import { state, bus, coverHtml, lazyArt, fmt, trackById } from './store.js';
import { importFiles, baseName } from './meta.js';
import { initNowPlaying, openNP } from './np.js';
import { discoverPage, enrichTrack, loadBase } from './discover.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export function pickFile(accept, multiple = false) {
  return new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept; i.multiple = multiple; i.style.display = 'none';
    document.body.appendChild(i);
    i.addEventListener('change', () => { resolve(multiple ? [...i.files] : i.files[0] || null); i.remove(); });
    i.addEventListener('cancel', () => { resolve(null); i.remove(); });
    i.click();
  });
}

// ---------------- 曲目列表 ----------------
const rowHtml = (t, { showArt = true, num } = {}) => `
<div class="trow-wrap" data-id="${t.id}">
  <div class="swipe-actions"><button class="q" data-sw="queue">${icons.list}<span>队列</span></button><button class="d" data-sw="del">${icons.trash}<span>删除</span></button></div>
  <div class="trow" data-id="${t.id}">
    ${num !== undefined ? `<span class="d" style="width:22px;text-align:center">${num}</span>` : showArt ? coverHtml(t) : ''}
    <div class="meta"><div class="t">${esc(t.title)}</div><div class="a">${esc(t.artist)}${t.album && t.album !== '未知专辑' ? ' · ' + esc(t.album) : ''}</div></div>
    <span class="badge" hidden><i></i><i></i><i></i></span>
    <span class="d">${fmt(t.duration)}</span>
  </div>
</div>`;

export function trackMenu(t, extra = []) {
  actionSheet(t.title, [
    { icon: 'play', label: '播放下一首', run: () => { engine.playNext(t.id); toast('已加入下一首'); } },
    { icon: 'list', label: '加入播放队列', run: () => { engine.addToQueue(t.id); toast('已加入队列'); } },
    { icon: 'playlist', label: '加入歌单', run: () => addToPlaylist([t.id]) },
    { icon: t.favorite ? 'heartFill' : 'heart', label: t.favorite ? '取消收藏' : '收藏', run: () => S.toggleFav(t.id) },
    ...extra,
    { icon: 'quote', label: '绑定歌词文件', run: async () => { const f = await pickFile('.lrc,.txt'); if (f) { await S.setLyrics(t.id, await f.text()); S.invalidateLyricIndex(); toast('已绑定歌词'); } } },
    { icon: 'sparkles', label: '联网补全歌词与封面', run: () => enrichTrack(t, true) },
    { icon: 'ellipsis', label: '编辑信息', run: () => editTrack(t) },
    { icon: 'library', label: '更换封面', run: async () => { const f = await pickFile('image/*'); if (f) { await S.setArt(t.id, f); toast('已更换封面'); } } },
    { icon: 'note', label: '详情与来源', run: () => trackInfo(t) },
    { icon: 'trash', label: '从资料库删除', danger: true, run: () => confirmDelete(t) },
  ]);
}
function confirmDelete(t) {
  actionSheet(`删除“${t.title}”？`, [{ icon: 'trash', label: '确认删除', danger: true, run: async () => { await S.deleteTrack(t.id); toast('已删除'); } }]);
}
function trackInfo(t) {
  const p = t.provenance;
  const kv = [['标题', t.title], ['艺人', t.artist], ['专辑', t.album], ['流派', t.genre || '-'], ['年份', t.year || '-'], ['时长', fmt(t.duration)], ['格式', (t.codec || '').toUpperCase()], ['大小', (t.size / 1048576).toFixed(1) + ' MB'], ['播放次数', t.playCount || 0]];
  let html = `<dl class="kv">${kv.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
  if (p) html += `<div class="group-title" style="margin-left:4px">来源与许可</div><dl class="kv"><dt>来源</dt><dd>${esc(p.source)}</dd><dt>许可证</dt><dd><a href="${esc(p.licenseUrl)}" target="_blank" rel="noopener">${esc(p.licenseName)}</a></dd><dt>署名</dt><dd>${esc(p.attribution)}</dd><dt>页面</dt><dd><a href="${esc(p.pageUrl)}" target="_blank" rel="noopener">打开来源页面</a></dd></dl>`;
  sheet({ title: '详情', html });
}
function editTrack(t) {
  promptSheet({
    title: '编辑信息', ok: '保存',
    fields: [{ name: 'title', label: '标题', value: t.title }, { name: 'artist', label: '艺人', value: t.artist }, { name: 'album', label: '专辑', value: t.album }, { name: 'genre', label: '流派', value: t.genre }, { name: 'year', label: '年份', value: t.year || '' }],
    onSubmit: async (d) => {
      Object.assign(t, { title: d.title || t.title, artist: d.artist || t.artist, album: d.album || t.album, genre: d.genre, year: parseInt(d.year, 10) || undefined });
      await db.put('tracks', t); S.emit('library'); S.invalidateLyricIndex();
    },
  });
}
export function addToPlaylist(ids) {
  const items = state.playlists.map((p) => ({ icon: 'playlist', label: p.name, detail: p.trackIds.length + ' 首', run: async () => { p.trackIds = [...new Set([...p.trackIds, ...ids])]; await S.savePlaylist(p); toast('已加入“' + p.name + '”'); } }));
  items.unshift({ icon: 'plus', label: '新建歌单', run: () => promptSheet({ title: '新建歌单', fields: [{ name: 'name', label: '名称', placeholder: '我的歌单' }], ok: '创建', onSubmit: async (d) => { await S.newPlaylist(d.name || '新歌单', ids); toast('已创建并加入'); } }) });
  actionSheet('加入歌单', items);
}

function wireTracks(host, tracks, { onChange } = {}) {
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const ids = tracks.map((t) => t.id);
  $$('.trow-wrap', host).forEach((w) => {
    const row = $('.trow', w), id = w.dataset.id, t = byId.get(id);
    row.addEventListener('click', () => engine.playList(ids, ids.indexOf(id)));
    longPress(row, () => trackMenu(t));
    let x = 0, base = 0, anim = null;
    const set = (v) => { x = v; row.style.transform = `translate3d(${v}px,0,0)`; };
    drag(row, {
      axis: 'x',
      onStart: () => { anim && anim.cancel(); base = x; },
      onMove: (dx) => { const v = Math.min(0, base + dx); set(v < -160 ? -160 - (-160 - v) * 0.3 : v); },
      onEnd: (dx, dy, v) => {
        const W = w.offsetWidth;
        if (x < -W * 0.6) { anim = animateSpring(x, -W, 'smooth', set, { onDone: () => { set(0); engine.addToQueue(id); toast('已加入队列'); } }); return; }
        const target = (x < -70 || v.x < -400) ? -160 : 0;
        anim = animateSpring(x, target, 'snappy', set, { velocity: v.x });
      },
    });
    $('[data-sw=queue]', w).addEventListener('click', () => { engine.addToQueue(id); toast('已加入队列'); anim = animateSpring(x, 0, 'snappy', set); });
    $('[data-sw=del]', w).addEventListener('click', () => confirmDelete(t));
  });
  lazyArt(host); marks();
}
export function renderTrackGroup(host, tracks, opts) {
  host.innerHTML = tracks.length ? `<div class="group tracks">${tracks.map((t, i) => rowHtml(t, opts && opts.numbered ? { num: i + 1 } : opts)).join('')}</div>` : '';
  wireTracks(host, tracks);
}
function marks() {
  const cur = engine.current;
  $$('.trow').forEach((r) => {
    const on = cur && r.dataset.id === cur.id;
    r.classList.toggle('playing', !!on);
    r.classList.toggle('paused', !!on && !engine.playing);
    const b = $('.badge', r); if (b) b.hidden = !on;
  });
}
engine.addEventListener('track', marks); engine.addEventListener('state', marks);

// ---------------- 页面 ----------------
const emptyLib = () => `<div class="empty"><b>资料库是空的</b>导入你的音乐文件开始使用。所有数据只保存在这台设备上。<br><button class="primary small" data-act="import">导入音乐</button></div>`;
const listRow = (icon, label, act, detail = '') => `<button class="row" data-act="${act}"><span class="ic">${icons[icon]}</span><span class="grow">${label}</span>${detail ? `<span class="detail">${detail}</span>` : ''}<span class="chev">${icons.chevron}</span></button>`;
const importBtn = `<button data-act="import" aria-label="导入">${icons.plus}</button>`;
const playBtns = (ids) => `<div class="btn-row"><button data-play="${ids}">${icons.play}播放</button><button data-shuffle="${ids}">${icons.shuffle}随机播放</button></div>`;

function attachPlayButtons(host, tracks) {
  const ids = tracks.map((t) => t.id);
  $$('[data-play]', host).forEach((b) => b.addEventListener('click', () => ids.length && engine.playList(ids, 0, false)));
  $$('[data-shuffle]', host).forEach((b) => b.addEventListener('click', () => ids.length && engine.playList(ids, Math.floor(Math.random() * ids.length), true)));
}

function listPage(title, getTracks, { numbered, right, large } = {}) {
  const render = (el) => {
    const tracks = getTracks();
    el.innerHTML = tracks.length ? `${playBtns('x')}<div class="rows"></div>` : '<div class="empty"><b>暂无歌曲</b></div>';
    if (tracks.length) { attachPlayButtons(el, tracks); renderTrackGroup($('.rows', el), tracks, { numbered }); }
  };
  return { title, large, right, mount: render, refresh: render };
}

let libStack, plStack, discStack, searchStack, setStack, tabs;

function libraryRoot() {
  const render = (el) => {
    if (!state.tracks.length) { el.innerHTML = emptyLib(); return; }
    const recent = S.smart.recent().slice(0, 6);
    el.innerHTML = `<div class="group">${listRow('playlist', '歌单', 'go-playlists')}${listRow('magnifier', '艺人', 'go-artists', S.artists().length)}${listRow('library', '专辑', 'go-albums', S.albums().length)}${listRow('note', '歌曲', 'go-songs', state.tracks.length)}${listRow('folder', '流派', 'go-genres', S.genres().length)}</div>
    <div class="section-head">最近添加</div><div class="grid">${recent.map((t) => `<button class="card" data-album="${esc(t.album)}" data-ar="${esc(t.albumArtist || t.artist)}">${coverHtml(t)}<div class="t">${esc(t.title)}</div><div class="a">${esc(t.artist)}</div></button>`).join('')}</div>`;
    $$('.card', el).forEach((c) => c.addEventListener('click', () => {
      const a = S.albums().find((x) => x.name === c.dataset.album && x.artist === c.dataset.ar); if (a) libStack.push(albumPage(a));
    }));
    lazyArt(el);
  };
  return { title: '资料库', right: importBtn, mount: render, refresh: render };
}

function songsPage() {
  let sort = 'title';
  const render = (el) => {
    const list = state.tracks.slice();
    const sorters = { title: (a, b) => S.cmp(a.title, b.title), artist: (a, b) => S.cmp(a.artist, b.artist) || S.cmp(a.title, b.title), added: (a, b) => b.addedAt - a.addedAt, played: (a, b) => (b.playCount || 0) - (a.playCount || 0) };
    list.sort(sorters[sort]);
    const sel = `<div class="group"><label class="row"><span class="grow">排序</span><select data-sort>${[['title', '标题'], ['artist', '艺人'], ['added', '添加时间'], ['played', '播放次数']].map(([k, n]) => `<option value="${k}" ${k === sort ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>`;
    el.innerHTML = sel + playBtns('x') + '<div class="rows"></div>';
    $('[data-sort]', el).addEventListener('change', (e) => { sort = e.target.value; render(el); });
    attachPlayButtons(el, list);
    const rows = $('.rows', el);
    if (sort === 'title' || sort === 'artist') {
      const groups = new Map();
      for (const t of list) { const l = S.groupLetter(sort === 'title' ? t.title : t.artist); if (!groups.has(l)) groups.set(l, []); groups.get(l).push(t); }
      const keys = [...groups.keys()].sort((a, b) => (a === '#') - (b === '#') || a.localeCompare(b));
      rows.innerHTML = keys.map((k) => `<div class="letter-head" id="L-${k === '#' ? 'hash' : k}">${k}</div><div class="grp" data-k="${k}"></div>`).join('');
      for (const k of keys) { const h = $(`.grp[data-k="${k}"]`, rows); renderTrackGroup(h, groups.get(k)); wireListIds(h, list); }
      strip(el, keys);
    } else { renderTrackGroup(rows, list); stripOff(); }
  };
  return { title: '歌曲', mount: render, refresh: render, unmount: stripOff };
}
function wireListIds(host, all) { // 分组内点击仍以完整排序列表为播放队列
  const ids = all.map((t) => t.id);
  host.addEventListener('click', (e) => {
    const r = e.target.closest('.trow'); if (!r) return;
    e.stopImmediatePropagation(); engine.playList(ids, ids.indexOf(r.dataset.id));
  }, true);
}
let stripEl = null;
function stripOff() { if (stripEl) { stripEl.remove(); stripEl = null; } }
function strip(page, keys) {
  stripOff();
  const tv = page.closest('.tabview'); if (!tv || !tv.classList.contains('active')) return;
  const s = document.createElement('div'); s.className = 'index-strip';
  s.innerHTML = keys.map((k) => `<span data-k="${k}">${k}</span>`).join('');
  document.getElementById('app').appendChild(s); stripEl = s;
  const scroll = page.closest('.scroll');
  const go = (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const k = el && el.dataset && el.dataset.k; if (!k) return;
    const t = $('#L-' + (k === '#' ? 'hash' : k), page); if (t) scroll.scrollTop = t.offsetTop - 8;
  };
  s.addEventListener('pointerdown', (e) => { s.setPointerCapture(e.pointerId); go(e); });
  s.addEventListener('pointermove', (e) => { if (e.buttons || e.pressure) go(e); });
}

function albumsPage() {
  const render = (el) => {
    const al = S.albums();
    el.innerHTML = `<div class="grid">${al.map((a, i) => `<button class="card" data-i="${i}">${coverHtml(a.tracks.find((t) => t.hasArt) || a.tracks[0])}<div class="t">${esc(a.name)}</div><div class="a">${esc(a.artist)}</div></button>`).join('')}</div>`;
    $$('.card', el).forEach((c) => c.addEventListener('click', () => libStack.push(albumPage(al[+c.dataset.i]))));
    lazyArt(el);
  };
  return { title: '专辑', mount: render, refresh: render };
}
function albumPage(a) {
  const render = (el) => {
    const tracks = (S.albums().find((x) => x.name === a.name && x.artist === a.artist) || a).tracks;
    const first = tracks.find((t) => t.hasArt) || tracks[0];
    const dur = tracks.reduce((s, t) => s + t.duration, 0);
    el.innerHTML = `<div class="hero">${coverHtml(first)}<div class="t">${esc(a.name)}</div><div class="a">${esc(a.artist)}</div><div class="s">${tracks.length} 首 · ${Math.round(dur / 60)} 分钟</div></div>${playBtns('x')}<div class="rows"></div>`;
    attachPlayButtons(el, tracks); renderTrackGroup($('.rows', el), tracks, { numbered: true }); lazyArt(el);
  };
  return { title: a.name, large: '', mount: render, refresh: render };
}
function artistsPage() {
  const render = (el) => {
    const ar = S.artists();
    el.innerHTML = `<div class="group">${ar.map((a, i) => `<button class="row" data-i="${i}"><span class="grow">${esc(a.name)}</span><span class="detail">${a.tracks.length}</span><span class="chev">${icons.chevron}</span></button>`).join('')}</div>`;
    $$('.row', el).forEach((r) => r.addEventListener('click', () => { const a = ar[+r.dataset.i]; libStack.push(listPage(a.name, () => state.tracks.filter((t) => t.artist === a.name))); }));
  };
  return { title: '艺人', mount: render, refresh: render };
}
function genresPage() {
  const render = (el) => {
    const g = S.genres();
    el.innerHTML = `<div class="group">${g.map((a, i) => `<button class="row" data-i="${i}"><span class="grow">${esc(a.name)}</span><span class="detail">${a.tracks.length}</span><span class="chev">${icons.chevron}</span></button>`).join('')}</div>`;
    $$('.row', el).forEach((r) => r.addEventListener('click', () => { const a = g[+r.dataset.i]; libStack.push(listPage(a.name, () => state.tracks.filter((t) => (t.genre || '未分类') === a.name))); }));
  };
  return { title: '流派', mount: render, refresh: render };
}

function playlistsRoot() {
  const render = (el) => {
    const sm = [['recent', '最近添加', S.smart.recent().length], ['top', '最常播放', S.smart.top().length], ['fav', '收藏', S.smart.fav().length]];
    el.innerHTML = `<div class="group-title">智能歌单</div><div class="group">${sm.map(([k, n, c]) => `<button class="row" data-s="${k}"><span class="ic">${icons.sparkles}</span><span class="grow">${n}</span><span class="detail">${c}</span><span class="chev">${icons.chevron}</span></button>`).join('')}</div>
    <div class="group-title">我的歌单</div><div class="group">${state.playlists.map((p) => `<button class="row" data-p="${p.id}"><span class="ic">${icons.playlist}</span><span class="grow">${esc(p.name)}</span><span class="detail">${p.trackIds.length}</span><span class="chev">${icons.chevron}</span></button>`).join('')}<button class="row" data-new><span class="ic">${icons.plus}</span><span class="grow" style="color:var(--accent)">新建歌单</span></button></div>`;
    $$('[data-s]', el).forEach((r) => r.addEventListener('click', () => { const k = r.dataset.s; plStack.push(listPage(r.querySelector('.grow').textContent, S.smart[k])); }));
    $$('[data-p]', el).forEach((r) => r.addEventListener('click', () => plStack.push(playlistPage(r.dataset.p))));
    $('[data-new]', el).addEventListener('click', newPlaylistPrompt);
  };
  return { title: '歌单', right: `<button data-act="new-playlist" aria-label="新建歌单">${icons.plus}</button>`, mount: render, refresh: render };
}
function newPlaylistPrompt() { promptSheet({ title: '新建歌单', fields: [{ name: 'name', label: '名称', placeholder: '我的歌单' }], ok: '创建', onSubmit: async (d) => { await S.newPlaylist(d.name || '新歌单'); } }); }
function playlistPage(id) {
  const render = (el) => {
    const p = state.playlists.find((x) => x.id === id); if (!p) return;
    const tracks = p.trackIds.map(trackById).filter(Boolean);
    el.innerHTML = `${tracks.length ? playBtns('x') : '<div class="empty"><b>歌单为空</b>在歌曲上长按，选择“加入歌单”。</div>'}<div class="rows"></div><div class="group"><button class="row" data-ren><span class="ic">${icons.ellipsis}</span><span class="grow">重命名</span></button><button class="row danger" data-del><span class="ic">${icons.trash}</span><span class="grow">删除歌单</span></button></div>`;
    if (tracks.length) { attachPlayButtons(el, tracks); renderTrackGroup($('.rows', el), tracks); }
    $$('.trow-wrap', el).forEach((w) => { const d = $('[data-sw=del]', w); const c = d.cloneNode(true); d.replaceWith(c); c.querySelector('span').textContent = '移除'; c.addEventListener('click', async () => { p.trackIds = p.trackIds.filter((x) => x !== w.dataset.id); await S.savePlaylist(p); }); });
    $('[data-ren]', el).addEventListener('click', () => promptSheet({ title: '重命名', fields: [{ name: 'name', label: '名称', value: p.name }], onSubmit: async (d) => { p.name = d.name || p.name; await S.savePlaylist(p); plStack.top.el.querySelector('.large').textContent = p.name; } }));
    $('[data-del]', el).addEventListener('click', () => actionSheet(`删除“${p.name}”？`, [{ icon: 'trash', label: '确认删除', danger: true, run: async () => { await S.deletePlaylist(id); plStack.pop(); } }]));
  };
  const p0 = state.playlists.find((x) => x.id === id);
  return { title: p0 ? p0.name : '歌单', mount: render, refresh: render };
}

function searchRoot() {
  let q = '';
  const hist = () => JSON.parse(localStorage.getItem('aria.hist') || '[]');
  const render = async (el) => {
    const body = $('.sbody', el);
    if (!q) {
      const h = hist();
      const g = S.genres().slice(0, 8);
      body.innerHTML = `${h.length ? `<div class="section-head" style="font-size:17px">最近搜索</div><div class="chips">${h.map((x) => `<button class="chip">${esc(x)}</button>`).join('')}</div>` : ''}${g.length ? `<div class="section-head" style="font-size:17px">流派</div><div class="chips">${g.map((x) => `<button class="chip">${esc(x.name)}</button>`).join('')}</div>` : '<div class="empty">导入音乐后可在这里搜索标题、艺人、专辑和歌词，也支持拼音首字母。</div>'}`;
      $$('.chip', body).forEach((c) => c.addEventListener('click', () => { $('input', el).value = c.textContent; q = c.textContent; render(el); }));
      return;
    }
    const r = await S.search(q);
    if (!r) return;
    const none = !r.songs.length && !r.albums.length && !r.artists.length && !r.lyrics.length;
    body.innerHTML = none ? `<div class="empty"><b>无结果</b>没有找到“${esc(q)}”。可到“发现”页联网搜索。</div>` : `
      ${r.best ? `<div class="section-head" style="font-size:20px">最佳匹配</div><div class="group tracks b1"></div>` : ''}
      ${r.songs.length ? `<div class="section-head" style="font-size:20px">歌曲</div><div class="s1"></div>` : ''}
      ${r.albums.length ? `<div class="section-head" style="font-size:20px">专辑</div><div class="group">${r.albums.map((a, i) => `<button class="row" data-al="${i}"><span class="grow">${esc(a.name)}</span><span class="detail">${esc(a.artist)}</span><span class="chev">${icons.chevron}</span></button>`).join('')}</div>` : ''}
      ${r.artists.length ? `<div class="section-head" style="font-size:20px">艺人</div><div class="group">${r.artists.map((a, i) => `<button class="row" data-ar="${i}"><span class="grow">${esc(a.name)}</span><span class="chev">${icons.chevron}</span></button>`).join('')}</div>` : ''}
      ${r.lyrics.length ? `<div class="section-head" style="font-size:20px">歌词匹配</div><div class="l1"></div>` : ''}`;
    if (r.best) { const b = $('.b1', body); b.outerHTML = `<div class="b1"></div>`; renderTrackGroup($('.b1', body), [r.best]); }
    if (r.songs.length) renderTrackGroup($('.s1', body), r.songs.slice(0, 30));
    if (r.lyrics.length) renderTrackGroup($('.l1', body), r.lyrics.slice(0, 20));
    $$('[data-al]', body).forEach((b) => b.addEventListener('click', () => searchStack.push(albumPage(r.albums[+b.dataset.al]))));
    $$('[data-ar]', body).forEach((b) => b.addEventListener('click', () => { const a = r.artists[+b.dataset.ar]; searchStack.push(listPage(a.name, () => state.tracks.filter((t) => t.artist === a.name))); }));
    const h = [q, ...hist().filter((x) => x !== q)].slice(0, 10); localStorage.setItem('aria.hist', JSON.stringify(h));
  };
  return {
    title: '搜索', large: '搜索',
    mount: (el) => {
      el.innerHTML = `<label class="searchbar">${icons.magnifier}<input type="search" placeholder="歌曲、艺人、专辑、歌词" enterkeyhint="search" autocomplete="off"></label><div class="sbody"></div>`;
      let tm; $('input', el).addEventListener('input', (e) => { q = e.target.value; clearTimeout(tm); tm = setTimeout(() => render(el), 120); });
      render(el);
    },
    refresh: (el) => { S.invalidateLyricIndex(); render(el); },
  };
}

// ---------------- 设置 ----------------
function settingsRoot() {
  const sw = (on) => `<span class="switch ${on ? 'on' : ''}"></span>`;
  const render = async (el) => {
    const est = await estimate();
    const ai = await db.setting('aiEnabled', false), eL = await db.setting('autoEnrichLyrics', true), eA = await db.setting('autoEnrichArtwork', true);
    const base = await db.setting('proxyBase', window.ARIA_CONFIG.proxyBase || '');
    const mb = (n) => (n / 1048576).toFixed(0) + ' MB';
    const rates = [0.5, 0.75, 1, 1.25, 1.5, 2];
    const sl = engine.sleep ? (engine.sleep.type === 'end' ? '本曲结束后' : Math.max(1, Math.ceil((engine.sleep.at - Date.now()) / 60000)) + ' 分钟后') : '关闭';
    el.innerHTML = `
    <div class="group-title">播放</div><div class="group">
      <label class="row"><span class="grow">播放速度</span><select data-rate>${rates.map((r) => `<option value="${r}" ${engine.rate === r ? 'selected' : ''}>${r}x</option>`).join('')}</select></label>
      <button class="row" data-sleep><span class="ic">${icons.moon}</span><span class="grow">睡眠定时</span><span class="detail">${sl}</span><span class="chev">${icons.chevron}</span></button>
    </div>
    <div class="group-title">音效</div><div class="group">
      <button class="row" data-eq-on><span class="grow">均衡器</span>${sw(engine.eq.on)}</button>
      <button class="row" data-eq><span class="grow">调节均衡器</span><span class="detail">${engine.eq.preset}</span><span class="chev">${icons.chevron}</span></button>
    </div>
    <div class="group-foot">开启均衡器后音频会经过 Web Audio 处理；在 iOS 上锁屏连续播放建议关闭均衡器。</div>
    <div class="group-title">AI 歌源</div><div class="group">
      <button class="row" data-ai><span class="grow">启用 AI 歌源搜索</span>${sw(ai)}</button>
      <label class="row"><span class="grow">代理地址</span><input type="url" data-proxy value="${esc(base)}" placeholder="https://…workers.dev"></label>
      <button class="row" data-el><span class="grow">导入后自动补全歌词</span>${sw(eL)}</button>
      <button class="row" data-ea><span class="grow">导入后自动补全封面</span>${sw(eA)}</button>
    </div>
    <div class="group-title">存储与备份</div><div class="group">
      <div class="row"><span class="grow">已用空间</span><span class="detail">${est.usage ? mb(est.usage) + ' / ' + mb(est.quota) : '未知'}</span></div>
      <button class="row" data-persist><span class="grow">申请持久化存储</span><span class="chev">${icons.chevron}</span></button>
      <button class="row" data-export><span class="grow">导出资料库备份（不含音频）</span><span class="chev">${icons.chevron}</span></button>
      <button class="row" data-restore><span class="grow">导入备份</span><span class="chev">${icons.chevron}</span></button>
      <button class="row danger" data-clear><span class="grow">清空资料库</span></button>
    </div>
    <div class="group-foot">${state.tracks.length} 首歌曲 · ${state.playlists.length} 个歌单。音频与封面只保存在本设备的浏览器存储中。</div>
    <div class="group-title">关于</div><div class="group"><div class="row"><span class="grow">Aria</span><span class="detail">1.0</span></div></div>`;
    $('[data-rate]', el).addEventListener('change', (e) => engine.setRate(parseFloat(e.target.value)));
    $('[data-sleep]', el).addEventListener('click', sleepSheet);
    $('[data-eq-on]', el).addEventListener('click', () => { engine.setEqOn(!engine.eq.on); render(el); });
    $('[data-eq]', el).addEventListener('click', () => eqSheet(() => render(el)));
    const tg = (sel, key, cur) => $(sel, el).addEventListener('click', async () => { await db.setSetting(key, !cur); render(el); });
    tg('[data-ai]', 'aiEnabled', ai); tg('[data-el]', 'autoEnrichLyrics', eL); tg('[data-ea]', 'autoEnrichArtwork', eA);
    $('[data-proxy]', el).addEventListener('change', (e) => db.setSetting('proxyBase', e.target.value.trim().replace(/\/$/, '')));
    $('[data-persist]', el).addEventListener('click', async () => toast((await persist()) ? '已启用持久化存储' : '系统未授予持久化，建议添加到主屏幕'));
    $('[data-export]', el).addEventListener('click', exportBackup);
    $('[data-restore]', el).addEventListener('click', importBackup);
    $('[data-clear]', el).addEventListener('click', () => actionSheet('清空全部歌曲与歌单？', [{ icon: 'trash', label: '确认清空', danger: true, run: async () => { engine.pause(); for (const s of ['tracks', 'playlists', 'blobs', 'player']) await db.clear(s); engine.queue = []; engine.index = -1; engine.dispatchEvent(new Event('queue')); engine.dispatchEvent(new Event('track')); await S.reload(); toast('已清空'); } }]));
  };
  return { title: '设置', mount: render, refresh: render };
}
function sleepSheet() {
  const set = (m) => () => { engine.setSleep(m); toast(m ? '已设置睡眠定时' : '已关闭睡眠定时'); setStack && setStack.refresh(); };
  actionSheet('睡眠定时', [{ label: '关闭', run: set(0) }, { label: '15 分钟', run: set(15) }, { label: '30 分钟', run: set(30) }, { label: '45 分钟', run: set(45) }, { label: '60 分钟', run: set(60) }, { label: '本曲结束后停止', run: set('end') }]);
}
export { sleepSheet };
function eqSheet(done) {
  const labels = EQ_FREQS.map((f) => (f >= 1000 ? f / 1000 + 'k' : f));
  const html = `<div class="chips" style="padding:0 0 8px">${Object.keys(EQ_PRESETS).map((n) => `<button class="chip ${engine.eq.preset === n ? 'sel' : ''}" data-pre="${n}" style="${engine.eq.preset === n ? 'background:var(--accent);color:#fff' : 'background:var(--fill)'}">${n}</button>`).join('')}</div>
  <div class="eq-sliders">${EQ_FREQS.map((f, i) => `<label><input type="range" min="-12" max="12" step="0.5" value="${engine.eq.gains[i]}" data-b="${i}"><span>${labels[i]}</span></label>`).join('')}</div>`;
  sheet({ title: '均衡器', html, onClose: done, onMount: (api) => {
    if (!engine.eq.on) { engine.setEqOn(true); }
    api.body.addEventListener('input', (e) => { const b = e.target.dataset.b; if (b !== undefined) engine.setEqGain(+b, parseFloat(e.target.value)); });
    api.body.addEventListener('click', (e) => { const p = e.target.dataset.pre; if (!p) return; engine.setEqPreset(p); $$('[data-b]', api.body).forEach((r, i) => { r.value = engine.eq.gains[i]; }); $$('[data-pre]', api.body).forEach((c) => { const on = c.dataset.pre === p; c.style.background = on ? 'var(--accent)' : 'var(--fill)'; c.style.color = on ? '#fff' : ''; }); });
  } });
}
async function exportBackup() {
  const data = { app: 'aria', version: 1, exportedAt: Date.now(), playlists: state.playlists, library: state.tracks.map((t) => ({ id: t.id, title: t.title, artist: t.artist, favorite: t.favorite, playCount: t.playCount })), settings: { rate: engine.rate, eq: engine.eq } };
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'aria-backup.json'; document.body.appendChild(a); a.click(); a.remove();
  toast('已导出备份');
}
async function importBackup() {
  const f = await pickFile('.json,application/json'); if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (d.app !== 'aria') throw new Error('bad');
    for (const p of d.playlists || []) await db.put('playlists', p);
    for (const m of d.library || []) { const t = trackById(m.id); if (t) { t.favorite = m.favorite; t.playCount = m.playCount; await db.put('tracks', t); } }
    if (d.settings) { if (d.settings.rate) engine.setRate(d.settings.rate); if (d.settings.eq) { engine.eq = d.settings.eq; await db.setSetting('eq', engine.eq); } }
    await S.reload(); toast('备份已恢复');
  } catch (_) { toast('备份文件无效'); }
}

// ---------------- 导入 ----------------
export async function startImport(files, opts = {}) {
  if (!files || !files.length) return null;
  const s = sheet({ title: '正在导入', html: `<div class="progress"><i></i></div><div class="kv" style="grid-template-columns:1fr"><dd class="cur">准备中…</dd></div>` });
  const bar = $('.progress i', s.el), cur = $('.cur', s.el);
  const res = await importFiles(files, { provenance: opts.provenance, onProgress: (p) => { bar.style.width = (p.total ? (p.done / p.total) * 100 : 0) + '%'; cur.textContent = p.name ? `${p.done + 1} / ${p.total}  ${p.name}` : '完成'; } });
  await S.reload(); S.invalidateLyricIndex();
  setTimeout(() => s.close(), 200);
  const parts = [`导入 ${res.imported.length} 首`];
  if (res.duplicates) parts.push(`重复 ${res.duplicates}`);
  if (res.unsupported.length) parts.push(`不支持 ${res.unsupported.length}`);
  if (res.failed.length) parts.push(`失败 ${res.failed.length}`);
  setTimeout(() => toast(parts.join('，')), 350);
  if (res.unsupported.length) console.warn('不支持的格式', res.unsupported);
  const autoL = await db.setting('autoEnrichLyrics', true), autoA = await db.setting('autoEnrichArtwork', true);
  if ((autoL || autoA) && (await db.setting('aiEnabled', false)) && (await loadBase())) for (const t of res.imported) enrichTrack(trackById(t.id) || t, false, { autoL, autoA });
  return res;
}
function importMenu() {
  actionSheet('导入音乐', [
    { icon: 'note', label: '选择文件…', detail: '可多选，含 .lrc 与封面', run: () => $('#file-in').click() },
    { icon: 'folder', label: '选择文件夹…', run: () => $('#dir-in').click() },
  ]);
}
$('#file-in').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; startImport(f); });
$('#dir-in').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; startImport(f); });

// ---------------- 标签栏与迷你播放条 ----------------
const TABS = [['library', '资料库', 'library'], ['playlists', '歌单', 'playlist'], ['discover', '发现', 'sparkles'], ['search', '搜索', 'magnifier'], ['settings', '设置', 'gear']];
let activeTab = 'library';
function buildTabs() {
  $('#views').innerHTML = TABS.map(([k]) => `<div class="tabview" id="tv-${k}"><div class="stack"></div></div>`).join('');
  $('#tabbar').innerHTML = TABS.map(([k, n, i]) => `<button data-tab="${k}" aria-label="${n}">${icons[i]}<span>${n}</span></button>`).join('');
  const st = (k) => new NavStack($(`#tv-${k} .stack`), k === 'library' ? libraryRoot() : k === 'playlists' ? playlistsRoot() : k === 'discover' ? discoverPage() : k === 'search' ? searchRoot() : settingsRoot());
  libStack = st('library'); plStack = st('playlists'); discStack = st('discover'); searchStack = st('search'); setStack = st('settings');
  tabs = { library: libStack, playlists: plStack, discover: discStack, search: searchStack, settings: setStack };
  $('#tabbar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]'); if (!b) return;
    const k = b.dataset.tab;
    if (k === activeTab) { tabs[k].popToRoot(); const sc = tabs[k].top.el.querySelector('.scroll'); sc.scrollTo({ top: 0, behavior: 'smooth' }); }
    selectTab(k);
    b.classList.add('pop'); setTimeout(() => b.classList.remove('pop'), 180);
  });
  selectTab('library');
}
function selectTab(k) {
  activeTab = k; stripOff();
  $$('.tabview').forEach((v) => v.classList.toggle('active', v.id === 'tv-' + k));
  $$('#tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.tab === k));
  tabs[k].refresh();
}
export function goTab(k) { selectTab(k); }

document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-act]'); if (!a) return;
  const act = a.dataset.act;
  if (act === 'import') importMenu();
  else if (act === 'new-playlist') newPlaylistPrompt();
  else if (act === 'go-songs') libStack.push(songsPage());
  else if (act === 'go-albums') libStack.push(albumsPage());
  else if (act === 'go-artists') libStack.push(artistsPage());
  else if (act === 'go-genres') libStack.push(genresPage());
  else if (act === 'go-playlists') { selectTab('playlists'); }
});

function buildMini() {
  const m = $('#mini');
  m.innerHTML = `<div class="cover" id="mini-cover"></div><div class="meta"><div id="mini-t"></div><div class="sub" id="mini-a"></div></div><button id="mini-pp" aria-label="播放或暂停"></button><button id="mini-next" aria-label="下一首">${icons.forward}</button><div class="prog"><i></i></div>`;
  $('#mini-next').addEventListener('click', (e) => { e.stopPropagation(); engine.next(); });
  $('#mini-pp').addEventListener('click', (e) => { e.stopPropagation(); engine.toggle(); });
  m.addEventListener('click', () => openNP());
  let y = 0, anim = null;
  drag(m, { axis: 'y', onStart: () => { anim && anim.cancel(); }, onMove: (dx, dy) => { y = Math.min(0, dy); m.style.transform = `translateY(${y * 0.6}px)`; }, onEnd: (dx, dy, v) => { if (dy < -30 || v.y < -500) { m.style.transform = ''; openNP(v.y); } else anim = animateSpring(y * 0.6, 0, 'snappy', (p) => { m.style.transform = `translateY(${p}px)`; }, { onDone: () => { m.style.transform = ''; } }); } });
  const upd = async () => {
    const t = engine.current;
    m.classList.toggle('show', !!t);
    document.getElementById('app').style.setProperty('--mini-h', t ? '64px' : '0px');
    if (!t) return;
    $('#mini-t').textContent = t.title; $('#mini-a').textContent = t.artist;
    const c = $('#mini-cover'); c.className = 'cover ' + (t.hasArt ? '' : ''); c.removeAttribute('data-art'); c.classList.remove('seen', 'has'); c.style.backgroundImage = ''; c.style.cssText = S.placeholderStyle(t.album || t.title);
    const u = await S.artUrl(t.id); if (u) { c.style.backgroundImage = `url("${u}")`; c.classList.add('has'); }
  };
  const pp = () => { $('#mini-pp').innerHTML = engine.playing ? icons.pause : icons.play; };
  engine.addEventListener('track', upd); engine.addEventListener('state', pp); bus.addEventListener('art', upd);
  engine.addEventListener('time', () => { const d = engine.duration; $('.prog i', m).style.width = d ? (engine.time / d) * 100 + '%' : '0'; });
  pp(); upd();
}

function setupMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  const set = async () => {
    const t = engine.current; if (!t) return;
    const u = await S.artUrl(t.id);
    try { ms.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: t.album, artwork: u ? [{ src: u, sizes: '512x512' }] : [] }); } catch (_) {}
  };
  engine.addEventListener('track', set); bus.addEventListener('art', set);
  const h = (n, f) => { try { ms.setActionHandler(n, f); } catch (_) {} };
  h('play', () => engine.play()); h('pause', () => engine.pause());
  h('previoustrack', () => engine.prev()); h('nexttrack', () => engine.next());
  h('seekto', (d) => engine.seek(d.seekTime)); h('seekbackward', () => engine.seek(engine.time - 10)); h('seekforward', () => engine.seek(engine.time + 10));
  let lastPos = 0;
  engine.addEventListener('time', () => { const now = Date.now(); if (now - lastPos < 1000) return; lastPos = now; try { if (engine.duration) ms.setPositionState({ duration: engine.duration, position: Math.min(engine.time, engine.duration), playbackRate: engine.rate }); } catch (_) {} });
  engine.addEventListener('state', () => { ms.playbackState = engine.playing ? 'playing' : 'paused'; });
}

// ---------------- 启动 ----------------
bus.addEventListener('library', () => { for (const k in tabs) { if (k === activeTab || k === 'library') tabs[k].refresh(); } marks(); });
engine.addEventListener('sleep', () => {});

(async function boot() {
  await S.reload();
  buildTabs(); buildMini(); initNowPlaying(); setupMediaSession();
  await engine.restore();
  persist();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  window.__aria = { engine, S, db, startImport };
})();
