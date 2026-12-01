const express = require('express');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('../models/User');
const { requireRole } = require('../middleware/auth');
const asyncH = require('../middleware/async');
const activity = require('../services/activity');

const router = express.Router();
router.use(requireRole('admin'));

const clean = (u) => ({
  id: u._id, name: u.name, email: u.email, role: u.role, active: u.active, createdAt: u.createdAt,
});
const isSelf = (req, u) => String(u._id) === String(req.user._id);
const otherActiveAdmins = (u) => User.countDocuments({ role: 'admin', active: true, _id: { $ne: u._id } });

function validId(req, res, next) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid user id' });
  next();
}

router.get('/', asyncH(async (_req, res) => {
  res.json((await User.find().sort({ createdAt: 1 })).map(clean));
}));

router.post('/', asyncH(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').toLowerCase().trim();
  const password = String(req.body.password || '');
  const role = req.body.role || 'member';
  if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email' });
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  if (!User.ROLES.includes(role)) return res.status(400).json({ error: 'Invalid role' });
  if (await User.findOne({ email })) return res.status(409).json({ error: 'A user with this email already exists' });
  const u = await User.create({ name, email, role, passwordHash: await bcrypt.hash(password, 12) });
  await activity.log(req, {
    action: 'create', entity: 'user', entityId: u._id, entityName: u.email, summary: `Added user with role ${role}`,
  });
  res.status(201).json(clean(u));
}));

router.put('/:id', validId, asyncH(async (req, res) => {
  const u = await User.findById(req.params.id);
  if (!u) return res.status(404).json({ error: 'User not found' });
  const { name, role, active, password } = req.body;

  if (role !== undefined) {
    if (!User.ROLES.includes(role)) return res.status(400).json({ error: 'Invalid role' });
    if (role !== u.role && isSelf(req, u)) return res.status(400).json({ error: 'You cannot change your own role' });
  }
  if (active === false && isSelf(req, u)) return res.status(400).json({ error: 'You cannot deactivate yourself' });

  const losesAdmin = u.role === 'admin' && ((role && role !== 'admin') || active === false);
  if (losesAdmin && (await otherActiveAdmins(u)) === 0)
    return res.status(400).json({ error: 'There must be at least one active admin' });

  const changes = [];
  if (name !== undefined && String(name).trim() !== u.name) {
    changes.push({ field: 'Name', from: u.name, to: String(name).trim() });
    u.name = String(name).trim();
  }
  if (role !== undefined && role !== u.role) {
    changes.push({ field: 'Role', from: u.role, to: role });
    u.role = role;
  }
  if (active !== undefined && !!active !== u.active) {
    changes.push({ field: 'Status', from: u.active ? 'Active' : 'Disabled', to: active ? 'Active' : 'Disabled' });
    u.active = !!active;
  }
  if (password) {
    if (String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
    u.passwordHash = await bcrypt.hash(String(password), 12);
    changes.push({ field: 'Password', from: '', to: 'reset by admin' }); // the password itself is never logged
  }
  await u.save();
  if (changes.length) {
    await activity.log(req, {
      action: 'update', entity: 'user', entityId: u._id, entityName: u.email,
      summary: `Changed ${changes.map((c) => c.field).join(', ')}`, changes,
    });
  }
  res.json(clean(u));
}));

router.delete('/:id', validId, asyncH(async (req, res) => {
  const u = await User.findById(req.params.id);
  if (!u) return res.status(404).json({ error: 'User not found' });
  if (isSelf(req, u)) return res.status(400).json({ error: 'You cannot delete yourself' });
  if (u.role === 'admin' && (await otherActiveAdmins(u)) === 0)
    return res.status(400).json({ error: 'There must be at least one active admin' });
  await u.deleteOne();
  await activity.log(req, {
    action: 'delete', entity: 'user', entityId: u._id, entityName: u.email, summary: 'Deleted user',
  });
  res.json({ ok: true });
}));

module.exports = router;
