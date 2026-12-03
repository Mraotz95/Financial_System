# ระบบบันทึกรายรับ-รายจ่ายส่วนตัว (Google Apps Script + Google Sheets)

เว็บแอปพลิเคชันสำหรับจัดเก็บรายรับ-รายจ่ายแบบแยกชีตตามหมวดหมู่ พร้อมระบบ **แบ่งงบเข้าซอง/ชีต (Bucket Allocation)**, **Dashboard สรุปยอดและกราฟ**, **งบประมาณรายเดือน**, **รายการประจำ**, **จัดการตัวเลือก Dropdown**, และ **Audit Log** รองรับทั้งคอมพิวเตอร์และมือถือ (Responsive)

---

## โครงสร้างไฟล์ในโปรเจกต์

```text
ระบบรายรับ-รายจ่าย/
├── src/
│   ├── appsscript.json      # Manifest ของ Google Apps Script (V8, Asia/Bangkok)
│   ├── Config.gs            # ค่าเริ่มต้นหมวดหมู่, ชื่อชีต, โครงสร้างคอลัมน์, ตัวเลือก Dropdown
│   ├── SheetService.gs      # การเชื่อมต่อ Sheets, สร้างชีตอัตโนมัติ, LockService, Audit Log
│   ├── FinanceService.gs    # Business logic (รายรับ, เติมงบ/จ่ายออก, Dashboard, Recurring)
│   ├── Code.gs              # doGet(), include(), Public API สำหรับเรียกจากหน้าเว็บ
│   ├── index.html           # โครงสร้างหน้าเว็บ Responsive (Tailwind CSS + Chart.js)
│   ├── styles.html          # CSS เพิ่มเติม
│   └── app.html             # Client-side JavaScript
├── .clasp.json.example      # ตัวอย่างไฟล์ตั้งค่า clasp
├── .claspignore
├── package.json             # npm scripts สำหรับ clasp
├── README.md                # คู่มือการติดตั้งและใช้งาน
└── ARCHITECTURE.md          # เอกสารสถาปัตยกรรมระบบสำหรับต่อยอด
```

---

## วิธีติดตั้งและ Deploy

คุณสามารถเลือกทำได้ **2 วิธี** ตามความสะดวก:

### วิธีที่ 1: ใช้ `clasp` จากเครื่องโดยตรง (แนะนำ — เร็วและแก้ไขต่อยอดง่าย)
เครื่องของคุณมี `clasp` ติดตั้งอยู่แล้ว สามารถทำตามขั้นตอนนี้ได้เลย:

1. **ล็อกอิน Google Account ผ่าน `clasp`** (เปิด Browser เพื่ออนุญาตสิทธิ์):
   ```powershell
   npm run clasp:login
   ```
   *(หมายเหตุ: ต้องเปิดใช้งาน Google Apps Script API ที่ https://script.google.com/home/usersettings ก่อน)*

2. **สร้าง Google Sheet + Apps Script โปรเจกต์ใหม่**:
   ```powershell
   npm run clasp:create
   ```
   คำสั่งนี้จะสร้างไฟล์ `.clasp.json` ให้อัตโนมัติ (หรือหากมี Google Sheet อยู่แล้ว ให้คัดลอก `.clasp.json.example` เป็น `.clasp.json` แล้วใส่ `scriptId` ของคุณ)

3. **ส่งโค้ดขึ้น Google Apps Script**:
   ```powershell
   npm run clasp:push
   ```

4. **รันฟังก์ชัน `setupSystem` ครั้งแรก** (เพื่อสร้างชีตทั้งหมดอัตโนมัติ):
   - รัน `npm run clasp:open` เพื่อเปิดหน้า GAS Editor
   - เลือกฟังก์ชัน `setupSystem` ด้านบนแล้วกด **Run** (และกดอนุญาตสิทธิ์เข้าถึง Google Sheets)

5. **Deploy เป็น Web App**:
   ```powershell
   npm run clasp:deploy
   ```
   หรือกด **Deploy > New deployment > Web app** ใน GAS Editor โดยตั้งค่า:
   - **Execute as:** `Me`
   - **Who has access:** `Only myself` (สำหรับใช้งานคนเดียว)

---

### วิธีที่ 2: Copy-Paste ลง Google Apps Script Editor ด้วยตนเอง
1. สร้าง **Google Sheet** ใหม่บน Google Drive
2. ไปที่เมนู **Extensions (ส่วนขยาย) > Apps Script**
3. สร้างไฟล์ใน Apps Script Editor ให้ครบตามโฟลเดอร์ `src/`:
   - ไฟล์สคริปต์ (`.gs`): `Config`, `SheetService`, `FinanceService`, `Code`
   - ไฟล์ HTML (`.html`): `index`, `styles`, `app`
   - *(หากต้องการตั้งค่า Manifest ให้เปิด Project Settings > ติ๊ก "Show appsscript.json manifest file in editor" แล้วนำเนื้อหาจาก `src/appsscript.json` ไปวาง)*
4. กด **Save** แล้วเลือกฟังก์ชัน `setupSystem` > กด **Run** เพื่อสร้างชีตทั้งหมดอัตโนมัติ
5. กด **Deploy > New deployment > Web app** (Execute as: `Me`, Who has access: `Only myself`) เพื่อรับ URL สำหรับใช้งานทั้งบนคอมพิวเตอร์และมือถือ

---

## แนวคิดการทำงานของระบบ (Bucket / Envelope)
1. **บันทึกรายรับ** ใน `ชีตรายรับ` (เช่น เงินเดือน 30,000 บาท)
2. **เติมงบเข้าหมวด** (ปุ่ม `+ แบ่งงบเข้าหมวด`) เพื่อจัดสรรเงินจากรายรับเข้าไปยังชีตหมวดหมู่ เช่น แบ่งเข้า `ค่าใช้กับรถ` 5,000 บาท
3. **บันทึกจ่ายออก** ในชีตหมวดหมู่นั้น เช่น จ่าย `ค่าน้ำมัน` 800 บาท ระบบจะหักจากยอดคงเหลือในชีต `ค่าใช้กับรถ` เหลือ 4,200 บาท
4. **เงินเก็บ** เมื่อเติมงบเข้าชีต `เงินเก็บ` ระบบจะหักออกจาก "รายรับรอจัดสรร" และนำไปแสดงเป็น **เงินเก็บสะสม** บน Dashboard
5. **ทุกการเพิ่ม/แก้ไข/ลบ** จะถูกบันทึกลงชีต `Log` อัตโนมัติ และคำนวณยอดคงเหลือสะสมในชีตให้ถูกต้องเสมอ
