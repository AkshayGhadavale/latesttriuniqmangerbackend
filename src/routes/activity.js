const express = require('express');
const mongoose = require('mongoose');
const Activity = require('../models/Activity');
const { requireRole } = require('../middleware/auth');
const asyncH = require('../middleware/async');

const router = express.Router();
router.use(requireRole('admin'));

// GET /api/activity?entity=project&entityId=...&before=<lastId>&limit=50
router.get('/', asyncH(async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
  const q = {};
  if (req.query.entity) {
    if (!['project', 'user', 'system', 'profit-distribution'].includes(req.query.entity)) return res.status(400).json({ error: 'Invalid filter' });
    q.entity = req.query.entity;
  }
  if (req.query.entityId) q.entityId = String(req.query.entityId);
  if (req.query.before) {
    if (!mongoose.isValidObjectId(req.query.before)) return res.status(400).json({ error: 'Invalid cursor' });
    q._id = { $lt: req.query.before };
  }
  const rows = await Activity.find(q).sort({ _id: -1 }).limit(limit + 1).lean();
  res.json({ items: rows.slice(0, limit), hasMore: rows.length > limit });
}));

module.exports = router;
