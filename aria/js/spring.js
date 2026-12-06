// 弹簧动画引擎：参数沿用 SwiftUI 的 response / dampingFraction 表示法
export const SPRINGS = {
  smooth: { response: 0.5, damping: 1.0 },
  snappy: { response: 0.35, damping: 0.85 },
  bouncy: { response: 0.5, damping: 0.7 },
  interactive: { response: 0.15, damping: 0.86 },
  lyric: { response: 0.6, damping: 0.9 },
};

const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// 返回句柄 { cancel(), velocity() }；中途可用最新速度接力
export function animateSpring(from, to, preset, onFrame, opts = {}) {
  const p = typeof preset === 'string' ? SPRINGS[preset] : preset;
  let x = from;
  let v = opts.velocity || 0;
  let done = false;
  let raf = 0;
  if (reduce()) {
    onFrame(to);
    opts.onDone && opts.onDone();
    return { cancel() {}, velocity: () => 0 };
  }
  const k = Math.pow((2 * Math.PI) / p.response, 2);
  const c = (4 * Math.PI * p.damping) / p.response;
  let last = performance.now();
  const step = (now) => {
    if (done) return;
    let dt = Math.min((now - last) / 1000, 1 / 20);
    last = now;
    const n = 4;
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const a = -k * (x - to) - c * v;
      v += a * h;
      x += v * h;
    }
    const scale = Math.max(Math.abs(to - from), 1);
    if (Math.abs(x - to) < 0.001 * scale && Math.abs(v) < 0.01 * scale) {
      x = to;
      done = true;
      onFrame(to);
      opts.onDone && opts.onDone();
      return;
    }
    onFrame(x);
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return {
    cancel() { done = true; cancelAnimationFrame(raf); },
    velocity: () => v,
    value: () => x,
  };
}

// 手势：拖动、速度估计（最近 100ms）
export function trackVelocity() {
  const pts = [];
  return {
    push(x, y) {
      const t = performance.now();
      pts.push({ x, y, t });
      while (pts.length > 2 && t - pts[0].t > 100) pts.shift();
    },
    get() {
      if (pts.length < 2) return { x: 0, y: 0 };
      const a = pts[0], b = pts[pts.length - 1];
      const dt = Math.max((b.t - a.t) / 1000, 0.001);
      return { x: (b.x - a.x) / dt, y: (b.y - a.y) / dt };
    },
  };
}

export function drag(el, { onStart, onMove, onEnd, axis = 'both', threshold = 6 }) {
  let sx = 0, sy = 0, active = false, started = false, id = null, vt = null;
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    sx = e.clientX; sy = e.clientY; active = true; started = false; id = e.pointerId; vt = trackVelocity();
    vt.push(sx, sy);
  });
  el.addEventListener('pointermove', (e) => {
    if (!active || e.pointerId !== id) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    vt.push(e.clientX, e.clientY);
    if (!started) {
      const ax = Math.abs(dx), ay = Math.abs(dy);
      if (Math.max(ax, ay) < threshold) return;
      if (axis === 'y' && ay < ax) { active = false; return; }
      if (axis === 'x' && ax < ay) { active = false; return; }
      started = true;
      try { el.setPointerCapture(id); } catch (_) {}
      onStart && onStart(e);
    }
    onMove && onMove(dx, dy, e);
  });
  const end = (e) => {
    if (!active || e.pointerId !== id) return;
    active = false;
    if (started) onEnd && onEnd(e.clientX - sx, e.clientY - sy, vt.get(), e);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

export function longPress(el, cb, ms = 350) {
  let t = null, sx = 0, sy = 0, fired = false;
  el.addEventListener('pointerdown', (e) => {
    sx = e.clientX; sy = e.clientY; fired = false;
    t = setTimeout(() => { fired = true; cb(e); }, ms);
  });
  const cancel = () => clearTimeout(t);
  el.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - sx, e.clientY - sy) > 8) cancel(); });
  el.addEventListener('pointerup', cancel);
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('click', (e) => { if (fired) { e.stopPropagation(); e.preventDefault(); fired = false; } }, true);
}
