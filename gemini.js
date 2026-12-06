// Gemini AI Move Advisor
(() => {
  const $ = id => document.getElementById(id);
  const cfg = { key: "", model: "gemini-flash-latest", on: false, hybrid: true };
  const sqn = i => "abcdefgh"[i & 7] + (8 - (i >> 3));

  chrome.storage.local.get(["gKey", "gModel", "gOn", "gHybrid"]).then(v => {
    cfg.key = v.gKey || "";
    cfg.model = v.gModel || cfg.model;
    cfg.on = !!v.gOn;
    cfg.hybrid = v.gHybrid !== undefined ? !!v.gHybrid : true;
    if ($("gKey")) $("gKey").value = cfg.key;
    if ($("gModel")) $("gModel").value = cfg.model;
    if ($("gOn")) $("gOn").checked = cfg.on;
    if ($("gHybrid")) $("gHybrid").checked = cfg.hybrid;
  });

  if ($("gSave")) {
    $("gSave").onclick = async () => {
      cfg.key = $("gKey").value.trim();
      cfg.model = $("gModel").value.trim() || "gemini-flash-latest";
      cfg.on = $("gOn").checked;
      cfg.hybrid = $("gHybrid").checked;
      await chrome.storage.local.set({
        gKey: cfg.key,
        gModel: cfg.model,
        gOn: cfg.on,
        gHybrid: cfg.hybrid
      });
      $("gMsg").textContent = "บันทึกการตั้งค่าแล้ว";
      setTimeout(() => ($("gMsg").textContent = ""), 2200);
    };
  }

  window.pickMove = async (board, side, moves, topEngineMoves) => {
    if (!cfg.on || !cfg.key || moves.length < 2) return null;

    // หากตัวเลือกอันดับ 1 คะแนนนำขาดอันดับ 2 เกิน 45 แต้ม ไม่ต้องเสี่ยงให้ LLM เปลี่ยนตาเดิน
    if (cfg.hybrid && topEngineMoves && topEngineMoves.length >= 2) {
      if (topEngineMoves[0].score - topEngineMoves[1].score > 45) {
        return null;
      }
    }

    const candidates = (cfg.hybrid && topEngineMoves && topEngineMoves.length >= 2)
      ? topEngineMoves.map(t => t.move)
      : moves;

    const rows = ["  abcdefgh"];
    for (let r = 0; r < 8; r++) {
      let line = (8 - r) + " ";
      for (let c = 0; c < 8; c++) {
        const p = board[r * 8 + c];
        line += p === 1 ? "w" : p === 2 ? "W" : p === -1 ? "b" : p === -2 ? "B" : (r + c) % 2 ? "." : "_";
      }
      rows.push(line);
    }

    const list = candidates.map((m, i) => {
      const scoreTag = (cfg.hybrid && topEngineMoves && topEngineMoves[i])
        ? ` (eval: ${topEngineMoves[i].score})`
        : "";
      return i + ": " + m.path.map(sqn).join(m.caps.length ? " x " : "-") + scoreTag;
    });

    const prompt =
      "You are an expert Thai checkers (Makhos) player.\n" +
      "Board 8x8, files a-h left to right, ranks 8 (top) to 1 (bottom). w=white man, W=white king, b=black man, B=black king, .=empty playable square, _=unused square.\n" +
      "White moves up (toward rank 8); black moves down. Men step/capture diagonally forward only. Kings move any distance diagonally and land directly behind the captured piece. Captures are mandatory.\n\n" +
      rows.join("\n") + "\n\n" +
      "You play " + (side === 1 ? "White" : "Black") + ". Candidate moves:\n" + list.join("\n") + "\n\n" +
      'Choose the strongest move. Reply with JSON only: {"index": <number>}';

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);

    try {
      const url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(cfg.model) + ":generateContent";
      const res = await fetch(url, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.key },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.15, responseMimeType: "application/json" }
        })
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      const text = ((data.candidates && data.candidates[0] && data.candidates[0].content.parts) || []).map(p => p.text || "").join("");
      const idx = JSON.parse(text.replace(/```json|```/g, "").trim()).index;
      if (!Number.isInteger(idx) || !candidates[idx]) throw new Error("Invalid index");
      return candidates[idx];
    } finally {
      clearTimeout(timeout);
    }
  };
})();
