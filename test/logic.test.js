// Tests for the parts that do not need MongoDB: Excel import parser and reminder logic.
// Run with: npm test
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseWorkbook } = require('../src/services/excelImport');
const { collectDue, logKey, describe } = require('../src/services/reminders');

let passed = 0;
async function t(name, fn) {
  await fn();
  passed++;
  console.log('ok -', name);
}

(async () => {
  await t('Excel import reads the project tab', async () => {
    const { projects, skipped } = await parseWorkbook(fs.readFileSync(path.join(__dirname, 'sample.xlsx')));
    assert.strictEqual(projects.length, 1, 'only Project 1 has a name');
    assert.ok(skipped.length >= 29, 'blank tabs are skipped');
    const p = projects[0];
    assert.strictEqual(p.name, 'Dreamland Hotel');
    assert.strictEqual(p.status, 'Completed');
    assert.strictEqual(p.value, 35000);
    assert.strictEqual(p.type, 'Hotel Website');
    assert.strictEqual(p.startDate.toISOString().slice(0, 10), '2026-04-19');
    assert.strictEqual(p.domain.name, 'rathodinteriors.in');
    assert.strictEqual(p.domain.platform, 'GoDaddy');
    assert.strictEqual(p.domain.expiryDate.toISOString().slice(0, 10), '2026-12-20');
    assert.strictEqual(p.hosting.platform, 'Hostinger');
    assert.strictEqual(p.hosting.expiryDate.toISOString().slice(0, 10), '2027-09-01');
    assert.strictEqual(p.website.cms, 'WordPress');
    assert.strictEqual(p.website.adminUrl, 'rathodinteriors.in/wp-admin');
    assert.strictEqual(p.website.adminLoginId, 'admin_rathod');
    assert.strictEqual(p.website.passwordStoredIn, 'Bitwarden vault');
    assert.strictEqual(p.payments.length, 2);
    assert.strictEqual(p.payments.reduce((s, x) => s + x.amount, 0), 20000);
    assert.strictEqual(p.payments[0].mode, 'UPI');
    assert.strictEqual(p.expenses.length, 2);
    assert.strictEqual(p.expenses[0].amount, 899);
    assert.strictEqual(p.expenses[1].description, 'Hostinger');
  });

  await t('Excel import rejects a non-Excel file cleanly', async () => {
    await assert.rejects(() => parseWorkbook(Buffer.from('not an excel file')), (e) => e.status === 400);
  });

  const now = new Date('2026-11-29T00:30:00+05:30'); // 29 Nov 2026 in India
  const mk = (id, domainExp, hostExp) => ({
    _id: id, name: 'P' + id,
    domain: { name: 'd' + id + '.com', platform: 'GoDaddy', expiryDate: domainExp && new Date(domainExp) },
    hosting: { platform: 'Hostinger', expiryDate: hostExp && new Date(hostExp) },
  });
  const key = (list, id, kind) => list.find((i) => i.projectId === id && i.kind === kind)?.key;

  await t('Reminder thresholds: 30/15/7/3/1/0 and expired', () => {
    const list = collectDue(
      [
        mk('a', '2026-12-20', '2027-09-01'), // 21 days  -> 30
        mk('b', '2026-12-06', null),         // 7 days   -> 7
        mk('c', '2026-12-04', null),         // 5 days   -> 7 (missed day still alerts)
        mk('d', '2026-11-29', null),         // today    -> 0
        mk('e', '2026-11-28', null),         // yesterday-> expired
        mk('f', '2027-03-01', null),         // far away -> none
        mk('g', '2026-12-30', null),         // 31 days  -> none
        mk('h', '2026-12-29', null),         // 30 days  -> 30
      ],
      { now, tz: 'Asia/Kolkata', days: [0, 1, 3, 7, 15, 30] }
    );
    assert.strictEqual(key(list, 'a', 'Domain'), '30');
    assert.strictEqual(key(list, 'a', 'Hosting'), undefined);
    assert.strictEqual(key(list, 'b', 'Domain'), '7');
    assert.strictEqual(key(list, 'c', 'Domain'), '7');
    assert.strictEqual(key(list, 'd', 'Domain'), '0');
    assert.strictEqual(key(list, 'e', 'Domain'), 'expired');
    assert.strictEqual(key(list, 'f', 'Domain'), undefined);
    assert.strictEqual(key(list, 'g', 'Domain'), undefined);
    assert.strictEqual(key(list, 'h', 'Domain'), '30');
    assert.strictEqual(list[0].daysLeft, -1, 'sorted soonest first');
  });

  await t('Reminder day uses the India date, not UTC', () => {
    // 29 Nov 00:30 IST is still 28 Nov in UTC; expiring 29 Nov must count as "today".
    const list = collectDue([mk('x', '2026-11-29', null)], { now, tz: 'Asia/Kolkata', days: [0, 30] });
    assert.strictEqual(list[0].daysLeft, 0);
  });

  await t('Same alert gets the same log key; renewing changes it', () => {
    const [a] = collectDue([mk('z', '2026-12-04', null)], { now, tz: 'Asia/Kolkata', days: [7] });
    const [b] = collectDue([mk('z', '2026-12-04', null)], { now: new Date('2026-11-30T10:00:00+05:30'), tz: 'Asia/Kolkata', days: [7] });
    assert.strictEqual(logKey(a), logKey(b), 'no duplicate reminder on the next day');
    const [c] = collectDue([mk('z', '2027-12-04', null)], { now: new Date('2027-11-29T10:00:00+05:30'), tz: 'Asia/Kolkata', days: [7, 30] });
    assert.notStrictEqual(logKey(a), logKey(c), 'new expiry date = new reminders');
  });

  await t('Message text is readable', () => {
    const [i] = collectDue([mk('m', '2026-12-04', null)], { now, tz: 'Asia/Kolkata', days: [7] });
    const text = describe(i);
    assert.ok(text.includes('Domain') && text.includes('expires in 5 day(s)') && text.includes('04 Dec 2026'), text);
  });

  console.log(`\n${passed} tests passed`);
})().catch((e) => {
  console.error('FAILED:', e.message);
  process.exit(1);
});
