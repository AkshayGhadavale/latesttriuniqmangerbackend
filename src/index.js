require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const User = require('./models/User');
const requireAuth = require('./middleware/auth');
const scheduler = require('./services/scheduler');

const { PORT = 5000, MONGODB_URI, JWT_SECRET, CLIENT_ORIGIN, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
if (!MONGODB_URI || !JWT_SECRET) {
  console.error('Missing MONGODB_URI or JWT_SECRET. Copy .env.example to .env and fill it in.');
  process.exit(1);
}

const app = express();
app.set('trust proxy', 1);
app.use(helmet());
// CLIENT_ORIGIN can hold several sites separated by commas (e.g. localhost + your Netlify address).
const allowed = (CLIENT_ORIGIN || 'http://localhost:5173').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
app.use(cors({
  origin: (origin, cb) => cb(null, !origin || allowed.includes(origin)),
  exposedHeaders: ['Content-Disposition'],
}));
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', requireAuth, require('./routes/users'));
app.use('/api/projects', requireAuth, require('./routes/projects'));
app.use('/api/import', requireAuth, require('./routes/import'));
app.use('/api/reminders', requireAuth, require('./routes/reminders'));
app.use('/api/activity', requireAuth, require('./routes/activity'));
app.use('/api/backup', requireAuth, require('./routes/backup'));
app.use('/api/profit-distribution', requireAuth, require('./routes/profitDistribution'));

// In production, serve the built React app from the same server.
if (process.env.NODE_ENV === 'production') {
  const dist = path.join(__dirname, '../../client/dist');
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// Central error handler (async route errors land here).
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  const status =
    err.status || (['ValidationError', 'CastError'].includes(err.name) || err.name === 'MulterError' ? 400 : 500);
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? 'Server error' : err.message });
});

async function seedAdmin() {
  const count = await User.countDocuments();
  if (count === 0) {
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
      console.warn('No users yet and ADMIN_EMAIL / ADMIN_PASSWORD not set: nobody can log in.');
      return;
    }
    await User.create({ email: ADMIN_EMAIL, role: 'admin', passwordHash: await bcrypt.hash(ADMIN_PASSWORD, 12) });
    console.log(`Created first admin user: ${ADMIN_EMAIL}`);
    return;
  }
  console.log('Users already exist: ADMIN_EMAIL / ADMIN_PASSWORD in .env are only used the first time. To reset a password run: node scripts/reset-admin.js <email> <new password>');
  // Upgrade from version 1 (no roles): make sure at least one admin exists.
  if ((await User.countDocuments({ role: 'admin', active: true })) === 0) {
    const first = await User.findOne().sort({ createdAt: 1 });
    first.role = 'admin';
    first.active = true;
    await first.save();
    console.log(`No admin found, promoted ${first.email} to admin`);
  }
}

mongoose
  .connect(MONGODB_URI)
  .then(seedAdmin)
  .then(() =>
    app.listen(PORT, () => {
      console.log(`API running on http://localhost:${PORT}`);
      scheduler.start();
    })
  )
  .catch((e) => {
    console.error('Could not start:', e.message);
    process.exit(1);
  });
