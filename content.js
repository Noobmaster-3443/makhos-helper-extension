// content.js - Gameindy Mak-Hos Board Locker, Vision Scanner & SVG Move Overlay

(() => {
  if (window.__MAKHOS_HELPER_LOADED__) return;
  window.__MAKHOS_HELPER_LOADED__ = true;

  const EMPTY = 0;
  const MY_MAN = 1;
  const MY_KING = 2;
  const OPP_MAN = -1;
  const OPP_KING = -2;

  const DEFAULT_SETTINGS = {
    boardRect: null, // { left, top, width, height } in viewport CSS pixels
    mySideColor: 'light', // 'light' | 'dark'
    parityMode: 'odd', // 'odd' ((r+c)%2===1) | 'even' ((r+c)%2===0)
    maxDepth: 9,
    hybridMode: false,
    apiKey: '',
    autoWatch: false
  };

  let settings = { ...DEFAULT_SETTINGS };
  let boardState = createInitialBoard();
  let currentBestMove = null;
  let engineWorker = null;
  let reqCounter = 0;
  const pendingReqs = new Map();
  let autoWatchTimer = null;
  let lastBoardSignature = '';

  function createInitialBoard(parity = 'odd') {
    const b = new Array(64).fill(EMPTY);
    const modTarget = parity === 'odd' ? 1 : 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if ((r + c) % 2 !== modTarget) continue;
        if (r <= 1) b[r * 8 + c] = OPP_MAN;
        else if (r >= 6) b[r * 8 + c] = MY_MAN;
      }
    }
    return b;
  }

  // Load saved settings
  chrome.storage.local.get(DEFAULT_SETTINGS, (items) => {
    settings = { ...DEFAULT_SETTINGS, ...items };
    boardState = createInitialBoard(settings.parityMode);
    initWorker();
    buildUI();
    renderMiniBoard();
    updateOverlayPosition();
    if (settings.autoWatch) startAutoWatch();
  });

  chrome.storage.onChanged.addListener((changes) => {
    for (const [k, { newValue }] of Object.entries(changes)) {
      settings[k] = newValue;
    }
    if (changes.autoWatch) {
      if (settings.autoWatch) startAutoWatch();
      else stopAutoWatch();
    }
    updateStatusBadge();
  });

  // Initialize PVS + Zobrist Web Worker via Blob URL (CSP/Cross-Origin safe in MV3)
  async function initWorker() {
    try {
      const workerUrl = chrome.runtime.getURL('worker.js');
      const resp = await fetch(workerUrl);
      const code = await resp.text();
      const blob = new Blob([code], { type: 'application/javascript' });
      engineWorker = new Worker(URL.createObjectURL(blob));
      engineWorker.onmessage = (e) => {
        const { id, result } = e.data;
        const resolver = pendingReqs.get(id);
        if (resolver) {
          pendingReqs.delete(id);
          resolver(result);
        }
      };
    } catch (err) {
      console.error('[MakHos Helper] Worker init error:', err);
    }
  }

  function analyzeInWorker(board, maxDepth) {
    return new Promise((resolve) => {
      if (!engineWorker) {
        resolve(null);
        return;
      }
      // Normalize parity to odd for worker if board uses even parity
      let normalized = board.slice();
      if (settings.parityMode === 'even') {
        normalized = new Array(64).fill(EMPTY);
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            const shiftedC = (c + 1) % 8;
            normalized[r * 8 + shiftedC] = board[r * 8 + c];
          }
        }
      }

      const id = ++reqCounter;
      pendingReqs.set(id, (res) => {
        if (res && settings.parityMode === 'even') {
          const unshiftMove = (m) => ({
            ...m,
            path: m.path.map(([r, c]) => [r, (c + 7) % 8])
          });
          if (res.bestMove) res.bestMove = unshiftMove(res.bestMove);
          if (res.topMoves) {
            res.topMoves = res.topMoves.map((tm) => ({ ...tm, move: unshiftMove(tm.move) }));
          }
        }
        resolve(res);
      });

      engineWorker.postMessage({
        id,
        type: 'ANALYZE',
        board: normalized,
        maxDepth: Number(maxDepth) || 9,
        timeLimitMs: 1200
      });
    });
  }

  // Build Floating HUD & Board Overlay
  function buildUI() {
    // 1. SVG Arrow Overlay positioned over the locked board
    const overlay = document.createElement('div');
    overlay.id = 'makhos-board-overlay';
    overlay.innerHTML = `<svg id="makhos-svg" viewBox="0 0 800 800" preserveAspectRatio="none"></svg>`;
    document.body.appendChild(overlay);

    // 2. Floating HUD Panel
    const hud = document.createElement('div');
    hud.id = 'makhos-hud';
    hud.innerHTML = `
      <div class="mh-header" id="mh-drag-handle">
        <div class="mh-title">♟️ Mak-Hos Helper <span class="mh-ver">v8.0</span></div>
        <button class="mh-icon-btn" id="mh-toggle-btn" title="ย่อ/ขยาย">−</button>
      </div>
      <div class="mh-body" id="mh-body">
        <div class="mh-status-row">
          <span id="mh-lock-status" class="mh-badge mh-badge-warn">ยังไม่ล็อกกรอบกระดาน</span>
          <span id="mh-mode-status" class="mh-badge mh-badge-info">PVS+Zobrist</span>
        </div>

        <div class="mh-btn-group">
          <button id="mh-btn-lock" class="mh-btn mh-btn-primary">🎯 ล็อกกรอบกระดาน</button>
          <button id="mh-btn-scan" class="mh-btn mh-btn-accent">🔍 สแกน & หาตาเดิน</button>
        </div>

        <div class="mh-controls-row">
          <label class="mh-select-label">
            สีหมากเรา:
            <select id="mh-side-color" class="mh-select">
              <option value="light">หมากขาว/สว่าง</option>
              <option value="dark">หมากดำ/เข้ม</option>
            </select>
          </label>
          <label class="mh-select-label">
            ช่องเดิน:
            <select id="mh-parity" class="mh-select">
              <option value="odd">มุมซ้ายบนสว่าง (มาตรฐาน)</option>
              <option value="even">มุมซ้ายบนมืด</option>
            </select>
          </label>
        </div>

        <div class="mh-controls-row">
          <label class="mh-check-label">
            <input type="checkbox" id="mh-autowatch" /> โหมดติดตามอัตโนมัติ (Auto)
          </label>
          <button id="mh-btn-reset" class="mh-btn-sm" title="ตั้งกระดานเริ่มต้น">รีเซ็ตกระดาน</button>
        </div>

        <div class="mh-miniboard-wrap">
          <div class="mh-miniboard-tip">คลิกช่องบนกระดานจำลองเพื่อปรับแก้ตัวหมากได้ทันที:</div>
          <div id="mh-miniboard" class="mh-miniboard"></div>
        </div>

        <div id="mh-result-box" class="mh-result-box">
          กด <b>"🎯 ล็อกกรอบกระดาน"</b> ลากคลุมกระดานหมากฮอสครั้งแรก จากนั้นกด <b>"🔍 สแกน & หาตาเดิน"</b>
        </div>
      </div>
    `;
    document.body.appendChild(hud);

    // Populate saved controls
    const sideSel = document.getElementById('mh-side-color');
    const paritySel = document.getElementById('mh-parity');
    const autoChk = document.getElementById('mh-autowatch');
    sideSel.value = settings.mySideColor;
    paritySel.value = settings.parityMode;
    autoChk.checked = settings.autoWatch;
    updateStatusBadge();

    // Events
    document.getElementById('mh-toggle-btn').addEventListener('click', () => {
      const body = document.getElementById('mh-body');
      const btn = document.getElementById('mh-toggle-btn');
      const hidden = body.style.display === 'none';
      body.style.display = hidden ? 'block' : 'none';
      btn.textContent = hidden ? '−' : '+';
    });

    sideSel.addEventListener('change', (e) => {
      settings.mySideColor = e.target.value;
      chrome.storage.local.set({ mySideColor: settings.mySideColor });
    });

    paritySel.addEventListener('change', (e) => {
      settings.parityMode = e.target.value;
      chrome.storage.local.set({ parityMode: settings.parityMode });
      boardState = createInitialBoard(settings.parityMode);
      renderMiniBoard();
    });

    autoChk.addEventListener('change', (e) => {
      settings.autoWatch = e.target.checked;
      chrome.storage.local.set({ autoWatch: settings.autoWatch });
      if (settings.autoWatch) startAutoWatch();
      else stopAutoWatch();
    });

    document.getElementById('mh-btn-reset').addEventListener('click', () => {
      boardState = createInitialBoard(settings.parityMode);
      currentBestMove = null;
      clearSvgOverlay();
      renderMiniBoard();
      runAnalysisOnly();
    });

    document.getElementById('mh-btn-lock').addEventListener('click', startBoardCalibration);
    document.getElementById('mh-btn-scan').addEventListener('click', () => scanAndAnalyze(true));

    makeDraggable(hud, document.getElementById('mh-drag-handle'));
    window.addEventListener('resize', updateOverlayPosition);
    window.addEventListener('scroll', updateOverlayPosition, true);
  }

  function updateStatusBadge() {
    const lockEl = document.getElementById('mh-lock-status');
    const modeEl = document.getElementById('mh-mode-status');
    if (lockEl) {
      if (settings.boardRect) {
        lockEl.textContent = `ล็อกกระดานแล้ว (${Math.round(settings.boardRect.width)}×${Math.round(settings.boardRect.height)})`;
        lockEl.className = 'mh-badge mh-badge-ok';
      } else {
        lockEl.textContent = 'ยังไม่ล็อกกรอบกระดาน';
        lockEl.className = 'mh-badge mh-badge-warn';
      }
    }
    if (modeEl) {
      modeEl.textContent = settings.hybridMode && settings.apiKey ? 'Hybrid Gemini + PVS' : `PVS+Zobrist (D${settings.maxDepth})`;
    }
  }

  function makeDraggable(el, handle) {
    let dragging = false, startX = 0, startY = 0, origLeft = 0, origTop = 0;
    handle.addEventListener('mousedown', (e) => {
      if (e.target.tagName === 'BUTTON') return;
      dragging = true;
      const rect = el.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      origLeft = rect.left;
      origTop = rect.top;
      el.style.right = 'auto';
      el.style.left = origLeft + 'px';
      el.style.top = origTop + 'px';
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      el.style.left = Math.max(0, origLeft + (e.clientX - startX)) + 'px';
      el.style.top = Math.max(0, origTop + (e.clientY - startY)) + 'px';
    });
    window.addEventListener('mouseup', () => { dragging = false; });
  }

  // Interactive Board Frame Locker
  function startBoardCalibration() {
    const existing = document.getElementById('makhos-calibrator');
    if (existing) existing.remove();

    const cal = document.createElement('div');
    cal.id = 'makhos-calibrator';
    cal.innerHTML = `
      <div class="mh-cal-banner">
        ลากเมาส์คลุมกรอบกระดานหมากฮอส 8×8 (จากมุมซ้ายบนถึงมุมขวาล่างของตาราง) — กด ESC เพื่อยกเลิก
      </div>
      <div id="mh-cal-box" class="mh-cal-box"></div>
    `;
    document.body.appendChild(cal);

    const box = document.getElementById('mh-cal-box');
    // Build 8x8 grid preview inside selection box
    for (let i = 0; i < 64; i++) {
      const cell = document.createElement('div');
      cell.className = 'mh-cal-cell';
      box.appendChild(cell);
    }

    let isDown = false, sx = 0, sy = 0;

    const cleanup = () => {
      window.removeEventListener('keydown', onKey);
      cal.remove();
    };

    const onKey = (e) => {
      if (e.key === 'Escape') cleanup();
    };
    window.addEventListener('keydown', onKey);

    cal.addEventListener('mousedown', (e) => {
      isDown = true;
      sx = e.clientX;
      sy = e.clientY;
      box.style.display = 'grid';
      box.style.left = sx + 'px';
      box.style.top = sy + 'px';
      box.style.width = '0px';
      box.style.height = '0px';
    });

    cal.addEventListener('mousemove', (e) => {
      if (!isDown) return;
      const left = Math.min(sx, e.clientX);
      const top = Math.min(sy, e.clientY);
      const width = Math.abs(e.clientX - sx);
      const height = Math.abs(e.clientY - sy);
      box.style.left = left + 'px';
      box.style.top = top + 'px';
      box.style.width = width + 'px';
      box.style.height = height + 'px';
    });

    cal.addEventListener('mouseup', (e) => {
      if (!isDown) return;
      isDown = false;
      const left = Math.min(sx, e.clientX);
      const top = Math.min(sy, e.clientY);
      const width = Math.abs(e.clientX - sx);
      const height = Math.abs(e.clientY - sy);
      cleanup();

      if (width > 60 && height > 60) {
        settings.boardRect = { left, top, width, height };
        chrome.storage.local.set({ boardRect: settings.boardRect });
        updateStatusBadge();
        updateOverlayPosition();
        setResultHtml('✅ <b>ล็อกกรอบกระดานสำเร็จ!</b> กำลังสแกนตำแหน่งหมาก...');
        scanAndAnalyze(true);
      }
    });
  }

  function updateOverlayPosition() {
    const overlay = document.getElementById('makhos-board-overlay');
    if (!overlay) return;
    if (!settings.boardRect) {
      overlay.style.display = 'none';
      return;
    }
    const { left, top, width, height } = settings.boardRect;
    overlay.style.display = 'block';
    overlay.style.left = left + 'px';
    overlay.style.top = top + 'px';
    overlay.style.width = width + 'px';
    overlay.style.height = height + 'px';
  }

  // Capture & Parse Board State from Locked Rectangle
  async function scanAndAnalyze(forceRun = false) {
    if (!settings.boardRect) {
      // If user hasn't locked board yet, analyze current mini-board state
      await runAnalysisOnly();
      return;
    }

    const capRes = await new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: 'CAPTURE_TAB' }, (res) => resolve(res || {}));
    });

    if (!capRes.dataUrl) {
      if (forceRun) {
        setResultHtml('⚠️ อ่านภาพหน้าจอไม่สำเร็จ ใช้กระดานจำลองวิเคราะห์แทน...');
        await runAnalysisOnly();
      }
      return;
    }

    const img = new Image();
    img.src = capRes.dataUrl;
    await new Promise((r) => { img.onload = r; });

    const dpr = window.devicePixelRatio || 1;
    const { left, top, width, height } = settings.boardRect;

    const canvas = document.createElement('canvas');
    const cw = Math.max(160, Math.round(width * dpr));
    const ch = Math.max(160, Math.round(height * dpr));
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(
      img,
      Math.round(left * dpr),
      Math.round(top * dpr),
      Math.round(width * dpr),
      Math.round(height * dpr),
      0,
      0,
      cw,
      ch
    );

    const parsedBoard = detectPiecesFromCanvas(ctx, cw, ch);
    const sig = parsedBoard.join(',');

    if (!forceRun && sig === lastBoardSignature) {
      return; // No board change in Auto-Watch mode
    }
    lastBoardSignature = sig;
    boardState = parsedBoard;
    renderMiniBoard();
    await runAnalysisOnly();
  }

  function detectPiecesFromCanvas(ctx, cw, ch) {
    const cellW = cw / 8;
    const cellH = ch / 8;
    const modTarget = settings.parityMode === 'odd' ? 1 : 0;
    const samples = [];

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if ((r + c) % 2 !== modTarget) continue;

        const cx = Math.round((c + 0.5) * cellW);
        const cy = Math.round((r + 0.5) * cellH);
        const rad = Math.max(2, Math.round(Math.min(cellW, cellH) * 0.16));

        // Center patch vs outer ring patch (to detect pieces & crowns)
        const centerStats = samplePatch(ctx, cx, cy, rad);
        const ringStats = sampleRing(ctx, cx, cy, Math.round(rad * 1.9));

        // Color contrast between center and outer tile background
        const colorDist = Math.hypot(
          centerStats.r - ringStats.r,
          centerStats.g - ringStats.g,
          centerStats.b - ringStats.b
        );

        samples.push({ r, c, centerStats, ringStats, colorDist });
      }
    }

    // Empty squares have very low contrast between center and outer square
    const newBoard = new Array(64).fill(EMPTY);
    for (const s of samples) {
      if (s.colorDist < 26) {
        newBoard[s.r * 8 + s.c] = EMPTY;
        continue;
      }

      const luma = 0.299 * s.centerStats.r + 0.587 * s.centerStats.g + 0.114 * s.centerStats.b;
      const isLightPiece = luma > 135;
      const isMine = settings.mySideColor === 'light' ? isLightPiece : !isLightPiece;

      // King pieces typically have higher internal variance / bright crown emblem
      const isKingPiece = s.centerStats.std > 34;

      if (isMine) {
        newBoard[s.r * 8 + s.c] = isKingPiece ? MY_KING : MY_MAN;
      } else {
        newBoard[s.r * 8 + s.c] = isKingPiece ? OPP_KING : OPP_MAN;
      }
    }

    return newBoard;
  }

  function samplePatch(ctx, cx, cy, rad) {
    const data = ctx.getImageData(
      Math.max(0, cx - rad),
      Math.max(0, cy - rad),
      rad * 2 + 1,
      rad * 2 + 1
    ).data;
    let r = 0, g = 0, b = 0, lumaSum = 0, lumaSq = 0;
    const count = data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      lumaSum += l;
      lumaSq += l * l;
    }
    const meanLuma = lumaSum / count;
    const variance = Math.max(0, lumaSq / count - meanLuma * meanLuma);
    return {
      r: r / count,
      g: g / count,
      b: b / count,
      std: Math.sqrt(variance)
    };
  }

  function sampleRing(ctx, cx, cy, dist) {
    const offsets = [
      [-dist, -dist],
      [dist, -dist],
      [-dist, dist],
      [dist, dist]
    ];
    let r = 0, g = 0, b = 0, count = 0;
    for (const [dx, dy] of offsets) {
      const px = Math.min(ctx.canvas.width - 1, Math.max(0, cx + dx));
      const py = Math.min(ctx.canvas.height - 1, Math.max(0, cy + dy));
      const d = ctx.getImageData(px, py, 1, 1).data;
      r += d[0];
      g += d[1];
      b += d[2];
      count++;
    }
    return { r: r / count, g: g / count, b: b / count };
  }

  async function runAnalysisOnly() {
    setResultHtml('⏳ กำลังคำนวณตาเดิน (PVS + Zobrist Hashing)...');
    const res = await analyzeInWorker(boardState, settings.maxDepth);

    if (!res || !res.bestMove) {
      clearSvgOverlay();
      setResultHtml('⚠️ ไม่พบตาเดินที่ถูกกฎ (ตรวจสอบตำแหน่งตัวหมากบนกระดานจำลอง)');
      return;
    }

    let chosenMove = res.bestMove;
    let chosenScore = res.topMoves[0]?.score ?? 0;
    let hybridInfo = '';

    if (window.MakHosGemini && settings.hybridMode && settings.apiKey) {
      const hybrid = await window.MakHosGemini.chooseHybridMove(
        boardState,
        res.topMoves,
        settings
      );
      if (hybrid.selectedMove) {
        chosenMove = hybrid.selectedMove;
        chosenScore = res.topMoves[hybrid.selectedIndex]?.score ?? chosenScore;
      }
      if (hybrid.usedGemini) {
        hybridInfo = `<div class="mh-gemini-note">✨ <b>Gemini Hybrid:</b> ${escapeHtml(hybrid.reason)}</div>`;
      }
    }

    currentBestMove = chosenMove;
    drawMoveArrow(chosenMove);

    const moveText = chosenMove.path.map(([r, c]) => `(${r + 1},${c + 1})`).join(' → ');
    const capText = chosenMove.captured.length > 0 ? ` | กิน ${chosenMove.captured.length} ตัว` : '';

    setResultHtml(`
      <div class="mh-best-move">แนะนำ: <b>${moveText}</b>${capText}</div>
      <div class="mh-meta">
        คะแนนประเมิน: <b>${chosenScore > 0 ? '+' + chosenScore : chosenScore}</b> |
        ลึก: <b>${res.depthReached}</b> |
        ${(res.nodes / 1000).toFixed(1)}k โหนด (${res.elapsedMs}ms)
      </div>
      ${hybridInfo}
    `);
  }

  function drawMoveArrow(move) {
    const svg = document.getElementById('makhos-svg');
    if (!svg || !move || move.path.length < 2) return;

    const pts = move.path.map(([r, c]) => ({
      x: (c + 0.5) * 100,
      y: (r + 0.5) * 100
    }));

    let svgParts = `
      <defs>
        <marker id="mh-arrowhead" markerWidth="6" markerHeight="6" refX="4.5" refY="3" orient="auto">
          <polygon points="0 0, 6 3, 0 6" fill="#10b981" />
        </marker>
      </defs>
    `;

    // Start ring
    svgParts += `<circle cx="${pts[0].x}" cy="${pts[0].y}" r="36" fill="rgba(16,185,129,0.22)" stroke="#10b981" stroke-width="6" />`;

    // Path segments
    for (let i = 0; i < pts.length - 1; i++) {
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const isLast = i === pts.length - 2;
      svgParts += `
        <line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}"
          stroke="#10b981" stroke-width="12" stroke-linecap="round"
          ${isLast ? 'marker-end="url(#mh-arrowhead)"' : ''} />
      `;
      if (!isLast) {
        svgParts += `<circle cx="${p2.x}" cy="${p2.y}" r="14" fill="#f59e0b" stroke="#0f172a" stroke-width="3" />`;
      }
    }

    // Destination ring
    const last = pts[pts.length - 1];
    svgParts += `<circle cx="${last.x}" cy="${last.y}" r="34" fill="rgba(245,158,11,0.25)" stroke="#f59e0b" stroke-width="6" stroke-dasharray="10 6" />`;

    svg.innerHTML = svgParts;
  }

  function clearSvgOverlay() {
    const svg = document.getElementById('makhos-svg');
    if (svg) svg.innerHTML = '';
  }

  // Interactive Mini-board for quick manual adjustments
  function renderMiniBoard() {
    const grid = document.getElementById('mh-miniboard');
    if (!grid) return;
    grid.innerHTML = '';
    const modTarget = settings.parityMode === 'odd' ? 1 : 0;
    const cycleOrder = [EMPTY, MY_MAN, MY_KING, OPP_MAN, OPP_KING];

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cell = document.createElement('div');
        const playable = (r + c) % 2 === modTarget;
        cell.className = 'mh-mb-cell ' + (playable ? 'mh-mb-dark' : 'mh-mb-light');

        const val = boardState[r * 8 + c];
        if (val !== EMPTY) {
          const piece = document.createElement('div');
          piece.className =
            'mh-mb-piece ' +
            (val > 0 ? 'mh-p-mine' : 'mh-p-opp') +
            (Math.abs(val) === 2 ? ' mh-p-king' : '');
          piece.textContent = Math.abs(val) === 2 ? '★' : '';
          cell.appendChild(piece);
        }

        if (playable) {
          cell.addEventListener('click', () => {
            const cur = boardState[r * 8 + c];
            const next = cycleOrder[(cycleOrder.indexOf(cur) + 1) % cycleOrder.length];
            boardState[r * 8 + c] = next;
            renderMiniBoard();
            runAnalysisOnly();
          });
        }

        grid.appendChild(cell);
      }
    }
  }

  function startAutoWatch() {
    stopAutoWatch();
    autoWatchTimer = setInterval(() => {
      if (settings.boardRect) {
        scanAndAnalyze(false);
      }
    }, 1300);
  }

  function stopAutoWatch() {
    if (autoWatchTimer) {
      clearInterval(autoWatchTimer);
      autoWatchTimer = null;
    }
  }

  function setResultHtml(html) {
    const box = document.getElementById('mh-result-box');
    if (box) box.innerHTML = html;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
})();
