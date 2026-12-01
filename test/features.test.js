// Tests for the activity-log diff, Excel export and backup files. No MongoDB needed.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const ExcelJS = require('exceljs');
const { diffProject, summarize, changeText } = require('../src/services/diff');
const { buildExcel } = require('../src/services/exportExcel');
const backup = require('../src/services/backup');

let passed = 0;
async function t(name, fn) {
  await fn();
  passed++;
  console.log('ok -', name);
}

const base = () => ({
  name: 'Dreamland Hotel', clientName: 'Mr. Rathod', status: 'In Progress', value: 35000,
  startDate: new Date('2026-04-19'), domain: { name: 'a.com', expiryDate: new Date('2026-12-20') },
  hosting: { platform: 'Hostinger' }, website: { cms: 'WordPress' },
  payments: [{ date: new Date('2026-09-01'), amount: 10000, mode: 'UPI', note: 'Advance' }],
  expenses: [{ date: new Date('2026-09-02'), category: 'Domain', description: 'a.com', amount: 899, paidVia: 'GoDaddy' }],
});

(async () => {
  await t('Diff: no change gives no log entry (dates as Date or string are equal)', () => {
    const a = base();
    const b = base();
    b.startDate = '2026-04-19T00:00:00.000Z';
    assert.deepStrictEqual(diffProject(a, b), []);
  });

  await t('Diff: edited fields show old and new value', () => {
    const b = base();
    b.status = 'Completed';
    b.value = 45000;
    b.domain.expiryDate = new Date('2027-12-20');
    b.clientName = '';
    const c = diffProject(base(), b);
    const f = (label) => c.find((x) => x.field === label);
    assert.deepStrictEqual(f('Status'), { field: 'Status', from: 'In Progress', to: 'Completed' });
    assert.strictEqual(f('Project value').from, '₹35,000');
    assert.strictEqual(f('Project value').to, '₹45,000');
    assert.strictEqual(f('Domain expiry').to, '2027-12-20');
    assert.strictEqual(f('Client name').to, '');
    assert.strictEqual(c.length, 4);
    assert.strictEqual(summarize(c), 'Changed Client name, Status, Project value, Domain expiry');
    assert.strictEqual(changeText(f('Status')), 'Status: In Progress → Completed');
  });

  await t('Diff: payments and expenses added / removed', () => {
    const b = base();
    b.payments.push({ date: new Date('2026-10-15'), amount: 10000, mode: 'Bank Transfer', note: 'Final' });
    b.expenses = [];
    const c = diffProject(base(), b);
    assert.deepStrictEqual(c.map((x) => x.field).sort(), ['Expense removed', 'Payment added']);
    assert.ok(c.find((x) => x.field === 'Payment added').to.includes('₹10,000 Bank Transfer on 2026-10-15'));
    assert.ok(c.find((x) => x.field === 'Expense removed').from.includes('Domain'));
  });

  await t('Diff: changing a payment amount shows as removed + added', () => {
    const b = base();
    b.payments[0].amount = 12000;
    const c = diffProject(base(), b);
    assert.strictEqual(c.length, 2);
  });

  await t('Diff: duplicate identical rows are counted correctly', () => {
    const a = base();
    a.payments = [a.payments[0], { ...a.payments[0] }];
    const b = base(); // only one of the two
    const c = diffProject(a, b);
    assert.deepStrictEqual(c.map((x) => x.field), ['Payment removed']);
  });

  await t('Excel export has all sheets, correct numbers and a total', async () => {
    const data = {
      exportedAt: '2026-11-29T05:00:00Z',
      projects: [
        { ...base(), _id: '1' },
        { ...base(), _id: '2', name: 'Second', value: 10000, payments: [{ date: new Date('2026-10-01'), amount: 4000 }], expenses: [] },
      ],
      activity: [{
        createdAt: '2026-11-29T04:00:00Z', userEmail: 'a@b.com', userName: 'Asha', action: 'update', entityName: 'Second',
        summary: 'Changed Status', changes: [{ field: 'Status', from: 'A', to: 'B' }],
      }],
    };
    const buf = await buildExcel(data, 'Asia/Kolkata');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    assert.deepStrictEqual(wb.worksheets.map((w) => w.name), ['Projects', 'Payments', 'Expenses', 'Activity log']);
    const ps = wb.getWorksheet('Projects');
    assert.strictEqual(ps.getRow(2).getCell(1).value, 'Dreamland Hotel');
    assert.strictEqual(ps.getRow(2).getCell(9).value, 10000);
    assert.strictEqual(ps.getRow(2).getCell(12).value, 10000 - 899);
    assert.strictEqual(ps.getRow(3).getCell(10).value, 6000);
    const tot = ps.getRow(5);
    assert.strictEqual(tot.getCell(1).value, 'TOTAL');
    assert.strictEqual(tot.getCell(8).value.formula, 'SUM(H2:H3)');
    assert.strictEqual(tot.getCell(8).value.result, 45000);
    assert.strictEqual(wb.getWorksheet('Payments').rowCount, 3);
    assert.strictEqual(wb.getWorksheet('Expenses').rowCount, 2);
    const act = wb.getWorksheet('Activity log').getRow(2);
    assert.ok(String(act.getCell(2).value).includes('Asha'));
    assert.ok(String(act.getCell(6).value).includes('Status: A → B'));
  });

  await t('Excel export works with no projects', async () => {
    const buf = await buildExcel({ projects: [], activity: [] });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    assert.strictEqual(wb.worksheets.length, 4);
  });

  await t('Backup file: gz round trip, safe name, old files pruned', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tul-bk-'));
    const old = path.join(dir, 'backup-2026-01-01_0200.json.gz');
    fs.writeFileSync(old, 'x');
    const tenDays = new Date('2026-11-29T10:00:00Z');
    fs.utimesSync(old, new Date('2026-01-01'), new Date('2026-01-01'));
    const keepMe = path.join(dir, 'backup-2026-11-25_0200.json.gz');
    fs.writeFileSync(keepMe, 'y');
    fs.utimesSync(keepMe, new Date('2026-11-25'), new Date('2026-11-25'));
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'not a backup');

    const data = { projects: [{ name: 'P' }], activity: [], exportedAt: 'now' };
    const r = await backup.writeBackup(data, { dir, keep: 30, now: tenDays, zone: 'Asia/Kolkata' });
    assert.strictEqual(r.name, 'backup-2026-11-29_1530.json.gz');
    assert.deepStrictEqual(r.removed, ['backup-2026-01-01_0200.json.gz']);
    const back = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, r.name))).toString());
    assert.deepStrictEqual(back, data);
    assert.ok(fs.existsSync(keepMe) && fs.existsSync(path.join(dir, 'notes.txt')), 'recent and unrelated files stay');
    assert.ok(!fs.readdirSync(dir).some((n) => n.endsWith('.tmp')), 'no temp file left behind');
    assert.deepStrictEqual(backup.list(dir).map((f) => f.name).sort(), ['backup-2026-11-25_0200.json.gz', r.name].sort());
    fs.rmSync(dir, { recursive: true });
  });

  await t('Backup download only accepts exact backup file names', () => {
    for (const bad of ['../../etc/passwd', '..%2f..%2fx', 'backup-2026-01-01_0200.json.gz/../../x', 'backup.json', '']) {
      assert.strictEqual(backup.resolveFile(bad), null, bad);
    }
  });

  await t('Backup timestamp uses India time and handles midnight', () => {
    assert.strictEqual(backup.stamp(new Date('2026-11-29T18:30:00Z'), 'Asia/Kolkata'), '2026-11-30_0000');
    assert.strictEqual(backup.stamp(new Date('2026-11-29T04:00:00Z'), 'Asia/Kolkata'), '2026-11-29_0930');
  });

  console.log(`\n${passed} tests passed`);
})().catch((e) => {
  console.error('FAILED:', e.stack || e.message);
  process.exit(1);
});
