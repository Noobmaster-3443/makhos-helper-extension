const D4 = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const idx = (r, c) => r * 8 + c, inb = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
const sideOf = p => p > 0 ? 1 : p < 0 ? -1 : 0, isK = p => Math.abs(p) === 2;

function newBoard() {
  const b = Array(64).fill(0);
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if ((r + c) % 2 === 1) {
        if (r < 2) b[idx(r, c)] = -1; // ฝั่งเรา (me = -1)
        else if (r > 5) b[idx(r, c)] = 1; // ฝั่งคู่แข่ง (opp = 1)
      }
    }
  }
  return b;
}

function jumps(b, side, from, r, c, king, path, got, out) {
  const dirs = king ? D4 : [[-side, -1], [-side, 1]];
  for (const [dr, dc] of dirs) {
    let rr = r + dr, cc = c + dc;
    if (king) while (inb(rr, cc) && (b[idx(rr, cc)] === 0 || idx(rr, cc) === from)) { rr += dr; cc += dc; }
    if (!inb(rr, cc)) continue;
    const m = idx(rr, cc);
    if (sideOf(b[m]) !== -side || got.includes(m)) continue;
    const lr = rr + dr, lc = cc + dc;
    if (inb(lr, lc) && (b[idx(lr, lc)] === 0 || idx(lr, lc) === from)) {
      const np = path.concat(idx(lr, lc)), ng = got.concat(m);
      const promo = !king && lr === (side === 1 ? 0 : 7), before = out.length;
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
    const king = isK(p), dirs = king ? D4 : [[-side, -1], [-side, 1]];
    for (const [dr, dc] of dirs) {
      let r = (i >> 3) + dr, c = (i & 7) + dc;
      while (inb(r, c) && b[idx(r, c)] === 0) {
        steps.push({ path: [i, idx(r, c)], caps: [] });
        if (!king) break;
        r += dr; c += dc;
      }
    }
  }
  return steps;
}

function applyMove(b, m, side) {
  const nb = b.slice(), to = m.path[m.path.length - 1];
  let p = nb[m.path[0]];
  nb[m.path[0]] = 0;
  m.caps.forEach(x => nb[x] = 0);
  if (!isK(p) && (to >> 3) === (side === 1 ? 0 : 7)) p = side * 2;
  nb[to] = p;
  return nb;
}

const worker = new Worker("engine.worker.js");
let reqSeq = 0;
const pendingWorkers = new Map();

worker.onmessage = (e) => {
  const { id, ...data } = e.data;
  const resolve = pendingWorkers.get(id);
  if (resolve) {
    pendingWorkers.delete(id);
    resolve(data);
  }
};

function askEngine(board, side, timeMs, maxDepth) {
  return new Promise((resolve) => {
    const id = ++reqSeq;
    pendingWorkers.set(id, resolve);
    worker.postMessage({ id, board, side, timeMs, maxDepth });
  });
}

const $ = id => document.getElementById(id);
const me = -1;
let rot = true;
let mir = false;
let board = newBoard();
let turn = me;
let sel = null;
let legal = [];
let hint = null;
let last = [];
let over = false;
let hist = [];
let mode = "assist";
let firstTurn = "me";
let gameGeneration = 0;

function dsq(i) {
  let r = i >> 3, c = i & 7;
  if (mir) c = 7 - c;
  if (rot) { r = 7 - r; c = 7 - c; }
  return "abcdefgh"[c] + (8 - r);
}

function sqToSvgCenter(sqIdx) {
  let ir = sqIdx >> 3;
  let ic = sqIdx & 7;
  if (mir) ic = 7 - ic;
  if (rot) {
    ir = 7 - ir;
    ic = 7 - ic;
  }
  return {
    x: (ic + 0.5) * 100,
    y: (ir + 0.5) * 100
  };
}

function drawArrowOverlay() {
  const svg = $("arrowSvg");
  svg.innerHTML = "";
  if (!hint || !hint.path || hint.path.length < 2) return;

  const pts = hint.path.map(sqToSvgCenter);
  const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
  defs.innerHTML = `
    <marker id="makhos-arrowhead" markerWidth="4.2" markerHeight="4.2" refX="2.8" refY="2.1" orient="auto">
      <polygon points="0 0, 4.2 2.1, 0 4.2" fill="#fbbf24" />
    </marker>
  `;
  svg.appendChild(defs);

  const poly = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
  poly.setAttribute("points", pts.map(p => `${p.x},${p.y}`).join(" "));
  poly.setAttribute("fill", "none");
  poly.setAttribute("stroke", "rgba(251, 191, 36, 0.92)");
  poly.setAttribute("stroke-width", "14");
  poly.setAttribute("stroke-linecap", "round");
  poly.setAttribute("stroke-linejoin", "round");
  poly.setAttribute("marker-end", "url(#makhos-arrowhead)");
  svg.appendChild(poly);

  for (let i = 1; i < pts.length - 1; i++) {
    const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    dot.setAttribute("cx", pts[i].x);
    dot.setAttribute("cy", pts[i].y);
    dot.setAttribute("r", "11");
    dot.setAttribute("fill", "#10b981");
    dot.setAttribute("stroke", "#ffffff");
    dot.setAttribute("stroke-width", "3");
    svg.appendChild(dot);
  }
}

function updateEvalBar(score) {
  const clamped = Math.max(-600, Math.min(600, score));
  const pct = 50 + (clamped / 600) * 45;
  $("evalBar").style.width = pct.toFixed(1) + "%";

  if (Math.abs(score) > 9000) {
    $("evalText").textContent = score > 0 ? "ชนะแน่นอน" : "เป็นรองหนัก";
  } else {
    const pawns = (score / 100).toFixed(1);
    $("evalText").textContent = (score > 0 ? "+" : "") + pawns;
  }
}

function draw(msg) {
  const el = $("board");
  el.innerHTML = "";
  const dests = sel === null ? [] : legal.filter(m => m.path[0] === sel).map(m => m.path[m.path.length - 1]);

  for (let k = 0; k < 64; k++) {
    let ir = k >> 3, ic = k & 7;
    if (rot) { ir = 7 - ir; ic = 7 - ic; }
    if (mir) ic = 7 - ic;
    const i = idx(ir, ic), d = (ir + ic) % 2 === 1;
    const b = document.createElement("button");
    b.className = "sq" + (d ? " d" : "");
    b.disabled = !d;

    if (d) {
      if (i === sel) b.classList.add("sel");
      if (dests.includes(i)) b.classList.add("dest");
      if (last.includes(i)) b.classList.add("last");
      if (hint && i === hint.path[0]) b.classList.add("hf");
      if (hint && i === hint.path[hint.path.length - 1]) b.classList.add("ht");
      b.onclick = () => onSquareClick(i);
    }

    const p = board[i];
    if (p) {
      const s = document.createElement("div");
      s.className = "pc " + (p > 0 ? "w" : "b") + (isK(p) ? " k" : "");
      b.appendChild(s);
    }
    el.appendChild(b);
  }
  drawArrowOverlay();
  if (msg) $("status").textContent = msg;
}

function reset() {
  gameGeneration++;
  const gen = gameGeneration;
  board = newBoard();
  turn = (firstTurn === "me") ? me : -me;
  sel = null;
  hint = null;
  last = [];
  over = false;
  hist = [];
  legal = movesFor(board, turn);
  updateEvalBar(0);

  if (mode === "ai") {
    if (firstTurn === "opp") {
      draw("AI กำลังเดินเปิดเกม…");
      askEngine(board, -me, +$("thinkTime").value, 24).then(res => {
        if (gen !== gameGeneration || over) return;
        if (res && res.best) playLocalMove(res.best, -me);
      });
    } else {
      draw("ตาคุณ · เลือกเบี้ยเพื่อเดิน");
    }
  } else {
    if (firstTurn === "me") {
      draw("ตาคุณ (เริ่มก่อน)");
      if ($("autoHintChk").checked) computeBestForMe();
    } else {
      draw("ตาคู่แข่ง · กดเดินหมากคู่แข่งบนกระดาน");
    }
  }
}

function onSquareClick(i) {
  if (over) return;
  if (mode === "ai" && turn !== me) return;

  const m = legal.find(m => sel !== null && m.path[0] === sel && m.path[m.path.length - 1] === i);
  if (m) return playLocalMove(m, turn);

  if (legal.some(m => m.path[0] === i)) {
    sel = i;
    draw("เลือกช่องปลายทาง");
  } else {
    sel = null;
    if (sideOf(board[i]) === turn) {
      draw("ตัวนี้เดินไม่ได้ (มีตัวอื่นบังคับกิน)");
    } else {
      draw(turn === me ? "ตาคุณ · เลือกหมากฝั่งฟ้า" : "ตาคู่แข่ง · เลือกหมากฝั่งแดง");
    }
  }
}

function playLocalMove(m, side) {
  const gen = gameGeneration;
  hist.push({ board: board.slice(), last: last.slice(), turn });
  board = applyMove(board, m, side);
  last = [m.path[0], m.path[m.path.length - 1]];
  sel = null;
  hint = null;
  turn = -side;
  legal = movesFor(board, turn);

  if (!legal.length) {
    over = true;
    updateEvalBar(side === me ? 10000 : -10000);
    return draw(side === me ? "🎉 ฝ่ายคุณชนะแล้ว!" : "ฝ่ายคู่แข่งชนะ");
  }

  if (mode === "ai" && turn === -me) {
    draw("AI กำลังคิด…");
    askEngine(board, -me, +$("thinkTime").value, 24).then(res => {
      if (gen !== gameGeneration || over) return;
      if (res && res.best) {
        updateEvalBar(-res.score);
        playLocalMove(res.best, -me);
      }
    });
  } else if (turn === me) {
    draw("ตาคุณ · เลือกเบี้ยเพื่อเดิน");
    if ($("autoHintChk").checked) computeBestForMe();
  } else {
    draw("ตาคู่แข่ง · กดเดินหมากคู่แข่งบนกระดาน");
  }
}

async function computeBestForMe() {
  if (over) return;
  const gen = gameGeneration;
  const snap = board.join(",");
  const targetSide = turn;
  legal = movesFor(board, targetSide);

  if (!legal.length) {
    over = true;
    return draw("ไม่มีตาเดินแล้ว");
  }

  $("status").textContent = "กำลังคำนวณตาที่ดีที่สุด…";

  const timeMs = +$("thinkTime").value || 1500;
  const res = await askEngine(board, targetSide, timeMs, 24);
  if (gen !== gameGeneration || board.join(",") !== snap || over || !res.best) return;

  let chosen = res.best;
  let sourceTag = res.depth ? ` · ลึก ${res.depth}` : "";
  updateEvalBar(targetSide === me ? (res.score || 0) : -(res.score || 0));

  if (window.pickMove) {
    try {
      const gMove = await window.pickMove(board, targetSide, legal, res.topMoves);
      if (gMove) {
        chosen = gMove;
        sourceTag = " · Gemini";
      }
    } catch (_) {}
    if (gen !== gameGeneration || board.join(",") !== snap || over) return;
  }

  hint = chosen;
  sel = null;
  const moveText = chosen.path.map(dsq).join(" → ") + (chosen.caps.length ? ` (กิน ${chosen.caps.length})` : "") + sourceTag;
  draw("แนะนำ: " + moveText);
}

$("firstTurn").onchange = () => {
  firstTurn = $("firstTurn").value;
  reset();
};

$("mode").onchange = () => {
  mode = $("mode").value;
  reset();
};

$("autoHintChk").onchange = () => {
  if ($("autoHintChk").checked && turn === me && !hint && !over) {
    computeBestForMe();
  }
};

$("hint").onclick = () => computeBestForMe();

$("applyHint").onclick = () => {
  if (over) return;
  if (hint) {
    playLocalMove(hint, turn);
  } else {
    computeBestForMe();
  }
};

$("new").onclick = reset;
$("newTop").onclick = reset;

$("undo").onclick = () => {
  if (!hist.length) return;
  gameGeneration++;
  let h = hist.pop();
  if (mode === "ai" && h.turn !== me && hist.length > 0) {
    h = hist.pop();
  }
  board = h.board;
  last = h.last;
  turn = h.turn;
  over = false;
  sel = null;
  hint = null;
  legal = movesFor(board, turn);
  draw(turn === me ? "ย้อนกลับแล้ว · ตาคุณ" : "ย้อนกลับแล้ว · ตาคู่แข่ง");
};

$("rot").onclick = () => { rot = !rot; draw(); };
$("mir").onclick = () => { mir = !mir; draw(); };

reset();
