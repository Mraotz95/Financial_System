# Architecture & Developer Guide

เอกสารนี้อธิบายโครงสร้างข้อมูลและ API ภายในสำหรับนำไปพัฒนาต่อยอดในอนาคต

## 1. โครงสร้าง Google Sheets

### ชีตข้อมูลธุรกรรม
1. **`รายรับ`** (`SHEET_HEADERS.INCOME`):
   - `ID`, `วันที่`, `หมวดหมู่รายรับ`, `รายละเอียด`, `ช่องทางรับเงิน`, `จำนวนเงิน`, `บันทึกเมื่อ`, `อัปเดตล่าสุด`
2. **ชีตรายจ่ายแยกตามหมวดหมู่** (`SHEET_HEADERS.EXPENSE_BUCKET`):
   - ชีตเริ่มต้น: `เงินเก็บ`, `ค่าใช้กับลูก`, `ค่าใช้กับรถ`, `ค่าโทรศัพท์และค่าเน็ต`, `ค่าน้ำ-ไฟฟ้า`, `ค่าผ่อนของ`, `ค่าของใช้ในบ้าน`, `ค่าใช้กินใช้อยู่`, `อื่นๆ`
   - คอลัมน์: `ID`, `วันที่`, `ประเภท` (`เติมงบ` | `จ่ายออก`), `หมวดย่อย`, `รายละเอียด`, `ช่องทางชำระ`, `จำนวนเงิน`, `ยอดคงเหลือในหมวด`, `บันทึกเมื่อ`, `อัปเดตล่าสุด`
   - ทุกครั้งที่มีการเพิ่ม/แก้ไข/ลบ ระบบจะเรียก `SheetService.recalculateBucketBalances(sheet)` เพื่อเรียงลำดับตามวันที่และคำนวณ `ยอดคงเหลือในหมวด` ใหม่ทั้งหมด

### ชีตระบบและตั้งค่า
3. **`ตั้งค่า_หมวดหมู่`**: เก็บรายการหมวดหมู่, ชื่อชีต, สี, งบประมาณรายเดือน (`MonthlyBudget`), และธง `IsSavings`
4. **`ตั้งค่า_ตัวเลือก`**: เก็บตัวเลือก Dropdown แบ่งตาม `Group`:
   - `SUBCATEGORY` (ผูกกับ `ParentCategory`)
   - `PAYMENT_METHOD` (`ParentCategory = ALL`)
   - `INCOME_CATEGORY` (`ParentCategory = ALL`)
5. **`รายการประจำ`**: เก็บ Template รายการประจำรายเดือนและ `LastRecordedMonth` (`YYYY-MM`)
6. **`Log`**: เก็บประวัติการดำเนินการ (`CREATE`, `UPDATE`, `DELETE`, `ALLOCATE`, `SETTINGS`, `INIT`) พร้อมข้อมูล `BeforeJSON` และ `AfterJSON`

---

## 2. Backend API (`Code.gs` -> `FinanceService.gs`)

| ฟังก์ชัน | หน้าที่ |
| --- | --- |
| `setupSystem()` | สร้างชีตและข้อมูลเริ่มต้นทั้งหมด |
| `apiGetBootstrap()` | ดึงหมวดหมู่, ตัวเลือก Dropdown, URL ชีต, วันที่ปัจจุบัน |
| `apiGetDashboard(filter)` | คำนวณ KPI, ยอดคงเหลือแต่ละชีต, % งบประมาณ, รายการล่าสุด |
| `apiGetSheetTransactions(sheetName, filter)` | ดึงรายการและยอดรวมของชีตที่ระบุ |
| `apiAddTransaction(payload)` | เพิ่มรายรับ / เติมงบ / จ่ายออก (ใช้ `LockService`) |
| `apiUpdateTransaction(payload)` | แก้ไขรายการ + คำนวณยอดคงเหลือใหม่ + บันทึก Log |
| `apiDeleteTransaction(sheetName, id)` | ลบรายการ + คำนวณยอดคงเหลือใหม่ + บันทึก Log |
| `apiSaveCategory(payload)` | เพิ่ม/แก้ไขหมวดหมู่และงบประมาณ (สร้างชีตใหม่ให้อัตโนมัติ) |
| `apiSaveDropdownOption(payload)` | เพิ่ม/แก้ไขตัวเลือก Dropdown |
| `apiDeleteDropdownOption(optionId)` | ลบตัวเลือก Dropdown |
| `apiGetRecurringList()` | ดึงรายการประจำและเช็กสถานะเดือนปัจจุบัน |
| `apiSaveRecurringItem(payload)` | เพิ่ม/แก้ไขรายการประจำ |
| `apiDeleteRecurringItem(templateId)` | ลบรายการประจำ |
| `apiExecuteRecurringItem(templateId, date)` | บันทึกรายการประจำลงชีตจริงในคลิกเดียว |
| `apiGetAuditLogs(limit)` | ดึงประวัติ Audit Log ล่าสุด |

---

## 3. แนวทางต่อยอดในอนาคต
- **แนบสลิป/ใบเสร็จ:** เพิ่มฟังก์ชันอัปโหลดไฟล์ Base64 ขึ้น Google Drive แล้วเก็บ URL ลงคอลัมน์เพิ่มในชีต
- **แจ้งเตือน LINE / Telegram:** เพิ่ม Trigger รายวันใน `Code.gs` เพื่อตรวจสอบ `รายการประจำ` ที่ถึงกำหนด `DueDay` หรือหมวดหมู่ที่ใช้จ่ายเกิน 80% ของงบ
- **Import/Export CSV:** เพิ่มปุ่มส่งออกรายงานรายเดือนเป็น CSV/PDF จากหน้า Dashboard
