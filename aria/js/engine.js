// 音频引擎与播放队列。主信号走 HTMLAudioElement（保证锁屏后台播放），均衡器为可选的 Web Audio 链。
import { db } from './db.js';

export const EQ_FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_PRESETS = {
  关闭: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  流行: [-1, 2, 4, 5, 3, 0, -1, -1, 2, 3],
  摇滚: [5, 4, 2, -1, -2, 1, 3, 4, 5, 5],
  人声: [-3, -2, -1, 2, 5, 5, 4, 2, 0, -1],
  低音增强: [7, 6, 4, 2, 0, 0, 0, 0, 0, 0],
  古典: [4, 3, 2, 1, 0, 0, -1, -2, 3, 4],
};

const shuffleArr = (a) => { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };

class Engine extends EventTarget {
  constructor() {
    super();
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.setAttribute('playsinline', '');
    this.tracks = new Map();   // id -> track
    this.queue = [];           // 当前播放顺序（id 列表）
    this.original = [];        // 原顺序，关闭随机时恢复
    this.index = -1;
    this.repeat = 'off';       // off | all | one
    this.shuffle = false;
    this.rate = 1;
    this.url = null;
    this.state = 'idle';       // idle | loading | playing | paused | ended | error
    this.history = [];
    this.sleep = null;         // { type: 'time'|'end', at }
    this.eq = { on: false, gains: EQ_PRESETS['关闭'].slice(), preset: '关闭' };
    this.ctx = null;
    this._counted = false;
    const a = this.audio;
    a.addEventListener('play', () => this._set('playing'));
    a.addEventListener('pause', () => { if (this.state !== 'ended' && this.state !== 'loading') this._set('paused'); });
    a.addEventListener('waiting', () => {});
    a.addEventListener('ended', () => this._ended());
    a.addEventListener('error', () => { if (a.src) this._set('error'); });
    a.addEventListener('timeupdate', () => this._tick());
    a.addEventListener('loadedmetadata', () => this.dispatchEvent(new Event('duration')));
  }

  _set(s) { this.state = s; this.dispatchEvent(new Event('state')); }
  get current() { return this.tracks.get(this.queue[this.index]) || null; }
  get time() { return this.audio.currentTime || 0; }
  get duration() { const d = this.audio.duration; return isFinite(d) && d > 0 ? d : (this.current ? this.current.duration : 0); }
  get playing() { return !this.audio.paused; }

  setLibrary(list) { this.tracks = new Map(list.map((t) => [t.id, t])); }

  async load(index, autoplay = true, startAt = 0) {
    const id = this.queue[index];
    const t = this.tracks.get(id);
    if (!t) return;
    this.index = index;
    this._set('loading');
    const blob = await db.get('blobs', 'audio:' + id);
    if (!blob) { this._set('error'); return; }
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = URL.createObjectURL(blob);
    this.audio.src = this.url;
    this.audio.playbackRate = this.rate;
    this._counted = false;
    this._applyGain(t);
    if (startAt) this.audio.currentTime = startAt;
    this.dispatchEvent(new Event('track'));
    if (autoplay) {
      try { await this.audio.play(); } catch (e) { this._set('paused'); }
    } else this._set('paused');
    this.save();
  }

  // 从一个列表开始播放
  playList(ids, start = 0, shuffle = null) {
    if (shuffle !== null) this.shuffle = shuffle;
    this.original = ids.slice();
    if (this.shuffle) {
      const first = ids[start];
      const rest = shuffleArr(ids.filter((_, i) => i !== start));
      this.queue = [first, ...rest];
      start = 0;
    } else this.queue = ids.slice();
    this.dispatchEvent(new Event('queue'));
    return this.load(start, true);
  }

  toggle() {
    if (!this.current) return;
    if (this.audio.paused) { this._ensureCtx(); this.audio.play().catch(() => {}); } else this.audio.pause();
  }
  play() { this._ensureCtx(); return this.audio.play(); }
  pause() { this.audio.pause(); }
  seek(t) { this.audio.currentTime = Math.max(0, Math.min(t, this.duration || t)); this.dispatchEvent(new Event('seek')); }

  next(auto = false) {
    if (!this.queue.length) return;
    if (this.repeat === 'one' && auto) { this.audio.currentTime = 0; this.audio.play(); return; }
    let i = this.index + 1;
    if (i >= this.queue.length) {
      if (this.repeat === 'all') i = 0; else { if (auto) { this._set('ended'); this.audio.pause(); } return; }
    }
    this.history.push(this.queue[this.index]);
    return this.load(i, true);
  }
  prev() {
    if (!this.queue.length) return;
    if (this.time > 3 || this.index <= 0) { this.seek(0); return; }
    return this.load(this.index - 1, true);
  }

  setShuffle(on) {
    this.shuffle = on;
    const cur = this.queue[this.index];
    if (on) {
      const rest = shuffleArr(this.queue.filter((_, i) => i !== this.index));
      const upcoming = this.queue.slice(0, this.index + 1);
      this.queue = [...upcoming.slice(0, this.index), cur, ...rest];
      this.queue = [...this.queue.slice(0, this.index + 1), ...shuffleArr(this.queue.slice(this.index + 1))];
    } else {
      const valid = new Set(this.queue);
      const orig = this.original.filter((id) => valid.has(id));
      const extras = this.queue.filter((id) => !orig.includes(id));
      this.queue = [...orig, ...extras];
      this.index = Math.max(0, this.queue.indexOf(cur));
    }
    this.dispatchEvent(new Event('queue')); this.dispatchEvent(new Event('mode')); this.save();
  }
  cycleRepeat() { this.repeat = { off: 'all', all: 'one', one: 'off' }[this.repeat]; this.dispatchEvent(new Event('mode')); this.save(); }

  playNext(id) { this._insert(id, this.index + 1); }
  addToQueue(id) { this._insert(id, this.queue.length); }
  _insert(id, at) {
    if (!this.queue.length) { this.playList([id], 0); return; }
    this.queue.splice(at, 0, id); this.original.push(id);
    this.dispatchEvent(new Event('queue')); this.save();
  }
  removeAt(i) {
    if (i === this.index) return;
    this.queue.splice(i, 1);
    if (i < this.index) this.index--;
    this.dispatchEvent(new Event('queue')); this.save();
  }
  move(from, to) {
    if (from === to) return;
    const cur = this.queue[this.index];
    const [x] = this.queue.splice(from, 1);
    this.queue.splice(to, 0, x);
    this.index = this.queue.indexOf(cur);
    this.dispatchEvent(new Event('queue')); this.save();
  }
  clearUpcoming() { this.queue = this.queue.slice(0, this.index + 1); this.dispatchEvent(new Event('queue')); this.save(); }
  jump(i) { return this.load(i, true); }

  setRate(r) { this.rate = r; this.audio.playbackRate = r; this.audio.preservesPitch = true; db.setSetting('rate', r); }

  async _ended() {
    const t = this.current;
    if (this.sleep && this.sleep.type === 'end') { this.clearSleep(); this._set('ended'); return; }
    if (t) this.dispatchEvent(new Event('ended'));
    this.next(true);
  }

  _tick() {
    const t = this.current;
    if (t && !this._counted && this.time > Math.min(30, (this.duration || 60) * 0.5)) {
      this._counted = true;
      t.playCount = (t.playCount || 0) + 1; t.lastPlayedAt = Date.now();
      db.put('tracks', t);
    }
    if (this.sleep && this.sleep.type === 'time') {
      const left = this.sleep.at - Date.now();
      if (left <= 0) { this.clearSleep(); this.audio.pause(); this._restoreVolume(); }
      else if (left < 10000 && !this.eq.on) this.audio.volume = Math.max(0, left / 10000);
      this.dispatchEvent(new Event('sleep'));
    }
    this.dispatchEvent(new Event('time'));
  }
  _restoreVolume() { this.audio.volume = 1; }
  setSleep(minutes) {
    this.clearSleep();
    if (minutes === 'end') this.sleep = { type: 'end' };
    else if (minutes) this.sleep = { type: 'time', at: Date.now() + minutes * 60000 };
    this.dispatchEvent(new Event('sleep'));
  }
  clearSleep() { this.sleep = null; this._restoreVolume(); this.dispatchEvent(new Event('sleep')); }

  // ---- 均衡器（可选 Web Audio 链）----
  _ensureCtx() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    if (!this.eq.on) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC({ latencyHint: 'playback' });
    this.src = this.ctx.createMediaElementSource(this.audio);
    this.filters = EQ_FREQS.map((f, i) => {
      const b = this.ctx.createBiquadFilter();
      b.type = i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
      b.frequency.value = f; b.Q.value = 1.1; b.gain.value = this.eq.gains[i];
      return b;
    });
    this.gain = this.ctx.createGain();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this._wire();
    this.ctx.resume();
  }
  _wire() {
    try { this.src.disconnect(); } catch (_) {}
    if (this.eq.on) {
      let node = this.src;
      for (const f of this.filters) { node.connect(f); node = f; }
      node.connect(this.gain); this.gain.connect(this.analyser); this.analyser.connect(this.ctx.destination);
    } else {
      this.src.connect(this.ctx.destination);
    }
  }
  setEqOn(on) {
    this.eq.on = on; db.setSetting('eq', this.eq);
    if (on) { this._ensureCtx(); if (this.ctx) this._wire(); } else if (this.ctx) this._wire();
  }
  setEqGain(i, v) {
    this.eq.gains[i] = v; this.eq.preset = '自定义';
    if (this.filters) this.filters[i].gain.value = v;
    db.setSetting('eq', this.eq);
  }
  setEqPreset(name) {
    this.eq.preset = name; this.eq.gains = EQ_PRESETS[name].slice();
    if (this.filters) this.filters.forEach((f, i) => { f.gain.value = this.eq.gains[i]; });
    db.setSetting('eq', this.eq);
  }
  _applyGain(t) {
    if (this.gain && t.replayGain) this.gain.gain.value = Math.min(2, Math.pow(10, t.replayGain / 20));
    else if (this.gain) this.gain.gain.value = 1;
  }

  async save() {
    try {
      await db.put('player', {
        queue: this.queue, original: this.original, index: this.index,
        position: this.time, repeat: this.repeat, shuffle: this.shuffle,
      }, 'snapshot');
    } catch (_) {}
  }
  async restore() {
    const s = await db.get('player', 'snapshot');
    this.rate = await db.setting('rate', 1);
    const eq = await db.setting('eq', null);
    if (eq) this.eq = eq;
    if (!s) return;
    this.queue = s.queue.filter((id) => this.tracks.has(id));
    this.original = (s.original || []).filter((id) => this.tracks.has(id));
    this.repeat = s.repeat || 'off'; this.shuffle = !!s.shuffle;
    this.dispatchEvent(new Event('queue')); this.dispatchEvent(new Event('mode'));
    const idx = Math.min(s.index, this.queue.length - 1);
    if (idx >= 0 && this.queue.length) await this.load(idx, false, s.position || 0);
  }
}

export const engine = new Engine();
