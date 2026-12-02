// Create or reset an admin login directly in MongoDB (use this when you cannot log in).
//   node scripts/reset-admin.js you@example.com "NewPassword123"     -> creates the admin or resets its password
//   node scripts/reset-admin.js --hash "NewPassword123"              -> only prints the password hash (for adding by hand in MongoDB)
// Put the password in quotes. The password is never printed or logged.
const path = require('path');
const bcrypt = require('bcryptjs');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const [, , a, b] = process.argv;

(async () => {
  if (a === '--hash') {
    if (!b || b.length < 8) throw new Error('Give a password of at least 8 characters: node scripts/reset-admin.js --hash "Password"');
    console.log(await bcrypt.hash(b, 12));
    return;
  }
  const email = String(a || '').toLowerCase().trim();
  if (!/^\S+@\S+\.\S+$/.test(email) || !b) {
    throw new Error('Usage: node scripts/reset-admin.js <email> "<new password>"');
  }
  if (b.length < 8) throw new Error('Password must be at least 8 characters');
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is missing in server/.env');

  const mongoose = require('mongoose');
  const User = require('../src/models/User');
  await mongoose.connect(process.env.MONGODB_URI);
  const passwordHash = await bcrypt.hash(b, 12);
  const u = await User.findOne({ email });
  if (u) {
    u.passwordHash = passwordHash; u.role = 'admin'; u.active = true;
    await u.save();
    console.log(`Password reset. ${email} is an active admin. You can log in now.`);
  } else {
    await User.create({ email, passwordHash, role: 'admin', active: true });
    console.log(`Created admin ${email}. You can log in now.`);
  }
  await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
