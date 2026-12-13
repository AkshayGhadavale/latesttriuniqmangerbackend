const express = require('express');
const mongoose = require('mongoose');
const Project = require('../models/Project');
const ReminderLog = require('../models/ReminderLog');
const { requireRole } = require('../middleware/auth');
const asyncH = require('../middleware/async');
const activity = require('../services/activity');
const { diffProject, summarize, inr } = require('../services/diff');

const router = express.Router();

// Only these fields can be written from the client (prevents mass-assignment).
const FIELDS = [
  'name', 'clientName', 'clientContact', 'type', 'startDate', 'deliveryDate', 'status', 'value',
  'domain', 'hosting', 'website', 'payments', 'expenses', 'notes', 'members',
];
function pick(body) {
  const out = {};
  for (const k of FIELDS) if (body[k] !== undefined) out[k] = body[k];
  return out;
}
function validId(req, res, next) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid project id' });
  next();
}

// Everyone logged in (including viewers) can read.
router.get('/', asyncH(async (_req, res) => {
  res.json(await Project.find().sort({ createdAt: -1 }));
}));

router.get('/:id', validId, asyncH(async (req, res) => {
  const p = await Project.findById(req.params.id);
  if (!p) return res.status(404).json({ error: 'Project not found' });
  res.json(p);
}));

// Members and admins can create / edit.
router.post('/', requireRole('member'), asyncH(async (req, res) => {
  const p = await Project.create(pick(req.body));
  await activity.log(req, {
    action: 'create', entityId: p._id, entityName: p.name,
    summary: `Created project${p.value ? ` (value ${inr(p.value)})` : ''}`,
  });
  res.status(201).json(p);
}));

router.put('/:id', requireRole('member'), validId, asyncH(async (req, res) => {
  const before = await Project.findById(req.params.id).lean();
  if (!before) return res.status(404).json({ error: 'Project not found' });
  const p = await Project.findByIdAndUpdate(req.params.id, pick(req.body), { new: true, runValidators: true });
  if (!p) return res.status(404).json({ error: 'Project not found' });
  const changes = diffProject(before, p.toObject());
  if (changes.length) {
    await activity.log(req, {
      action: 'update', entityId: p._id, entityName: p.name, summary: summarize(changes), changes,
    });
  }
  res.json(p);
}));

// Only admins can delete.
router.delete('/:id', requireRole('admin'), validId, asyncH(async (req, res) => {
  const p = await Project.findByIdAndDelete(req.params.id);
  if (!p) return res.status(404).json({ error: 'Project not found' });
  await ReminderLog.deleteMany({ project: p._id });
  await activity.log(req, {
    action: 'delete', entityId: p._id, entityName: p.name, summary: 'Deleted project',
  });
  res.json({ ok: true });
}));

module.exports = router;
