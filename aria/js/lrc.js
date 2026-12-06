// LRC 解析：逐行、多时间标签、[offset:]、增强型逐字 <mm:ss.xx>、无时间轴纯文本
const TS = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const WORD = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;

function sec(m, s, f) {
  const frac = f ? parseInt(f.padEnd(3, '0').slice(0, 3), 10) / 1000 : 0;
  return parseInt(m, 10) * 60 + parseInt(s, 10) + frac;
}

export function parseLrc(raw) {
  if (!raw) return { synced: false, lines: [] };
  const text = raw.replace(/\r/g, '');
  let offset = 0;
  const lines = [];
  let hasTime = false;
  for (const row of text.split('\n')) {
    const off = row.match(/^\s*\[offset:\s*([+-]?\d+)\s*\]/i);
    if (off) { offset = parseInt(off[1], 10) / 1000; continue; }
    if (/^\s*\[(ti|ar|al|by|au|length|re|ve|id):/i.test(row)) continue;
    const times = [];
    let m;
    TS.lastIndex = 0;
    let end = 0;
    while ((m = TS.exec(row)) && m.index === end) {
      times.push(sec(m[1], m[2], m[3]));
      end = TS.lastIndex;
    }
    if (!times.length) {
      const plain = row.trim();
      if (plain) lines.push({ time: null, text: plain, words: null });
      continue;
    }
    hasTime = true;
    let body = row.slice(end);
    let words = null;
    if (WORD.test(body)) {
      WORD.lastIndex = 0;
      words = [];
      let pos = 0, cur = null, w;
      while ((w = WORD.exec(body))) {
        const chunk = body.slice(pos, w.index);
        if (cur !== null && chunk) words.push({ time: cur, text: chunk });
        cur = sec(w[1], w[2], w[3]);
        pos = WORD.lastIndex;
      }
      const tail = body.slice(pos);
      if (cur !== null && tail) words.push({ time: cur, text: tail });
      body = words.map((x) => x.text).join('');
    }
    body = body.replace(WORD, '').trim();
    for (const t of times) lines.push({ time: t, text: body, words });
  }
  if (!hasTime) return { synced: false, lines: lines.map((l) => ({ ...l, time: null })) };
  const timed = lines.filter((l) => l.time !== null).map((l) => ({
    ...l,
    time: l.time + offset,
    words: l.words && l.words.map((w) => ({ ...w, time: w.time + offset })),
  }));
  timed.sort((a, b) => a.time - b.time);
  return { synced: true, lines: timed };
}

// 二分查找：返回 time <= t 的最后一行下标
export function currentLineIndex(lines, t) {
  let lo = 0, hi = lines.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}
