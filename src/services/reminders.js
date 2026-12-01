const Project = require('../models/Project');
const ReminderLog = require('../models/ReminderLog');
const User = require('../models/User');
const notify = require('./notify');

const timeZone = () => process.env.REMINDER_TZ || 'Asia/Kolkata';
const thresholds = () => {
  const list = (process.env.REMINDER_DAYS || '30,15,7,3,1,0')
    .split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n) && n >= 0);
  return (list.length ? list : [30, 15, 7, 3, 1, 0]).sort((a, b) => a - b);
};
const splitList = (s) => (s || '').split(',').map((x) => x.trim()).filter(Boolean);

// Midnight (as a UTC number) of "today" in the given time zone.
function dayInTz(now, tz) {
  const s = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}
// Expiry dates come from <input type="date"> and are stored as UTC midnight.
const expiryDay = (d) => {
  const x = new Date(d);
  return Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate());
};
const iso = (d) => new Date(d).toISOString().slice(0, 10);
const fmt = (d) => new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

// Which expiries need a reminder right now. For each one we pick the smallest threshold that is
// still >= days left, so a missed day (server off) still produces the alert on the next run.
function collectDue(projects, { now = new Date(), tz = timeZone(), days = thresholds() } = {}) {
  const today = dayInTz(now, tz);
  const out = [];
  for (const p of projects) {
    const d = p.domain || {};
    const h = p.hosting || {};
    const items = [
      ['Domain', d.expiryDate, [d.name, d.platform && `(${d.platform})`].filter(Boolean).join(' ')],
      ['Hosting', h.expiryDate, h.platform || ''],
    ];
    for (const [kind, date, label] of items) {
      if (!date) continue;
      const left = Math.round((expiryDay(date) - today) / 86400000);
      let key;
      if (left < 0) key = 'expired';
      else {
        const t = days.find((x) => x >= left);
        if (t === undefined) continue;
        key = String(t);
      }
      out.push({ projectId: String(p._id), project: p.name, kind, label, expiryDate: date, daysLeft: left, key });
    }
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft);
}

const logKey = (i) => `${i.projectId}|${i.kind}|${iso(i.expiryDate)}|${i.key}`;

function describe(i) {
  const when = i.daysLeft < 0 ? `EXPIRED ${-i.daysLeft} day(s) ago` : i.daysLeft === 0 ? 'expires TODAY' : `expires in ${i.daysLeft} day(s)`;
  return `${i.project} - ${i.kind}${i.label ? ' ' + i.label : ''}: ${when} (${fmt(i.expiryDate)})`;
}

async function pending(now = new Date()) {
  const projects = await Project.find({
    $or: [{ 'domain.expiryDate': { $ne: null } }, { 'hosting.expiryDate': { $ne: null } }],
  }).select('name domain hosting');
  const due = collectDue(projects, { now });
  if (!due.length) return [];
  const logs = await ReminderLog.find({ project: { $in: [...new Set(due.map((d) => d.projectId))] } });
  const done = new Set(logs.map((l) => `${l.project}|${l.kind}|${iso(l.expiryDate)}|${l.key}`));
  return due.filter((i) => !done.has(logKey(i)));
}

async function recipients() {
  let emails = splitList(process.env.REMINDER_EMAILS);
  if (!emails.length) {
    emails = (await User.find({ role: 'admin', active: true }).select('email')).map((u) => u.email);
  }
  return { emails, whatsapp: splitList(process.env.REMINDER_WHATSAPP_TO) };
}

async function deliver(subject, text) {
  const rec = await recipients();
  const results = {};
  if (notify.emailConfigured() && rec.emails.length) {
    try { await notify.sendEmail(rec.emails, subject, text); results.email = { ok: true, to: rec.emails.length }; }
    catch (e) { results.email = { ok: false, error: e.message }; }
  }
  if (notify.whatsappConfigured() && rec.whatsapp.length) {
    try { const r = await notify.sendWhatsApp(rec.whatsapp, text); results.whatsapp = { ok: true, to: r.sent, failed: r.failed }; }
    catch (e) { results.whatsapp = { ok: false, error: e.message }; }
  }
  return results;
}

// Sends one combined message for everything that is due and not yet reminded.
async function run({ now = new Date() } = {}) {
  const list = await pending(now);
  if (!list.length) return { pending: 0, sent: false, message: 'Nothing is due for a reminder.' };

  const lines = list.map((i) => `- ${describe(i)}`);
  const text = `Tri Unique Labs - renewal reminders\n\n${lines.join('\n')}\n\nPlease renew these before they expire.`;
  const results = await deliver(`Renewal reminder: ${list.length} item(s) need attention`, text);

  if (!Object.keys(results).length)
    return { pending: list.length, sent: false, message: 'No reminder channel is set up yet (see README).', items: lines };

  const sent = Object.values(results).some((r) => r.ok);
  if (sent) {
    await ReminderLog.insertMany(
      list.map((i) => ({ project: i.projectId, kind: i.kind, expiryDate: i.expiryDate, key: i.key })),
      { ordered: false }
    ).catch(() => {}); // duplicates are fine
  }
  return { pending: list.length, sent, results, items: lines };
}

async function sendTest() {
  const results = await deliver('Test message from Tri Unique Labs', 'This is a test message from Tri Unique Labs. Reminders are working.');
  return Object.keys(results).length ? { results } : { results, message: 'No reminder channel is set up yet (see README).' };
}

module.exports = { collectDue, describe, logKey, pending, recipients, run, sendTest, thresholds, timeZone };
