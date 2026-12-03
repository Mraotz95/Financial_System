/**
 * SheetService.gs
 * จัดการการเชื่อมต่อ Google Sheets, การสร้างชีตอัตโนมัติ, ล็อกการทำงาน และ Audit Log
 */

const SheetService = (function () {
  let _cachedSs = null;

  function getSpreadsheet() {
    if (_cachedSs) return _cachedSs;
    let ss = null;
    try {
      ss = SpreadsheetApp.getActiveSpreadsheet();
    } catch (e) {
      ss = null;
    }

    if (!ss) {
      const props = PropertiesService.getScriptProperties();
      const ssId = props.getProperty('SPREADSHEET_ID');
      if (ssId) {
        ss = SpreadsheetApp.openById(ssId);
      } else {
        ss = SpreadsheetApp.create('ฐานข้อมูลรายรับ-รายจ่ายส่วนตัว');
        props.setProperty('SPREADSHEET_ID', ss.getId());
      }
    }
    _cachedSs = ss;
    try {
      CacheService.getScriptCache().put('SYS_INIT_OK', '1', 21600);
    } catch (e) {
      // ignore
    }

    return ss;
  }

  function withLock(fn) {
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      return fn();
    } finally {
      lock.releaseLock();
    }
  }

  function nowIso() {
    return Utilities.formatDate(new Date(), APP_CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
  }

  function generateId(prefix) {
    const stamp = Utilities.formatDate(new Date(), APP_CONFIG.TIMEZONE, 'yyyyMMddHHmmss');
    const rand = Math.floor(100 + Math.random() * 900);
    return `${prefix}-${stamp}-${rand}`;
  }

  function formatDateValue(val) {
    if (!val) return '';
    if (val instanceof Date) {
      return Utilities.formatDate(val, APP_CONFIG.TIMEZONE, 'yyyy-MM-dd');
    }
    const str = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
      return str.substring(0, 10);
    }
    return str;
  }

  function ensureSheet(ss, name, headers, headerColor) {
    let sheet = ss.getSheetByName(name);
    let created = false;
    if (!sheet) {
      sheet = ss.insertSheet(name);
      created = true;
    }

    if (sheet.getLastRow() === 0 && headers && headers.length > 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      const headerRange = sheet.getRange(1, 1, 1, headers.length);
      headerRange.setFontWeight('bold');
      headerRange.setBackground(headerColor || '#1e293b');
      headerRange.setFontColor('#ffffff');
      sheet.setFrozenRows(1);
    }
    return { sheet, created };
  }

  function getSheetObjects(sheet) {
    const values = sheet.getDataRange().getValues();
    if (!values || values.length < 2) return [];

    const headers = values[0].map((h) => String(h).trim());
    const rows = [];

    for (let r = 1; r < values.length; r++) {
      const row = values[r];
      const isEmpty = row.every((cell) => cell === '' || cell === null);
      if (isEmpty) continue;

      const obj = { _rowIndex: r + 1 };
      headers.forEach((h, idx) => {
        let cell = row[idx];
        if (h === 'วันที่' || h === 'บันทึกเมื่อ' || h === 'อัปเดตล่าสุด' || h === 'Timestamp') {
          if (cell instanceof Date) {
            cell = h === 'วันที่'
              ? Utilities.formatDate(cell, APP_CONFIG.TIMEZONE, 'yyyy-MM-dd')
              : Utilities.formatDate(cell, APP_CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
          }
        }
        obj[h] = cell;
      });
      rows.push(obj);
    }
    return rows;
  }

  function findRowIndexById(sheet, idColIndex, idValue) {
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return -1;
    const ids = sheet.getRange(2, idColIndex, lastRow - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) === String(idValue)) {
        return i + 2;
      }
    }
    return -1;
  }

  function recalculateBucketBalances(sheet) {
    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();
    if (lastRow < 2 || lastCol < 8) return;

    const range = sheet.getRange(2, 1, lastRow - 1, lastCol);
    const values = range.getValues();

    // เรียงตามวันที่ และเวลาบันทึก เพื่อคำนวณยอดคงเหลือสะสมในชีตให้ถูกต้องเสมอ
    values.sort((a, b) => {
      const dateA = formatDateValue(a[1]);
      const dateB = formatDateValue(b[1]);
      if (dateA !== dateB) return dateA < dateB ? -1 : 1;
      const createdA = String(a[8] || '');
      const createdB = String(b[8] || '');
      return createdA < createdB ? -1 : createdA > createdB ? 1 : 0;
    });

    let running = 0;
    for (let i = 0; i < values.length; i++) {
      const txType = String(values[i][2] || '').trim();
      const amount = Number(values[i][6]) || 0;
      if (txType === 'เติมงบ') {
        running += amount;
      } else {
        running -= amount;
      }
      values[i][1] = formatDateValue(values[i][1]);
      values[i][7] = Math.round(running * 100) / 100;
    }

    range.setValues(values);
  }

  function appendLog(action, targetSheet, recordId, summary, beforeObj, afterObj) {
    try {
      const ss = getSpreadsheet();
      const { sheet } = ensureSheet(ss, APP_CONFIG.SHEETS.LOG, SHEET_HEADERS.LOG, '#334155');
      sheet.appendRow([
        generateId('LOG'),
        nowIso(),
        action,
        targetSheet || '',
        recordId || '',
        summary || '',
        beforeObj ? JSON.stringify(beforeObj) : '',
        afterObj ? JSON.stringify(afterObj) : ''
      ]);
    } catch (e) {
      console.error('appendLog error:', e);
    }
  }

  function ensureSystemInitialized(force) {
    const ss = getSpreadsheet();
    if (!force) {
      try {
        if (CacheService.getScriptCache().get('SYS_INIT_OK') === '1') {
          return ss;
        }
      } catch (e) {
        // ignore cache error
      }
    }

    // 1. สร้างชีตระบบหลัก
    ensureSheet(ss, APP_CONFIG.SHEETS.INCOME, SHEET_HEADERS.INCOME, '#059669');
    const { sheet: catSheet } = ensureSheet(ss, APP_CONFIG.SHEETS.CATEGORIES, SHEET_HEADERS.CATEGORIES, '#1e293b');
    const { sheet: optSheet } = ensureSheet(ss, APP_CONFIG.SHEETS.OPTIONS, SHEET_HEADERS.OPTIONS, '#1e293b');
    ensureSheet(ss, APP_CONFIG.SHEETS.RECURRING, SHEET_HEADERS.RECURRING, '#4f46e5');
    ensureSheet(ss, APP_CONFIG.SHEETS.LOG, SHEET_HEADERS.LOG, '#334155');

    // 2. เติมหมวดหมู่เริ่มต้นถ้ายังว่าง
    if (catSheet.getLastRow() < 2) {
      const catRows = DEFAULT_EXPENSE_CATEGORIES.map((c) => [
        c.id,
        'EXPENSE',
        c.name,
        c.name,
        c.icon,
        c.color,
        c.budget,
        c.isSavings ? 'TRUE' : 'FALSE',
        'TRUE',
        c.sort
      ]);
      catSheet.getRange(2, 1, catRows.length, SHEET_HEADERS.CATEGORIES.length).setValues(catRows);
    }

    // 3. เติมตัวเลือก Dropdown เริ่มต้นถ้ายังว่าง
    if (optSheet.getLastRow() < 2) {
      const optRows = DEFAULT_OPTIONS.map((o, idx) => [
        `OPT-${idx + 1}`,
        o.group,
        o.parent,
        o.label,
        'TRUE',
        idx + 1
      ]);
      optSheet.getRange(2, 1, optRows.length, SHEET_HEADERS.OPTIONS.length).setValues(optRows);
    }

    // 4. สร้างชีตแยกตามหมวดหมู่รายจ่ายที่ active ทั้งหมด
    const categories = getSheetObjects(catSheet);
    categories.forEach((c) => {
      if (String(c.Type) === 'EXPENSE' && String(c.IsActive).toUpperCase() !== 'FALSE') {
        ensureSheet(ss, String(c.SheetName), SHEET_HEADERS.EXPENSE_BUCKET, String(c.Color || '#2563eb'));
      }
    });

    // ลบ Sheet1 เริ่มต้นถ้ายังว่างและมีชีตอื่นแล้ว
    const defaultSheet = ss.getSheetByName('Sheet1') || ss.getSheetByName('แผ่นงาน1');
    if (defaultSheet && ss.getSheets().length > 1 && defaultSheet.getLastRow() === 0) {
      try {
        ss.deleteSheet(defaultSheet);
      } catch (e) {
        // ignore
      }
    }

    try {
      CacheService.getScriptCache().put('SYS_INIT_OK', '1', 21600);
    } catch (e) {
      // ignore
    }

    return ss;
  }

  return {
    getSpreadsheet,
    withLock,
    nowIso,
    generateId,
    formatDateValue,
    ensureSheet,
    getSheetObjects,
    findRowIndexById,
    recalculateBucketBalances,
    appendLog,
    ensureSystemInitialized
  };
})();
