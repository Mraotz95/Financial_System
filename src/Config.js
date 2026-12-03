/**
 * Config.gs
 * ค่าคงที่ โครงสร้างคอลัมน์ และข้อมูลเริ่มต้นของระบบรายรับ-รายจ่าย
 */

const APP_CONFIG = {
  APP_TITLE: 'ระบบบันทึกรายรับ-รายจ่ายส่วนตัว',
  TIMEZONE: 'Asia/Bangkok',
  SHEETS: {
    INCOME: 'รายรับ',
    CATEGORIES: 'ตั้งค่า_หมวดหมู่',
    OPTIONS: 'ตั้งค่า_ตัวเลือก',
    RECURRING: 'รายการประจำ',
    LOG: 'Log'
  }
};

const SHEET_HEADERS = {
  INCOME: [
    'ID',
    'วันที่',
    'หมวดหมู่รายรับ',
    'รายละเอียด',
    'ช่องทางรับเงิน',
    'จำนวนเงิน',
    'บันทึกเมื่อ',
    'อัปเดตล่าสุด'
  ],
  EXPENSE_BUCKET: [
    'ID',
    'วันที่',
    'ประเภท', // 'เติมงบ' | 'จ่ายออก'
    'หมวดย่อย',
    'รายละเอียด',
    'ช่องทางชำระ',
    'จำนวนเงิน',
    'ยอดคงเหลือในหมวด',
    'บันทึกเมื่อ',
    'อัปเดตล่าสุด'
  ],
  CATEGORIES: [
    'CategoryID',
    'Type', // 'EXPENSE' | 'INCOME'
    'SheetName',
    'CategoryName',
    'Icon',
    'Color',
    'MonthlyBudget',
    'IsSavings',
    'IsActive',
    'SortOrder'
  ],
  OPTIONS: [
    'OptionID',
    'Group', // 'SUBCATEGORY' | 'PAYMENT_METHOD' | 'INCOME_CATEGORY'
    'ParentCategory',
    'Label',
    'IsActive',
    'SortOrder'
  ],
  RECURRING: [
    'TemplateID',
    'Type', // 'EXPENSE' | 'ALLOCATE' | 'INCOME'
    'CategoryName',
    'Subcategory',
    'Description',
    'PaymentMethod',
    'Amount',
    'DueDay',
    'IsActive',
    'LastRecordedMonth'
  ],
  LOG: [
    'LogID',
    'Timestamp',
    'Action',
    'TargetSheet',
    'RecordID',
    'Summary',
    'BeforeJSON',
    'AfterJSON'
  ]
};

const DEFAULT_EXPENSE_CATEGORIES = [
  { id: 'CAT-SAVING', name: 'เงินเก็บ', icon: 'piggy-bank', color: '#10b981', budget: 5000, isSavings: true, sort: 1 },
  { id: 'CAT-KIDS', name: 'ค่าใช้กับลูก', icon: 'baby', color: '#f59e0b', budget: 8000, isSavings: false, sort: 2 },
  { id: 'CAT-CAR', name: 'ค่าใช้กับรถ', icon: 'car', color: '#3b82f6', budget: 10000, isSavings: false, sort: 3 },
  { id: 'CAT-PHONE', name: 'ค่าโทรศัพท์และค่าเน็ต', icon: 'wifi', color: '#8b5cf6', budget: 1500, isSavings: false, sort: 4 },
  { id: 'CAT-UTIL', name: 'ค่าน้ำ-ไฟฟ้า', icon: 'zap', color: '#eab308', budget: 2500, isSavings: false, sort: 5 },
  { id: 'CAT-INSTALL', name: 'ค่าผ่อนของ', icon: 'credit-card', color: '#ec4899', budget: 5000, isSavings: false, sort: 6 },
  { id: 'CAT-HOME', name: 'ค่าของใช้ในบ้าน', icon: 'home', color: '#14b8a6', budget: 3000, isSavings: false, sort: 7 },
  { id: 'CAT-LIVING', name: 'ค่าใช้กินใช้อยู่', icon: 'utensils', color: '#f97316', budget: 10000, isSavings: false, sort: 8 },
  { id: 'CAT-OTHER', name: 'อื่นๆ', icon: 'more-horizontal', color: '#64748b', budget: 2000, isSavings: false, sort: 9 }
];

const DEFAULT_OPTIONS = [
  // หมวดย่อย: เงินเก็บ
  { group: 'SUBCATEGORY', parent: 'เงินเก็บ', label: 'ออมทรัพย์ทั่วไป' },
  { group: 'SUBCATEGORY', parent: 'เงินเก็บ', label: 'เงินสำรองฉุกเฉิน' },
  { group: 'SUBCATEGORY', parent: 'เงินเก็บ', label: 'กองทุน / ลงทุน' },

  // หมวดย่อย: ค่าใช้กับลูก
  { group: 'SUBCATEGORY', parent: 'ค่าใช้กับลูก', label: 'ค่านม' },
  { group: 'SUBCATEGORY', parent: 'ค่าใช้กับลูก', label: 'ค่าเลี้ยงดู' },
  { group: 'SUBCATEGORY', parent: 'ค่าใช้กับลูก', label: 'ค่าแพมเพิส' },
  { group: 'SUBCATEGORY', parent: 'ค่าใช้กับลูก', label: 'ค่าเรียน / ของใช้ลูก' },

  // หมวดย่อย: ค่าใช้กับรถ
  { group: 'SUBCATEGORY', parent: 'ค่าใช้กับรถ', label: 'ค่างวดรถ' },
  { group: 'SUBCATEGORY', parent: 'ค่าใช้กับรถ', label: 'ค่าน้ำมัน' },
  { group: 'SUBCATEGORY', parent: 'ค่าใช้กับรถ', label: 'ค่าผ่อนประกันรถ' },
  { group: 'SUBCATEGORY', parent: 'ค่าใช้กับรถ', label: 'ค่าซ่อมบำรุง / ล้างรถ' },

  // หมวดย่อย: ค่าโทรศัพท์และค่าเน็ต
  { group: 'SUBCATEGORY', parent: 'ค่าโทรศัพท์และค่าเน็ต', label: 'ค่าเน็ตบ้าน' },
  { group: 'SUBCATEGORY', parent: 'ค่าโทรศัพท์และค่าเน็ต', label: 'ค่าโทรศัพท์มือถือ' },

  // หมวดย่อย: ค่าน้ำ-ไฟฟ้า
  { group: 'SUBCATEGORY', parent: 'ค่าน้ำ-ไฟฟ้า', label: 'ค่าไฟฟ้า' },
  { group: 'SUBCATEGORY', parent: 'ค่าน้ำ-ไฟฟ้า', label: 'ค่าน้ำประปา' },

  // หมวดย่อย: ค่าผ่อนของ
  { group: 'SUBCATEGORY', parent: 'ค่าผ่อนของ', label: 'ผ่อนสินค้า / บัตรเครดิต' },
  { group: 'SUBCATEGORY', parent: 'ค่าผ่อนของ', label: 'ผ่อนเครื่องใช้ไฟฟ้า / มือถือ' },

  // หมวดย่อย: ค่าของใช้ในบ้าน
  { group: 'SUBCATEGORY', parent: 'ค่าของใช้ในบ้าน', label: 'ของใช้สิ้นเปลือง' },
  { group: 'SUBCATEGORY', parent: 'ค่าของใช้ในบ้าน', label: 'อุปกรณ์ทำความสะอาด' },
  { group: 'SUBCATEGORY', parent: 'ค่าของใช้ในบ้าน', label: 'ซ่อมแซมบ้าน' },

  // หมวดย่อย: ค่าใช้กินใช้อยู่
  { group: 'SUBCATEGORY', parent: 'ค่าใช้กินใช้อยู่', label: 'ค่าอาหาร / เครื่องดื่ม' },
  { group: 'SUBCATEGORY', parent: 'ค่าใช้กินใช้อยู่', label: 'ค่าเดินทาง' },
  { group: 'SUBCATEGORY', parent: 'ค่าใช้กินใช้อยู่', label: 'ของใช้ส่วนตัว' },

  // หมวดย่อย: อื่นๆ
  { group: 'SUBCATEGORY', parent: 'อื่นๆ', label: 'ค่าใช้จ่ายเบ็ดเตล็ด' },
  { group: 'SUBCATEGORY', parent: 'อื่นๆ', label: 'ทำบุญ / ของขวัญ' },

  // หมวดหมู่รายรับ
  { group: 'INCOME_CATEGORY', parent: 'ALL', label: 'เงินเดือน' },
  { group: 'INCOME_CATEGORY', parent: 'ALL', label: 'โบนัส' },
  { group: 'INCOME_CATEGORY', parent: 'ALL', label: 'รายได้เสริม / ฟรีแลนซ์' },
  { group: 'INCOME_CATEGORY', parent: 'ALL', label: 'ดอกเบี้ย / เงินปันผล' },
  { group: 'INCOME_CATEGORY', parent: 'ALL', label: 'รายรับอื่นๆ' },

  // ช่องทางการชำระ / รับเงิน
  { group: 'PAYMENT_METHOD', parent: 'ALL', label: 'โอน / พร้อมเพย์' },
  { group: 'PAYMENT_METHOD', parent: 'ALL', label: 'เงินสด' },
  { group: 'PAYMENT_METHOD', parent: 'ALL', label: 'บัตรเครดิต' },
  { group: 'PAYMENT_METHOD', parent: 'ALL', label: 'บัตรเดบิต' },
  { group: 'PAYMENT_METHOD', parent: 'ALL', label: 'ตัดบัญชีอัตโนมัติ' }
];
