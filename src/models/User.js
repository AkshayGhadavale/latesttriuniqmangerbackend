const mongoose = require('mongoose');

const ROLES = ['admin', 'member', 'viewer'];

const UserSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, default: '' },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    // admin: everything | member: add/edit projects, import | viewer: read only
    role: { type: String, enum: ROLES, default: 'member' },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const User = mongoose.model('User', UserSchema);
User.ROLES = ROLES;
module.exports = User;
