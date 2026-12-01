const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const requireAuth = require('../middleware/auth');
const asyncH = require('../middleware/async');
const activity = require('../services/activity');

const router = express.Router();

// Small in-memory brute-force guard: 10 failed attempts / 15 min per IP.
const attempts = new Map();
const WINDOW = 15 * 60 * 1000;
function tooMany(ip) {
  const now = Date.now();
  const list = (attempts.get(ip) || []).filter((t) => now - t < WINDOW);
  attempts.set(ip, list);
  return list.length >= 10;
}

const publicUser = (u) => ({ id: u._id, name: u.name, email: u.email, role: u.role });

router.post(
  '/login',
  asyncH(async (req, res) => {
    const ip = req.ip;
    if (tooMany(ip)) return res.status(429).json({ error: 'Too many attempts. Try again later.' });

    const email = String(req.body.email || '').toLowerCase().trim();
    const password = String(req.body.password || '');
    const user = await User.findOne({ email });
    const ok = user && user.active && (await bcrypt.compare(password, user.passwordHash));
    if (!ok) {
      attempts.get(ip).push(Date.now());
      return res.status(401).json({ error: 'Wrong email or password' });
    }
    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
    await activity.log(req, {
      user, action: 'login', entity: 'user', entityId: user._id, entityName: user.email, summary: 'Logged in',
    });
    res.json({ token, ...publicUser(user) });
  })
);

router.get('/me', requireAuth, (req, res) => res.json(publicUser(req.user)));

router.post(
  '/change-password',
  requireAuth,
  asyncH(async (req, res) => {
    const { currentPassword = '', newPassword = '' } = req.body;
    if (newPassword.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters' });
    if (!(await bcrypt.compare(currentPassword, req.user.passwordHash)))
      return res.status(400).json({ error: 'Current password is wrong' });
    req.user.passwordHash = await bcrypt.hash(newPassword, 12);
    await req.user.save();
    await activity.log(req, {
      action: 'update', entity: 'user', entityId: req.user._id, entityName: req.user.email, summary: 'Changed own password',
    });
    res.json({ ok: true });
  })
);

module.exports = router;
