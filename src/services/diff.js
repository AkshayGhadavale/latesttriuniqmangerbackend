// Works out WHAT changed between two versions of a project, in plain words.
const FIELDS = [
  ['name', 'Project name'], ['clientName', 'Client name'], ['clientContact', 'Client contact'], ['type', 'Project type'],
  ['startDate', 'Start date', 'date'], ['deliveryDate', 'Delivery date', 'date'], ['status', 'Status'],
  ['value', 'Project value', 'money'], ['notes', 'Notes'],
  ['domain.name', 'Domain name'], ['domain.platform', 'Domain platform'], ['domain.loginId', 'Domain login ID'],
  ['domain.expiryDate', 'Domain expiry', 'date'],
  ['hosting.platform', 'Hosting platform'], ['hosting.loginId', 'Hosting login ID'], ['hosting.expiryDate', 'Hosting expiry', 'date'],
  ['website.cms', 'Website platform'], ['website.adminUrl', 'Admin URL'], ['website.adminLoginId', 'Admin login ID'],
  ['website.passwordStoredIn', 'Password stored in'],
];

const inr = (n) => '₹' + (Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const isoDay = (d) => {
  const x = new Date(d);
  return isNaN(x) ? '' : x.toISOString().slice(0, 10);
};
const get = (o, path) => path.split('.').reduce((a, k) => (a == null ? a : a[k]), o);

function show(v, kind) {
  if (v === null || v === undefined || v === '') return '';
  if (kind === 'date') return isoDay(v);
  if (kind === 'money') return inr(v);
  return String(v).trim();
}

const paySig = (r) => `${isoDay(r.date)}|${Number(r.amount) || 0}|${r.mode || ''}|${r.note || ''}`;
const payText = (r) =>
  `${inr(r.amount)}${r.mode ? ' ' + r.mode : ''}${r.date ? ' on ' + isoDay(r.date) : ''}${r.note ? ' (' + r.note + ')' : ''}`;
const expSig = (r) => `${isoDay(r.date)}|${Number(r.amount) || 0}|${r.category || ''}|${r.description || ''}|${r.paidVia || ''}`;
const expText = (r) =>
  `${inr(r.amount)}${r.category ? ' ' + r.category : ''}${r.description ? ' - ' + r.description : ''}` +
  `${r.paidVia ? ' via ' + r.paidVia : ''}${r.date ? ' on ' + isoDay(r.date) : ''}`;

// Rows that exist only in `a` (removed) and only in `b` (added), ignoring order.
function rowDiff(a = [], b = [], sig) {
  const pool = new Map();
  for (const r of b) {
    const k = sig(r);
    if (!pool.has(k)) pool.set(k, []);
    pool.get(k).push(r);
  }
  const removed = [];
  for (const r of a) {
    const bucket = pool.get(sig(r));
    if (bucket && bucket.length) bucket.pop();
    else removed.push(r);
  }
  const added = [...pool.values()].flat();
  return { added, removed };
}

function diffProject(before, after) {
  const changes = [];
  for (const [path, label, kind] of FIELDS) {
    const from = show(get(before, path), kind);
    const to = show(get(after, path), kind);
    if (from !== to) changes.push({ field: label, from, to });
  }
  for (const [list, sig, text, noun] of [
    ['payments', paySig, payText, 'Payment'],
    ['expenses', expSig, expText, 'Expense'],
  ]) {
    const { added, removed } = rowDiff(before[list], after[list], sig);
    removed.forEach((r) => changes.push({ field: `${noun} removed`, from: text(r), to: '' }));
    added.forEach((r) => changes.push({ field: `${noun} added`, from: '', to: text(r) }));
  }
  return changes;
}

function summarize(changes) {
  const names = [...new Set(changes.map((c) => c.field))];
  const head = names.slice(0, 4).join(', ');
  return `Changed ${head}${names.length > 4 ? ` +${names.length - 4} more` : ''}`;
}

const changeText = (c) =>
  c.from && c.to ? `${c.field}: ${c.from} → ${c.to}` : c.to ? `${c.field}: ${c.to}` : c.from ? `${c.field}: ${c.from}` : c.field;

// Compute project totals: value, received, expenses, balance, profit
function totals(p) {
  const received = (p.payments || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const expenses = (p.expenses || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const value = Number(p.value) || 0;
  return { value, received, expenses, balance: value - received, profit: received - expenses };
}

module.exports = { diffProject, summarize, changeText, inr, totals };
