# Makhos AI Pro v5.0 (หมากฮอสไทย AI Engine)

ส่วนขยายสำหรับ Chrome / Edge / Brave (Manifest V3) ช่วยวิเคราะห์และคำนวณตาเดินหมากฮอสไทย 8×8 ใน Side Panel สามารถเปิดเล่นคู่กับทุกเว็บไซต์ได้ทันทีโดยไม่ต้องสแกนหน้าจอ

## โครงสร้างไฟล์
- `manifest.json` — การตั้งค่าส่วนขยาย (Manifest V3)
- `background.js` — Service Worker เปิดหน้าต่าง Side Panel
- `sidepanel.html` — หน้าต่างกระดานและแผงควบคุม
- `sidepanel.js` — จัดการกติกา, การเดินหมาก และวาดลูกศรแนะนำ
- `engine.worker.js` — เอนจินคำนวณ (PVS + 64-bit Zobrist + Killer/History + Quiescence)
- `gemini.js` — ตัวช่วยตัดสินใจเสริมผ่าน Google Gemini API

## วิธีติดตั้ง
1. แตกไฟล์ `makhos-helper-v5.0.zip` (หรือใช้โฟลเดอร์ `makhos-helper-v5.0` ที่สร้างขึ้น)
2. เปิดหน้า `chrome://extensions` แล้วเปิด **Developer mode**
3. กด **Load unpacked** และเลือกโฟลเดอร์ `makhos-helper-v5.0`
