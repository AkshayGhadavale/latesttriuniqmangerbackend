// Restore projects (and activity log) from a backup file.
//   node scripts/restore.js backups/backup-2026-11-29_0200.json.gz          (shows what is inside, changes nothing)
//   node scripts/restore.js backups/backup-2026-11-29_0200.json.gz --yes    (restores)
// Existing projects with the same id are replaced by the backup version; projects that are not in the
// backup are left alone. User accounts are never restored (backups do not contain password hashes).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const [, , file, flag] = process.argv;
if (!file) {
  console.log('Usage: node scripts/restore.js <backup-file.json.gz> [--yes]');
  process.exit(1);
}

(async () => {
  const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'));
  if (!data || !Array.isArray(data.projects)) throw new Error('This is not a Tri Unique Labs backup file');
  console.log(`Backup taken ${data.exportedAt}: ${data.projects.length} project(s), ${(data.activity || []).length} activity entries`);
  data.projects.forEach((p) => console.log(' -', p.name));
  if (flag !== '--yes') {
    console.log('\nNothing was changed. Add --yes to restore these projects into the database.');
    return;
  }
  const mongoose = require('mongoose');
  const Project = require('../src/models/Project');
  const Activity = require('../src/models/Activity');
  await mongoose.connect(process.env.MONGODB_URI);
  if (data.projects.length) {
    await Project.bulkWrite(
      data.projects.map((p) => {
        const doc = new Project(p).toObject();
        return { replaceOne: { filter: { _id: doc._id }, replacement: doc, upsert: true } };
      })
    );
  }
  if ((data.activity || []).length) {
    await Activity.bulkWrite(
      data.activity.map((a) => {
        const doc = new Activity(a).toObject();
        return { replaceOne: { filter: { _id: doc._id }, replacement: doc, upsert: true } };
      })
    );
  }
  console.log(`\nRestored ${data.projects.length} project(s).`);
  await mongoose.disconnect();
})().catch((e) => {
  console.error('Restore failed:', e.message);
  process.exit(1);
});
