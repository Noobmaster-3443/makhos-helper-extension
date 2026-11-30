const D4 = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const idx = (r, c) => r * 8 + c, inb = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
const sideOf = p => p > 0 ? 1 : p < 0 ? -1 : 0, isK = p => Math.abs(p) === 2;

function newBoard() {
  const b = Array(64).fill(0);
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if ((r + c) % 2 === 1) {
        if (r < 2) b[idx(r, c)] = -1;
        else if (r > 5) b[idx(r, c)] = 1;
      }
    }
  }
  return b;
}

const INITIAL_ME_BOTTOM_SIG = newBoard().join(",");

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

async function sendToGameTab(payload) {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tabs || !tabs[0] || !tabs[0].id) return null;
    const tabId = tabs[0].id;
    try {
      return await chrome.tabs.sendMessage(tabId, payload);
    } catch (_) {
      await chrome.scripting.executeScript({
        target: { tabId, allFrames: false },
        files: ["content.js"]
      });
      return await chrome.tabs.sendMessage(tabId, payload);
    }
  } catch (e) {
    return null;
  }
}

const $ = id => document.getElementById(id);
const me = -1; // ฝั่งล่างของเราใช้ -1 เสมอ (สีฟ้าด้านล่าง, คู่แข่งสีแดงด้านบน)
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
let mode = "draughts";
let firstTurn = "me";
let lastBoardSig = "";
let expectedBoardSigAfterMyMove = "";

function dsq(i) {
  let r = i >> 3, c = i & 7;
  if (mir) c = 7 - c;
  if (rot) { r = 7 - r; c = 7 - c; }
  return "abcdefgh"[c] + (8 - r);
}

function updateEvalBar(score) {
  const clamped = Math.max(-600, Math.min(600, score));
  const pct = 50 + (clamped / 600) * 45;
  $("evalBar").style.width = pct.toFixed(1) + "%";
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
  if (msg) $("status").textContent = msg;
}

function reset() {
  board = newBoard();
  turn = (firstTurn === "me") ? me : -me;
  sel = null;
  hint = null;
  last = [];
  over = false;
  hist = [];
  lastBoardSig = "";
  expectedBoardSigAfterMyMove = "";
  legal = movesFor(board, turn);
  updateEvalBar(0);

  sendToGameTab({ type: "SHOW_HINT", move: null });

  if (mode === "ai") {
    if (firstTurn === "opp") {
      draw("AI เริ่มเดินก่อน…");
      askEngine(board, -me, +$("thinkTime").value, 18).then(res => {
        if (res && res.best) playLocalMove(res.best, -me);
      });
    } else {
      draw("ตาคุณ (เริ่มก่อน)");
    }
  } else {
    draw(firstTurn === "me" ? "พร้อมสแกน (คุณเริ่มเดินก่อน)" : "พร้อมสแกน (รอคู่แข่งเริ่มเดินก่อน)");
    if ($("autoScanChk").checked) {
      sendToGameTab({ type: "SET_AUTO_SCAN", enabled: true, mySide: me });
    }
  }
}

function onSquareClick(i) {
  if (over) return;
  const m = legal.find(m => sel !== null && m.path[0] === sel && m.path[m.path.length - 1] === i);
  if (m) return playLocalMove(m, turn);
  sel = legal.some(m => m.path[0] === i) ? i : null;
  draw(sel === null && sideOf(board[i]) === turn ? "ตัวนี้เดินไม่ได้ (มีตัวอื่นต้องกิน)" : "เลือกช่องปลายทาง");
}

function playLocalMove(m, side) {
  hist.push({ board: board.slice(), last: last.slice(), turn });
  board = applyMove(board, m, side);
  last = [m.path[0], m.path[m.path.length - 1]];
  sel = null;
  hint = null;
  turn = -side;
  legal = movesFor(board, turn);

  if (!legal.length) {
    over = true;
    return draw(side === me ? "ฝ่ายคุณชนะ!" : "อีกฝ่ายชนะ");
  }

  if (mode === "ai" && turn === -me) {
    draw("AI กำลังคิด…");
    askEngine(board, -me, +$("thinkTime").value, 18).then(res => {
      if (res && res.best) playLocalMove(res.best, -me);
    });
  } else {
    draw(turn === me ? "ตาคุณ" : "ตาคู่แข่ง");
  }
}

async function computeBestForMe(autoExecuteOnWeb = false) {
  if (over) return;
  turn = me;
  legal = movesFor(board, me);
  if (!legal.length) {
    over = true;
    return draw("ไม่มีตาเดินแล้ว");
  }

  const snap = board.join(",");
  $("status").textContent = "กำลังคำนวณตาที่ดีที่สุด…";

  const timeMs = +$("thinkTime").value || 1200;
  const res = await askEngine(board, me, timeMs, 20);
  if (board.join(",") !== snap || over || !res.best) return;

  let chosen = res.best;
  let sourceTag = res.depth ? ` · ลึก ${res.depth} ตา` : "";
  updateEvalBar(res.score || 0);

  if (window.pickMove) {
    try {
      const gMove = await window.pickMove(board, me, legal, res.topMoves);
      if (gMove) {
        chosen = gMove;
        sourceTag = " · Gemini AI";
      }
    } catch (err) {
      sourceTag += " (Gemini ข้าม)";
    }
    if (board.join(",") !== snap || over) return;
  }

  hint = chosen;
  sel = null;
  const moveText = chosen.path.map(dsq).join(" → ") + (chosen.caps.length ? ` (กิน ${chosen.caps.length})` : "") + sourceTag;
  draw("แนะนำ: " + moveText);

  if (autoExecuteOnWeb || $("autoClickChk").checked) {
    $("status").textContent = "กำลังคลิกเดิน: " + moveText;
    const nextBoard = applyMove(board, chosen, me);
    expectedBoardSigAfterMyMove = nextBoard.join(",");

    const execRes = await sendToGameTab({ type: "EXECUTE_MOVE", move: chosen });
    if (execRes && execRes.ok === false) {
      expectedBoardSigAfterMyMove = "";
      $("status").textContent = "คลิกไม่สำเร็จ: " + (execRes.error || "ไม่ทราบสาเหตุ");
    } else {
      board = nextBoard;
      last = [chosen.path[0], chosen.path[chosen.path.length - 1]];
      hint = null;
      draw("เดินแล้ว · รอคู่แข่งเดินตาถัดไป…");
    }
  } else {
    await sendToGameTab({ type: "SHOW_HINT", move: chosen });
  }
}

async function checkGameTabConnection() {
  const res = await sendToGameTab({ type: "GET_STATUS" });
  if (res && res.ok) {
    $("connDot").classList.add("on");
    if (res.boardFound) {
      const srcLabel = res.boardSource === "AUTO_DOM" ? "ตรวจจับกระดานอัตโนมัติแล้ว" : "ล็อกกรอบกระดานแล้ว";
      $("connText").textContent = `เชื่อมต่อ draughts.io (${srcLabel})`;
    } else {
      $("connText").textContent = "เชื่อมต่อหน้าเว็บแล้ว · รอเข้าห้องเล่นหมากฮอส";
    }
    if ($("autoScanChk").checked && !res.autoScan) {
      sendToGameTab({ type: "SET_AUTO_SCAN", enabled: true, mySide: me });
    }
  } else {
    $("connDot").classList.remove("on");
    $("connText").textContent = "เปิดหน้า https://draughts.io/play/th/ เพื่อเชื่อมต่อ";
  }
}

chrome.runtime.onMessage.addListener((msg) => {
  if (!msg) return;
  if (msg.type === "CALIBRATION_DONE") {
    if (msg.ok) {
      $("connText").textContent = "ล็อกกรอบกระดานสำเร็จ!";
      $("autoScanChk").checked = true;
      sendToGameTab({ type: "SET_AUTO_SCAN", enabled: true, mySide: me });
    } else {
      $("status").textContent = msg.error || "ล็อกกรอบไม่สำเร็จ";
    }
  } else if (msg.type === "BOARD_SCANNED" && Array.isArray(msg.board)) {
    const sig = msg.board.join(",");
    if (sig === lastBoardSig && !msg.force) return;
    lastBoardSig = sig;

    board = msg.board.slice();
    turn = me;
    sel = null;
    hint = null;
    over = false;
    legal = movesFor(board, me);

    const myCnt = board.filter(x => x < 0).length;
    const oppCnt = board.filter(x => x > 0).length;
    const modeTag = msg.mode === "DOM" ? "DOM" : "ภาพ";

    if (sig === INITIAL_ME_BOTTOM_SIG && firstTurn === "opp" && !msg.forceManualCompute) {
      draw(`กระดานเริ่มเกม (${myCnt} ต่อ ${oppCnt}) · รอคู่แข่งเริ่มเดินก่อน…`);
      return;
    }

    if (expectedBoardSigAfterMyMove && sig === expectedBoardSigAfterMyMove && !msg.forceManualCompute) {
      draw(`เรา ${myCnt} ตัว · คู่แข่ง ${oppCnt} ตัว · รอคู่แข่งเดิน…`);
      return;
    }

    expectedBoardSigAfterMyMove = "";
    draw(`อัปเดตกระดาน [${modeTag}] (เรา ${myCnt} · คู่แข่ง ${oppCnt})`);

    if (legal.length > 0) {
      computeBestForMe($("autoClickChk").checked);
    }
  }
});

$("firstTurn").onchange = () => {
  firstTurn = $("firstTurn").value;
  lastBoardSig = "";
  expectedBoardSigAfterMyMove = "";
  if (mode === "ai") {
    reset();
  } else {
    draw(firstTurn === "me" ? "เปลี่ยนเป็น: ฉันเริ่มเดินก่อน" : "เปลี่ยนเป็น: รอคู่แข่งเริ่มเดินก่อน");
    sendToGameTab({ type: "SCAN_NOW", mySide: me });
  }
};

$("calibBtn").onclick = async () => {
  const res = await sendToGameTab({ type: "START_CALIBRATION" });
  if (!res) $("status").textContent = "กรุณาเปิดหน้า https://draughts.io/play/th/ ก่อน";
  else $("status").textContent = "คลิกมุมซ้ายบน และ มุมขวาล่าง บนกระดานเกม";
};

$("autoScanChk").onchange = async () => {
  const enabled = $("autoScanChk").checked;
  await sendToGameTab({ type: "SET_AUTO_SCAN", enabled, mySide: me });
};

$("scanNowBtn").onclick = async () => {
  lastBoardSig = "";
  expectedBoardSigAfterMyMove = "";
  const res = await sendToGameTab({ type: "SCAN_NOW", mySide: me });
  if (!res || !res.ok) {
    $("status").textContent = "ยังไม่พบกระดานเกม (ลองกดเริ่มเกมใน draughts.io ก่อน)";
  }
};

$("hint").onclick = () => computeBestForMe(false);
$("execNow").onclick = () => {
  if (hint) sendToGameTab({ type: "EXECUTE_MOVE", move: hint });
  else computeBestForMe(true);
};
$("new").onclick = reset;
$("undo").onclick = () => {
  if (!hist.length) return;
  const h = hist.pop();
  board = h.board; last = h.last; turn = h.turn; over = false; sel = null; hint = null;
  legal = movesFor(board, turn);
  draw("ย้อนกลับ 1 ตา");
};
$("mode").onchange = () => {
  mode = $("mode").value;
  reset();
};
$("rot").onclick = () => { rot = !rot; draw(); };
$("mir").onclick = () => { mir = !mir; draw(); };

checkGameTabConnection();
setInterval(checkGameTabConnection, 2500);
reset();
