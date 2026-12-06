# Mak-Hos Helper v8.0 (Gameindy Edition)

ส่วนขยาย Chrome สำหรับวิเคราะห์หมากฮอสไทยบน `play.gameindy.com/makhos/`

## โครงสร้างไฟล์
- `manifest.json`: ตั้งค่า Chrome Extension (Manifest V3)
- `worker.js`: เอนจินคำนวณหมากฮอสไทยแบบ PVS (Principal Variation Search) + Zobrist Hashing ทำงานแยกใน Web Worker
- `gemini.js`: ส่วนเชื่อมต่อ Gemini API (ไม่บังคับ) สำหรับโหมด Hybrid ช่วยตัดสินใจเมื่อคะแนนสูสี
- `content.js` & `styles.css`: ระบบล็อกกรอบกระดาน (Board Frame Locker), สแกนกระดาน และวาดลูกศรชี้ตาเดิน
- `background.js`: Service Worker สำหรับจับภาพกรอบกระดานและเชื่อมต่อ API
- `popup.html` & `popup.js`: หน้าตั้งค่าความลึกและ Gemini API Key

## วิธีติดตั้ง
1. แตกไฟล์ `makhos-helper-v8.0.zip` ออกมาเป็นโฟลเดอร์ `makhos-helper-v8.0`
2. เปิด Chrome ไปที่ `chrome://extensions`
3. เปิด **Developer mode** (มุมขวาบน)
4. กด **Load unpacked** แล้วเลือกโฟลเดอร์ `makhos-helper-v8.0`
5. เปิดเกมที่ `https://play.gameindy.com/makhos/` กด **🎯 ล็อกกรอบกระดาน** ลากคลุมกระดาน 8×8 ครั้งแรก แล้วใช้งานได้ทันที
