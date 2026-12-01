const express = require('express');
const backup = require('../services/backup');
const { buildExcel } = require('../services/exportExcel');
const activity = require('../services/activity');
const { requireRole } = require('../middleware/auth');
const asyncH = require('../middleware/async');

const router = express.Router();
router.use(requireRole('admin'));

router.get('/status', (_req, res) => {
  res.json({
    enabled: process.env.BACKUP_ENABLED !== 'false',
    schedule: process.env.BACKUP_CRON || '0 2 * * *',
    timeZone: backup.tz(),
    keepDays: backup.keepDays(),
    files: backup.list(),
  });
});

// One-click Excel export of everything.
router.get('/excel', asyncH(async (req, res) => {
  const data = await backup.snapshot();
  const buf = await buildExcel(data, backup.tz());
  const day = backup.stamp().slice(0, 10);
  await activity.log(req, {
    action: 'export', entity: 'system', entityName: 'Excel export',
    summary: `Downloaded Excel backup (${data.projects.length} projects)`,
  });
  res.set({
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="Tri_Unique_Labs_Backup_${day}.xlsx"`,
  });
  res.send(Buffer.from(buf));
}));

// Make a database backup file right now.
router.post('/run', asyncH(async (req, res) => {
  const r = await backup.runBackup();
  await activity.log(req, {
    action: 'backup', entity: 'system', entityName: r.name,
    summary: `Manual backup (${r.projects} projects)`,
  });
  res.json(r);
}));

router.get('/file/:name', (req, res) => {
  const file = backup.resolveFile(req.params.name);
  if (!file) return res.status(404).json({ error: 'Backup file not found' });
  res.download(file, req.params.name);
});

module.exports = router;
