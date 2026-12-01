const ExcelJS = require('exceljs');

const STATUSES = ['Not Started', 'In Progress', 'Completed', 'On Hold'];
const SKIP_SHEETS = ['dashboard', 'template'];

// Cell positions of the Tri Unique Labs Excel project sheet.
const PAY_ROWS = [20, 69];
const EXP_ROWS = [20, 69];

function raw(cell) {
  let v = cell.value;
  if (v === null || v === undefined) return null;
  if (typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v) v = v.result; // formula cell
    else if (v.richText) v = v.richText.map((t) => t.text).join('');
    else if (v.text !== undefined) v = v.text; // hyperlink
    else v = null;
  }
  return v === undefined ? null : v;
}
const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const num = (v) => {
  const n = Number(typeof v === 'string' ? v.replace(/[₹,\s]/g, '') : v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const date = (v) => {
  if (v instanceof Date && !isNaN(v)) return v;
  if (typeof v === 'string' && v.trim()) {
    const d = new Date(v);
    if (!isNaN(d)) return d;
  }
  return null;
};

function parseSheet(ws) {
  const g = (a) => raw(ws.getCell(a));
  const name = str(g('C4'));
  if (!name) return null;

  const payments = [];
  for (let r = PAY_ROWS[0]; r <= PAY_ROWS[1]; r++) {
    const amount = num(g(`C${r}`));
    const note = str(g(`E${r}`));
    if (!amount && !note) continue;
    payments.push({ date: date(g(`B${r}`)), amount, mode: str(g(`D${r}`)), note });
  }
  const expenses = [];
  for (let r = EXP_ROWS[0]; r <= EXP_ROWS[1]; r++) {
    const amount = num(g(`J${r}`));
    const description = str(g(`I${r}`));
    if (!amount && !description) continue;
    expenses.push({
      date: date(g(`G${r}`)), category: str(g(`H${r}`)), description, amount, paidVia: str(g(`K${r}`)),
    });
  }

  // The Excel cell holds "admin URL / login id" together; split it when possible.
  const admin = str(g('H14'));
  const cut = admin.indexOf(' / ');
  const adminUrl = cut >= 0 ? admin.slice(0, cut).trim() : admin;
  const adminLoginId = cut >= 0 ? admin.slice(cut + 3).trim() : '';

  const status = str(g('C10'));
  return {
    name,
    clientName: str(g('C5')),
    clientContact: str(g('C6')),
    type: str(g('C7')),
    startDate: date(g('C8')),
    deliveryDate: date(g('C9')),
    status: STATUSES.includes(status) ? status : 'Not Started',
    value: num(g('C11')),
    domain: { name: str(g('H4')), platform: str(g('H5')), loginId: str(g('H6')), expiryDate: date(g('H7')) },
    hosting: { platform: str(g('H9')), loginId: str(g('H10')), expiryDate: date(g('H11')) },
    website: {
      cms: str(g('H13')), adminUrl, adminLoginId, passwordStoredIn: str(g('H15')),
    },
    payments,
    expenses,
  };
}

// Reads every project tab (skips Dashboard / Template and tabs with no Project Name in C4).
async function parseWorkbook(buffer) {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer);
  } catch {
    const e = new Error('This file could not be read. Upload the .xlsx workbook made for Tri Unique Labs.');
    e.status = 400;
    throw e;
  }
  const projects = [];
  const skipped = [];
  for (const ws of wb.worksheets) {
    if (SKIP_SHEETS.includes(ws.name.trim().toLowerCase())) continue;
    const p = parseSheet(ws);
    if (p) projects.push({ sheet: ws.name, ...p });
    else skipped.push(ws.name);
  }
  return { projects, skipped };
}

module.exports = { parseWorkbook, parseSheet };
