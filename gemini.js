// gemini.js - Optional Gemini API Hybrid Evaluator for Close Positions

window.MakHosGemini = (() => {
  const PIECE_CHAR = {
    0: '.',
    1: 'w', // เบี้ยเรา (My Man)
    2: 'W', // ฮอสเรา (My King)
    '-1': 'b', // เบี้ยคู่แข่ง (Opp Man)
    '-2': 'B'  // ฮอสคู่แข่ง (Opp King)
  };

  function boardToAscii(board) {
    let lines = ['  0 1 2 3 4 5 6 7'];
    for (let r = 0; r < 8; r++) {
      let rowStr = `${r} `;
      for (let c = 0; c < 8; c++) {
        rowStr += (PIECE_CHAR[board[r * 8 + c]] || '.') + ' ';
      }
      lines.push(rowStr.trimEnd());
    }
    return lines.join('\n');
  }

  function formatMove(move) {
    return move.path.map(([r, c]) => `(${r},${c})`).join(' -> ');
  }

  async function chooseHybridMove(board, topMoves, settings) {
    if (!settings?.hybridMode || !settings?.apiKey || !topMoves || topMoves.length < 2) {
      return {
        selectedMove: topMoves?.[0]?.move || null,
        selectedIndex: 0,
        usedGemini: false,
        reason: ''
      };
    }

    // Only invoke Gemini when top 2 candidate moves are close in PVS score (within 40 cp)
    const diff = Math.abs(topMoves[0].score - topMoves[1].score);
    if (diff > 40) {
      return {
        selectedMove: topMoves[0].move,
        selectedIndex: 0,
        usedGemini: false,
        reason: 'ตาเดินนำขาด (ใช้ผลจาก PVS โดยตรง)'
      };
    }

    const candidatesText = topMoves
      .map((item, idx) => `Option ${idx}: ${formatMove(item.move)} (PVS Score: ${item.score})`)
      .join('\n');

    const prompt = `คุณคือเซียนหมากฮอสไทย (Thai Checkers 8x8) กำลังช่วยเลือกตาเดินที่ดีที่สุดในจังหวะที่คะแนนสูสี
สัญลักษณ์กระดาน: w = เบี้ยเรา (เดินขึ้นแถว 0), W = ฮอสเรา (เดินทแยงยาวได้), b = เบี้ยคู่แข่ง (เดินลงแถว 7), B = ฮอสคู่แข่ง, . = ช่องว่าง

กระดานปัจจุบัน:
${boardToAscii(board)}

ตัวเลือกตาเดินสูสีจากเอนจิน PVS:
${candidatesText}

จงเลือก Option ที่ได้เปรียบเชิงตำแหน่ง คุมเส้นทแยงยาว หรือเตรียมเข้าฮอสได้ดีที่สุด ตอบเป็น JSON เท่านั้นในรูปแบบ:
{"chosenIndex": 0, "reason": "เหตุผลสั้นๆ ภาษาไทยไม่เกิน 1 ประโยค"}`;

    try {
      const response = await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          {
            type: 'GEMINI_HYBRID_EVAL',
            payload: { apiKey: settings.apiKey, prompt }
          },
          (res) => resolve(res || { error: 'No response' })
        );
      });

      if (response.error) {
        throw new Error(response.error);
      }

      const parsed = JSON.parse(response.rawText);
      const idx = Number.isInteger(parsed.chosenIndex) && topMoves[parsed.chosenIndex]
        ? parsed.chosenIndex
        : 0;

      return {
        selectedMove: topMoves[idx].move,
        selectedIndex: idx,
        usedGemini: true,
        reason: parsed.reason || 'Gemini เลือกตาเดินที่คุมตำแหน่งดีกว่า'
      };
    } catch (err) {
      return {
        selectedMove: topMoves[0].move,
        selectedIndex: 0,
        usedGemini: false,
        reason: `Hybrid fallback (${err.message})`
      };
    }
  }

  return { chooseHybridMove, formatMove };
})();
