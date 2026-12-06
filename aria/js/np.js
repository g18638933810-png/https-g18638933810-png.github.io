// 正在播放：封面取色背景、歌词、队列、手势
import { engine } from './engine.js';
import { animateSpring, drag } from './spring.js';
import { icons, esc, toast } from './ui.js';
import * as S from './store.js';
import { fmt, bus } from './store.js';
import { parseLrc, currentLineIndex } from './lrc.js';
import { trackMenu, pickFile, sleepSheet } from './app.js';
import { enrichTrack } from './discover.js';

const $ = (s, r = document) => r.querySelector(s);
const np = () => document.getElementById('np');
let pane = 'main', isOpen = false, y = 0, anim = null, lyr = { lines: [], synced: false, id: null }, curLine = -2, userScrollUntil = 0, scrollAnim = null, raf = 0, dragging = false;
const iosLike = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function slider(el, { get, set, onStart, onEnd }) {
  const fill = $('.fill', el);
  let active = false;
  const frac = (e) => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  el.addEventListener('pointerdown', (e) => { active = true; el.setPointerCapture(e.pointerId); el.classList.add('drag'); onStart && onStart(); const f = frac(e); fill.style.width = f * 100 + '%'; set(f, true); e.stopPropagation(); });
  el.addEventListener('pointermove', (e) => { if (!active) return; const f = frac(e); fill.style.width = f * 100 + '%'; set(f, true); });
  const up = (e) => { if (!active) return; active = false; el.classList.remove('drag'); const f = frac(e); set(f, false); onEnd && onEnd(); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('touchmove', (e) => e.stopPropagation(), { passive: true });
  return { update() { if (!active) fill.style.width = get() * 100 + '%'; }, get active() { return active; } };
}

let seek, vol;
export function initNowPlaying() {
  const el = np();
  el.innerHTML = `
  <div class="bg"><i></i><i></i><i></i><i></i></div><div class="shade"></div>
  <div class="inner">
    <div class="grab" id="np-grab"></div>
    <div class="stage">
      <section class="pane on" data-pane="main">
        <div class="art-wrap"><div class="flip"><div class="cover art" id="np-art"></div></div></div>
        <div class="titles"><div class="tx"><div class="tt" id="np-t"></div><div class="ta" id="np-a"></div></div>
          <button class="roundbtn fav" id="np-fav" aria-label="收藏"></button><button class="roundbtn" id="np-more" aria-label="更多">${icons.ellipsis}</button></div>
      </section>
      <section class="pane" data-pane="lyrics">
        <div class="np-head"><div class="cover" id="nh-cover"></div><div class="tx"><div class="tt" id="nh-t"></div><div class="ta" id="nh-a"></div></div><button class="roundbtn" id="nh-more" aria-label="更多">${icons.ellipsis}</button></div>
        <div class="lyrics" id="np-lyrics"></div>
      </section>
      <section class="pane" data-pane="queue">
        <div class="np-head"><div class="cover" id="nq-cover"></div><div class="tx"><div class="tt" id="nq-t"></div><div class="ta" id="nq-a"></div></div></div>
        <div class="qmodes"><button id="q-shuf">${icons.shuffle}随机</button><button id="q-rep">${icons.repeat}<span>循环</span></button></div>
        <div class="qhead"><span>接下来播放</span><button id="q-clear">清空</button></div>
        <div class="qlist" id="np-queue"></div>
      </section>
    </div>
    <div class="transport">
      <div class="slider" id="np-seek"><div class="track"><div class="fill"></div></div></div>
      <div class="times"><span id="np-cur">0:00</span><span id="np-rem">-0:00</span></div>
      <div class="controls"><button id="np-prev" aria-label="上一首">${icons.backward}</button><button class="big" id="np-pp" aria-label="播放或暂停"></button><button id="np-next" aria-label="下一首">${icons.forward}</button></div>
      ${iosLike ? '' : `<div class="volume"><div class="slider" id="np-vol"><div class="track"><div class="fill" style="width:100%"></div></div></div></div>`}
      <div class="bottombar"><button data-p="lyrics" id="b-lyr">${icons.quote}<span>歌词</span></button><button id="b-air">${icons.airplay}<span>隔空播放</span></button><button id="b-sleep">${icons.moon}<span>定时</span></button><button data-p="queue" id="b-que">${icons.list}<span>队列</span></button></div>
    </div>
  </div>`;
  const inner = $('.inner', el);
  inner.style.color = '#fff';
  $('.transport', el).style.cssText = 'flex:none';
  // 面板切换
  el.addEventListener('click', (e) => {
    const b = e.target.closest('.bottombar [data-p]'); if (!b) return;
    setPane(pane === b.dataset.p ? 'main' : b.dataset.p);
  });
  $('#b-sleep').addEventListener('click', sleepSheet);
  const air = $('#b-air');
  if (!(engine.audio.webkitShowPlaybackTargetPicker)) air.style.display = 'none'; else air.addEventListener('click', () => engine.audio.webkitShowPlaybackTargetPicker());
  $('#np-pp').addEventListener('click', () => engine.toggle());
  $('#np-next').addEventListener('click', () => engine.next());
  $('#np-prev').addEventListener('click', () => engine.prev());
  $('#np-more').addEventListener('click', () => engine.current && trackMenu(engine.current));
  $('#nh-more').addEventListener('click', () => engine.current && trackMenu(engine.current));
  $('#np-fav').addEventListener('click', async () => { if (engine.current) { await S.toggleFav(engine.current.id); favState(); } });
  $('#q-shuf').addEventListener('click', () => engine.setShuffle(!engine.shuffle));
  $('#q-rep').addEventListener('click', () => engine.cycleRepeat());
  $('#q-clear').addEventListener('click', () => { engine.clearUpcoming(); toast('已清空队列'); });
  // 进度条
  let wasSeekingDisplay = null;
  seek = slider($('#np-seek'), { get: () => (engine.duration ? engine.time / engine.duration : 0), set: (f, live) => { const d = engine.duration; if (!d) return; wasSeekingDisplay = f * d; times(wasSeekingDisplay); if (!live) engine.seek(f * d); }, onEnd: () => { wasSeekingDisplay = null; } });
  engine.__seekDisplay = () => wasSeekingDisplay;
  if (!iosLike) vol = slider($('#np-vol'), { get: () => engine.audio.volume, set: (f) => { engine.audio.volume = f; } });
  // 下拉关闭 + 封面左右轻扫切歌
  const pull = { axis: 'y', onStart: () => { anim && anim.cancel(); dragging = true; }, onMove: (dx, dy) => setY(Math.max(0, dy)), onEnd: (dx, dy, v) => { dragging = false; if (dy > 120 || v.y > 800) closeNP(v.y); else anim = animateSpring(y, 0, 'snappy', setY, { velocity: v.y }); } };
  drag($('#np-grab'), pull);
  drag($('.pane[data-pane=main]', el), pull);
  drag($('.np-head', $('[data-pane=lyrics]', el)), pull);
  drag($('.np-head', $('[data-pane=queue]', el)), pull);
  let ax = 0, aanim = null;
  const art = $('.flip', el);
  const setAx = (v) => { ax = v; art.style.transform = `translate3d(${v}px,0,0) rotate(${v / 40}deg)`; art.style.opacity = 1 - Math.min(1, Math.abs(v) / 400) * 0.6; };
  drag(art, { axis: 'x', onStart: () => aanim && aanim.cancel(), onMove: (dx) => setAx(dx), onEnd: (dx, dy, v) => {
    const go = Math.abs(dx) > 90 || Math.abs(v.x) > 600;
    if (!go) { aanim = animateSpring(ax, 0, 'bouncy', setAx, { velocity: v.x }); return; }
    const dir = dx < 0 ? 1 : -1;
    aanim = animateSpring(ax, dx < 0 ? -window.innerWidth : window.innerWidth, 'smooth', setAx, { velocity: v.x, onDone: () => { dir > 0 ? engine.next() : engine.prev(); setAx(dx < 0 ? window.innerWidth * 0.5 : -window.innerWidth * 0.5); aanim = animateSpring(ax, 0, 'smooth', setAx); } });
  } });
  // 歌词交互
  const L = $('#np-lyrics');
  const touch = () => { userScrollUntil = Date.now() + 3000; scrollAnim && scrollAnim.cancel(); };
  L.addEventListener('pointerdown', touch); L.addEventListener('wheel', touch, { passive: true }); L.addEventListener('touchmove', touch, { passive: true });
  L.addEventListener('click', (e) => { const ln = e.target.closest('.ln'); if (ln && lyr.synced) { engine.seek(lyr.lines[+ln.dataset.i].time); userScrollUntil = 0; } });
  engine.addEventListener('track', onTrack); engine.addEventListener('state', onState); engine.addEventListener('queue', renderQueue);
  engine.addEventListener('mode', modeState); engine.addEventListener('seek', () => { curLine = -2; });
  bus.addEventListener('lyrics', () => loadLyrics()); bus.addEventListener('art', onTrack); bus.addEventListener('library', () => { favState(); });
  onState(); modeState(); renderQueue();
  if (engine.current) onTrack();
}

const setY = (v) => { y = v; const el = np(); el.style.transform = `translate3d(0,${v}px,0)`; const p = Math.max(0, 1 - v / window.innerHeight); document.getElementById('app').style.setProperty('--np-p', p); document.getElementById('views').style.transform = `scale(${1 - 0.06 * p})`; document.getElementById('views').style.borderRadius = 12 * p + 'px'; document.getElementById('views').style.opacity = 1 - 0.3 * p; };

export function openNP(velocity = 0) {
  if (!engine.current) return;
  const el = np();
  el.classList.add('open'); isOpen = true;
  if (y === 0 || !el.style.transform) setY(window.innerHeight);
  anim && anim.cancel();
  // 共享元素：迷你条封面飞入大封面
  const mini = document.getElementById('mini-cover').getBoundingClientRect();
  const flip = $('.flip', el);
  anim = animateSpring(y, 0, 'smooth', setY, { velocity, onDone: () => { loop(); } });
  requestAnimationFrame(() => {
    const big = flip.getBoundingClientRect();
    const final = { x: big.left, y: big.top, w: big.width };
    // 初始：封面位于迷你封面位置，随面板上移同步缩放回原位
    const fromS = mini.width / final.w;
    const dx0 = mini.left + mini.width / 2 - (final.x + final.w / 2), dy0 = mini.top + mini.height / 2 - (final.y + final.w / 2) - window.innerHeight + 0;
    animateSpring(0, 1, 'smooth', (p) => {
      const s = fromS + (1 - fromS) * p;
      flip.style.transform = `translate3d(${dx0 * (1 - p)}px,${(mini.top + mini.height / 2 - (final.y + final.w / 2) - y) * (1 - p) + 0}px,0) scale(${s})`;
      if (p === 1) flip.style.transform = '';
    });
  });
  loop();
}
export function closeNP(velocity = 0) {
  anim && anim.cancel();
  anim = animateSpring(y, window.innerHeight, 'smooth', setY, { velocity, onDone: () => { np().classList.remove('open'); isOpen = false; cancelAnimationFrame(raf); document.getElementById('views').style.transform = ''; document.getElementById('views').style.opacity = ''; document.getElementById('views').style.borderRadius = ''; } });
}

function setPane(p) {
  pane = p;
  document.querySelectorAll('#np .pane').forEach((x) => x.classList.toggle('on', x.dataset.pane === p));
  $('#b-lyr').classList.toggle('on', p === 'lyrics'); $('#b-que').classList.toggle('on', p === 'queue');
  if (p === 'lyrics') { curLine = -2; setTimeout(() => centerLine(true), 50); }
  if (p === 'queue') renderQueue();
}

function times(t) { const d = engine.duration; $('#np-cur').textContent = fmt(t); $('#np-rem').textContent = '-' + fmt(Math.max(0, d - t)); }
function loop() {
  cancelAnimationFrame(raf);
  const f = () => {
    if (!isOpen) return;
    const t = engine.time;
    if (!seek.active) { seek.update(); times(t); }
    updateLyrics(t);
    raf = requestAnimationFrame(f);
  };
  raf = requestAnimationFrame(f);
}

function favState() { const t = engine.current; const b = $('#np-fav'); if (!b) return; const on = t && t.favorite; b.innerHTML = on ? icons.heartFill : icons.heart; b.classList.toggle('on', !!on); }
function onState() {
  $('#np-pp').innerHTML = engine.playing ? icons.pause : icons.play;
  np().classList.toggle('is-playing', engine.playing);
}
function modeState() {
  $('#q-shuf').classList.toggle('on', engine.shuffle);
  const r = $('#q-rep'); r.classList.toggle('on', engine.repeat !== 'off');
  r.innerHTML = (engine.repeat === 'one' ? icons.repeat1 : icons.repeat) + '<span>' + (engine.repeat === 'one' ? '单曲' : '循环') + '</span>';
}
function setCover(el, t, u) { el.style.cssText = S.placeholderStyle(t.album || t.title); el.classList.toggle('has', !!u); el.style.backgroundImage = u ? `url("${u}")` : ''; }

async function onTrack() {
  const t = engine.current;
  if (!t) { closeNP(); return; }
  $('#np-t').textContent = t.title; $('#np-a').textContent = t.artist;
  $('#nh-t').textContent = $('#nq-t').textContent = t.title; $('#nh-a').textContent = $('#nq-a').textContent = t.artist;
  favState();
  const u = await S.artUrl(t.id);
  for (const id of ['np-art', 'nh-cover', 'nq-cover']) { const e = document.getElementById(id); const keep = e.className; setCover(e, t, u); }
  const pal = u ? await S.palette(u) : null;
  const h = parseInt((S.placeholderStyle(t.album || t.title).match(/\d+/) || [200])[0], 10);
  const cols = pal || [`hsl(${h},55%,45%)`, `hsl(${h + 40},60%,38%)`, `hsl(${h - 30},50%,30%)`, `hsl(${h + 80},45%,25%)`];
  cols.forEach((c, i) => np().style.setProperty('--c' + (i + 1), c));
  renderQueue(); curLine = -2; await loadLyrics();
  if (isOpen) seek.update();
}

async function loadLyrics() {
  const t = engine.current; const L = $('#np-lyrics'); if (!t) return;
  lyr.id = t.id;
  const raw = t.hasLyrics ? await S.getLyrics(t.id) : '';
  if (engine.current && engine.current.id !== lyr.id) return;
  const p = parseLrc(raw);
  lyr.lines = p.lines; lyr.synced = p.synced; curLine = -2;
  if (!p.lines.length) {
    L.innerHTML = `<div class="none">暂无歌词<br><button id="ly-bind">导入歌词文件</button> <button id="ly-net">联网补全</button></div>`;
    $('#ly-bind').addEventListener('click', async () => { const f = await pickFile('.lrc,.txt'); if (f) { await S.setLyrics(t.id, await f.text()); S.invalidateLyricIndex(); } });
    $('#ly-net').addEventListener('click', () => enrichTrack(t, true));
    return;
  }
  L.innerHTML = p.lines.map((l, i) => {
    const body = l.words ? l.words.map((w, j) => `<span class="w" data-j="${j}">${esc(w.text)}</span>`).join('') : esc(l.text || '·');
    return `<div class="ln ${p.synced ? '' : 'plain'}" data-i="${i}">${body}</div>`;
  }).join('');
  L.scrollTop = 0;
}

function centerLine(instant) {
  const L = $('#np-lyrics'); const ln = L.querySelector('.ln.cur'); if (!ln) return;
  const target = ln.offsetTop + ln.offsetHeight / 2 - L.clientHeight * 0.38;
  scrollAnim && scrollAnim.cancel();
  if (instant) { L.scrollTop = target; return; }
  scrollAnim = animateSpring(L.scrollTop, target, 'lyric', (v) => { L.scrollTop = v; });
}
function updateLyrics(t) {
  if (pane !== 'lyrics' || !lyr.synced || !lyr.lines.length) return;
  const i = currentLineIndex(lyr.lines, t + 0.12);
  const L = $('#np-lyrics');
  if (i !== curLine) {
    curLine = i;
    const nodes = L.children;
    for (let k = 0; k < nodes.length; k++) {
      const n = nodes[k]; if (!n.classList.contains('ln')) continue;
      const d = Math.abs(k - i);
      n.classList.toggle('cur', k === i);
      n.style.setProperty('--bl', k === i ? '0px' : Math.min(3, d * 0.6) + 'px');
      n.style.setProperty('--dl', k > i ? Math.min(8, k - i) : 0);
    }
    if (Date.now() > userScrollUntil) centerLine(false);
  }
  const cur = lyr.lines[i];
  if (cur && cur.words) { const spans = L.children[i].querySelectorAll('.w'); cur.words.forEach((w, j) => spans[j] && spans[j].classList.toggle('on', t >= w.time)); }
}

function renderQueue() {
  const host = $('#np-queue'); if (!host) return;
  const cur = engine.index;
  const rows = engine.queue.map((id, i) => ({ id, i, t: engine.tracks.get(id) })).filter((r) => r.t);
  host.innerHTML = rows.map((r) => `<div class="qrow ${r.i === cur ? 'cur' : ''}" data-i="${r.i}">${S.coverHtml(r.t)}<div class="tx"><div class="tt">${esc(r.t.title)}</div><div class="ta">${esc(r.t.artist)}</div></div><span class="grip" data-grip>${icons.handle}</span></div>`).join('');
  S.lazyArt(host);
  const H = 56;
  host.querySelectorAll('.qrow').forEach((row) => {
    const i = +row.dataset.i;
    row.addEventListener('click', (e) => { if (e.target.closest('[data-grip]')) return; engine.jump(i); });
    // 左滑移除
    let x = 0;
    if (i !== cur) drag(row, { axis: 'x', onMove: (dx) => { x = Math.min(0, dx); row.style.transform = `translateX(${x}px)`; row.style.opacity = 1 + x / 300; }, onEnd: (dx, dy, v) => { if (x < -100 || v.x < -600) { animateSpring(x, -400, 'smooth', (p) => { row.style.transform = `translateX(${p}px)`; }, { onDone: () => engine.removeAt(i) }); } else animateSpring(x, 0, 'snappy', (p) => { row.style.transform = `translateX(${p}px)`; row.style.opacity = 1; }); } });
    // 拖动排序
    const grip = row.querySelector('[data-grip]');
    drag(grip, { axis: 'y', threshold: 2, onStart: () => { row.classList.add('dragging'); host.style.overflow = 'hidden'; }, onMove: (dx, dy) => {
      row.style.transform = `translateY(${dy}px)`;
      const to = Math.max(0, Math.min(rows.length - 1, i + Math.round(dy / H)));
      host.querySelectorAll('.qrow').forEach((o) => { const j = +o.dataset.i; if (o === row) return; let s = 0; if (i < to && j > i && j <= to) s = -H; if (i > to && j < i && j >= to) s = H; o.style.transition = 'transform .25s cubic-bezier(.2,1,.3,1)'; o.style.transform = `translateY(${s}px)`; });
      row.dataset.to = to;
    }, onEnd: () => { host.style.overflow = ''; const to = +(row.dataset.to ?? i); if (to !== i) engine.move(i, to); else renderQueue(); } });
  });
}
