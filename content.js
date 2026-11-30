// Content Script v3.0 สำหรับ https://draughts.io/play/th/
// อ่านกระดานและตัวหมากจาก DOM อัตโนมัติ (cg-board / piece) + ระบบสแกนภาพสำรองสำหรับหมากกลมเรียบ
(() => {
  if (window.__makhosHelperDraughtsV3) return;
  window.__makhosHelperDraughtsV3 = true;

  const state = {
    calibrating: false,
    calibPoints: [],
    manualBoardRectNorm: null,
    autoScan: true,
    scanTimer: null,
    observer: null,
    lastBoardHash: "",
    stableHash: "",
    stableCount: 0,
    overlayCanvas: null,
    currentHint: null,
    mySide: -1, // ฝั่งล่างของเราใช้ -1 ในเอนจินเสมอ (คู่แข่งอยู่ด้านบนใช้ +1)
    isExecuting: false,
    detectMode: "AUTO" // "DOM" หรือ "VISION"
  };

  chrome.storage.local.get(["draughtsBoardNorm"]).then(res => {
    if (res.draughtsBoardNorm) {
      state.manualBoardRectNorm = res.draughtsBoardNorm;
    }
  });

  // ค้นหา Element กระดาน 8x8 บนหน้า draughts.io อัตโนมัติ
  function findDomBoardElement() {
    // 1. เช็ก selector มาตรฐานของ draughts.io (คล้าย lidraughts / chessground)
    const direct = document.querySelector("cg-board, .cg-board, [class*='board'] cg-board, .main-board cg-board");
    if (direct) {
      const r = direct.getBoundingClientRect();
      if (r.width >= 160 && Math.abs(r.width - r.height) < 15) return direct;
    }

    // 2. ค้นหา element ทรงสี่เหลี่ยมจัตุรัสขนาดใหญ่ที่บรรจุ piece หรือ square ภายใน
    const candidates = Array.from(document.querySelectorAll("cg-board, div, section, canvas")).filter(el => {
      if (el.id === "makhos-helper-overlay" || el.id === "makhos-calib-shield") return false;
      const r = el.getBoundingClientRect();
      if (r.width < 200 || r.height < 200) return false;
      if (Math.abs(r.width - r.height) > 12) return false;
      if (r.top < 0 || r.left < 0 || r.right > window.innerWidth + 10) return false;
      return true;
    });

    // ให้คะแนน element ที่มี piece หรือ square อยู่ข้างใน
    let bestEl = null;
    let bestScore = -1;
    for (const el of candidates) {
      const r = el.getBoundingClientRect();
      const pieces = el.querySelectorAll("piece, [class*='piece'], [data-piece], square, [class*='square']");
      let score = pieces.length * 10;
      if (el.tagName.toLowerCase() === "cg-board" || /board/i.test(el.className || "")) score += 50;
      if (r.width >= 300 && r.width <= 900) score += 20;
      if (score > bestScore && (pieces.length >= 4 || el.tagName.toLowerCase() === "canvas")) {
        bestScore = score;
        bestEl = el;
      }
    }
    return bestEl;
  }

  function getActiveBoardRect() {
    if (state.manualBoardRectNorm) {
      return {
        left: state.manualBoardRectNorm.x * window.innerWidth,
        top: state.manualBoardRectNorm.y * window.innerHeight,
        width: state.manualBoardRectNorm.w * window.innerWidth,
        height: state.manualBoardRectNorm.h * window.innerHeight,
        source: "MANUAL"
      };
    }
    const el = findDomBoardElement();
    if (el) {
      const r = el.getBoundingClientRect();
      return {
        left: r.left,
        top: r.top,
        width: r.width,
        height: r.height,
        source: "AUTO_DOM",
        element: el
      };
    }
    return null;
  }

  function ensureOverlay() {
    if (!state.overlayCanvas) {
      const c = document.createElement("canvas");
      c.id = "makhos-helper-overlay";
      Object.assign(c.style, {
        position: "fixed",
        inset: "0",
        width: "100vw",
        height: "100vh",
        pointerEvents: "none",
        zIndex: "2147483646"
      });
      document.documentElement.appendChild(c);
      state.overlayCanvas = c;
      window.addEventListener("resize", renderOverlay);
      window.addEventListener("scroll", renderOverlay, true);
    }
    renderOverlay();
  }

  function renderOverlay() {
    const c = state.overlayCanvas;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = window.innerWidth * dpr;
    c.height = window.innerHeight * dpr;
    const ctx = c.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    const rect = getActiveBoardRect();
    if (!rect) return;

    ctx.strokeStyle = rect.source === "AUTO_DOM" ? "rgba(0, 230, 118, 0.45)" : "rgba(240, 165, 0, 0.7)";
    ctx.lineWidth = 2;
    ctx.strokeRect(rect.left, rect.top, rect.width, rect.height);

    if (state.calibrating && state.calibPoints.length === 1) {
      const p = state.calibPoints[0];
      ctx.fillStyle = "#f0a500";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
      ctx.fill();
    }

    if (state.currentHint && state.currentHint.path && state.currentHint.path.length >= 2) {
      const path = state.currentHint.path;
      const cellW = rect.width / 8;
      const cellH = rect.height / 8;

      const sqToCenter = (sqIdx) => {
        let r = sqIdx >> 3;
        let col = sqIdx & 7;
        if (state.mySide === -1) {
          r = 7 - r;
          col = 7 - col;
        }
        return {
          x: rect.left + (col + 0.5) * cellW,
          y: rect.top + (r + 0.5) * cellH
        };
      };

      const startPt = sqToCenter(path[0]);
      ctx.strokeStyle = "#00e676";
      ctx.lineWidth = 4;
      ctx.strokeRect(startPt.x - cellW * 0.44, startPt.y - cellH * 0.44, cellW * 0.88, cellH * 0.88);

      ctx.beginPath();
      ctx.moveTo(startPt.x, startPt.y);
      for (let i = 1; i < path.length; i++) {
        const pt = sqToCenter(path[i]);
        ctx.lineTo(pt.x, pt.y);
      }
      ctx.strokeStyle = "rgba(0, 230, 118, 0.92)";
      ctx.lineWidth = Math.max(4, cellW * 0.12);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke();

      const prevPt = sqToCenter(path[path.length - 2]);
      const endPt = sqToCenter(path[path.length - 1]);
      const angle = Math.atan2(endPt.y - prevPt.y, endPt.x - prevPt.x);
      const headLen = Math.max(14, cellW * 0.34);

      ctx.fillStyle = "#ffea00";
      ctx.beginPath();
      ctx.moveTo(endPt.x, endPt.y);
      ctx.lineTo(endPt.x - headLen * Math.cos(angle - Math.PI / 6), endPt.y - headLen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(endPt.x - headLen * Math.cos(angle + Math.PI / 6), endPt.y - headLen * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
    }
  }

  function startCalibration() {
    state.calibrating = true;
    state.calibPoints = [];
    ensureOverlay();

    const shield = document.createElement("div");
    shield.id = "makhos-calib-shield";
    Object.assign(shield.style, {
      position: "fixed",
      inset: "0",
      width: "100vw",
      height: "100vh",
      cursor: "crosshair",
      background: "rgba(0, 0, 0, 0.12)",
      zIndex: "2147483647"
    });

    const banner = document.createElement("div");
    banner.textContent = "🎯 คลิกที่ 'มุมซ้ายบนสุด' ของกระดาน 8x8 (ครั้งที่ 1/2)";
    Object.assign(banner.style, {
      position: "fixed",
      top: "14px",
      left: "50%",
      transform: "translateX(-50%)",
      background: "#16211d",
      color: "#fff",
      padding: "10px 18px",
      borderRadius: "999px",
      fontFamily: "sans-serif",
      fontSize: "14px",
      fontWeight: "600",
      boxShadow: "0 6px 20px rgba(0,0,0,0.4)",
      pointerEvents: "none"
    });
    shield.appendChild(banner);
    document.body.appendChild(shield);

    shield.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      state.calibPoints.push({ x: e.clientX, y: e.clientY });
      renderOverlay();

      if (state.calibPoints.length === 1) {
        banner.textContent = "🎯 คลิกที่ 'มุมขวาล่างสุด' ของกระดาน 8x8 (ครั้งที่ 2/2)";
      } else if (state.calibPoints.length >= 2) {
        shield.remove();
        state.calibrating = false;

        const [p1, p2] = state.calibPoints;
        const left = Math.min(p1.x, p2.x);
        const top = Math.min(p1.y, p2.y);
        const width = Math.abs(p2.x - p1.x);
        const height = Math.abs(p2.y - p1.y);

        if (width > 80 && height > 80) {
          state.manualBoardRectNorm = {
            x: left / window.innerWidth,
            y: top / window.innerHeight,
            w: width / window.innerWidth,
            h: height / window.innerHeight
          };
          chrome.storage.local.set({ draughtsBoardNorm: state.manualBoardRectNorm });
          renderOverlay();
          chrome.runtime.sendMessage({ type: "CALIBRATION_DONE", ok: true });
        } else {
          chrome.runtime.sendMessage({ type: "CALIBRATION_DONE", ok: false, error: "กรอบเล็กเกินไป ลองใหม่อีกครั้ง" });
        }
      }
    });
  }

  // วิธีที่ 1: อ่านตำแหน่งตัวหมากจาก DOM โดยตรง (แม่นยำ 100% บน draughts.io)
  function tryReadDomBoard(rect) {
    const root = rect.element || findDomBoardElement();
    if (!root) return null;

    const pieceEls = Array.from(root.querySelectorAll("piece, [class*='piece'], [data-piece]")).filter(el => {
      // กรองเฉพาะตัวหมากจริง ไม่เอา ghost/animating ที่ซ่อนอยู่
      const st = window.getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) < 0.45) return false;
      const cls = (el.className || "").toString().toLowerCase();
      if (cls.includes("ghost") || cls.includes("dragging")) return false;
      const r = el.getBoundingClientRect();
      return r.width > 12 && r.height > 12;
    });

    if (pieceEls.length < 2) return null;

    const cellW = rect.width / 8;
    const cellH = rect.height / 8;

    // ตรวจจับสีของตัวหมากแต่ละตัวจาก className / attribute / backgroundImage
    const items = [];
    for (const el of pieceEls) {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const col = Math.floor((cx - rect.left) / cellW);
      const row = Math.floor((cy - rect.top) / cellH);
      if (row < 0 || row > 7 || col < 0 || col > 7) continue;

      const cls = (el.className || "").toString().toLowerCase();
      const dataPiece = (el.getAttribute("data-piece") || el.getAttribute("data-color") || "").toLowerCase();
      const bg = (window.getComputedStyle(el).backgroundImage || "").toLowerCase();
      const combined = `${cls} ${dataPiece} ${bg}`;

      let rawColor = 0; // 1 = white/light, -1 = black/dark
      if (/white|w-man|w-king|_w\.|\/w\.|wp|wk|light/.test(combined)) rawColor = 1;
      else if (/black|b-man|b-king|_b\.|\/b\.|bp|bk|dark/.test(combined)) rawColor = -1;

      const isKing = /king|dame|crown|-k|_k\.|wk|bk/.test(combined) || el.querySelector("[class*='king'], [class*='crown'], svg") !== null;
      items.push({ row, col, rawColor, isKing });
    }

    if (items.length < 2) return null;

    // หาว่าสีไหนอยู่ฝั่งล่าง (ฝั่งของเรา)
    let botColor = 0;
    const botItems = items.filter(it => it.row >= 5 && it.rawColor !== 0);
    const topItems = items.filter(it => it.row <= 2 && it.rawColor !== 0);
    if (botItems.length > 0) {
      botColor = botItems[0].rawColor;
    } else if (topItems.length > 0) {
      botColor = -topItems[0].rawColor;
    } else {
      // เช็กจาก class ของตัวหุ้มกระดาน (orientation-white / orientation-black)
      const wrap = root.closest("[class*='orientation-']");
      if (wrap) {
        botColor = /orientation-black/i.test(wrap.className) ? -1 : 1;
      } else {
        botColor = 1;
      }
    }

    const board = Array(64).fill(0);
    let placed = 0;
    for (const it of items) {
      if ((it.row + it.col) % 2 !== 1) continue;
      if (it.rawColor === 0) continue;

      let br = it.row;
      let bc = it.col;
      if (state.mySide === -1) {
        br = 7 - br;
        bc = 7 - bc;
      }
      const bIdx = br * 8 + bc;
      const isMePiece = (it.rawColor === botColor);
      const sideVal = isMePiece ? state.mySide : -state.mySide;
      board[bIdx] = sideVal * (it.isKing ? 2 : 1);
      placed++;
    }

    if (placed < 2) return null;
    state.detectMode = "DOM";
    return board;
  }

  // วิธีที่ 2: อ่านกระดานจากภาพหน้าจอ (สำรองกรณีกระดานวาดลง <canvas> ล้วน)
  async function tryReadVisionBoard(rect) {
    const cap = await chrome.runtime.sendMessage({ type: "CAPTURE_TAB" });
    if (!cap || !cap.ok || !cap.dataUrl) return null;

    const img = await new Promise((resolve) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = cap.dataUrl;
    });
    if (!img) return null;

    const off = document.createElement("canvas");
    off.width = 320;
    off.height = 320;
    const octx = off.getContext("2d", { willReadFrequently: true });
    const dpr = img.width / window.innerWidth;
    octx.drawImage(
      img,
      rect.left * dpr,
      rect.top * dpr,
      rect.width * dpr,
      rect.height * dpr,
      0, 0, 320, 320
    );

    const imgData = octx.getImageData(0, 0, 320, 320).data;
    const cell = 40;

    const getRGB = (x, y) => {
      const px = Math.min(319, Math.max(0, Math.round(x)));
      const py = Math.min(319, Math.max(0, Math.round(y)));
      const i = (py * 320 + px) * 4;
      return [imgData[i], imgData[i + 1], imgData[i + 2]];
    };

    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];

    const board = Array(64).fill(0);
    let placed = 0;

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if ((r + c) % 2 !== 1) continue;
        const cx = (c + 0.5) * cell;
        const cy = (r + 0.5) * cell;

        // สีพื้นช่องตรงมุมช่อง (ห่างจากตัวหมากกลม)
        const bgSamples = [
          getRGB(cx - 16, cy - 16),
          getRGB(cx + 16, cy - 16),
          getRGB(cx - 16, cy + 16),
          getRGB(cx + 16, cy + 16)
        ];
        const bgMean = [
          (bgSamples[0][0] + bgSamples[1][0] + bgSamples[2][0] + bgSamples[3][0]) / 4,
          (bgSamples[0][1] + bgSamples[1][1] + bgSamples[2][1] + bgSamples[3][1]) / 4,
          (bgSamples[0][2] + bgSamples[1][2] + bgSamples[2][2] + bgSamples[3][2]) / 4
        ];

        // สีตัวหมากตรงวงแหวนรัศมี 8px (เลี่ยงสัญลักษณ์มงกุฎตรงกลางสุด)
        const ringSamples = [];
        for (let k = 0; k < 8; k++) {
          const ang = (k * Math.PI) / 4;
          ringSamples.push(getRGB(cx + Math.cos(ang) * 8.5, cy + Math.sin(ang) * 8.5));
        }
        const ringMean = [
          ringSamples.reduce((s, v) => s + v[0], 0) / 8,
          ringSamples.reduce((s, v) => s + v[1], 0) / 8,
          ringSamples.reduce((s, v) => s + v[2], 0) / 8
        ];

        if (dist(ringMean, bgMean) < 28) continue;

        const centerRGB = getRGB(cx, cy);
        const isKing = dist(centerRGB, ringMean) > 36;
        const isLightPiece = lum(ringMean) > 135;

        let br = r, bc = c;
        if (state.mySide === -1) {
          br = 7 - r;
          bc = 7 - c;
        }
        const bIdx = br * 8 + bc;
        // บน draughts.io ถ้าหมากสว่างอยู่ล่าง แปลว่าเราเล่นหมากสว่าง
        const sideVal = isLightPiece ? 1 : -1;
        board[bIdx] = sideVal * (isKing ? 2 : 1);
        placed++;
      }
    }

    if (placed < 2) return null;

    // ตรวจสอบว่าฝั่งล่างของกระดานเป็นค่าบวกหรือลบ แล้วปรับให้ตรงกับ state.mySide (-1)
    let botSum = 0;
    for (let r = 0; r <= 2; r++) {
      for (let c = 0; c < 8; c++) {
        botSum += board[r * 8 + c];
      }
    }
    if (botSum > 0) {
      for (let i = 0; i < 64; i++) board[i] = -board[i];
    }

    state.detectMode = "VISION";
    return board;
  }

  async function scanBoardOnce(forceImmediate = false) {
    if ((state.isExecuting || state.calibrating) && !forceImmediate) return null;
    const rect = getActiveBoardRect();
    if (!rect) return null;

    renderOverlay();

    let board = tryReadDomBoard(rect);
    if (!board) {
      board = await tryReadVisionBoard(rect);
    }
    if (!board) return null;

    const hash = board.join(",");
    if (forceImmediate) {
      state.stableHash = hash;
      state.lastBoardHash = hash;
      state.stableCount = 2;
      chrome.runtime.sendMessage({ type: "BOARD_SCANNED", board, mode: state.detectMode, force: true });
      return board;
    }

    if (hash === state.lastBoardHash) {
      state.stableCount++;
    } else {
      state.lastBoardHash = hash;
      state.stableCount = 1;
    }

    if (state.stableCount === 2 && hash !== state.stableHash) {
      state.stableHash = hash;
      chrome.runtime.sendMessage({ type: "BOARD_SCANNED", board, mode: state.detectMode });
    }
    return board;
  }

  async function executeMoveWithTrustedClick(path) {
    const rect = getActiveBoardRect();
    if (!rect || !path || path.length < 2 || state.isExecuting) return { ok: false, error: "ยังไม่พร้อมเดิน" };

    state.isExecuting = true;
    const cellW = rect.width / 8;
    const cellH = rect.height / 8;

    const points = path.map((sqIdx) => {
      let r = sqIdx >> 3;
      let col = sqIdx & 7;
      if (state.mySide === -1) {
        r = 7 - r;
        col = 7 - col;
      }
      const jitterX = (Math.random() - 0.5) * cellW * 0.12;
      const jitterY = (Math.random() - 0.5) * cellH * 0.12;
      return {
        x: rect.left + (col + 0.5) * cellW + jitterX,
        y: rect.top + (r + 0.5) * cellH + jitterY
      };
    });

    try {
      const res = await chrome.runtime.sendMessage({
        type: "TRUSTED_CLICK_SEQUENCE",
        points
      });
      await new Promise(r => setTimeout(r, 350));
      state.currentHint = null;
      state.stableHash = "";
      renderOverlay();
      return res || { ok: true };
    } finally {
      state.isExecuting = false;
    }
  }

  function startAutoLoop() {
    ensureOverlay();
    if (!state.scanTimer) {
      state.scanTimer = setInterval(() => scanBoardOnce(false), 260);
    }
    // ใช้ MutationObserver จับความเปลี่ยนแปลงของตัวหมากบน DOM ทันที
    if (!state.observer) {
      state.observer = new MutationObserver(() => {
        if (state.autoScan && !state.isExecuting) {
          scanBoardOnce(false);
        }
      });
      state.observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class", "style", "data-piece"]
      });
    }
    scanBoardOnce(true);
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg) return;
    if (msg.type === "START_CALIBRATION") {
      startCalibration();
      sendResponse({ ok: true });
    } else if (msg.type === "RESET_CALIBRATION") {
      state.manualBoardRectNorm = null;
      chrome.storage.local.remove("draughtsBoardNorm");
      renderOverlay();
      scanBoardOnce(true);
      sendResponse({ ok: true });
    } else if (msg.type === "SET_AUTO_SCAN") {
      state.autoScan = !!msg.enabled;
      if (msg.mySide !== undefined) state.mySide = msg.mySide;
      state.stableHash = "";
      if (state.autoScan) {
        startAutoLoop();
      } else if (state.scanTimer) {
        clearInterval(state.scanTimer);
        state.scanTimer = null;
      }
      sendResponse({ ok: true, boardFound: !!getActiveBoardRect() });
    } else if (msg.type === "SCAN_NOW") {
      if (msg.mySide !== undefined) state.mySide = msg.mySide;
      scanBoardOnce(true).then(b => sendResponse({ ok: !!b, board: b, mode: state.detectMode }));
      return true;
    } else if (msg.type === "SHOW_HINT") {
      state.currentHint = msg.move || null;
      ensureOverlay();
      sendResponse({ ok: true });
    } else if (msg.type === "EXECUTE_MOVE") {
      state.currentHint = msg.move || null;
      renderOverlay();
      executeMoveWithTrustedClick(msg.move ? msg.move.path : null).then(sendResponse);
      return true;
    } else if (msg.type === "GET_STATUS") {
      const rect = getActiveBoardRect();
      sendResponse({
        ok: true,
        boardFound: !!rect,
        boardSource: rect ? rect.source : null,
        autoScan: state.autoScan,
        detectMode: state.detectMode
      });
    }
  });

  // เริ่มเชื่อมต่อและแสดงกรอบกระดานอัตโนมัติทันทีที่เปิดหน้า draughts.io
  setTimeout(() => {
    if (getActiveBoardRect()) {
      ensureOverlay();
    }
  }, 800);
})();
