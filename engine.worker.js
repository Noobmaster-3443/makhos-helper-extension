// Web Worker: Thai Checkers (Makhos 8x8) PVS + 64-bit Zobrist TT + Killer/History + Quiescence
const D4 = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const idx = (r, c) => r * 8 + c;
const inb = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
const sideOf = p => p > 0 ? 1 : p < 0 ? -1 : 0;
const isK = p => Math.abs(p) === 2;

const rand64 = () =>
  (BigInt((Math.random() * 0x100000000) >>> 0) << 32n) |
  BigInt((Math.random() * 0x100000000) >>> 0);

const ZOBRIST = Array.from({ length: 64 }, () =>
  Array.from({ length: 5 }, rand64)
);
const ZOBRIST_TURN = rand64();
const pieceSlot = p => (p === 1 ? 1 : p === 2 ? 2 : p === -1 ? 3 : p === -2 ? 4 : 0);

function hashBoard(b, side) {
  let h = side === 1 ? ZOBRIST_TURN : 0n;
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (p !== 0) h ^= ZOBRIST[i][pieceSlot(p)];
  }
  return h;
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
  let wMen = 0, bMen = 0;
  let wKings = 0, bKings = 0;
  const wPos = [], bPos = [];

  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p) continue;
    const sd = sideOf(p);
    const r = i >> 3, c = i & 7;
    if (sd === 1) wPos.push([r, c, isK(p)]);
    else bPos.push([r, c, isK(p)]);

    const cenC = 3.5 - Math.abs(c - 3.5);
    const cenR = 3.5 - Math.abs(r - 3.5);
    const onMainDiag = (r + c === 7);
    const onDoubleDiag = (Math.abs(r - c) === 1);

    if (isK(p)) {
      if (sd === 1) wKings++; else bKings++;
      let kVal = 365 + cenC * 3 + cenR * 2;
      if (onMainDiag) kVal += 38;
      else if (onDoubleDiag) kVal += 18;
      s += sd * kVal;
    } else {
      if (sd === 1) wMen++; else bMen++;
      const adv = sd === 1 ? 7 - r : r;
      let mVal = 100 + adv * 6.5 + cenC * 2.5;

      if (adv === 6) mVal += 26;
      else if (adv === 5) mVal += 14;

      if (adv === 0) {
        mVal += 18;
        if (c >= 1 && c <= 6) mVal += 6;
      } else if (c === 0 || c === 7) {
        if (adv < 5) mVal -= 4;
      }

      const backR = r + sd;
      if (backR >= 0 && backR < 8) {
        if (c > 0 && sideOf(b[idx(backR, c - 1)]) === sd) mVal += 7;
        if (c < 7 && sideOf(b[idx(backR, c + 1)]) === sd) mVal += 7;
      }

      s += sd * mVal;
    }
  }

  const wTotal = wMen + wKings;
  const bTotal = bMen + bKings;

  if (wKings > 0 && bKings === 0) s += 75;
  else if (bKings > 0 && wKings === 0) s -= 75;

  if (wTotal + bTotal <= 10 && wTotal !== bTotal) {
    s += (wTotal - bTotal) * 24;
  }

  if (wTotal > bTotal && bTotal <= 3 && wKings > 0) {
    let distSum = 0;
    for (const [wr, wc, wk] of wPos) {
      if (!wk) continue;
      for (const [br, bc] of bPos) {
        distSum += Math.abs(wr - br) + Math.abs(wc - bc);
      }
    }
    s += Math.max(0, 28 - distSum * 2);
  } else if (bTotal > wTotal && wTotal <= 3 && bKings > 0) {
    let distSum = 0;
    for (const [br, bc, bk] of bPos) {
      if (!bk) continue;
      for (const [wr, wc] of wPos) {
        distSum += Math.abs(wr - br) + Math.abs(wc - bc);
      }
    }
    s -= Math.max(0, 28 - distSum * 2);
  }

  return s;
}

const TT = new Map();
const TT_MAX = 180000;
const KILLERS = Array.from({ length: 64 }, () => [null, null]);
const HISTORY = Array.from({ length: 64 }, () => new Int32Array(64));

let nodes = 0, deadline = 0, stop = false;
const moveKey = (m) => m.path.join("-");

function search(b, side, d, a, beta, q, ply) {
  if ((++nodes & 2047) === 0 && Date.now() > deadline) stop = true;
  if (stop) return 0;

  const origA = a;
  const h = hashBoard(b, side);
  const ttEntry = TT.get(h);
  if (ttEntry && ttEntry.depth >= d && ply > 0) {
    if (ttEntry.flag === 0) return ttEntry.val;
    if (ttEntry.flag === -1 && ttEntry.val <= a) return ttEntry.val;
    if (ttEntry.flag === 1 && ttEntry.val >= beta) return ttEntry.val;
  }

  const ms = movesFor(b, side);
  if (!ms.length) return -10000 - d;

  const isCapture = ms[0].caps.length > 0;
  if (d <= 0 && (!isCapture || q >= 12)) {
    return side * evalB(b);
  }

  const ttMoveKey = ttEntry ? ttEntry.bestKey : null;
  const k1 = ply < 64 ? KILLERS[ply][0] : null;
  const k2 = ply < 64 ? KILLERS[ply][1] : null;

  if (ms.length > 1) {
    ms.sort((x, y) => {
      const kx = moveKey(x), ky = moveKey(y);
      if (kx === ttMoveKey) return -1;
      if (ky === ttMoveKey) return 1;
      if (isCapture) return y.caps.length - x.caps.length;
      if (kx === k1) return -1;
      if (ky === k1) return 1;
      if (kx === k2) return -1;
      if (ky === k2) return 1;
      const toX = x.path[x.path.length - 1];
      const toY = y.path[y.path.length - 1];
      const promoX = !isK(b[x.path[0]]) && ((toX >> 3) === (side === 1 ? 0 : 7)) ? 600 : 0;
      const promoY = !isK(b[y.path[0]]) && ((toY >> 3) === (side === 1 ? 0 : 7)) ? 600 : 0;
      return (HISTORY[y.path[0]][toY] + promoY) - (HISTORY[x.path[0]][toX] + promoX);
    });
  }

  let best = -Infinity;
  let bestKey = moveKey(ms[0]);
  const nextD = d <= 0 ? 0 : d - 1;
  const nextQ = d <= 0 ? q + 1 : 0;

  for (let i = 0; i < ms.length; i++) {
    const m = ms[i];
    const nb = applyMove(b, m, side);
    let s;
    if (i === 0) {
      s = -search(nb, -side, nextD, -beta, -a, nextQ, ply + 1);
    } else {
      s = -search(nb, -side, nextD, -a - 1, -a, nextQ, ply + 1);
      if (!stop && s > a && s < beta) {
        s = -search(nb, -side, nextD, -beta, -a, nextQ, ply + 1);
      }
    }
    if (stop) return 0;

    if (s > best) {
      best = s;
      bestKey = moveKey(m);
    }
    if (best > a) a = best;
    if (a >= beta) {
      if (!isCapture && ply < 64) {
        const mk = moveKey(m);
        if (KILLERS[ply][0] !== mk) {
          KILLERS[ply][1] = KILLERS[ply][0];
          KILLERS[ply][0] = mk;
        }
        HISTORY[m.path[0]][m.path[m.path.length - 1]] += d * d;
      }
      break;
    }
  }

  if (TT.size > TT_MAX) TT.clear();
  const flag = best <= origA ? -1 : best >= beta ? 1 : 0;
  TT.set(h, { depth: d, val: best, flag, bestKey });
  return best;
}

function findBestMoves(b, side, ms, maxD) {
  const moves = movesFor(b, side);
  if (!moves.length) return { best: null, topMoves: [], depth: 0, score: 0 };
  if (moves.length === 1) {
    return {
      best: moves[0],
      topMoves: [{ move: moves[0], score: 0 }],
      depth: 1,
      score: side * evalB(applyMove(b, moves[0], side))
    };
  }

  for (let i = 0; i < 64; i++) {
    for (let j = 0; j < 64; j++) HISTORY[i][j] >>= 2;
  }

  const totalPieces = b.reduce((acc, v) => acc + (v !== 0 ? 1 : 0), 0);
  const hasKings = b.some(v => Math.abs(v) === 2);
  if (totalPieces === 16 && !hasKings) {
    const centralOpenings = moves.filter(m => {
      const toCol = m.path[1] & 7;
      return toCol >= 2 && toCol <= 5;
    });
    if (centralOpenings.length > 0) {
      const pick = centralOpenings[Math.floor(Math.random() * centralOpenings.length)];
      return {
        best: pick,
        topMoves: centralOpenings.slice(0, 3).map(m => ({ move: m, score: 15 })),
        depth: 0,
        score: 15,
        book: true
      };
    }
  }

  const order = moves.map(m => ({ m, v: 0 }));
  nodes = 0;
  stop = false;
  deadline = Date.now() + ms;
  let lastDepth = 0;

  for (let d = 1; d <= (maxD || 24); d++) {
    let a = -Infinity;
    for (let i = 0; i < order.length; i++) {
      const o = order[i];
      const nb = applyMove(b, o.m, side);
      let v;
      if (i === 0) {
        v = -search(nb, -side, d - 1, -Infinity, -a, 0, 1);
      } else {
        v = -search(nb, -side, d - 1, -a - 1, -a, 0, 1);
        if (!stop && v > a) {
          v = -search(nb, -side, d - 1, -Infinity, -a, 0, 1);
        }
      }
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
  const res = findBestMoves(board, side, timeMs || 1200, maxDepth || 24);
  self.postMessage({ id, ...res });
};
