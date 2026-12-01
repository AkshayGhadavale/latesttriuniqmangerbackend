const ExcelJS = require('exceljs');
const { changeText } = require('./diff');

const NAVY = 'FF1F3864';
const INR = '"₹"#,##0;[Red]-"₹"#,##0;"-"';
const DATE = 'dd-mmm-yyyy';
const sum = (list = []) => list.reduce((s, x) => s + (Number(x.amount) || 0), 0);
const when = (d, tz) =>
  d ? new Intl.DateTimeFormat('en-GB', { timeZone: tz, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(d)) : '';
const dateOrNull = (d) => (d ? new Date(d) : null);

function addSheet(wb, name, cols, rows) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = cols.map((c) => ({ header: c.h, key: c.k, width: c.w, style: c.fmt ? { numFmt: c.fmt } : {} }));
  rows.forEach((r) => ws.addRow(r));
  ws.eachRow((row) => row.eachCell((cell) => { cell.font = { name: 'Arial', size: 10 }; }));
  const head = ws.getRow(1);
  head.height = 22;
  head.eachCell((cell) => {
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
  if (rows.length) ws.autoFilter = { from: 'A1', to: { row: rows.length + 1, column: cols.length } };
  return ws;
}

// data = { projects, activity, exportedAt }; returns an .xlsx Buffer.
async function buildExcel(data, tz = 'Asia/Kolkata') {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Tri Unique Labs';
  wb.created = new Date(data.exportedAt || Date.now());

  const projects = data.projects.map((p) => {
    const received = sum(p.payments);
    const expenses = sum(p.expenses);
    const value = Number(p.value) || 0;
    return {
      project: p.name, client: p.clientName, contact: p.clientContact, type: p.type, status: p.status,
      start: dateOrNull(p.startDate), delivery: dateOrNull(p.deliveryDate),
      value, received, balance: value - received, expenses, profit: received - expenses,
      domain: p.domain?.name, domainPlatform: p.domain?.platform, domainLogin: p.domain?.loginId, domainExpiry: dateOrNull(p.domain?.expiryDate),
      hosting: p.hosting?.platform, hostingLogin: p.hosting?.loginId, hostingExpiry: dateOrNull(p.hosting?.expiryDate),
      cms: p.website?.cms, adminUrl: p.website?.adminUrl, adminLogin: p.website?.adminLoginId, pwNote: p.website?.passwordStoredIn,
      notes: p.notes,
    };
  });
  const ws = addSheet(wb, 'Projects', [
    { h: 'Project', k: 'project', w: 28 }, { h: 'Client', k: 'client', w: 22 }, { h: 'Client contact', k: 'contact', w: 22 },
    { h: 'Type', k: 'type', w: 18 }, { h: 'Status', k: 'status', w: 13 },
    { h: 'Start', k: 'start', w: 13, fmt: DATE }, { h: 'Delivery', k: 'delivery', w: 13, fmt: DATE },
    { h: 'Value', k: 'value', w: 13, fmt: INR }, { h: 'Received', k: 'received', w: 13, fmt: INR },
    { h: 'Balance due', k: 'balance', w: 13, fmt: INR }, { h: 'Expenses', k: 'expenses', w: 13, fmt: INR }, { h: 'Profit', k: 'profit', w: 13, fmt: INR },
    { h: 'Domain', k: 'domain', w: 24 }, { h: 'Domain platform', k: 'domainPlatform', w: 16 }, { h: 'Domain login', k: 'domainLogin', w: 26 },
    { h: 'Domain expiry', k: 'domainExpiry', w: 14, fmt: DATE },
    { h: 'Hosting platform', k: 'hosting', w: 16 }, { h: 'Hosting login', k: 'hostingLogin', w: 26 }, { h: 'Hosting expiry', k: 'hostingExpiry', w: 14, fmt: DATE },
    { h: 'Website platform', k: 'cms', w: 18 }, { h: 'Admin URL', k: 'adminUrl', w: 28 }, { h: 'Admin login', k: 'adminLogin', w: 20 },
    { h: 'Password stored in', k: 'pwNote', w: 20 }, { h: 'Notes', k: 'notes', w: 30 },
  ], projects);
  if (projects.length) {
    const n = projects.length;
    const row = ws.getRow(n + 3);
    row.getCell('project').value = 'TOTAL';
    for (const k of ['value', 'received', 'balance', 'expenses', 'profit']) {
      const col = ws.getColumn(k).letter;
      row.getCell(k).value = { formula: `SUM(${col}2:${col}${n + 1})`, result: projects.reduce((s, p) => s + p[k], 0) };
      row.getCell(k).numFmt = INR;
    }
    row.eachCell({ includeEmpty: false }, (c) => { c.font = { name: 'Arial', size: 10, bold: true }; });
  }

  addSheet(wb, 'Payments', [
    { h: 'Project', k: 'project', w: 28 }, { h: 'Date', k: 'date', w: 13, fmt: DATE }, { h: 'Amount', k: 'amount', w: 13, fmt: INR },
    { h: 'Mode', k: 'mode', w: 14 }, { h: 'Note', k: 'note', w: 30 },
  ], data.projects.flatMap((p) => (p.payments || []).map((x) => ({
    project: p.name, date: dateOrNull(x.date), amount: Number(x.amount) || 0, mode: x.mode, note: x.note,
  }))));

  addSheet(wb, 'Expenses', [
    { h: 'Project', k: 'project', w: 28 }, { h: 'Date', k: 'date', w: 13, fmt: DATE }, { h: 'Category', k: 'category', w: 16 },
    { h: 'Description', k: 'description', w: 32 }, { h: 'Amount', k: 'amount', w: 13, fmt: INR }, { h: 'Paid via / to', k: 'paidVia', w: 22 },
  ], data.projects.flatMap((p) => (p.expenses || []).map((x) => ({
    project: p.name, date: dateOrNull(x.date), category: x.category, description: x.description,
    amount: Number(x.amount) || 0, paidVia: x.paidVia,
  }))));

  addSheet(wb, 'Activity log', [
    { h: 'When', k: 'when', w: 20 }, { h: 'Who', k: 'who', w: 28 }, { h: 'Action', k: 'action', w: 10 },
    { h: 'Item', k: 'item', w: 28 }, { h: 'Summary', k: 'summary', w: 36 }, { h: 'Details', k: 'details', w: 70 },
  ], (data.activity || []).map((a) => ({
    when: when(a.createdAt, tz), who: a.userName ? `${a.userName} (${a.userEmail})` : a.userEmail, action: a.action,
    item: a.entityName, summary: a.summary, details: (a.changes || []).map(changeText).join('; '),
  })));

  return wb.xlsx.writeBuffer();
}

module.exports = { buildExcel };
