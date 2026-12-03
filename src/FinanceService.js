/**
 * FinanceService.gs
 * Business logic สำหรับรายรับ, รายจ่ายแบบแบ่งงบเข้าชีต (Envelope/Bucket),
 * Dashboard, รายการประจำ, ตั้งค่าหมวดหมู่/Dropdown และ Audit Log
 */

const FinanceService = (function () {
  const INITIAL_CACHE_KEY = 'INITIAL_PAYLOAD_V1';

  function clearInitialCache() {
    try {
      CacheService.getScriptCache().remove(INITIAL_CACHE_KEY);
    } catch (e) {
      // ignore
    }
  }

  function toBool(v) {
    return String(v).toUpperCase() === 'TRUE' || v === true;
  }

  function toNum(v) {
    const n = Number(v);
    return isNaN(n) ? 0 : Math.round(n * 100) / 100;
  }

  function getDateRange(filter) {
    const now = new Date();
    const tz = APP_CONFIG.TIMEZONE;
    const currentYm = Utilities.formatDate(now, tz, 'yyyy-MM');
    const mode = (filter && filter.mode) || 'month'; // 'month' | 'year' | 'custom' | 'all'

    if (mode === 'all') {
      return { mode, start: '0000-01-01', end: '9999-12-31', label: 'ทั้งหมด' };
    }
    if (mode === 'year') {
      const year = (filter && filter.year) || Utilities.formatDate(now, tz, 'yyyy');
      return { mode, year, start: `${year}-01-01`, end: `${year}-12-31`, label: `ปี ${year}` };
    }
    if (mode === 'custom' && filter.startDate && filter.endDate) {
      return {
        mode,
        start: filter.startDate,
        end: filter.endDate,
        label: `${filter.startDate} ถึง ${filter.endDate}`
      };
    }

    // default: month
    const ym = (filter && filter.month) || currentYm;
    const parts = ym.split('-');
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    const lastDay = new Date(y, m, 0).getDate();
    const end = `${ym}-${String(lastDay).padStart(2, '0')}`;

    // คำนวณเดือนก่อนหน้าเพื่อเทียบ MoM
    const prevDate = new Date(y, m - 2, 1);
    const prevYm = Utilities.formatDate(prevDate, tz, 'yyyy-MM');
    const prevLastDay = new Date(prevDate.getFullYear(), prevDate.getMonth() + 1, 0).getDate();

    return {
      mode: 'month',
      month: ym,
      start: `${ym}-01`,
      end,
      prevStart: `${prevYm}-01`,
      prevEnd: `${prevYm}-${String(prevLastDay).padStart(2, '0')}`,
      prevMonth: prevYm,
      label: ym
    };
  }

  function getBootstrapData() {
    const ss = SheetService.ensureSystemInitialized();
    const catSheet = ss.getSheetByName(APP_CONFIG.SHEETS.CATEGORIES);
    const optSheet = ss.getSheetByName(APP_CONFIG.SHEETS.OPTIONS);

    const categories = SheetService.getSheetObjects(catSheet)
      .filter((c) => toBool(c.IsActive))
      .map((c) => ({
        id: String(c.CategoryID),
        type: String(c.Type),
        sheetName: String(c.SheetName),
        name: String(c.CategoryName),
        icon: String(c.Icon || 'folder'),
        color: String(c.Color || '#3b82f6'),
        monthlyBudget: toNum(c.MonthlyBudget),
        isSavings: toBool(c.IsSavings),
        sortOrder: Number(c.SortOrder) || 99
      }))
      .sort((a, b) => a.sortOrder - b.sortOrder);

    const options = SheetService.getSheetObjects(optSheet)
      .filter((o) => toBool(o.IsActive))
      .map((o) => ({
        id: String(o.OptionID),
        group: String(o.Group),
        parent: String(o.ParentCategory || 'ALL'),
        label: String(o.Label),
        sortOrder: Number(o.SortOrder) || 99
      }))
      .sort((a, b) => a.sortOrder - b.sortOrder);

    return {
      appTitle: APP_CONFIG.APP_TITLE,
      spreadsheetUrl: ss.getUrl(),
      currentMonth: Utilities.formatDate(new Date(), APP_CONFIG.TIMEZONE, 'yyyy-MM'),
      today: Utilities.formatDate(new Date(), APP_CONFIG.TIMEZONE, 'yyyy-MM-dd'),
      categories,
      options
    };
  }

  function getDashboardData(filter, preloadedBoot) {
    const ss = SheetService.ensureSystemInitialized();
    const boot = preloadedBoot || getBootstrapData();
    const range = getDateRange(filter);

    // 1. อ่านรายรับทั้งหมด
    const incomeSheet = ss.getSheetByName(APP_CONFIG.SHEETS.INCOME);
    const incomeRows = SheetService.getSheetObjects(incomeSheet);

    let allTimeIncome = 0;
    let periodIncome = 0;
    let prevPeriodIncome = 0;
    const periodIncomeList = [];

    incomeRows.forEach((r) => {
      const d = SheetService.formatDateValue(r['วันที่']);
      const amt = toNum(r['จำนวนเงิน']);
      allTimeIncome += amt;
      if (d >= range.start && d <= range.end) {
        periodIncome += amt;
        periodIncomeList.push({
          id: r.ID,
          date: d,
          txKind: 'INCOME',
          sheetName: APP_CONFIG.SHEETS.INCOME,
          category: r['หมวดหมู่รายรับ'],
          subcategory: r['หมวดหมู่รายรับ'],
          description: r['รายละเอียด'],
          paymentMethod: r['ช่องทางรับเงิน'],
          amount: amt,
          createdAt: r['บันทึกเมื่อ']
        });
      }
      if (range.prevStart && d >= range.prevStart && d <= range.prevEnd) {
        prevPeriodIncome += amt;
      }
    });

    // 2. อ่านทุกชีตหมวดหมู่รายจ่าย
    let allTimeAllocated = 0;
    let allTimeSavingsBalance = 0;
    let periodAllocated = 0;
    let periodSpent = 0; // ไม่รวมเงินเก็บ (หรือแสดงแยก)
    let periodSavingsAdded = 0;
    let prevPeriodSpent = 0;

    const categorySummaries = [];
    const recentTransactions = [...periodIncomeList];

    boot.categories
      .filter((c) => c.type === 'EXPENSE')
      .forEach((cat) => {
        const sheet = ss.getSheetByName(cat.sheetName);
        const rows = sheet ? SheetService.getSheetObjects(sheet) : [];

        let bucketAllocatedAll = 0;
        let bucketSpentAll = 0;
        let bucketAllocatedPeriod = 0;
        let bucketSpentPeriod = 0;

        rows.forEach((r) => {
          const d = SheetService.formatDateValue(r['วันที่']);
          const txType = String(r['ประเภท'] || '').trim();
          const amt = toNum(r['จำนวนเงิน']);

          if (txType === 'เติมงบ') {
            bucketAllocatedAll += amt;
            allTimeAllocated += amt;
          } else {
            bucketSpentAll += amt;
          }

          if (d >= range.start && d <= range.end) {
            if (txType === 'เติมงบ') {
              bucketAllocatedPeriod += amt;
              periodAllocated += amt;
              if (cat.isSavings) periodSavingsAdded += amt;
            } else {
              bucketSpentPeriod += amt;
              if (!cat.isSavings) periodSpent += amt;
            }

            recentTransactions.push({
              id: r.ID,
              date: d,
              txKind: txType === 'เติมงบ' ? 'ALLOCATE' : 'EXPENSE',
              txTypeLabel: txType,
              sheetName: cat.sheetName,
              category: cat.name,
              subcategory: r['หมวดย่อย'],
              description: r['รายละเอียด'],
              paymentMethod: r['ช่องทางชำระ'],
              amount: amt,
              bucketBalanceAfter: toNum(r['ยอดคงเหลือในหมวด']),
              createdAt: r['บันทึกเมื่อ']
            });
          }

          if (range.prevStart && d >= range.prevStart && d <= range.prevEnd && txType !== 'เติมงบ' && !cat.isSavings) {
            prevPeriodSpent += amt;
          }
        });

        const currentBucketBalance = toNum(bucketAllocatedAll - bucketSpentAll);
        if (cat.isSavings) {
          allTimeSavingsBalance += currentBucketBalance;
        }

        const budgetPct = cat.monthlyBudget > 0
          ? Math.round((bucketSpentPeriod / cat.monthlyBudget) * 1000) / 10
          : 0;

        categorySummaries.push({
          id: cat.id,
          name: cat.name,
          sheetName: cat.sheetName,
          icon: cat.icon,
          color: cat.color,
          isSavings: cat.isSavings,
          monthlyBudget: cat.monthlyBudget,
          allocatedPeriod: toNum(bucketAllocatedPeriod),
          spentPeriod: toNum(bucketSpentPeriod),
          allocatedAll: toNum(bucketAllocatedAll),
          spentAll: toNum(bucketSpentAll),
          currentBalance: currentBucketBalance,
          budgetPct
        });
      });

    recentTransactions.sort((a, b) => {
      if (a.date !== b.date) return a.date > b.date ? -1 : 1;
      return String(a.createdAt || '') > String(b.createdAt || '') ? -1 : 1;
    });

    const unallocatedPool = toNum(allTimeIncome - allTimeAllocated);
    const totalBucketRemaining = toNum(
      categorySummaries
        .filter((c) => !c.isSavings)
        .reduce((acc, c) => acc + c.currentBalance, 0)
    );
    const totalAllBucketsRemaining = toNum(
      categorySummaries.reduce((acc, c) => acc + c.currentBalance, 0)
    );

    return {
      range,
      summary: {
        periodIncome: toNum(periodIncome),
        periodAllocated: toNum(periodAllocated),
        periodSpent: toNum(periodSpent),
        periodSavingsAdded: toNum(periodSavingsAdded),
        periodNet: toNum(periodIncome - periodSpent - periodSavingsAdded),
        prevPeriodIncome: toNum(prevPeriodIncome),
        prevPeriodSpent: toNum(prevPeriodSpent),
        allTimeIncome: toNum(allTimeIncome),
        allTimeAllocated: toNum(allTimeAllocated),
        unallocatedPool,
        allTimeSavingsBalance: toNum(allTimeSavingsBalance),
        totalBucketRemaining,
        totalAllBucketsRemaining
      },
      categorySummaries,
      recentTransactions: recentTransactions.slice(0, 100)
    };
  }

  function getSheetTransactions(sheetName, filter) {
    const ss = SheetService.ensureSystemInitialized();
    const sheet = ss.getSheetByName(sheetName);
    if (!sheet) throw new Error(`ไม่พบชีต "${sheetName}"`);

    const range = getDateRange(filter || { mode: 'all' });
    const rows = SheetService.getSheetObjects(sheet);
    const isIncome = sheetName === APP_CONFIG.SHEETS.INCOME;

    let totalAllocated = 0;
    let totalSpent = 0;
    let totalIncome = 0;

    const list = [];
    rows.forEach((r) => {
      const d = SheetService.formatDateValue(r['วันที่']);
      const amt = toNum(r['จำนวนเงิน']);

      if (isIncome) {
        totalIncome += amt;
      } else {
        if (String(r['ประเภท']) === 'เติมงบ') totalAllocated += amt;
        else totalSpent += amt;
      }

      if (d >= range.start && d <= range.end) {
        if (isIncome) {
          list.push({
            id: r.ID,
            date: d,
            txKind: 'INCOME',
            sheetName,
            category: r['หมวดหมู่รายรับ'],
            subcategory: r['หมวดหมู่รายรับ'],
            description: r['รายละเอียด'],
            paymentMethod: r['ช่องทางรับเงิน'],
            amount: amt,
            createdAt: r['บันทึกเมื่อ'],
            updatedAt: r['อัปเดตล่าสุด']
          });
        } else {
          const txType = String(r['ประเภท'] || '').trim();
          list.push({
            id: r.ID,
            date: d,
            txKind: txType === 'เติมงบ' ? 'ALLOCATE' : 'EXPENSE',
            txTypeLabel: txType,
            sheetName,
            category: sheetName,
            subcategory: r['หมวดย่อย'],
            description: r['รายละเอียด'],
            paymentMethod: r['ช่องทางชำระ'],
            amount: amt,
            bucketBalanceAfter: toNum(r['ยอดคงเหลือในหมวด']),
            createdAt: r['บันทึกเมื่อ'],
            updatedAt: r['อัปเดตล่าสุด']
          });
        }
      }
    });

    list.sort((a, b) => {
      if (a.date !== b.date) return a.date > b.date ? -1 : 1;
      return String(a.createdAt || '') > String(b.createdAt || '') ? -1 : 1;
    });

    return {
      sheetName,
      isIncome,
      range,
      totals: isIncome
        ? { totalIncome: toNum(totalIncome) }
        : {
            totalAllocated: toNum(totalAllocated),
            totalSpent: toNum(totalSpent),
            currentBalance: toNum(totalAllocated - totalSpent)
          },
      transactions: list
    };
  }

  function addTransaction(payload) {
    return SheetService.withLock(() => {
      const ss = SheetService.ensureSystemInitialized();
      const now = SheetService.nowIso();
      const dateStr = SheetService.formatDateValue(payload.date) || now.substring(0, 10);
      const amount = toNum(payload.amount);
      if (amount <= 0) throw new Error('จำนวนเงินต้องมากกว่า 0');

      const kind = payload.txKind; // 'INCOME' | 'ALLOCATE' | 'EXPENSE'

      if (kind === 'INCOME') {
        const sheet = ss.getSheetByName(APP_CONFIG.SHEETS.INCOME);
        const id = SheetService.generateId('INC');
        const row = [
          id,
          dateStr,
          payload.subcategory || 'รายรับอื่นๆ',
          payload.description || '',
          payload.paymentMethod || 'โอน / พร้อมเพย์',
          amount,
          now,
          now
        ];
        sheet.appendRow(row);
        SheetService.appendLog(
          'CREATE',
          APP_CONFIG.SHEETS.INCOME,
          id,
          `เพิ่มรายรับ ${payload.subcategory || ''} จำนวน ${amount} บาท`,
          null,
          { date: dateStr, category: payload.subcategory, amount, description: payload.description }
        );
        clearInitialCache();
        return { success: true, id };
      }

      // EXPENSE or ALLOCATE -> ลงในชีตหมวดหมู่ที่เลือก
      const targetSheetName = payload.sheetName;
      if (!targetSheetName) throw new Error('กรุณาระบุหมวดหมู่/ชีตปลายทาง');

      const { sheet } = SheetService.ensureSheet(
        ss,
        targetSheetName,
        SHEET_HEADERS.EXPENSE_BUCKET,
        '#2563eb'
      );

      const id = SheetService.generateId(kind === 'ALLOCATE' ? 'ALC' : 'EXP');
      const txTypeLabel = kind === 'ALLOCATE' ? 'เติมงบ' : 'จ่ายออก';
      const subcat = kind === 'ALLOCATE'
        ? (payload.subcategory || 'จัดสรรจากรายรับ')
        : (payload.subcategory || 'ทั่วไป');

      sheet.appendRow([
        id,
        dateStr,
        txTypeLabel,
        subcat,
        payload.description || '',
        payload.paymentMethod || 'โอน / พร้อมเพย์',
        amount,
        0, // recalculate ด้านล่าง
        now,
        now
      ]);

      SheetService.recalculateBucketBalances(sheet);

      SheetService.appendLog(
        kind === 'ALLOCATE' ? 'ALLOCATE' : 'CREATE',
        targetSheetName,
        id,
        `${txTypeLabel} [${targetSheetName}] ${subcat} จำนวน ${amount} บาท`,
        null,
        { date: dateStr, type: txTypeLabel, subcategory: subcat, amount, description: payload.description }
      );
      clearInitialCache();

      return { success: true, id };
    });
  }

  function updateTransaction(payload) {
    return SheetService.withLock(() => {
      const ss = SheetService.ensureSystemInitialized();
      const sheetName = payload.sheetName;
      const id = payload.id;
      const sheet = ss.getSheetByName(sheetName);
      if (!sheet) throw new Error(`ไม่พบชีต "${sheetName}"`);

      const rowIndex = SheetService.findRowIndexById(sheet, 1, id);
      if (rowIndex === -1) throw new Error(`ไม่พบรายการรหัส ${id}`);

      const now = SheetService.nowIso();
      const dateStr = SheetService.formatDateValue(payload.date);
      const amount = toNum(payload.amount);
      if (amount <= 0) throw new Error('จำนวนเงินต้องมากกว่า 0');

      const isIncome = sheetName === APP_CONFIG.SHEETS.INCOME;
      const colCount = isIncome ? SHEET_HEADERS.INCOME.length : SHEET_HEADERS.EXPENSE_BUCKET.length;
      const oldValues = sheet.getRange(rowIndex, 1, 1, colCount).getValues()[0];

      if (isIncome) {
        const newValues = [
          id,
          dateStr,
          payload.subcategory || oldValues[2],
          payload.description !== undefined ? payload.description : oldValues[3],
          payload.paymentMethod || oldValues[4],
          amount,
          oldValues[6],
          now
        ];
        sheet.getRange(rowIndex, 1, 1, colCount).setValues([newValues]);
        SheetService.appendLog(
          'UPDATE',
          sheetName,
          id,
          `แก้ไขรายรับ ${newValues[2]} จำนวน ${amount} บาท`,
          oldValues,
          newValues
        );
      } else {
        const txTypeLabel = payload.txKind === 'ALLOCATE' ? 'เติมงบ' : 'จ่ายออก';
        const newValues = [
          id,
          dateStr,
          txTypeLabel,
          payload.subcategory || oldValues[3],
          payload.description !== undefined ? payload.description : oldValues[4],
          payload.paymentMethod || oldValues[5],
          amount,
          oldValues[7],
          oldValues[8],
          now
        ];
        sheet.getRange(rowIndex, 1, 1, colCount).setValues([newValues]);
        SheetService.recalculateBucketBalances(sheet);
        SheetService.appendLog(
          'UPDATE',
          sheetName,
          id,
          `แก้ไขรายการ [${sheetName}] ${txTypeLabel} ${newValues[3]} จำนวน ${amount} บาท`,
          oldValues,
          newValues
        );
      }

      clearInitialCache();
      return { success: true };
    });
  }

  function deleteTransaction(sheetName, id) {
    return SheetService.withLock(() => {
      const ss = SheetService.ensureSystemInitialized();
      const sheet = ss.getSheetByName(sheetName);
      if (!sheet) throw new Error(`ไม่พบชีต "${sheetName}"`);

      const rowIndex = SheetService.findRowIndexById(sheet, 1, id);
      if (rowIndex === -1) throw new Error(`ไม่พบรายการรหัส ${id}`);

      const oldValues = sheet.getRange(rowIndex, 1, 1, sheet.getLastColumn()).getValues()[0];
      sheet.deleteRow(rowIndex);

      if (sheetName !== APP_CONFIG.SHEETS.INCOME) {
        SheetService.recalculateBucketBalances(sheet);
      }

      SheetService.appendLog(
        'DELETE',
        sheetName,
        id,
        `ลบรายการจากชีต [${sheetName}] รหัส ${id}`,
        oldValues,
        null
      );

      clearInitialCache();
      return { success: true };
    });
  }

  // ===== ตั้งค่าหมวดหมู่ & งบประมาณ =====
  function saveCategory(payload) {
    return SheetService.withLock(() => {
      const ss = SheetService.ensureSystemInitialized();
      const catSheet = ss.getSheetByName(APP_CONFIG.SHEETS.CATEGORIES);
      const name = String(payload.name || '').trim();
      if (!name) throw new Error('กรุณาระบุชื่อหมวดหมู่');

      const budget = toNum(payload.monthlyBudget);
      const color = payload.color || '#3b82f6';
      const icon = payload.icon || 'folder';
      const isSavings = payload.isSavings ? 'TRUE' : 'FALSE';

      if (payload.id) {
        const rowIndex = SheetService.findRowIndexById(catSheet, 1, payload.id);
        if (rowIndex === -1) throw new Error('ไม่พบหมวดหมู่ที่ต้องการแก้ไข');
        const oldRow = catSheet.getRange(rowIndex, 1, 1, SHEET_HEADERS.CATEGORIES.length).getValues()[0];
        const newRow = [
          payload.id,
          oldRow[1],
          oldRow[2], // คง SheetName เดิมเพื่อไม่ให้ข้อมูลหาย
          name,
          icon,
          color,
          budget,
          isSavings,
          'TRUE',
          oldRow[9]
        ];
        catSheet.getRange(rowIndex, 1, 1, SHEET_HEADERS.CATEGORIES.length).setValues([newRow]);
        SheetService.appendLog('SETTINGS', APP_CONFIG.SHEETS.CATEGORIES, payload.id, `แก้ไขหมวดหมู่ ${name} (งบ ${budget})`, oldRow, newRow);
        clearInitialCache();
        return { success: true, id: payload.id };
      }

      // เพิ่มหมวดใหม่ + สร้างชีตใหม่ให้ทันที
      const existing = SheetService.getSheetObjects(catSheet);
      const duplicate = existing.find((c) => String(c.SheetName) === name && toBool(c.IsActive));
      if (duplicate) throw new Error(`มีหมวดหมู่ "${name}" อยู่แล้ว`);

      const newId = SheetService.generateId('CAT');
      const sortOrder = existing.length + 1;
      const newRow = [newId, 'EXPENSE', name, name, icon, color, budget, isSavings, 'TRUE', sortOrder];
      catSheet.appendRow(newRow);
      SheetService.ensureSheet(ss, name, SHEET_HEADERS.EXPENSE_BUCKET, color);
      SheetService.appendLog('SETTINGS', APP_CONFIG.SHEETS.CATEGORIES, newId, `เพิ่มหมวดหมู่ใหม่และสร้างชีต "${name}"`, null, newRow);
      clearInitialCache();
      return { success: true, id: newId };
    });
  }

  // ===== ตั้งค่าตัวเลือก Dropdown (เพิ่ม/แก้ไข/ลบ) =====
  function saveDropdownOption(payload) {
    return SheetService.withLock(() => {
      const ss = SheetService.ensureSystemInitialized();
      const optSheet = ss.getSheetByName(APP_CONFIG.SHEETS.OPTIONS);
      const label = String(payload.label || '').trim();
      if (!label) throw new Error('กรุณาระบุชื่อตัวเลือก');

      if (payload.id) {
        const rowIndex = SheetService.findRowIndexById(optSheet, 1, payload.id);
        if (rowIndex === -1) throw new Error('ไม่พบตัวเลือกที่ต้องการแก้ไข');
        const oldRow = optSheet.getRange(rowIndex, 1, 1, SHEET_HEADERS.OPTIONS.length).getValues()[0];
        const newRow = [
          payload.id,
          payload.group || oldRow[1],
          payload.parent || oldRow[2],
          label,
          'TRUE',
          oldRow[5]
        ];
        optSheet.getRange(rowIndex, 1, 1, SHEET_HEADERS.OPTIONS.length).setValues([newRow]);
        SheetService.appendLog('SETTINGS', APP_CONFIG.SHEETS.OPTIONS, payload.id, `แก้ไขตัวเลือก "${label}"`, oldRow, newRow);
        clearInitialCache();
        return { success: true, id: payload.id };
      }

      const newId = SheetService.generateId('OPT');
      const sortOrder = optSheet.getLastRow() + 1;
      const newRow = [
        newId,
        payload.group || 'SUBCATEGORY',
        payload.parent || 'ALL',
        label,
        'TRUE',
        sortOrder
      ];
      optSheet.appendRow(newRow);
      SheetService.appendLog('SETTINGS', APP_CONFIG.SHEETS.OPTIONS, newId, `เพิ่มตัวเลือก "${label}"`, null, newRow);
      clearInitialCache();
      return { success: true, id: newId };
    });
  }

  function deleteDropdownOption(optionId) {
    return SheetService.withLock(() => {
      const ss = SheetService.ensureSystemInitialized();
      const optSheet = ss.getSheetByName(APP_CONFIG.SHEETS.OPTIONS);
      const rowIndex = SheetService.findRowIndexById(optSheet, 1, optionId);
      if (rowIndex === -1) throw new Error('ไม่พบตัวเลือก');

      const oldRow = optSheet.getRange(rowIndex, 1, 1, SHEET_HEADERS.OPTIONS.length).getValues()[0];
      optSheet.deleteRow(rowIndex);
      SheetService.appendLog('DELETE', APP_CONFIG.SHEETS.OPTIONS, optionId, `ลบตัวเลือก "${oldRow[3]}"`, oldRow, null);
      clearInitialCache();
      return { success: true };
    });
  }

  // ===== รายการประจำ (Recurring Templates) =====
  function getRecurringList() {
    const ss = SheetService.ensureSystemInitialized();
    const sheet = ss.getSheetByName(APP_CONFIG.SHEETS.RECURRING);
    const currentMonth = Utilities.formatDate(new Date(), APP_CONFIG.TIMEZONE, 'yyyy-MM');
    return SheetService.getSheetObjects(sheet)
      .filter((r) => toBool(r.IsActive))
      .map((r) => ({
        id: String(r.TemplateID),
        txKind: String(r.Type || 'EXPENSE'),
        categoryName: String(r.CategoryName),
        subcategory: String(r.Subcategory),
        description: String(r.Description || ''),
        paymentMethod: String(r.PaymentMethod || 'โอน / พร้อมเพย์'),
        amount: toNum(r.Amount),
        dueDay: Number(r.DueDay) || 1,
        lastRecordedMonth: String(r.LastRecordedMonth || ''),
        recordedThisMonth: String(r.LastRecordedMonth || '') === currentMonth
      }))
      .sort((a, b) => a.dueDay - b.dueDay);
  }

  function saveRecurringItem(payload) {
    return SheetService.withLock(() => {
      const ss = SheetService.ensureSystemInitialized();
      const sheet = ss.getSheetByName(APP_CONFIG.SHEETS.RECURRING);
      const amount = toNum(payload.amount);
      if (amount <= 0) throw new Error('จำนวนเงินต้องมากกว่า 0');

      if (payload.id) {
        const rowIndex = SheetService.findRowIndexById(sheet, 1, payload.id);
        if (rowIndex === -1) throw new Error('ไม่พบรายการประจำ');
        const oldRow = sheet.getRange(rowIndex, 1, 1, SHEET_HEADERS.RECURRING.length).getValues()[0];
        const newRow = [
          payload.id,
          payload.txKind || oldRow[1],
          payload.categoryName || oldRow[2],
          payload.subcategory || oldRow[3],
          payload.description !== undefined ? payload.description : oldRow[4],
          payload.paymentMethod || oldRow[5],
          amount,
          Number(payload.dueDay) || 1,
          'TRUE',
          oldRow[9]
        ];
        sheet.getRange(rowIndex, 1, 1, SHEET_HEADERS.RECURRING.length).setValues([newRow]);
        SheetService.appendLog('SETTINGS', APP_CONFIG.SHEETS.RECURRING, payload.id, `แก้ไขรายการประจำ ${newRow[3]}`, oldRow, newRow);
        return { success: true, id: payload.id };
      }

      const newId = SheetService.generateId('REC');
      const newRow = [
        newId,
        payload.txKind || 'EXPENSE',
        payload.categoryName,
        payload.subcategory || 'ทั่วไป',
        payload.description || '',
        payload.paymentMethod || 'โอน / พร้อมเพย์',
        amount,
        Number(payload.dueDay) || 1,
        'TRUE',
        ''
      ];
      sheet.appendRow(newRow);
      SheetService.appendLog('SETTINGS', APP_CONFIG.SHEETS.RECURRING, newId, `เพิ่มรายการประจำ ${newRow[3]}`, null, newRow);
      return { success: true, id: newId };
    });
  }

  function deleteRecurringItem(templateId) {
    return SheetService.withLock(() => {
      const ss = SheetService.ensureSystemInitialized();
      const sheet = ss.getSheetByName(APP_CONFIG.SHEETS.RECURRING);
      const rowIndex = SheetService.findRowIndexById(sheet, 1, templateId);
      if (rowIndex === -1) throw new Error('ไม่พบรายการประจำ');
      const oldRow = sheet.getRange(rowIndex, 1, 1, SHEET_HEADERS.RECURRING.length).getValues()[0];
      sheet.deleteRow(rowIndex);
      SheetService.appendLog('DELETE', APP_CONFIG.SHEETS.RECURRING, templateId, `ลบรายการประจำ ${oldRow[3]}`, oldRow, null);
      return { success: true };
    });
  }

  function executeRecurringItem(templateId, customDate) {
    const ss = SheetService.ensureSystemInitialized();
    const sheet = ss.getSheetByName(APP_CONFIG.SHEETS.RECURRING);
    const rowIndex = SheetService.findRowIndexById(sheet, 1, templateId);
    if (rowIndex === -1) throw new Error('ไม่พบรายการประจำ');

    const row = sheet.getRange(rowIndex, 1, 1, SHEET_HEADERS.RECURRING.length).getValues()[0];
    const dateStr = customDate || Utilities.formatDate(new Date(), APP_CONFIG.TIMEZONE, 'yyyy-MM-dd');
    const ym = dateStr.substring(0, 7);

    const txResult = addTransaction({
      txKind: String(row[1]),
      sheetName: String(row[1]) === 'INCOME' ? APP_CONFIG.SHEETS.INCOME : String(row[2]),
      subcategory: String(row[3]),
      description: String(row[4] || `รายการประจำ: ${row[3]}`),
      paymentMethod: String(row[5]),
      amount: toNum(row[6]),
      date: dateStr
    });

    sheet.getRange(rowIndex, 10).setValue(ym);
    return txResult;
  }

  // ===== Audit Log =====
  function getAuditLogs(limit) {
    const ss = SheetService.ensureSystemInitialized();
    const sheet = ss.getSheetByName(APP_CONFIG.SHEETS.LOG);
    const rows = SheetService.getSheetObjects(sheet);
    rows.reverse();
    return rows.slice(0, limit || 100).map((r) => ({
      logId: r.LogID,
      timestamp: r.Timestamp,
      action: r.Action,
      targetSheet: r.TargetSheet,
      recordId: r.RecordID,
      summary: r.Summary
    }));
  }

  function getInitialPayload() {
    try {
      const cached = CacheService.getScriptCache().get(INITIAL_CACHE_KEY);
      if (cached) {
        return JSON.parse(cached);
      }
    } catch (e) {
      // ignore cache read error
    }

    const boot = getBootstrapData();
    const dashboard = getDashboardData({ mode: 'month', month: boot.currentMonth }, boot);
    const payload = { boot, dashboard };

    try {
      const json = JSON.stringify(payload);
      if (json.length < 95000) {
        CacheService.getScriptCache().put(INITIAL_CACHE_KEY, json, 600);
      }
    } catch (e) {
      // ignore cache write error
    }

    return payload;
  }

  return {
    getBootstrapData,
    getDashboardData,
    getInitialPayload,
    getSheetTransactions,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    saveCategory,
    saveDropdownOption,
    deleteDropdownOption,
    getRecurringList,
    saveRecurringItem,
    deleteRecurringItem,
    executeRecurringItem,
    getAuditLogs
  };
})();
