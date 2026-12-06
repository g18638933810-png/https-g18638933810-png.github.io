// 发现页：AI 搜索免费正版歌源，试听、导入；以及歌词与封面补全
import { db } from './db.js';
import { engine } from './engine.js';
import { animateSpring } from './spring.js';
import { icons, esc, toast } from './ui.js';
import * as S from './store.js';
import { fmt, state } from './store.js';
import { startImport, goTab } from './app.js';

const $ = (s, r = document) => r.querySelector(s);
let baseCache = (window.ARIA_CONFIG && window.ARIA_CONFIG.proxyBase) || '';
export const proxyBase = () => baseCache;
export async function loadBase() {
  baseCache = (await db.setting('proxyBase', (window.ARIA_CONFIG && window.ARIA_CONFIG.proxyBase) || '')) || '';
  return baseCache;
}
loadBase();

const EXAMPLES = ['专注工作的钢琴曲', '跑步用的电子乐', '公有领域爵士老录音', '雨天 Lo-fi'];
const preview = { audio: new Audio(), id: null };
preview.audio.addEventListener('ended', () => { preview.id = null; document.querySelectorAll('.cand .pv').forEach((b) => { b.innerHTML = icons.play; }); });

async function* sse(res) {
  const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      let ev = 'message', data = '';
      for (const ln of block.split('\n')) { if (ln.startsWith('event:')) ev = ln.slice(6).trim(); else if (ln.startsWith('data:')) data += ln.slice(5).trim(); }
      if (data) { try { yield { ...JSON.parse(data), type: ev }; } catch (_) {} }
    }
  }
}

const inLibrary = (c) => state.tracks.some((t) => t.provenance && t.provenance.source === c.source && t.provenance.sourceId === c.sourceId);

function candHtml(c) {
  const have = inLibrary(c);
  const act = !c.downloadable ? `<a class="link" href="${esc(c.pageUrl)}" target="_blank" rel="noopener" style="color:var(--accent)">查看来源</a>`
    : have ? `<button class="add done" aria-label="已在资料库中">${icons.check}</button>`
    : `<button class="add" aria-label="导入">${icons.plus}<svg class="ring" viewBox="0 0 34 34" style="display:none"><circle class="bg" cx="17" cy="17" r="15"/><circle class="fg" cx="17" cy="17" r="15" stroke-dasharray="94.2" stroke-dashoffset="94.2"/></svg></button>`;
  return `<div class="cand ${c.downloadable ? '' : 'off'}" data-id="${esc(c.id)}">
    <div class="cover ${c.artworkUrl ? 'has' : ''}" style="--h:${(c.title.length * 37) % 360};${c.artworkUrl ? `background-image:url('${esc(c.artworkUrl)}')` : ''}"></div>
    <div><div class="t">${esc(c.title)}</div><div class="a">${esc(c.artist)}${c.duration ? ' · ' + fmt(c.duration) : ''}</div></div>
    <div class="acts">${c.previewUrl ? `<button class="pv" aria-label="试听">${icons.play}</button>` : ''}${act}</div>
    <div class="tags"><span class="lic">${esc(c.licenseName)}</span><span>${esc(c.source === 'jamendo' ? 'Jamendo' : c.source === 'archive' ? 'Internet Archive' : '直链')}</span>${have ? '<span>已在资料库中</span>' : ''}</div>
    ${c.reason ? `<div class="why">${esc(c.reason)}</div>` : ''}
    ${c.source === 'direct' ? `<label class="why"><input type="checkbox" class="rights"> 我有权下载并使用此文件</label>` : ''}
  </div>`;
}

export async function downloadCandidate(c, onProgress, signal) {
  const base = await loadBase();
  const u = new URL(base + '/v1/discover/download');
  u.searchParams.set('source', c.source);
  if (c.source === 'direct') u.searchParams.set('url', c.sourceId); else u.searchParams.set('id', c.sourceId);
  const res = await fetch(u, { signal, headers: c.source === 'direct' ? { 'X-User-Rights-Confirmed': '1' } : {} });
  if (!res.ok) { const e = new Error('http ' + res.status); e.status = res.status; throw e; }
  const total = parseInt(res.headers.get('Content-Length') || '0', 10);
  const reader = res.body.getReader(); const chunks = []; let loaded = 0;
  for (;;) { const { value, done } = await reader.read(); if (done) break; chunks.push(value); loaded += value.length; onProgress && onProgress(loaded, total); }
  const ext = c.format || 'mp3';
  const mime = { mp3: 'audio/mpeg', flac: 'audio/flac', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4' }[ext] || 'audio/mpeg';
  const safe = `${c.artist} - ${c.title}`.replace(/[\\/:*?"<>|]/g, ' ').slice(0, 120);
  return new File(chunks, `${safe}.${ext}`, { type: mime });
}

function fly(fromEl) {
  const r = fromEl.getBoundingClientRect(); const tab = document.querySelector('#tabbar [data-tab=library]'); const tr = tab.getBoundingClientRect();
  const f = document.createElement('div'); f.className = 'fly cover has'; f.style.cssText = fromEl.style.cssText; f.style.left = r.left + 'px'; f.style.top = r.top + 'px';
  document.body.appendChild(f);
  const sx = r.left, sy = r.top, ex = tr.left + tr.width / 2 - 22, ey = tr.top + 4;
  animateSpring(0, 1, 'smooth', (p) => { f.style.left = sx + (ex - sx) * p + 'px'; });
  animateSpring(0, 1, 'smooth', (p) => { const arc = Math.sin(Math.min(1, Math.max(0, p)) * Math.PI) * -70; f.style.top = sy + (ey - sy) * p + arc + 'px'; f.style.transform = `scale(${1 - 0.55 * p})`; f.style.opacity = 1 - Math.max(0, p - 0.8) * 5; }, { onDone: () => { f.remove(); tab.classList.add('pop'); setTimeout(() => tab.classList.remove('pop'), 220); } });
}

export function discoverPage() {
  let ctrl = null;
  const render = async (el) => {
    const enabled = await db.setting('aiEnabled', false);
    const base = await loadBase();
    if (!enabled) {
      el.innerHTML = `<div class="consent"><h3>AI 歌源</h3><p>用一句话描述想听的音乐，AI 会在 Jamendo 与 Internet Archive 等免费正版来源中搜索，并标明每首歌的许可证。</p><p>发送到服务的只有你输入的描述，以及补全歌词与封面时的歌名、艺人和时长。不会上传音频文件或你的资料库清单。</p><button class="primary" id="ai-on">启用</button></div>`;
      $('#ai-on', el).addEventListener('click', async () => { await db.setSetting('aiEnabled', true); render(el); });
      return;
    }
    if (!base) { el.innerHTML = `<div class="empty"><b>未配置 AI 服务</b>到“设置”中填写代理地址。其余功能不受影响。</div>`; return; }
    const hist = (await db.all('discoverHistory')).sort((a, b) => b.createdAt - a.createdAt).slice(0, 6);
    el.innerHTML = `<div class="discover-input"><textarea rows="2" placeholder="描述你想找的音乐，或粘贴音频直链" id="dq"></textarea><button id="dgo" disabled aria-label="搜索">${icons.arrowUp}</button></div>
      <div id="dstatus" class="status-line" style="display:none"><span></span></div><div id="dres"></div>
      <div id="dhint">${hist.length ? `<div class="section-head" style="font-size:17px">最近搜索</div><div class="chips">${hist.map((h) => `<button class="chip">${esc(h.query)}</button>`).join('')}</div>` : ''}<div class="section-head" style="font-size:17px">试试看</div><div class="chips">${EXAMPLES.map((x) => `<button class="chip">${esc(x)}</button>`).join('')}</div></div>`;
    const q = $('#dq', el), go = $('#dgo', el);
    q.addEventListener('input', () => { go.disabled = !q.value.trim(); });
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); run(el); } });
    go.addEventListener('click', () => run(el));
    el.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => { q.value = c.textContent; go.disabled = false; run(el); }));
  };

  async function run(el) {
    const q = $('#dq', el).value.trim(); if (!q) return;
    const base = await loadBase();
    ctrl && ctrl.abort(); ctrl = new AbortController();
    $('#dhint', el).style.display = 'none';
    const res = $('#dres', el), st = $('#dstatus', el);
    res.innerHTML = ''; st.style.display = ''; $('span', st).textContent = '正在理解你的描述…';
    const cands = [];
    let count = 0, last = 0;
    const err = (m, retry) => { st.style.display = 'none'; res.innerHTML = `<div class="empty"><b>${esc(m)}</b>${retry ? '<button class="primary small" id="dretry">重试</button>' : ''}</div>`; if (retry) $('#dretry', el).addEventListener('click', () => run(el)); };
    try {
      if (/^https?:\/\/\S+$/i.test(q)) {
        st.style.display = 'none';
        const name = decodeURIComponent(q.split('?')[0].split('/').pop() || 'audio');
        const ext = (name.split('.').pop() || 'mp3').toLowerCase();
        const c = { id: 'direct:' + q, source: 'direct', sourceId: q, title: name.replace(/\.[^.]+$/, ''), artist: '直链', format: ['mp3', 'flac', 'ogg', 'wav', 'm4a'].includes(ext) ? ext : 'mp3', licenseName: '用户确认', licenseUrl: q, attribution: q, pageUrl: q, downloadable: true, reason: '来自你粘贴的链接，下载前请确认你有权使用' };
        cands.push(c); res.innerHTML = candHtml(c); bindCards(el, cands); return;
      }
      const r = await fetch(base + '/v1/discover/search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: q, locale: 'zh-CN', limit: 12 }), signal: ctrl.signal });
      if (r.status === 429) return err('请求过于频繁，请稍后再试', false);
      if (!r.ok) return err('无法连接 AI 服务', true);
      await db.put('discoverHistory', { id: 'h' + Date.now(), query: q, createdAt: Date.now(), candidateCount: 0, importedCount: 0 });
      let summary = '', notFound = [];
      for await (const ev of sse(r)) {
        if (ev.type === 'status') $('span', st).textContent = ev.message;
        else if (ev.type === 'candidate') {
          const c = ev.candidate; cands.push(c); count++;
          const delay = Math.max(0, last + 60 - Date.now()); last = Date.now() + delay;
          setTimeout(() => { res.insertAdjacentHTML('beforeend', candHtml(c)); bindCards(el, cands); }, delay);
        } else if (ev.type === 'done') { summary = ev.summary || ''; notFound = ev.notFound || []; }
        else if (ev.type === 'error') return err(ev.message || '搜索失败', true);
      }
      setTimeout(() => {
        st.style.display = 'none';
        const ok = cands.filter((c) => c.downloadable).length;
        if (!cands.length) res.innerHTML = `<div class="empty"><b>${esc(summary || '没有找到合适的曲目')}</b>在免费正版来源中未找到。可购买后从“文件”导入。</div>`;
        else res.insertAdjacentHTML('afterbegin', `<div class="status-line" style="height:auto;margin-bottom:10px"><span style="animation:none;background:none;color:var(--secondary-label)">${esc(summary || `找到 ${cands.length} 首，其中 ${ok} 首可免费下载`)}</span> ${ok > 1 ? '<button class="chip" id="dall" style="margin-left:8px;color:var(--accent)">全部导入</button>' : ''}</div>`);
        if (notFound.length) res.insertAdjacentHTML('beforeend', `<div class="group-foot" style="margin-top:8px">未找到：${esc(notFound.join('、'))}</div>`);
        const all = $('#dall', el); if (all) all.addEventListener('click', () => importAll(el, cands));
      }, count * 60 + 80);
    } catch (e) { if (e.name !== 'AbortError') err('无法连接 AI 服务', true); }
  }

  function bindCards(el, cands) {
    el.querySelectorAll('.cand:not(.bound)').forEach((card) => {
      card.classList.add('bound');
      const c = cands.find((x) => x.id === card.dataset.id);
      const pv = $('.pv', card); const add = $('.add', card);
      if (pv) pv.addEventListener('click', () => {
        if (preview.id === c.id) { preview.audio.pause(); preview.id = null; pv.innerHTML = icons.play; return; }
        engine.pause(); document.querySelectorAll('.cand .pv').forEach((b) => { b.innerHTML = icons.play; });
        preview.audio.src = c.previewUrl; preview.audio.play().catch(() => toast('无法试听')); preview.id = c.id; pv.innerHTML = icons.pause;
      });
      if (add && !add.classList.contains('done')) add.addEventListener('click', () => importOne(card, c));
    });
  }
  async function importOne(card, c, silent) {
    const add = $('.add', card); if (add.dataset.busy) return;
    if (c.source === 'direct' && !$('.rights', card).checked) { toast('请先确认你有权下载此文件'); return; }
    add.dataset.busy = '1';
    const ring = $('.ring', add), fg = $('.fg', add); ring.style.display = ''; add.querySelector('svg:not(.ring)').style.opacity = 0.0;
    try {
      const file = await downloadCandidate(c, (l, t) => { fg.style.strokeDashoffset = 94.2 * (1 - (t ? l / t : 0.5)); });
      const prov = { source: c.source, sourceId: c.sourceId, pageUrl: c.pageUrl, licenseName: c.licenseName, licenseUrl: c.licenseUrl, attribution: c.attribution, importedAt: Date.now() };
      const res = await startImport([file], { provenance: prov });
      ring.style.display = 'none'; add.classList.add('done'); add.innerHTML = icons.check; delete add.dataset.busy;
      // 标题与艺人以来源信息为准
      const t = res && res.imported[0];
      if (t) { if (!t.title || /^未知/.test(t.artist)) { t.title = c.title; t.artist = c.artist; } if (c.album && t.album === '未知专辑') t.album = c.album; await db.put('tracks', t); await S.reload(); }
      fly($('.cover', card));
    } catch (e) {
      delete add.dataset.busy; ring.style.display = 'none'; add.querySelector('svg:not(.ring)').style.opacity = 1;
      add.innerHTML = icons.retry; card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
      toast(e.status === 403 ? '该曲目不允许下载' : e.status === 415 ? '不是音频文件' : e.status === 413 ? '文件超过 200MB' : '下载失败，点击重试');
      add.addEventListener('click', () => { importOne(card, c); }, { once: true });
    }
  }
  async function importAll(el, cands) {
    const cards = [...el.querySelectorAll('.cand')].filter((cd) => { const c = cands.find((x) => x.id === cd.dataset.id); return c && c.downloadable && !$('.add.done', cd) && $('.add', cd); });
    let idx = 0;
    const worker = async () => { while (idx < cards.length) { const cd = cards[idx++]; await importOne(cd, cands.find((x) => x.id === cd.dataset.id)); } };
    await Promise.all([worker(), worker()]);
  }

  return { title: '发现', mount: render, refresh: render };
}

// ---- 补全歌词与封面 ----
export async function enrichTrack(t, manual, opts = {}) {
  const base = await loadBase();
  if (!base) { if (manual) toast('未配置 AI 服务，请在设置中填写代理地址'); return; }
  if (!manual && !(await db.setting('aiEnabled', false))) return;
  if (!manual && t.enrichedAt && Date.now() - t.enrichedAt < 7 * 86400000) return;
  const autoL = opts.autoL ?? true, autoA = opts.autoA ?? true;
  let gotL = false, gotA = false;
  const qs = new URLSearchParams({ track: t.title, artist: t.artist, album: t.album === '未知专辑' ? '' : t.album, duration: String(Math.round(t.duration || 0)) });
  try {
    if (!t.hasLyrics && (manual || autoL)) {
      const r = await fetch(`${base}/v1/lyrics?${qs}`);
      if (r.ok) { const j = await r.json(); const txt = j.synced || j.plain; if (txt) { await S.setLyrics(t.id, txt); S.invalidateLyricIndex(); gotL = true; } }
    }
    if (!t.hasArt && (manual || autoA)) {
      const r = await fetch(`${base}/v1/artwork?${new URLSearchParams({ title: t.title, artist: t.artist, album: t.album === '未知专辑' ? '' : t.album })}`);
      if (r.ok) { await S.setArt(t.id, await r.blob()); gotA = true; }
    }
    t.enrichedAt = Date.now(); await db.put('tracks', t);
    if (manual) toast(gotL || gotA ? `已补全${gotL ? '歌词' : ''}${gotL && gotA ? '与' : ''}${gotA ? '封面' : ''}` : '没有找到可补全的内容');
  } catch (_) { if (manual) toast('无法连接 AI 服务'); }
}
