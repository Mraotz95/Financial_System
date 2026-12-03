/**
 * Code.gs
 * Entry point สำหรับ Google Apps Script Web App และ Public API ที่เรียกจากหน้าเว็บ
 */

function doGet() {
  const initialData = FinanceService.getInitialPayload();
  const template = HtmlService.createTemplateFromFile('index');
  template.initialDataJson = JSON.stringify(initialData).replace(/</g, '\\u003c');
  return template
    .evaluate()
    .setTitle(APP_CONFIG.APP_TITLE)
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no');
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

function setupSystem() {
  const ss = SheetService.ensureSystemInitialized(true);
  try { CacheService.getScriptCache().remove('INITIAL_PAYLOAD_V1'); } catch (e) {}
  SheetService.appendLog('INIT', 'SYSTEM', 'SETUP', 'ตั้งค่าและสร้างโครงสร้างชีตเริ่มต้นเรียบร้อย', null, null);
  return { success: true, spreadsheetUrl: ss.getUrl() };
}

function apiGetBootstrap() {
  return FinanceService.getBootstrapData();
}

function apiGetDashboard(filter) {
  return FinanceService.getDashboardData(filter);
}

function apiGetSheetTransactions(sheetName, filter) {
  return FinanceService.getSheetTransactions(sheetName, filter);
}

function apiAddTransaction(payload) {
  return FinanceService.addTransaction(payload);
}

function apiUpdateTransaction(payload) {
  return FinanceService.updateTransaction(payload);
}

function apiDeleteTransaction(sheetName, id) {
  return FinanceService.deleteTransaction(sheetName, id);
}

function apiSaveCategory(payload) {
  return FinanceService.saveCategory(payload);
}

function apiSaveDropdownOption(payload) {
  return FinanceService.saveDropdownOption(payload);
}

function apiDeleteDropdownOption(optionId) {
  return FinanceService.deleteDropdownOption(optionId);
}

function apiGetRecurringList() {
  return FinanceService.getRecurringList();
}

function apiSaveRecurringItem(payload) {
  return FinanceService.saveRecurringItem(payload);
}

function apiDeleteRecurringItem(templateId) {
  return FinanceService.deleteRecurringItem(templateId);
}

function apiExecuteRecurringItem(templateId, customDate) {
  return FinanceService.executeRecurringItem(templateId, customDate);
}

function apiGetAuditLogs(limit) {
  return FinanceService.getAuditLogs(limit);
}
