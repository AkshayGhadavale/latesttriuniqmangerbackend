const express = require('express');
const multer = require('multer');
const Project = require('../models/Project');
const { parseWorkbook } = require('../services/excelImport');
const { requireRole } = require('../middleware/auth');
const asyncH = require('../middleware/async');
const activity = require('../services/activity');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (/\.xlsx$/i.test(file.originalname)) return cb(null, true);
    const e = new Error('Please upload an .xlsx file');
    e.status = 400;
    cb(e);
  },
});

const sum = (list) => list.reduce((s, x) => s + (x.amount || 0), 0);

// POST /api/import/excel            -> imports new projects
// POST /api/import/excel?dryRun=1   -> only shows what would happen
router.post(
  '/excel',
  requireRole('member'),
  upload.single('file'),
  asyncH(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Choose an .xlsx file first' });
    const dryRun = req.query.dryRun === '1' || req.query.dryRun === 'true';
    const { projects, skipped } = await parseWorkbook(req.file.buffer);

    const items = [];
    let created = 0;
    for (const { sheet, ...p } of projects) {
      // Same project name (case-insensitive) = duplicate, so importing twice is safe.
      const exists = await Project.findOne({ name: p.name }).collation({ locale: 'en', strength: 2 }).select('_id');
      const received = sum(p.payments);
      const expenses = sum(p.expenses);
      const item = {
        sheet, name: p.name, clientName: p.clientName, value: p.value, received, expenses,
        payments: p.payments.length, expenseRows: p.expenses.length,
        result: exists ? 'duplicate' : 'new',
      };
      if (!exists && !dryRun) {
        await Project.create(p);
        item.result = 'imported';
        created++;
      }
      items.push(item);
    }
    if (!dryRun && created > 0) {
      await activity.log(req, {
        action: 'import', entity: 'system', entityName: req.file.originalname,
        summary: `Imported ${created} project(s) from Excel`,
        changes: items.filter((i) => i.result === 'imported').map((i) => ({ field: 'Project added', to: i.name })),
      });
    }
    res.json({
      dryRun, created, skippedDuplicates: items.filter((i) => i.result === 'duplicate').length,
      emptySheets: skipped, items,
    });
  })
);

module.exports = router;
