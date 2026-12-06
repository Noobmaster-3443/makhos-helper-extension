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

function askEngine(board, side, timeMs, maxDepth, history) {
  return new Promise((resolve) => {
    const id = ++reqSeq;
    pendingWorkers.set(id, resolve);
    worker.postMessage({ cmd: "SEARCH", id, board, side, timeMs, maxDepth, history });
  });
}

// Pondering: สั่งให้ Worker คิดล่วงหน้าในพื้นหลังระหว่างรอคู่แข่ง
function startPonder(board, oppSide) {
  worker.postMessage({ cmd: "PONDER", board, side: oppSide, timeMs: 2200 });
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
let predictedReply = null;
let last = [];
let over = false;
let hist = [];
let mode = "assist";
let firstTurn = "me";
let gameGeneration = 0;

// สถานะโหมดจัดกระดาน (Quick Board Editor)
let editMode = false;
let editBrush = "cycle";

// แปลงดัชนี 0..63 เป็นเลขช่องมาตรฐานหมากฮอสไทย 1..32 ตามมุมมองหน้าจอปัจจุบัน
function thaiSquareNum(i) {
  let ir = i >> 3, ic = i & 7;
  if (rot) { ir = 7 - ir; ic = 7 - ic; }
  if (mir) ic = 7 - ic;
  return ir * 4 + (ic >> 1) + 1;
}

function sqToSvgCenter(sqIdx) {
  let ir = sqIdx >> 3;
  let ic = sqIdx & 7;
  if (rot) { ir = 7 - ir; ic = 7 - ic; }
  if (mir) ic = 7 - ic;
  return {
    x: (ic + 0.5) * 100,
    y: (ir + 0.5) * 100
  };
}

function drawArrowOverlay() {
  const svg = $("arrowSvg");
  svg.innerHTML = "";
  if (editMode || !hint || !hint.path || hint.path.length < 2) return;

  const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
  defs.innerHTML = `
    <marker id="makhos-arrowhead" markerWidth="4.2" markerHeight="4.2" refX="2.8" refY="2.1" orient="auto">
      <polygon points="0 0, 4.2 2.1, 0 4.2" fill="#fbbf24" />
    </marker>
    <marker id="makhos-replyhead" markerWidth="3.8" markerHeight="3.8" refX="2.6" refY="1.9" orient="auto">
      <polygon points="0 0, 3.8 1.9, 0 3.8" fill="rgba(248, 113, 113, 0.85)" />
    </marker>
  `;
  svg.appendChild(defs);

  // 1. วาดลูกศรรอง (ตาที่คาดว่าคู่แข่งจะเดินโต้กลับ)
  if ($("replyArrowChk").value === "1" && predictedReply && predictedReply.path && predictedReply.path.length >= 2) {
    const rPts = predictedReply.path.map(sqToSvgCenter);
    const rPoly = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    rPoly.setAttribute("points", rPts.map(p => `${p.x},${p.y}`).join(" "));
    rPoly.setAttribute("fill", "none");
    rPoly.setAttribute("stroke", "rgba(248, 113, 113, 0.72)");
    rPoly.setAttribute("stroke-width", "9");
    rPoly.setAttribute("stroke-dasharray", "16 12");
    rPoly.setAttribute("stroke-linecap", "round");
    rPoly.setAttribute("stroke-linejoin", "round");
    rPoly.setAttribute("marker-end", "url(#makhos-replyhead)");
    svg.appendChild(rPoly);
  }

  // 2. วาดลูกศรหลัก (ตาแนะนำของเรา)
  const pts = hint.path.map(sqToSvgCenter);
  const poly = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
  poly.setAttribute("points", pts.map(p => `${p.x},${p.y}`).join(" "));
  poly.setAttribute("fill", "none");
  poly.setAttribute("stroke", "rgba(251, 191, 36, 0.94)");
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
  const dests = (!editMode && sel !== null)
    ? legal.filter(m => m.path[0] === sel).map(m => m.path[m.path.length - 1])
    : [];

  // ตัวหมากที่อยู่ในเงื่อนไขบังคับกิน
  const forcedJumpOrigins = new Set();
  if (!editMode && !over && legal.length > 0 && legal[0].caps.length > 0) {
    for (const m of legal) forcedJumpOrigins.add(m.path[0]);
  }

  const showCoords = $("coordChk").checked;

  for (let k = 0; k < 64; k++) {
    let ir = k >> 3, ic = k & 7;
    if (rot) { ir = 7 - ir; ic = 7 - ic; }
    if (mir) ic = 7 - ic;
    const i = idx(ir, ic), d = (ir + ic) % 2 === 1;
    const b = document.createElement("button");
    b.className = "sq" + (d ? " d" : "");
    b.disabled = !d;

    if (d) {
      if (showCoords) {
        const numSpan = document.createElement("span");
        numSpan.className = "sq-num";
        numSpan.textContent = k >> 1 ? (k >> 1) + 1 : 1;
        b.appendChild(numSpan);
      }

      if (!editMode) {
        if (i === sel) b.classList.add("sel");
        if (dests.includes(i)) b.classList.add("dest");
        if (last.includes(i)) b.classList.add("last");
        if (hint && i === hint.path[0]) b.classList.add("hf");
        if (hint && i === hint.path[hint.path.length - 1]) b.classList.add("ht");
      }
      b.onclick = () => onSquareClick(i);
    }

    const p = board[i];
    if (p) {
      const s = document.createElement("div");
      s.className = "pc " + (p > 0 ? "w" : "b") + (isK(p) ? " k" : "");
      if (forcedJumpOrigins.has(i)) s.classList.add("must-cap");
      b.appendChild(s);
    }
    el.appendChild(b);
  }
  drawArrowOverlay();
  if (msg) $("status").textContent = msg;
}

function toggleEditMode(forceState) {
  editMode = forceState !== undefined ? forceState : !editMode;
  $("editBtn").classList.toggle("active-tool", editMode);
  $("editorBar").classList.toggle("open", editMode);
  $("playControls").style.display = editMode ? "none" : "flex";
  sel = null;
  hint = null;
  predictedReply = null;
  if (editMode) {
    draw("✏️ คลิกช่องสีเข้มเพื่อแก้ไขตำแหน่งหมาก");
  }
}

function reset() {
  if (editMode) toggleEditMode(false);
  gameGeneration++;
  const gen = gameGeneration;
  board = newBoard();
  turn = (firstTurn === "me") ? me : -me;
  sel = null;
  hint = null;
  predictedReply = null;
  last = [];
  over = false;
  hist = [];
  legal = movesFor(board, turn);
  updateEvalBar(0);

  if (mode === "ai") {
    if (firstTurn === "opp") {
      draw("AI กำลังเดินเปิดเกม…");
      askEngine(board, -me, +$("thinkTime").value, 26, hist).then(res => {
        if (gen !== gameGeneration || over) return;
        if (res && res.best) playLocalMove(res.best, -me);
      });
    } else {
      draw("ตาคุณ · คลิกหมากเพื่อเดิน");
    }
  } else {
    if (firstTurn === "me") {
      draw("ตาคุณ (เริ่มก่อน)");
      if ($("autoHintChk").checked) computeBestForMe();
    } else {
      draw("ตาคู่แข่ง · กดเดินหมากคู่แข่งบนกระดาน");
      startPonder(board, -me);
    }
  }
}

function onSquareClick(i) {
  if (editMode) {
    if (editBrush === "cycle") {
      const cycleOrder = [0, -1, -2, 1, 2];
      const curIdx = cycleOrder.indexOf(board[i]);
      board[i] = cycleOrder[(curIdx + 1) % cycleOrder.length];
    } else {
      board[i] = Number(editBrush);
    }
    draw();
    return;
  }

  if (over) return;
  if (mode === "ai" && turn !== me) return;

  // 1. กรณีเลือกตัวหมากไว้แล้ว และคลิกช่องปลายทาง
  const m = legal.find(m => sel !== null && m.path[0] === sel && m.path[m.path.length - 1] === i);
  if (m) return playLocalMove(m, turn);

  const oneClick = $("oneClickChk").checked;

  // 2. คลิกที่ตัวหมากของฝ่ายที่กำลังเดิน
  const movesFromSq = legal.filter(m => m.path[0] === i);
  if (movesFromSq.length > 0) {
    if (oneClick && movesFromSq.length === 1) {
      return playLocalMove(movesFromSq[0], turn);
    }
    sel = i;
    draw("เลือกช่องปลายทาง");
    return;
  }

  // 3. คลิกที่ช่องว่างปลายทางโดยตรง (One-Click Smart Destination)
  if (oneClick && board[i] === 0) {
    const movesToSq = legal.filter(m => m.path[m.path.length - 1] === i);
    if (movesToSq.length === 1) {
      return playLocalMove(movesToSq[0], turn);
    }
  }

  sel = null;
  if (sideOf(board[i]) === turn) {
    draw("⚠️ ตัวนี้เดินไม่ได้ (มีตัวอื่นบังคับกิน)");
  } else {
    draw(turn === me ? "ตาคุณ · เลือกหมากฝั่งฟ้า" : "ตาคู่แข่ง · เลือกหมากฝั่งแดง");
  }
}

function playLocalMove(m, side) {
  const gen = gameGeneration;
  hist.push({ board: board.slice(), last: last.slice(), turn });
  board = applyMove(board, m, side);
  last = [m.path[0], m.path[m.path.length - 1]];
  sel = null;
  hint = null;
  predictedReply = null;
  turn = -side;
  legal = movesFor(board, turn);

  if (!legal.length) {
    over = true;
    updateEvalBar(side === me ? 10000 : -10000);
    return draw(side === me ? "🎉 ฝ่ายคุณชนะแล้ว!" : "ฝ่ายคู่แข่งชนะ");
  }

  const mustCapPrefix = legal[0].caps.length > 0 ? "⚠️ บังคับกิน! · " : "";

  if (mode === "ai" && turn === -me) {
    draw("AI กำลังคิด…");
    askEngine(board, -me, +$("thinkTime").value, 26, hist).then(res => {
      if (gen !== gameGeneration || over) return;
      if (res && res.best) {
        updateEvalBar(-res.score);
        playLocalMove(res.best, -me);
      }
    });
  } else if (turn === me) {
    draw(mustCapPrefix + "ตาคุณ · คลิกหมากเพื่อเดิน");
    if ($("autoHintChk").checked) computeBestForMe();
  } else {
    draw(mustCapPrefix + "ตาคู่แข่ง · กดเดินหมากคู่แข่งบนกระดาน");
    // อุ่นเครื่องคิดล่วงหน้าในพื้นหลังระหว่างรอคู่แข่งเดิน
    startPonder(board, -me);
  }
}

async function computeBestForMe() {
  if (over || editMode) return;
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
  const res = await askEngine(board, targetSide, timeMs, 26, hist);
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
  predictedReply = res.reply || null;
  sel = null;
  const moveNums = chosen.path.map(thaiSquareNum).join(" → ");
  const capText = chosen.caps.length ? ` (กิน ${chosen.caps.length})` : "";
  draw(`แนะนำ: ${moveNums}${capText}${sourceTag}`);
}

// Event Listeners
$("firstTurn").onchange = () => {
  firstTurn = $("firstTurn").value;
  reset();
};

$("mode").onchange = () => {
  mode = $("mode").value;
  reset();
};

$("autoHintChk").onchange = () => {
  if ($("autoHintChk").checked && turn === me && !hint && !over && !editMode) {
    computeBestForMe();
  }
};

$("coordChk").onchange = () => draw();
$("replyArrowChk").onchange = () => drawArrowOverlay();

$("hint").onclick = () => computeBestForMe();

$("applyHint").onclick = () => {
  if (over || editMode) return;
  if (hint) {
    playLocalMove(hint, turn);
  } else {
    computeBestForMe();
  }
};

$("new").onclick = reset;
$("newTop").onclick = reset;

$("undo").onclick = () => {
  if (!hist.length || editMode) return;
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
  predictedReply = null;
  legal = movesFor(board, turn);
  draw(turn === me ? "ย้อนกลับแล้ว · ตาคุณ" : "ย้อนกลับแล้ว · ตาคู่แข่ง");
};

$("rot").onclick = () => { rot = !rot; draw(); };
$("mir").onclick = () => { mir = !mir; draw(); };

// Quick Board Editor Events
$("editBtn").onclick = () => toggleEditMode();
$("clearBoardBtn").onclick = () => {
  board = Array(64).fill(0);
  draw("ล้างกระดานแล้ว · จิ้มวางตัวหมาก");
};

$("editorTools").onclick = (e) => {
  const btn = e.target.closest("[data-brush]");
  if (!btn) return;
  editBrush = btn.getAttribute("data-brush");
  $("editorTools").querySelectorAll(".btn").forEach(b => b.classList.remove("active-tool"));
  btn.classList.add("active-tool");
};

function finishEdit(nextTurn) {
  gameGeneration++;
  turn = nextTurn;
  sel = null;
  hint = null;
  predictedReply = null;
  last = [];
  over = false;
  hist = [];
  legal = movesFor(board, turn);
  toggleEditMode(false);
  if (!legal.length) {
    over = true;
    draw("ตำแหน่งนี้ไม่มีตาเดินแล้ว");
    return;
  }
  if (turn === me) {
    draw("จัดกระดานเสร็จ · ตาคุณ");
    if ($("autoHintChk").checked) computeBestForMe();
  } else {
    draw("จัดกระดานเสร็จ · ตาคู่แข่ง");
    startPonder(board, -me);
  }
}

$("doneEditMe").onclick = () => finishEdit(me);
$("doneEditOpp").onclick = () => finishEdit(-me);

// คีย์ลัด (Hotkeys)
document.addEventListener("keydown", (e) => {
  if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "SELECT" || e.target.tagName === "TEXTAREA")) {
    return;
  }
  if (e.code === "Space") {
    e.preventDefault();
    $("applyHint").click();
  } else if (e.key === "z" || e.key === "Z" || e.key === "Backspace") {
    e.preventDefault();
    $("undo").click();
  } else if (e.key === "h" || e.key === "H") {
    e.preventDefault();
    $("hint").click();
  } else if (e.key === "f" || e.key === "F") {
    e.preventDefault();
    $("rot").click();
  }
});

reset();
