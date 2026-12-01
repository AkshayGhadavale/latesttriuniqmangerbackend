const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { promisify } = require('util');

const gzip = promisify(zlib.gzip);
const NAME_RE = /^backup-\d{4}-\d{2}-\d{2}_\d{4}\.json\.gz$/;

const tz = () => process.env.BACKUP_TZ || process.env.REMINDER_TZ || 'Asia/Kolkata';
const keepDays = () => Math.max(1, Number(process.env.BACKUP_KEEP_DAYS) || 30);
const backupDir = () => path.resolve(process.env.BACKUP_DIR || path.join(__dirname, '../../backups'));

function stamp(now = new Date(), zone = tz()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(now).map((x) => [x.type, x.value])
  );
  return `${p.year}-${p.month}-${p.day}_${p.hour === '24' ? '00' : p.hour}${p.minute}`;
}

// Everything worth keeping. Password hashes are deliberately NOT included.
async function snapshot() {
  const Project = require('../models/Project');
  const Activity = require('../models/Activity');
  const User = require('../models/User');
  const [projects, activity, users] = await Promise.all([
    Project.find().sort({ createdAt: 1 }).lean(),
    Activity.find().sort({ _id: -1 }).limit(50000).lean(),
    User.find().select('-passwordHash').lean(),
  ]);
  return { app: 'tri-unique-labs', version: 1, exportedAt: new Date().toISOString(), projects, activity, users };
}

function list(dir = backupDir()) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((n) => NAME_RE.test(n))
    .map((name) => {
      const st = fs.statSync(path.join(dir, name));
      return { name, size: st.size, modified: st.mtime };
    })
    .sort((a, b) => b.modified - a.modified);
}

// Writes the file (temp file then rename, so a crash never leaves a half backup) and deletes old ones.
async function writeBackup(data, { dir = backupDir(), keep = keepDays(), now = new Date(), zone = tz() } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const name = `backup-${stamp(now, zone)}.json.gz`;
  const target = path.join(dir, name);
  const tmp = target + '.tmp';
  const buf = await gzip(Buffer.from(JSON.stringify(data)));
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, target);

  const cutoff = now.getTime() - keep * 86400000;
  const removed = [];
  for (const f of list(dir)) {
    if (f.name !== name && f.modified.getTime() < cutoff) {
      fs.unlinkSync(path.join(dir, f.name));
      removed.push(f.name);
    }
  }
  return { name, size: buf.length, removed };
}

async function runBackup() {
  const data = await snapshot();
  const r = await writeBackup(data);
  return { ...r, projects: data.projects.length, activity: data.activity.length };
}

// Safe path for downloads: only exact backup file names are accepted.
function resolveFile(name) {
  if (!NAME_RE.test(String(name))) return null;
  const p = path.join(backupDir(), name);
  return fs.existsSync(p) ? p : null;
}

module.exports = { snapshot, list, writeBackup, runBackup, resolveFile, stamp, backupDir, keepDays, tz, NAME_RE };
