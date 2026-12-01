const jwt = require('jsonwebtoken');
const User = require('../models/User');

const RANK = { viewer: 1, member: 2, admin: 3 };

// Verifies the token, then loads the user so role changes and deactivation take effect immediately.
async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Not logged in' });
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Session expired, please log in again' });
  }
  try {
    const user = await User.findById(payload.id);
    if (!user || !user.active) return res.status(401).json({ error: 'Account is not active' });
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

// requireRole('member') = member or admin; requireRole('admin') = admin only.
const requireRole = (min) => (req, res, next) =>
  RANK[req.user.role] >= RANK[min]
    ? next()
    : res.status(403).json({ error: 'You do not have permission to do this' });

module.exports = requireAuth;
module.exports.requireRole = requireRole;
