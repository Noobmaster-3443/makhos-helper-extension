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

// Web Audio API Sound Effects (ไม่ใช้ไฟล์เสียงภายนอก)
let audioCtx = null;
function playTone(type) {
  if (!$("soundChk") || !$("soundChk").checked) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    const now = audioCtx.currentTime;

    if (type === "move") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(180, now + 0.06);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.start(now);
      osc.stop(now + 0.065);
    } else if (type === "capture") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.11);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.start(now);
      osc.stop(now + 0.115);
    } else if (type === "king") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.setValueAtTime(780, now + 0.07);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.start(now);
      osc.stop(now + 0.21);
    }
  } catch (_) {}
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

function askEngine(board, side, timeMs, maxDepth, history, style) {
  return new Promise((resolve) => {
    const id = ++reqSeq;
    pendingWorkers.set(id, resolve);
    worker.postMessage({ cmd: "SEARCH", id, board, side, timeMs, maxDepth, history, style });
  });
}

function startPonder(board, oppSide, style) {
  worker.postMessage({ cmd: "PONDER", board, side: oppSide, timeMs: 2200, style });
}

const $ = id => document.getElementById(id);
const me = -1;
let rot = true;
let mir = false;
let swapColors = false;
let board = newBoard();
let turn = me;
let sel = null;
let legal = [];
let hint = null;
let topMovesList = [];
let predictedReply = null;
let last = [];
let over = false;
let hist = [];
let mode = "assist";
let firstTurn = "me";
let playStyle = "balanced";
let gameGeneration = 0;

// Quick Board Editor State
let editMode = false;
let editBrush = "cycle";

// Drag & Drop State
let dragStartSq = null;
let dragStartX = 0;
let dragStartY = 0;
let isDragging = false;
const dragGhost = $("dragGhost");

function saveState() {
  chrome.storage.local.set({
    mkState: {
      board, turn, last, over, hist, mode, firstTurn, playStyle,
      rot, mir, swapColors,
      thinkTime: $("thinkTime").value,
      autoHint: $("autoHintChk").checked,
      oneClick: $("oneClickChk").checked,
      coord: $("coordChk").checked,
      sound: $("soundChk").checked,
      replyArrow: $("replyArrowChk").checked
    }
  }).catch(() => {});
}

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

function drawArrowOverlay(overrideHint) {
  const svg = $("arrowSvg");
  svg.innerHTML = "";
  const activeHint = overrideHint || hint;
  if (editMode || !activeHint || !activeHint.path || activeHint.path.length < 2) return;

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

  // ลูกศรรอง (ตาที่คาดว่าคู่แข่งจะเดินโต้กลับ)
  if (!overrideHint && $("replyArrowChk").checked && predictedReply && predictedReply.path && predictedReply.path.length >= 2) {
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

  // ลูกศรหลัก (ตาแนะนำของเรา)
  const pts = activeHint.path.map(sqToSvgCenter);
  const poly = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
  poly.setAttribute("points", pts.map(p => `${p.x},${p.y}`).join(" "));
  poly.setAttribute("fill", "none");
  poly.setAttribute("stroke", "rgba(251, 191, 36, 0.95)");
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

function updatePieceCounter() {
  let myM = 0, myK = 0, opM = 0, opK = 0;
  for (let i = 0; i < 64; i++) {
    const p = board[i];
    if (p === -1) myM++;
    else if (p === -2) myK++;
    else if (p === 1) opM++;
    else if (p === 2) opK++;
  }
  const myStr = myK > 0 ? `${myM + myK} (👑${myK})` : `${myM}`;
  const opStr = opK > 0 ? `${opM + opK} (👑${opK})` : `${opM}`;
  $("pieceCount").textContent = `เรา ${myStr} · คู่แข่ง ${opStr}`;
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

function renderTopMoves() {
  const row = $("topMovesRow");
  row.innerHTML = "";
  if (editMode || !topMovesList.length) return;

  topMovesList.forEach((item, idxNum) => {
    const btn = document.createElement("button");
    btn.className = "move-pill" + (hint && moveKeyMatch(hint, item.move) ? " active" : "");
    const pathTxt = item.move.path.map(thaiSquareNum).join("→");
    const sc = (item.score / 100).toFixed(1);
    const scTxt = Math.abs(item.score) > 9000 ? (item.score > 0 ? "WIN" : "LOSE") : ((item.score > 0 ? "+" : "") + sc);
    btn.textContent = `${idxNum + 1}) ${pathTxt} (${scTxt})`;
    btn.title = "ชี้เพื่อดูเส้นทาง · คลิกเพื่อเลือกเดินตานี้";

    btn.onmouseenter = () => drawArrowOverlay(item.move);
    btn.onmouseleave = () => drawArrowOverlay();
    btn.onclick = () => {
      hint = item.move;
      renderTopMoves();
      drawArrowOverlay();
      playLocalMove(item.move, turn);
    };
    row.appendChild(btn);
  });
}

function moveKeyMatch(a, b) {
  return a && b && a.path.join("-") === b.path.join("-");
}

function draw(msg) {
  const el = $("board");
  el.innerHTML = "";
  const dests = (!editMode && sel !== null)
    ? legal.filter(m => m.path[0] === sel).map(m => m.path[m.path.length - 1])
    : [];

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
    const b = document.createElement("div");
    b.className = "sq" + (d ? " d" : "");
    if (d) b.setAttribute("data-sq", String(i));

    if (d) {
      if (showCoords) {
        const numSpan = document.createElement("span");
        numSpan.className = "sq-num";
        numSpan.textContent = (k >> 1) + 1;
        b.appendChild(numSpan);
      }

      if (!editMode) {
        if (i === sel) b.classList.add("sel");
        if (dests.includes(i)) b.classList.add("dest");
        if (last.includes(i)) b.classList.add("last");
        if (hint && i === hint.path[0]) b.classList.add("hf");
        if (hint && i === hint.path[hint.path.length - 1]) b.classList.add("ht");
      }
    }

    const p = board[i];
    if (p) {
      const s = document.createElement("div");
      const canDrag = editMode || (!over && (mode !== "ai" || turn === me) && sideOf(p) === turn);
      s.className = "pc " + (p > 0 ? "w" : "b") + (isK(p) ? " k" : "") + (canDrag ? " draggable" : "");
      if (isDragging && dragStartSq === i) s.classList.add("dragging-src");
      if (forcedJumpOrigins.has(i)) s.classList.add("must-cap");
      b.appendChild(s);
    }
    el.appendChild(b);
  }

  updatePieceCounter();
  renderTopMoves();
  drawArrowOverlay();
  $("applyReplyBtn").disabled = editMode || over || !predictedReply || mode === "ai";
  if (msg) $("status").textContent = msg;
}

// ระบบลากวาง (Smooth Pointer Drag & Drop + Click Fallback)
const boardWrap = $("boardWrap");

boardWrap.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 && e.pointerType === "mouse") return;
  const sqEl = e.target.closest("[data-sq]");
  if (!sqEl) return;
  const sq = Number(sqEl.getAttribute("data-sq"));

  dragStartSq = sq;
  dragStartX = e.clientX;
  dragStartY = e.clientY;
  isDragging = false;
});

window.addEventListener("pointermove", (e) => {
  if (dragStartSq === null) return;
  const p = board[dragStartSq];
  if (!p) return;

  const canDrag = editMode || (!over && (mode !== "ai" || turn === me) && sideOf(p) === turn);
  if (!canDrag) return;

  if (!isDragging) {
    const dist = Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY);
    if (dist < 6) return;
    isDragging = true;

    dragGhost.className = (p > 0 ? "w" : "b") + (isK(p) ? " k" : "");
    dragGhost.style.display = "block";

    if (!editMode) {
      sel = dragStartSq;
      draw();
    } else {
      draw();
    }
  }

  dragGhost.style.left = e.clientX + "px";
  dragGhost.style.top = e.clientY + "px";
});

window.addEventListener("pointerup", (e) => {
  if (dragStartSq === null) return;
  const startSq = dragStartSq;
  const wasDragging = isDragging;

  dragStartSq = null;
  isDragging = false;
  dragGhost.style.display = "none";

  if (!wasDragging) {
    onSquareClick(startSq);
    return;
  }

  const elUnder = document.elementFromPoint(e.clientX, e.clientY);
  const targetSqEl = elUnder ? elUnder.closest("[data-sq]") : null;
  const targetSq = targetSqEl ? Number(targetSqEl.getAttribute("data-sq")) : null;

  if (editMode) {
    if (targetSq === null) {
      // ลากออกนอกกระดาน = ลบหมากตัวนั้น
      board[startSq] = 0;
      playTone("move");
    } else if (targetSq !== startSq) {
      board[targetSq] = board[startSq];
      board[startSq] = 0;
      playTone("move");
    }
    saveState();
    draw();
    return;
  }

  // โหมดเล่นปกติ: ตรวจจับการวางลงช่องปลายทางที่ถูกกติกา
  if (targetSq !== null && targetSq !== startSq) {
    const m = legal.find(m => m.path[0] === startSq && m.path[m.path.length - 1] === targetSq);
    if (m) {
      playLocalMove(m, turn);
      return;
    }
  }

  // วางผิดช่อง: ดีดกลับตำแหน่งเดิม
  sel = null;
  draw("วางผิดช่อง · ลากไปช่องที่มีจุดสีขาว");
});

window.addEventListener("pointercancel", () => {
  if (dragStartSq !== null) {
    dragStartSq = null;
    isDragging = false;
    dragGhost.style.display = "none";
    draw();
  }
});

function toggleEditMode(forceState) {
  editMode = forceState !== undefined ? forceState : !editMode;
  $("editBtn").classList.toggle("active-tool", editMode);
  $("editorBar").classList.toggle("open", editMode);
  $("playControls").style.display = editMode ? "none" : "block";
  sel = null;
  hint = null;
  topMovesList = [];
  predictedReply = null;
  if (editMode) {
    draw("✏️ จิ้มวางหรือลากย้ายหมากบนกระดาน");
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
  topMovesList = [];
  predictedReply = null;
  last = [];
  over = false;
  hist = [];
  legal = movesFor(board, turn);
  updateEvalBar(0);
  saveState();

  if (mode === "ai") {
    if (firstTurn === "opp") {
      draw("AI กำลังเดินเปิดเกม…");
      askEngine(board, -me, +$("thinkTime").value, 26, hist, playStyle).then(res => {
        if (gen !== gameGeneration || over) return;
        if (res && res.best) playLocalMove(res.best, -me);
      });
    } else {
      draw("ตาคุณ · คลิกหรือลากหมากเพื่อเดิน");
    }
  } else {
    if (firstTurn === "me") {
      draw("ตาคุณ (เริ่มก่อน)");
      if ($("autoHintChk").checked) computeBestForMe();
    } else {
      draw("ตาคู่แข่ง · คลิกหรือลากหมากคู่แข่งบนกระดาน");
      startPonder(board, -me, playStyle);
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
    playTone("move");
    saveState();
    draw();
    return;
  }

  if (over) return;
  if (mode === "ai" && turn !== me) return;

  const m = legal.find(m => sel !== null && m.path[0] === sel && m.path[m.path.length - 1] === i);
  if (m) return playLocalMove(m, turn);

  const oneClick = $("oneClickChk").checked;

  const movesFromSq = legal.filter(m => m.path[0] === i);
  if (movesFromSq.length > 0) {
    if (oneClick && movesFromSq.length === 1) {
      return playLocalMove(movesFromSq[0], turn);
    }
    sel = i;
    draw("เลือกช่องปลายทาง (หรือลากไปวาง)");
    return;
  }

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
    draw(turn === me ? "ตาคุณ · เลือกหรือลากหมากเรา" : "ตาคู่แข่ง · เลือกหรือลากหมากคู่แข่ง");
  }
}

function playLocalMove(m, side) {
  const gen = gameGeneration;
  const to = m.path[m.path.length - 1];
  const wasKing = isK(board[m.path[0]]);
  const becameKing = !wasKing && (to >> 3) === (side === 1 ? 0 : 7);

  hist.push({ board: board.slice(), last: last.slice(), turn });
  board = applyMove(board, m, side);
  last = [m.path[0], to];
  sel = null;
  hint = null;
  topMovesList = [];
  predictedReply = null;
  turn = -side;
  legal = movesFor(board, turn);

  if (becameKing) playTone("king");
  else if (m.caps.length > 0) playTone("capture");
  else playTone("move");

  saveState();

  if (!legal.length) {
    over = true;
    saveState();
    updateEvalBar(side === me ? 10000 : -10000);
    return draw(side === me ? "🎉 ฝ่ายคุณชนะแล้ว!" : "ฝ่ายคู่แข่งชนะ");
  }

  const mustCapPrefix = legal[0].caps.length > 0 ? "⚠️ บังคับกิน! · " : "";

  if (mode === "ai" && turn === -me) {
    draw("AI กำลังคิด…");
    askEngine(board, -me, +$("thinkTime").value, 26, hist, playStyle).then(res => {
      if (gen !== gameGeneration || over) return;
      if (res && res.best) {
        updateEvalBar(-res.score);
        playLocalMove(res.best, -me);
      }
    });
  } else if (turn === me) {
    draw(mustCapPrefix + "ตาคุณ · คลิกหรือลากหมากเพื่อเดิน");
    if ($("autoHintChk").checked) computeBestForMe();
  } else {
    draw(mustCapPrefix + "ตาคู่แข่ง · คลิกหรือลากหมากคู่แข่ง");
    startPonder(board, -me, playStyle);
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

  const styleLabel = playStyle === "aggressive" ? " (โหมดบุกต่อกิน)" : playStyle === "endgame" ? " (โหมดปิดเกม)" : "";
  $("status").textContent = "กำลังคำนวณ" + styleLabel + "…";

  const timeMs = +$("thinkTime").value || 1500;
  const res = await askEngine(board, targetSide, timeMs, 26, hist, playStyle);
  if (gen !== gameGeneration || board.join(",") !== snap || over || !res.best) return;

  let chosen = res.best;
  let sourceTag = res.depth ? ` · ลึก ${res.depth}` : "";
  topMovesList = res.topMoves || [];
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

$("playStyle").onchange = () => {
  playStyle = $("playStyle").value;
  saveState();
  if (!over && !editMode && (mode === "assist" || turn === me)) {
    computeBestForMe();
  }
};

$("thinkTime").onchange = () => saveState();
$("autoHintChk").onchange = () => {
  saveState();
  if ($("autoHintChk").checked && turn === me && !hint && !over && !editMode) {
    computeBestForMe();
  }
};
$("oneClickChk").onchange = () => saveState();
$("coordChk").onchange = () => { saveState(); draw(); };
$("soundChk").onchange = () => saveState();
$("replyArrowChk").onchange = () => { saveState(); drawArrowOverlay(); };

$("hint").onclick = () => computeBestForMe();

$("applyHint").onclick = () => {
  if (over || editMode) return;
  if (hint) {
    playLocalMove(hint, turn);
  } else {
    computeBestForMe();
  }
};

$("applyReplyBtn").onclick = () => {
  if (over || editMode || !predictedReply || turn === me) return;
  const matched = legal.find(m => moveKeyMatch(m, predictedReply));
  if (matched) {
    playLocalMove(matched, turn);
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
  topMovesList = [];
  predictedReply = null;
  legal = movesFor(board, turn);
  saveState();
  draw(turn === me ? "ย้อนกลับแล้ว · ตาคุณ" : "ย้อนกลับแล้ว · ตาคู่แข่ง");
};

$("rot").onclick = () => { rot = !rot; saveState(); draw(); };
$("mir").onclick = () => { mir = !mir; saveState(); draw(); };
$("swapColorBtn").onclick = () => {
  swapColors = !swapColors;
  document.body.classList.toggle("swap-colors", swapColors);
  saveState();
};

// Quick Board Editor Events
$("editBtn").onclick = () => toggleEditMode();
$("clearBoardBtn").onclick = () => {
  board = Array(64).fill(0);
  saveState();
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
  topMovesList = [];
  predictedReply = null;
  last = [];
  over = false;
  hist = [];
  legal = movesFor(board, turn);
  toggleEditMode(false);
  saveState();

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
    startPonder(board, -me, playStyle);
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
  } else if (e.key === "Enter") {
    e.preventDefault();
    if (!$("applyReplyBtn").disabled) $("applyReplyBtn").click();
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

// โหลดการตั้งค่าและสถานะกระดานล่าสุดอัตโนมัติ
chrome.storage.local.get(["mkState"]).then(data => {
  const st = data.mkState;
  if (st && Array.isArray(st.board) && st.board.length === 64) {
    board = st.board;
    turn = st.turn || me;
    last = st.last || [];
    over = !!st.over;
    hist = st.hist || [];
    mode = st.mode || "assist";
    firstTurn = st.firstTurn || "me";
    playStyle = st.playStyle || "balanced";
    rot = st.rot !== undefined ? !!st.rot : true;
    mir = !!st.mir;
    swapColors = !!st.swapColors;

    $("mode").value = mode;
    $("firstTurn").value = firstTurn;
    $("playStyle").value = playStyle;
    if (st.thinkTime) $("thinkTime").value = st.thinkTime;
    if (st.autoHint !== undefined) $("autoHintChk").checked = !!st.autoHint;
    if (st.oneClick !== undefined) $("oneClickChk").checked = !!st.oneClick;
    if (st.coord !== undefined) $("coordChk").checked = !!st.coord;
    if (st.sound !== undefined) $("soundChk").checked = !!st.sound;
    if (st.replyArrow !== undefined) $("replyArrowChk").checked = !!st.replyArrow;
    document.body.classList.toggle("swap-colors", swapColors);

    legal = movesFor(board, turn);
    draw(over ? "จบเกมแล้ว · กดรีกระดานเพื่อเริ่มใหม่" : (turn === me ? "กู้คืนกระดานแล้ว · ตาคุณ" : "กู้คืนกระดานแล้ว · ตาคู่แข่ง"));
    if (!over && turn === me && $("autoHintChk").checked) {
      computeBestForMe();
    }
  } else {
    reset();
  }
}).catch(() => reset());
