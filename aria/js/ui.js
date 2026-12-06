// 通用界面：图标、底部面板、提示、弹簧驱动的页面栈
import { animateSpring, drag } from './spring.js';

const P = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
const F = (d) => `<svg viewBox="0 0 24 24" fill="currentColor">${d}</svg>`;
export const icons = {
  play: F('<path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8A.8.8 0 0 0 8 5.2z"/>'),
  pause: F('<rect x="6" y="4.5" width="4.2" height="15" rx="1.2"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.2"/>'),
  forward: F('<path d="M3 6.3v11.4a.7.7 0 0 0 1.1.6l8.2-5.7a.7.7 0 0 0 0-1.2L4.1 5.7A.7.7 0 0 0 3 6.3z"/><path d="M12 6.3v11.4a.7.7 0 0 0 1.1.6l8.2-5.7a.7.7 0 0 0 0-1.2l-8.2-5.7a.7.7 0 0 0-1.1.6z"/>'),
  backward: F('<path d="M21 6.3v11.4a.7.7 0 0 1-1.1.6l-8.2-5.7a.7.7 0 0 1 0-1.2l8.2-5.7a.7.7 0 0 1 1.1.6z"/><path d="M12 6.3v11.4a.7.7 0 0 1-1.1.6l-8.2-5.7a.7.7 0 0 1 0-1.2l8.2-5.7a.7.7 0 0 1 1.1.6z"/>'),
  shuffle: P('<path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>'),
  repeat: P('<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>'),
  repeat1: P('<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/><path d="M11 10h1v4"/>'),
  list: P('<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>'),
  quote: P('<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8M8 13h5"/>'),
  plus: P('<path d="M12 5v14M5 12h14"/>', 'stroke-width="2.2"'),
  check: P('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 'stroke-width="2.4"'),
  ellipsis: F('<circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/>'),
  chevron: P('<path d="m9 5 7 7-7 7"/>', 'stroke-width="2.2"'),
  back: P('<path d="m15 5-7 7 7 7"/>', 'stroke-width="2.4"'),
  magnifier: P('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  gear: P('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  note: P('<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>'),
  sparkles: P('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 3v4M17 5h4M5 17v4M3 19h4"/>'),
  library: P('<path d="M4 4h4v16H4zM10 4h4v16h-4z"/><path d="m16.5 5 3.7 1-3.6 14-3.7-1z"/>'),
  heart: P('<path d="M12 21s-7.5-4.6-9.5-9.2C1.3 8.6 3.2 5 6.6 5c2 0 3.5 1.1 4.4 2.5h2C13.900 6.100 15.400 5 17.400 5c3.400 0 5.300 3.600 4.100 6.800C19.500 16.400 12 21 12 21z"/>'),
  heartFill: F('<path d="M12 21s-7.500-4.600-9.500-9.200C1.300 8.600 3.200 5 6.600 5c2 0 3.500 1.100 4.400 2.500h2C13.900 6.100 15.400 5 17.400 5c3.400 0 5.300 3.600 4.100 6.800C19.500 16.400 12 21 12 21z"/>'),
  trash: P('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v6M14 10v6"/>'),
  folder: P('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  retry: P('<path d="M3 12a9 9 0 1 0 3-6.700L3 8"/><path d="M3 3v5h5"/>'),
  airplay: P('<path d="M5 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-1"/><path d="m12 15 5 6H7z"/>'),
  moon: P('<path d="M21 12.800A9 9 0 1 1 11.200 3a7 7 0 0 0 9.800 9.800z"/>'),
  down: P('<path d="m6 9 6 6 6-6"/>', 'stroke-width="2.4"'),
  playlist: P('<path d="M3 6h12M3 12h12M3 18h7"/><path d="M19 8v9M16 18.500a2 2 0 1 0 4 0 2 2 0 0 0-4 0z"/>'),
  handle: P('<path d="M4 9h16M4 15h16"/>'),
  upload: P('<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 20h16"/>', 'stroke-width="2.2"'),
  arrowUp: P('<path d="M12 19V5M5 12l7-7 7 7"/>', 'stroke-width="2.4"'),
};

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---- 提示 ----
let toastTimer = null;
export function toast(msg, ms = 2600) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

// ---- 底部面板（可拖动关闭）----
let sheetSeq = 0;
export function sheet({ title, html, onMount, detent = 'auto', onClose, cls = '' }) {
  const layer = document.getElementById('sheet-layer');
  const id = ++sheetSeq;
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="backdrop"></div><div class="sheet ${cls}" role="dialog" aria-modal="true"><div class="grabber"></div>${title ? `<div class="sheet-title">${esc(title)}</div>` : ''}<div class="sheet-body">${html}</div></div>`;
  layer.appendChild(wrap);
  const el = wrap.querySelector('.sheet');
  const back = wrap.querySelector('.backdrop');
  const app = document.getElementById('app');
  let y = window.innerHeight, anim = null, closed = false;
  const H = () => el.offsetHeight;
  const apply = (v) => {
    y = v;
    el.style.transform = `translate3d(0,${v}px,0)`;
    const p = Math.max(0, Math.min(1, 1 - v / Math.max(H(), 1)));
    back.style.opacity = p;
    if (detent === 'large') { app.style.setProperty('--sheet-p', p); }
  };
  apply(H() || window.innerHeight);
  requestAnimationFrame(() => { anim = animateSpring(H(), 0, 'smooth', apply); });
  const close = () => {
    if (closed) return; closed = true;
    anim && anim.cancel();
    anim = animateSpring(y, H() + 20, 'smooth', apply, { onDone: () => { wrap.remove(); app.style.removeProperty('--sheet-p'); onClose && onClose(); } });
  };
  back.addEventListener('click', close);
  drag(el.querySelector('.grabber').parentElement, {
    axis: 'y',
    onStart: () => { anim && anim.cancel(); },
    onMove: (dx, dy) => { const body = el.querySelector('.sheet-body'); if (body.scrollTop > 0 && dy > 0) return; apply(Math.max(0, dy)); },
    onEnd: (dx, dy, v) => {
      if (dy > 110 || v.y > 800) close();
      else anim = animateSpring(y, 0, 'snappy', apply, { velocity: v.y });
    },
  });
  const api = { el: wrap, close, body: el.querySelector('.sheet-body'), id };
  onMount && onMount(api);
  return api;
}

export function actionSheet(title, items) {
  const html = `<div class="group">${items.map((it, i) => `<button class="row act ${it.danger ? 'danger' : ''}" data-i="${i}">${it.icon ? `<span class="ic">${icons[it.icon]}</span>` : ''}<span class="grow">${esc(it.label)}</span>${it.detail ? `<span class="detail">${esc(it.detail)}</span>` : ''}</button>`).join('')}</div><button class="row cancel" data-cancel>取消</button>`;
  const s = sheet({ title, html, cls: 'actions', onMount: (api) => {
    api.body.addEventListener('click', (e) => {
      if (e.target.closest('[data-cancel]')) return api.close();
      const b = e.target.closest('.act'); if (!b) return;
      api.close();
      const it = items[+b.dataset.i];
      setTimeout(() => it.run && it.run(), 120);
    });
  } });
  return s;
}

export function promptSheet({ title, fields, ok = '完成', onSubmit }) {
  const html = `<form class="form">${fields.map((f) => `<label class="field"><span>${esc(f.label)}</span><input name="${f.name}" value="${esc(f.value || '')}" placeholder="${esc(f.placeholder || '')}" ${f.type ? `type="${f.type}"` : ''} autocomplete="off"></label>`).join('')}<button class="primary" type="submit">${esc(ok)}</button></form>`;
  return sheet({ title, html, onMount: (api) => {
    const form = api.body.querySelector('form');
    setTimeout(() => form.querySelector('input').focus(), 350);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(form).entries());
      api.close(); onSubmit(data);
    });
  } });
}

// ---- 页面栈：push 以弹簧滑入，可从左缘拖动返回 ----
export class NavStack {
  constructor(host, root) {
    this.host = host; this.pages = [];
    this.push(root, false);
  }
  get top() { return this.pages[this.pages.length - 1]; }
  push(page, animate = true) {
    const el = document.createElement('section');
    el.className = 'page';
    el.innerHTML = `<header class="nav"><button class="nav-back" aria-label="返回">${icons.back}<span class="back-label"></span></button><div class="nav-title"></div><div class="nav-right"></div></header><div class="scroll"><h1 class="large"></h1><div class="content"></div></div>`;
    const prev = this.top;
    el.querySelector('.nav-title').textContent = page.title || '';
    el.querySelector('.large').textContent = page.large ?? page.title ?? '';
    if (!page.large && page.large !== undefined) el.querySelector('.large').remove();
    el.querySelector('.nav-back').style.visibility = prev ? '' : 'hidden';
    if (prev) el.querySelector('.back-label').textContent = prev.page.title || '返回';
    el.querySelector('.nav-back').addEventListener('click', () => this.pop());
    this.host.appendChild(el);
    const rec = { el, page };
    this.pages.push(rec);
    const scroll = el.querySelector('.scroll');
    const nav = el.querySelector('.nav');
    scroll.addEventListener('scroll', () => nav.classList.toggle('scrolled', scroll.scrollTop > 36), { passive: true });
    page.mount && page.mount(el.querySelector('.content'), rec);
    if (page.right) { el.querySelector('.nav-right').innerHTML = page.right; }
    if (prev && animate) this._transition(prev, rec, 'push');
    else if (prev) { prev.el.style.visibility = 'hidden'; }
    if (prev) this._edge(rec);
    return rec;
  }
  _transition(from, to, kind) {
    const W = this.host.offsetWidth;
    const fe = from.el, te = to.el;
    te.style.visibility = 'visible'; fe.style.visibility = 'visible';
    let a = null;
    const set = (p) => { // p: 0 = 新页在右侧, 1 = 新页到位
      te.style.transform = `translate3d(${(1 - p) * W}px,0,0)`;
      fe.style.transform = `translate3d(${-p * W * 0.3}px,0,0)`;
      te.style.setProperty('--shadow', Math.min(1, p * 1.5));
      fe.style.setProperty('--dim', p * 0.12);
    };
    if (kind === 'push') { set(0); a = animateSpring(0, 1, 'smooth', set, { onDone: () => { fe.style.visibility = 'hidden'; fe.style.transform = ''; te.style.transform = ''; } }); }
    return a;
  }
  _edge(rec) {
    const W = () => this.host.offsetWidth;
    const prev = () => this.pages[this.pages.length - 2];
    let p = 1, anim = null, startX = 0, active = false;
    const el = rec.el;
    const set = (v) => {
      p = v; const pr = prev(); if (!pr) return;
      el.style.transform = `translate3d(${v * W()}px,0,0)`;
      pr.el.style.transform = `translate3d(${-(1 - v) * W() * 0.3}px,0,0)`;
      el.style.setProperty('--shadow', 1 - v); pr.el.style.setProperty('--dim', (1 - v) * 0.12);
    };
    el.addEventListener('pointerdown', (e) => {
      if (e.clientX - this.host.getBoundingClientRect().left > 24 || this.top !== rec) return;
      active = true; startX = e.clientX;
    });
    drag(el, {
      axis: 'x',
      onStart: (e) => { if (!active) return; anim && anim.cancel(); const pr = prev(); if (pr) pr.el.style.visibility = 'visible'; },
      onMove: (dx) => { if (!active) return; set(Math.max(0, Math.min(1, dx / W()))); },
      onEnd: (dx, dy, v) => {
        if (!active) return; active = false;
        const done = v.x > 500 || dx > W() * 0.4;
        if (done) anim = animateSpring(p, 1, 'smooth', set, { velocity: v.x / W(), onDone: () => this._finishPop(rec) });
        else anim = animateSpring(p, 0, 'snappy', set, { velocity: v.x / W(), onDone: () => { const pr = prev(); if (pr) { pr.el.style.visibility = 'hidden'; pr.el.style.transform = ''; } el.style.transform = ''; } });
      },
    });
    // 注意：p 在“后退”语义下 0 = 到位，1 = 滑出
  }
  _finishPop(rec) {
    const i = this.pages.indexOf(rec);
    if (i < 0) return;
    this.pages.splice(i, 1);
    rec.el.remove();
    rec.page.unmount && rec.page.unmount();
    const t = this.top;
    if (t) { t.el.style.visibility = 'visible'; t.el.style.transform = ''; t.el.style.setProperty('--dim', 0); }
  }
  pop() {
    if (this.pages.length < 2) return;
    const rec = this.top, pr = this.pages[this.pages.length - 2];
    pr.el.style.visibility = 'visible';
    const W = this.host.offsetWidth;
    const set = (v) => {
      rec.el.style.transform = `translate3d(${v * W}px,0,0)`;
      pr.el.style.transform = `translate3d(${-(1 - v) * W * 0.3}px,0,0)`;
      rec.el.style.setProperty('--shadow', 1 - v); pr.el.style.setProperty('--dim', (1 - v) * 0.12);
    };
    animateSpring(0, 1, 'smooth', set, { onDone: () => this._finishPop(rec) });
  }
  popToRoot() { while (this.pages.length > 1) { const r = this.pages.pop(); r.el.remove(); r.page.unmount && r.page.unmount(); } const t = this.top; t.el.style.visibility = 'visible'; t.el.style.transform = ''; }
  refresh() { for (const r of this.pages) r.page.refresh && r.page.refresh(r.el.querySelector('.content'), r); }
}
