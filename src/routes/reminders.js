const express = require('express');
const notify = require('../services/notify');
const svc = require('../services/reminders');
const { requireRole } = require('../middleware/auth');
const asyncH = require('../middleware/async');

const router = express.Router();
router.use(requireRole('admin'));

router.get('/status', asyncH(async (_req, res) => {
  const rec = await svc.recipients();
  const pending = await svc.pending();
  res.json({
    email: { configured: notify.emailConfigured(), recipients: rec.emails },
    whatsapp: { configured: notify.whatsappConfigured(), recipients: rec.whatsapp },
    schedule: process.env.REMINDER_CRON || '0 9 * * *',
    timeZone: svc.timeZone(),
    days: svc.thresholds(),
    enabled: process.env.REMINDERS_ENABLED !== 'false',
    pending: pending.map((i) => ({ ...i, text: svc.describe(i) })),
  });
}));

router.post('/run', asyncH(async (_req, res) => res.json(await svc.run())));
router.post('/test', asyncH(async (_req, res) => res.json(await svc.sendTest())));

module.exports = router;
