// Web Worker: Thai Checkers (Makhos 8x8) Zero-GC TypedArray PVS + 64-bit Zobrist + Pondering + Repetition Detection
const D4 = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const idx = (r, c) => (r << 3) | c;
const inb = (r, c) => (r & ~7) === 0 && (c & ~7) === 0;
const sideOf = p => p > 0 ? 1 : p < 0 ? -1 : 0;
const isK = p => p === 2 || p === -2;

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
  for (let d = 0; d < dirs.length; d++) {
    const dr = dirs[d][0], dc = dirs[d][1];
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
    for (let d = 0; d < dirs.length; d++) {
      const dr = dirs[d][0], dc = dirs[d][1];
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

// Pre-allocated Int8Array stack เพื่อตัด Garbage Collection ระหว่างค้นหา
const BOARD_STACK = Array.from({ length: 80 }, () => new Int8Array(64));

function applyMoveInto(src, dst, m, side) {
  dst.set(src);
  const to = m.path[m.path.length - 1];
  let p = dst[m.path[0]];
  dst[m.path[0]] = 0;
  for (let i = 0; i < m.caps.length; i++) dst[m.caps[i]] = 0;
  if (!isK(p) && (to >> 3) === (side === 1 ? 0 : 7)) p = side * 2;
  dst[to] = p;
  return dst;
}

function evalB(b) {
  let s = 0;
  let wMen = 0, bMen = 0;
  let wKings = 0, bKings = 0;
  let wMob = 0, bMob = 0;
  const wPos = [], bPos = [];

  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p) continue;
    const sd = sideOf(p);
    const r = i >> 3, c = i & 7;
    const king = isK(p);
    if (sd === 1) wPos.push([r, c, king]);
    else bPos.push([r, c, king]);

    const cenC = 3.5 - Math.abs(c - 3.5);
    const cenR = 3.5 - Math.abs(r - 3.5);
    const isDeadCorner = (r === 0 && c === 7) || (r === 7 && c === 0);
    const onMainDiag = (r + c === 7) && !isDeadCorner;
    const onDoubleDiag = (Math.abs(r - c) === 1);

    if (king) {
      if (sd === 1) wKings++; else bKings++;
      let kVal = 375 + cenC * 3.5 + cenR * 2.5;

      // ห้ามเอาฮอสไปขังในมุมอับ (0,7) และ (7,0)
      if (isDeadCorner) kVal -= 60;
      else if (onMainDiag) kVal += 38;
      else if (onDoubleDiag) kVal += 20;

      // เช็กช่องหนีรอบตัวฮอส (ป้องกันฮอสโดนล้อมตาย)
      let escapeDirs = 0;
      for (let d = 0; d < 4; d++) {
        const nr = r + D4[d][0], nc = c + D4[d][1];
        if (inb(nr, nc) && b[idx(nr, nc)] === 0) {
          escapeDirs++;
          if (sd === 1) wMob += 2; else bMob += 2;
        }
      }
      if (escapeDirs === 0) kVal -= 160;
      else if (escapeDirs === 1) kVal -= 45;

      s += sd * kVal;
    } else {
      if (sd === 1) wMen++; else bMen++;
      const adv = sd === 1 ? 7 - r : r;
      let mVal = 100 + adv * 6.5 + cenC * 2.8;

      if (adv === 6) mVal += 30;
      else if (adv === 5) mVal += 16;

      // เบี้ยฐานกันฮอส (ไม่ให้โบนัสมุมอับ)
      if (adv === 0) {
        if (isDeadCorner) mVal -= 6;
        else mVal += 18 + (c >= 2 && c <= 5 ? 7 : 0);
      } else if (c === 0 || c === 7) {
        if (adv < 5) mVal -= 5;
      }

      // การผูกเบี้ยป้องกันการโดนกิน
      const backR = r + sd;
      if (backR >= 0 && backR < 8) {
        if (c > 0 && sideOf(b[idx(backR, c - 1)]) === sd) mVal += 8.5;
        if (c < 7 && sideOf(b[idx(backR, c + 1)]) === sd) mVal += 8.5;
      }

      // นับความคล่องตัว (ตาเดินว่างด้านหน้า)
      const fwdR = r - sd;
      if (fwdR >= 0 && fwdR < 8) {
        if (c > 0 && b[idx(fwdR, c - 1)] === 0) {
          if (sd === 1) wMob++; else bMob++;
        }
        if (c < 7 && b[idx(fwdR, c + 1)] === 0) {
          if (sd === 1) wMob++; else bMob++;
        }
      }

      s += sd * mVal;
    }
  }

  // คะแนนความคล่องตัว & ลงโทษหนักหากใกล้โดนบีบจนอับตาเดิน
  s += (wMob - bMob) * 4.5;
  if (wMob <= 2) s -= (3 - wMob) * 35;
  if (bMob <= 2) s += (3 - bMob) * 35;

  const wTotal = wMen + wKings;
  const bTotal = bMen + bKings;

  // ได้เปรียบเมื่อมีฮอสอยู่ฝ่ายเดียว
  if (wKings > 0 && bKings === 0) s += 85;
  else if (bKings > 0 && wKings === 0) s -= 85;

  // จูงใจให้แลกตัวเมื่อหมากนำ
  if (wTotal + bTotal <= 10 && wTotal !== bTotal) {
    s += (wTotal - bTotal) * 28;
  }

  // ช่วงท้ายเกม: นำฮอสไล่บีบเข้าประชิดตัวคู่แข่งเพื่อต้อนจนมุม
  if (wTotal > bTotal && bTotal <= 3 && wKings > 0) {
    let distSum = 0;
    for (let i = 0; i < wPos.length; i++) {
      if (!wPos[i][2]) continue;
      for (let j = 0; j < bPos.length; j++) {
        distSum += Math.abs(wPos[i][0] - bPos[j][0]) + Math.abs(wPos[i][1] - bPos[j][1]);
      }
    }
    s += Math.max(0, 32 - distSum * 2);
  } else if (bTotal > wTotal && wTotal <= 3 && bKings > 0) {
    let distSum = 0;
    for (let i = 0; i < bPos.length; i++) {
      if (!bPos[i][2]) continue;
      for (let j = 0; j < wPos.length; j++) {
        distSum += Math.abs(bPos[i][0] - wPos[j][0]) + Math.abs(bPos[i][1] - wPos[j][1]);
      }
    }
    s -= Math.max(0, 32 - distSum * 2);
  }

  return s;
}

const TT = new Map();
const TT_MAX = 240000;
const KILLERS = Array.from({ length: 80 }, () => [null, null]);
const HISTORY = Array.from({ length: 64 }, () => new Int32Array(64));
const PATH_HASHES = new Array(80).fill(0n);

let gameRepetitionSet = new Set();
let nodes = 0, deadline = 0, stop = false, allowTimeout = false;
const moveKey = (m) => m.path.join("-");

function search(b, side, d, a, beta, q, ply, ext) {
  if (allowTimeout && (++nodes & 2047) === 0 && Date.now() > deadline) stop = true;
  if (stop) return 0;

  const h = hashBoard(b, side);

  // ตรวจจับการเดินวนซ้ำ (Repetition Draw Detection)
  if (ply > 0) {
    if (gameRepetitionSet.has(h)) return 0;
    for (let p = ply - 2; p >= 0; p -= 2) {
      if (PATH_HASHES[p] === h) return 0;
    }
  }
  PATH_HASHES[ply] = h;

  const origA = a;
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

  // Singular / Forced Move Extension: หากมีตาเดิน/บังคับกินเพียงทางเดียว ให้ขยายความลึกอัตโนมัติ
  const singularExt = (ms.length === 1 && ext < 6 && ply < 64) ? 1 : 0;

  const ttMoveKey = ttEntry ? ttEntry.bestKey : null;
  const k1 = ply < 80 ? KILLERS[ply][0] : null;
  const k2 = ply < 80 ? KILLERS[ply][1] : null;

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
  let bestMove = ms[0];
  let bestKey = moveKey(ms[0]);
  const nextD = d <= 0 ? 0 : (d - 1 + singularExt);
  const nextQ = d <= 0 ? q + 1 : 0;
  const nextBuf = BOARD_STACK[ply + 1];

  for (let i = 0; i < ms.length; i++) {
    const m = ms[i];
    applyMoveInto(b, nextBuf, m, side);
    let s;
    if (i === 0) {
      s = -search(nextBuf, -side, nextD, -beta, -a, nextQ, ply + 1, ext + singularExt);
    } else {
      s = -search(nextBuf, -side, nextD, -a - 1, -a, nextQ, ply + 1, ext + singularExt);
      if (!stop && s > a && s < beta) {
        s = -search(nextBuf, -side, nextD, -beta, -a, nextQ, ply + 1, ext + singularExt);
      }
    }
    if (stop) return 0;

    if (s > best) {
      best = s;
      bestMove = m;
      bestKey = moveKey(m);
    }
    if (best > a) a = best;
    if (a >= beta) {
      if (!isCapture && ply < 80) {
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
  TT.set(h, { depth: d, val: best, flag, bestKey, bestMove });
  return best;
}

// ดึงตาโต้กลับที่คาดว่าคู่แข่งจะเดิน (Predicted Reply) จาก Transposition Table
function extractPredictedReply(boardArr, myMove, side) {
  const afterMyMove = applyMoveInto(boardArr, new Int8Array(64), myMove, side);
  const oppHash = hashBoard(afterMyMove, -side);
  const entry = TT.get(oppHash);
  if (entry && entry.bestMove) {
    const oppLegal = movesFor(afterMyMove, -side);
    const k = moveKey(entry.bestMove);
    const matched = oppLegal.find(m => moveKey(m) === k);
    if (matched) return matched;
  }
  return null;
}

function buildRepetitionSet(historyBoards, side) {
  const set = new Set();
  if (!Array.isArray(historyBoards)) return set;
  for (let i = 0; i < historyBoards.length; i++) {
    const item = historyBoards[i];
    if (item && item.board) {
      set.add(hashBoard(item.board, item.turn));
    }
  }
  return set;
}

function findBestMoves(bInput, side, ms, maxD, historyBoards) {
  const rootBuf = BOARD_STACK[0];
  rootBuf.set(bInput);
  PATH_HASHES[0] = hashBoard(rootBuf, side);
  gameRepetitionSet = buildRepetitionSet(historyBoards, side);

  const moves = movesFor(rootBuf, side);
  if (!moves.length) return { best: null, reply: null, topMoves: [], depth: 0, score: 0 };
  if (moves.length === 1) {
    const afterOne = applyMoveInto(rootBuf, new Int8Array(64), moves[0], side);
    return {
      best: moves[0],
      reply: extractPredictedReply(rootBuf, moves[0], side),
      topMoves: [{ move: moves[0], score: 0 }],
      depth: 1,
      score: side * evalB(afterOne)
    };
  }

  for (let i = 0; i < 64; i++) {
    for (let j = 0; j < 64; j++) HISTORY[i][j] >>= 2;
  }

  const order = moves.map(m => ({ m, v: 0 }));
  nodes = 0;
  stop = false;
  deadline = Date.now() + ms;

  let committedTop = order.slice(0, 3).map(o => ({ move: o.m, score: 0 }));
  let committedDepth = 0;
  let committedScore = 0;
  const nextBuf = BOARD_STACK[1];

  for (let d = 1; d <= (maxD || 26); d++) {
    allowTimeout = d > 1;
    let a = -Infinity;
    const completedInIter = [];

    for (let i = 0; i < order.length; i++) {
      const o = order[i];
      applyMoveInto(rootBuf, nextBuf, o.m, side);
      let v;
      if (i === 0) {
        v = -search(nextBuf, -side, d - 1, -Infinity, -a, 0, 1, 0);
      } else {
        v = -search(nextBuf, -side, d - 1, -a - 1, -a, 0, 1, 0);
        if (!stop && v > a) {
          v = -search(nextBuf, -side, d - 1, -Infinity, -a, 0, 1, 0);
        }
      }
      if (stop) break;
      o.v = v;
      completedInIter.push({ move: o.m, score: v });
      if (v > a) a = v;
    }

    if (stop) {
      if (completedInIter.length >= 2) {
        completedInIter.sort((x, y) => y.score - x.score);
        if (completedInIter[0].score > committedScore - 30) {
          committedTop = completedInIter.slice(0, 3);
          committedScore = completedInIter[0].score;
        }
      }
      break;
    }

    order.sort((x, y) => y.v - x.v);
    committedDepth = d;
    committedScore = order[0].v;
    committedTop = order.slice(0, 3).map(o => ({ move: o.m, score: o.v }));

    if (Math.abs(committedScore) > 9000) break;
  }

  const bestMove = committedTop[0].move;
  const predictedReply = extractPredictedReply(rootBuf, bestMove, side);

  return {
    best: bestMove,
    reply: predictedReply,
    topMoves: committedTop,
    depth: committedDepth,
    score: committedScore,
    nodes
  };
}

// Pondering: คิดอุ่นเครื่อง Transposition Table ในพื้นหลังระหว่างรอคู่แข่งเดิน
function runPonder(bInput, oppSide, timeMs) {
  const rootBuf = BOARD_STACK[0];
  rootBuf.set(bInput);
  PATH_HASHES[0] = hashBoard(rootBuf, oppSide);
  const moves = movesFor(rootBuf, oppSide);
  if (!moves.length) return;

  const order = moves.map(m => ({ m, v: 0 }));
  nodes = 0;
  stop = false;
  deadline = Date.now() + (timeMs || 1800);
  const nextBuf = BOARD_STACK[1];

  for (let d = 1; d <= 18; d++) {
    allowTimeout = d > 1;
    let a = -Infinity;
    for (let i = 0; i < order.length; i++) {
      const o = order[i];
      applyMoveInto(rootBuf, nextBuf, o.m, oppSide);
      const v = -search(nextBuf, -oppSide, d - 1, -Infinity, -a, 0, 1, 0);
      if (stop) return;
      o.v = v;
      if (v > a) a = v;
    }
    order.sort((x, y) => y.v - x.v);
  }
}

self.onmessage = (e) => {
  const { cmd, id, board, side, timeMs, maxDepth, history } = e.data;
  if (cmd === "PONDER") {
    runPonder(board, side, timeMs || 1800);
    return;
  }
  const res = findBestMoves(board, side, timeMs || 1500, maxDepth || 26, history);
  self.postMessage({ id, ...res });
};
