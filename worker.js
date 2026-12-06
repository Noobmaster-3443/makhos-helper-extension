// worker.js - Thai Checkers (หมากฮอสไทย) Engine: PVS + Zobrist Hashing

const EMPTY = 0;
const MY_MAN = 1;
const MY_KING = 2;
const OPP_MAN = -1;
const OPP_KING = -2;

const TT_EXACT = 0;
const TT_LOWER = 1;
const TT_UPPER = 2;
const MAX_TT_SIZE = 200000;

// Zobrist Hashing Tables (64 squares x 5 piece states)
const pieceToIdx = (p) => {
  switch (p) {
    case MY_MAN: return 0;
    case MY_KING: return 1;
    case OPP_MAN: return 2;
    case OPP_KING: return 3;
    default: return 4;
  }
};

function rand64() {
  const hi = BigInt(Math.floor(Math.random() * 0x100000000));
  const lo = BigInt(Math.floor(Math.random() * 0x100000000));
  return (hi << 32n) ^ lo;
}

const zobristTable = Array.from({ length: 64 }, () =>
  Array.from({ length: 5 }, () => rand64())
);
const zobristTurn = rand64();
const tt = new Map();

function computeHash(board, side) {
  let h = side === 1 ? zobristTurn : 0n;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r * 8 + c];
      if (p !== EMPTY) {
        h ^= zobristTable[r * 8 + c][pieceToIdx(p)];
      }
    }
  }
  return h;
}

function inBounds(r, c) {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function isOwn(piece, side) {
  return side === 1 ? piece > 0 : piece < 0;
}

function isOpp(piece, side) {
  return side === 1 ? piece < 0 : piece > 0;
}

function isKing(piece) {
  return piece === MY_KING || piece === OPP_KING;
}

// Generate all legal moves (enforcing Thai Checkers mandatory capture & flying king jumps)
function generateMoves(board, side) {
  const captures = [];
  const quiets = [];

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if ((r + c) % 2 === 0) continue; // playable squares are odd parity (or aligned in board mapping)
      const p = board[r * 8 + c];
      if (!isOwn(p, side)) continue;

      if (isKing(p)) {
        findKingCaptures(board, r, c, side, [], [[r, c]], captures);
        if (captures.length === 0) {
          findKingQuiets(board, r, c, quiets);
        }
      } else {
        findManCaptures(board, r, c, side, [], [[r, c]], captures);
        if (captures.length === 0) {
          findManQuiets(board, r, c, side, quiets);
        }
      }
    }
  }

  return captures.length > 0 ? captures : quiets;
}

function findManQuiets(board, r, c, side, out) {
  const dr = side === 1 ? -1 : 1;
  for (const dc of [-1, 1]) {
    const nr = r + dr;
    const nc = c + dc;
    if (inBounds(nr, nc) && board[nr * 8 + nc] === EMPTY) {
      out.push({
        path: [[r, c], [nr, nc]],
        captured: []
      });
    }
  }
}

function findManCaptures(board, r, c, side, capturedSoFar, pathSoFar, out) {
  const dr = side === 1 ? -1 : 1;
  let extended = false;

  for (const dc of [-1, 1]) {
    const mr = r + dr;
    const mc = c + dc;
    const lr = r + 2 * dr;
    const lc = c + 2 * dc;

    if (!inBounds(lr, lc)) continue;
    const midIdx = mr * 8 + mc;
    const landIdx = lr * 8 + lc;

    if (
      isOpp(board[midIdx], side) &&
      !capturedSoFar.includes(midIdx) &&
      board[landIdx] === EMPTY
    ) {
      extended = true;
      const nextCaptured = capturedSoFar.concat(midIdx);
      const nextPath = pathSoFar.concat([[lr, lc]]);
      // Thai checkers: man stops at promotion rank when capturing, or continues forward if not promoted
      if ((side === 1 && lr === 0) || (side === -1 && lr === 7)) {
        out.push({ path: nextPath, captured: nextCaptured });
      } else {
        findManCaptures(board, lr, lc, side, nextCaptured, nextPath, out);
      }
    }
  }

  if (!extended && capturedSoFar.length > 0) {
    out.push({ path: pathSoFar, captured: capturedSoFar });
  }
}

function findKingQuiets(board, r, c, out) {
  const dirs = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  for (const [dr, dc] of dirs) {
    let nr = r + dr;
    let nc = c + dc;
    while (inBounds(nr, nc) && board[nr * 8 + nc] === EMPTY) {
      out.push({
        path: [[r, c], [nr, nc]],
        captured: []
      });
      nr += dr;
      nc += dc;
    }
  }
}

function findKingCaptures(board, r, c, side, capturedSoFar, pathSoFar, out) {
  const dirs = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  let anyJumpFound = false;
  const originIdx = pathSoFar[0][0] * 8 + pathSoFar[0][1];

  for (const [dr, dc] of dirs) {
    let sr = r + dr;
    let sc = c + dc;

    // Slide over empty squares (origin square is considered empty once king starts moving)
    while (
      inBounds(sr, sc) &&
      (board[sr * 8 + sc] === EMPTY || sr * 8 + sc === originIdx)
    ) {
      sr += dr;
      sc += dc;
    }

    if (!inBounds(sr, sc)) continue;
    const victimIdx = sr * 8 + sc;

    // Must be an uncaptured opponent piece
    if (!isOpp(board[victimIdx], side) || capturedSoFar.includes(victimIdx)) {
      continue;
    }

    // Check empty landing squares beyond victim
    let lr = sr + dr;
    let lc = sc + dc;
    const validLandings = [];
    while (
      inBounds(lr, lc) &&
      (board[lr * 8 + lc] === EMPTY || lr * 8 + lc === originIdx)
    ) {
      validLandings.push([lr, lc]);
      lr += dr;
      lc += dc;
    }

    if (validLandings.length > 0) {
      anyJumpFound = true;
      const nextCaptured = capturedSoFar.concat(victimIdx);

      // Check which landing squares allow further captures
      const continuations = [];
      for (const [landR, landC] of validLandings) {
        const subMoves = [];
        findKingCaptures(
          board,
          landR,
          landC,
          side,
          nextCaptured,
          pathSoFar.concat([[landR, landC]]),
          subMoves
        );
        if (subMoves.length > 0) {
          continuations.push(...subMoves);
        }
      }

      if (continuations.length > 0) {
        out.push(...continuations);
      } else {
        for (const [landR, landC] of validLandings) {
          out.push({
            path: pathSoFar.concat([[landR, landC]]),
            captured: nextCaptured
          });
        }
      }
    }
  }

  if (!anyJumpFound && capturedSoFar.length > 0) {
    out.push({ path: pathSoFar, captured: capturedSoFar });
  }
}

function applyMove(board, move, side) {
  const next = board.slice();
  const [sr, sc] = move.path[0];
  const [er, ec] = move.path[move.path.length - 1];
  let piece = next[sr * 8 + sc];

  next[sr * 8 + sc] = EMPTY;
  for (const capIdx of move.captured) {
    next[capIdx] = EMPTY;
  }

  // Promotion
  if (piece === MY_MAN && er === 0) piece = MY_KING;
  if (piece === OPP_MAN && er === 7) piece = OPP_KING;

  next[er * 8 + ec] = piece;
  return next;
}

// Positional & Material Evaluation (from side = 1 perspective)
function evaluate(board) {
  let score = 0;
  let myCount = 0;
  let oppCount = 0;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if ((r + c) % 2 === 0) continue;
      const p = board[r * 8 + c];
      if (p === EMPTY) continue;

      const centerBonus = (3.5 - Math.abs(3.5 - c)) * 4;

      if (p === MY_MAN) {
        myCount++;
        const advance = (7 - r) * 6;
        const backGuard = r === 7 ? 14 : 0;
        score += 100 + advance + centerBonus + backGuard;
      } else if (p === MY_KING) {
        myCount++;
        const diagControl = (3.5 - Math.abs(3.5 - r)) * 5 + centerBonus;
        score += 340 + diagControl;
      } else if (p === OPP_MAN) {
        oppCount++;
        const advance = r * 6;
        const backGuard = r === 0 ? 14 : 0;
        score -= 100 + advance + centerBonus + backGuard;
      } else if (p === OPP_KING) {
        oppCount++;
        const diagControl = (3.5 - Math.abs(3.5 - r)) * 5 + centerBonus;
        score -= 340 + diagControl;
      }
    }
  }

  if (oppCount === 0) return 9999;
  if (myCount === 0) return -9999;
  return score;
}

function sameMove(a, b) {
  if (!a || !b) return false;
  if (a.path.length !== b.path.length) return false;
  for (let i = 0; i < a.path.length; i++) {
    if (a.path[i][0] !== b.path[i][0] || a.path[i][1] !== b.path[i][1]) return false;
  }
  return true;
}

function orderMoves(moves, ttMove) {
  return moves.sort((a, b) => {
    const aTT = sameMove(a, ttMove) ? 10000 : 0;
    const bTT = sameMove(b, ttMove) ? 10000 : 0;
    const aCap = a.captured.length * 500;
    const bCap = b.captured.length * 500;
    return (bTT + bCap) - (aTT + aCap);
  });
}

let nodesSearched = 0;
let searchDeadline = 0;
let aborted = false;

// Principal Variation Search (PVS) with Zobrist Transposition Table
function pvs(board, depth, alpha, beta, side, hash) {
  if ((nodesSearched & 2047) === 0 && performance.now() > searchDeadline) {
    aborted = true;
    return 0;
  }

  nodesSearched++;
  const origAlpha = alpha;

  const ttEntry = tt.get(hash);
  if (ttEntry && ttEntry.depth >= depth) {
    if (ttEntry.flag === TT_EXACT) return ttEntry.score;
    if (ttEntry.flag === TT_LOWER && ttEntry.score > alpha) alpha = ttEntry.score;
    else if (ttEntry.flag === TT_UPPER && ttEntry.score < beta) beta = ttEntry.score;
    if (alpha >= beta) return ttEntry.score;
  }

  const moves = generateMoves(board, side);
  if (moves.length === 0) {
    return -9000 - depth * 10; // Loss (no legal moves)
  }

  if (depth <= 0) {
    return side * evaluate(board);
  }

  orderMoves(moves, ttEntry ? ttEntry.bestMove : null);

  let bestScore = -Infinity;
  let bestMove = moves[0];

  for (let i = 0; i < moves.length; i++) {
    const move = moves[i];
    const nextBoard = applyMove(board, move, side);
    const nextHash = computeHash(nextBoard, -side);

    let score;
    if (i === 0) {
      score = -pvs(nextBoard, depth - 1, -beta, -alpha, -side, nextHash);
    } else {
      // Null-window search
      score = -pvs(nextBoard, depth - 1, -alpha - 1, -alpha, -side, nextHash);
      if (score > alpha && score < beta && !aborted) {
        score = -pvs(nextBoard, depth - 1, -beta, -alpha, -side, nextHash);
      }
    }

    if (aborted) return 0;

    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
    if (score > alpha) {
      alpha = score;
    }
    if (alpha >= beta) {
      break;
    }
  }

  if (tt.size >= MAX_TT_SIZE) {
    tt.clear();
  }
  let flag = TT_EXACT;
  if (bestScore <= origAlpha) flag = TT_UPPER;
  else if (bestScore >= beta) flag = TT_LOWER;

  tt.set(hash, { depth, score: bestScore, flag, bestMove });
  return bestScore;
}

function searchRoot(board, maxDepth = 9, timeLimitMs = 1200) {
  const startTime = performance.now();
  searchDeadline = startTime + timeLimitMs;
  nodesSearched = 0;
  aborted = false;

  const rootMoves = generateMoves(board, 1);
  if (rootMoves.length === 0) {
    return {
      bestMove: null,
      topMoves: [],
      depthReached: 0,
      nodes: 0,
      elapsedMs: 0
    };
  }

  if (rootMoves.length === 1) {
    return {
      bestMove: rootMoves[0],
      topMoves: [{ move: rootMoves[0], score: evaluate(applyMove(board, rootMoves[0], 1)) }],
      depthReached: 1,
      nodes: 1,
      elapsedMs: Math.round(performance.now() - startTime)
    };
  }

  let scoredMoves = rootMoves.map((m) => ({ move: m, score: 0 }));
  let depthReached = 1;

  for (let d = 1; d <= maxDepth; d++) {
    const currentRound = [];
    let alpha = -Infinity;
    const beta = Infinity;

    // Order by previous iteration score
    scoredMoves.sort((a, b) => b.score - a.score);

    for (let i = 0; i < scoredMoves.length; i++) {
      const m = scoredMoves[i].move;
      const nextBoard = applyMove(board, m, 1);
      const nextHash = computeHash(nextBoard, -1);

      let score;
      if (i === 0) {
        score = -pvs(nextBoard, d - 1, -beta, -alpha, -1, nextHash);
      } else {
        score = -pvs(nextBoard, d - 1, -alpha - 1, -alpha, -1, nextHash);
        if (score > alpha && !aborted) {
          score = -pvs(nextBoard, d - 1, -beta, -alpha, -1, nextHash);
        }
      }

      if (aborted) break;
      currentRound.push({ move: m, score });
      if (score > alpha) alpha = score;
    }

    if (aborted) break;

    currentRound.sort((a, b) => b.score - a.score);
    scoredMoves = currentRound;
    depthReached = d;
  }

  const elapsedMs = Math.max(1, Math.round(performance.now() - startTime));
  return {
    bestMove: scoredMoves[0].move,
    topMoves: scoredMoves.slice(0, 3),
    depthReached,
    nodes: nodesSearched,
    nps: Math.round((nodesSearched / elapsedMs) * 1000),
    elapsedMs
  };
}

self.onmessage = function (e) {
  const { id, type, board, maxDepth, timeLimitMs } = e.data;
  if (type === 'ANALYZE') {
    const result = searchRoot(board, maxDepth || 9, timeLimitMs || 1200);
    self.postMessage({ id, type: 'RESULT', result });
  } else if (type === 'CLEAR_TT') {
    tt.clear();
  }
};
