// Web Worker สำหรับคำนวณตาเดินหมากฮอสไทย (Alpha-Beta + Transposition Table + Quiescence)
const D4 = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const idx = (r, c) => r * 8 + c;
const inb = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
const sideOf = p => p > 0 ? 1 : p < 0 ? -1 : 0;
const isK = p => Math.abs(p) === 2;

const ZOBRIST = Array.from({ length: 64 }, () =>
  Array.from({ length: 5 }, () => (Math.random() * 0x100000000) >>> 0)
);
const ZOBRIST_TURN = (Math.random() * 0x100000000) >>> 0;
const pieceSlot = p => (p === 1 ? 1 : p === 2 ? 2 : p === -1 ? 3 : p === -2 ? 4 : 0);

function hashBoard(b, side) {
  let h = side === 1 ? ZOBRIST_TURN : 0;
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (p !== 0) h ^= ZOBRIST[i][pieceSlot(p)];
  }
  return h >>> 0;
}

function jumps(b, side, from, r, c, king, path, got, out) {
  const dirs = king ? D4 : [[-side, -1], [-side, 1]];
  for (const [dr, dc] of dirs) {
    let rr = r + dr, cc = c + dc;
    if (king) {
      while (inb(rr, cc) && (b[idx(rr, cc)] === 0 || idx(rr, cc) === from)) {
        rr += dr;
        cc += dc;
      }
    }
    if (!inb(rr, cc)) continue;
    const m = idx(rr, cc);
    if (sideOf(b[m]) !== -side || got.includes(m)) continue;
    const lr = rr + dr, lc = cc + dc;
    if (inb(lr, lc) && (b[idx(lr, lc)] === 0 || idx(lr, lc) === from)) {
      const np = path.concat(idx(lr, lc));
      const ng = got.concat(m);
      const promo = !king && lr === (side === 1 ? 0 : 7);
      const before = out.length;
      if (!promo) jumps(b, side, from, lr, lc, king, np, ng, out);
      if (promo || out.length === before) out.push({ path: np, caps: ng });
    }
  }
}

function movesFor(b, side) {
  const caps = [], steps = [];
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (sideOf(p) !== side) continue;
    jumps(b, side, i, i >> 3, i & 7, isK(p), [i], [], caps);
  }
  if (caps.length) return caps;
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (sideOf(p) !== side) continue;
    const king = isK(p);
    const dirs = king ? D4 : [[-side, -1], [-side, 1]];
    for (const [dr, dc] of dirs) {
      let r = (i >> 3) + dr, c = (i & 7) + dc;
      while (inb(r, c) && b[idx(r, c)] === 0) {
        steps.push({ path: [i, idx(r, c)], caps: [] });
        if (!king) break;
        r += dr;
        c += dc;
      }
    }
  }
  return steps;
}

function applyMove(b, m, side) {
  const nb = b.slice();
  const to = m.path[m.path.length - 1];
  let p = nb[m.path[0]];
  nb[m.path[0]] = 0;
  for (let i = 0; i < m.caps.length; i++) nb[m.caps[i]] = 0;
  if (!isK(p) && (to >> 3) === (side === 1 ? 0 : 7)) p = side * 2;
  nb[to] = p;
  return nb;
}

function evalB(b) {
  let s = 0;
  let wCount = 0, bCount = 0;
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p) continue;
    const sd = sideOf(p);
    if (sd === 1) wCount++; else bCount++;
    const r = i >> 3, c = i & 7;
    const cen = 3.5 - Math.abs(c - 3.5);
    const onMainDiag = (r + c === 7);
    const onDoubleDiag = (Math.abs(r - c) === 1);

    if (isK(p)) {
      let kVal = 340 + cen * 3;
      if (onMainDiag) kVal += 32;
      else if (onDoubleDiag) kVal += 16;
      s += sd * kVal;
    } else {
      const adv = sd === 1 ? 7 - r : r;
      let mVal = 100 + adv * 7 + cen * 2.5;
      if (adv === 0) mVal += 14;
      if (adv >= 5) mVal += 12;
      if (c === 0 || c === 7) mVal -= 4;
      s += sd * mVal;
    }
  }
  if (wCount + bCount <= 8 && wCount !== bCount) {
    s += (wCount - bCount) * 18;
  }
  return s;
}

const TT = new Map();
const TT_MAX = 120000;
let nodes = 0, deadline = 0, stop = false;

function search(b, side, d, a, beta, q) {
  if ((++nodes & 2047) === 0 && Date.now() > deadline) stop = true;
  if (stop) return 0;

  const h = hashBoard(b, side);
  const ttEntry = TT.get(h);
  if (ttEntry && ttEntry.depth >= d) {
    if (ttEntry.flag === 0) return ttEntry.val;
    if (ttEntry.flag === -1 && ttEntry.val <= a) return ttEntry.val;
    if (ttEntry.flag === 1 && ttEntry.val >= beta) return ttEntry.val;
  }

  const ms = movesFor(b, side);
  if (!ms.length) return -10000 - d;
  if (d <= 0 && (ms[0].caps.length === 0 || q >= 8)) return side * evalB(b);

  if (ms.length > 1) {
    ms.sort((x, y) => y.caps.length - x.caps.length);
  }

  let best = -Infinity;
  const origA = a;
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i];
    const s = -search(applyMove(b, m, side), -side, d - 1, -beta, -a, d <= 0 ? q + 1 : q);
    if (stop) return 0;
    if (s > best) best = s;
    if (best > a) a = best;
    if (a >= beta) break;
  }

  if (TT.size > TT_MAX) TT.clear();
  const flag = best <= origA ? -1 : best >= beta ? 1 : 0;
  TT.set(h, { depth: d, val: best, flag });
  return best;
}

function findBestMoves(b, side, ms, maxD) {
  const moves = movesFor(b, side);
  if (!moves.length) return { best: null, topMoves: [], depth: 0, score: 0 };
  if (moves.length === 1) return { best: moves[0], topMoves: [moves[0]], depth: 1, score: side * evalB(applyMove(b, moves[0], side)) };

  const order = moves.map(m => ({ m, v: 0 }));
  nodes = 0;
  stop = false;
  deadline = Date.now() + ms;
  let lastDepth = 0;

  for (let d = 1; d <= (maxD || 20); d++) {
    let a = -Infinity;
    for (const o of order) {
      const v = -search(applyMove(b, o.m, side), -side, d - 1, -Infinity, -a, 0);
      if (stop) break;
      o.v = v;
      if (v > a) a = v;
    }
    if (stop) break;
    order.sort((x, y) => y.v - x.v);
    lastDepth = d;
    if (Math.abs(order[0].v) > 9000) break;
  }

  return {
    best: order[0].m,
    topMoves: order.slice(0, 3).map(o => ({ move: o.m, score: o.v })),
    depth: lastDepth,
    score: order[0].v
  };
}

self.onmessage = (e) => {
  const { id, board, side, timeMs, maxDepth } = e.data;
  const res = findBestMoves(board, side, timeMs || 1200, maxDepth || 18);
  self.postMessage({ id, ...res });
};
