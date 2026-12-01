const mongoose = require('mongoose');

// One row per reminder already sent, so the same alert is never sent twice.
const ReminderLogSchema = new mongoose.Schema({
  project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
  kind: { type: String, enum: ['Domain', 'Hosting'], required: true },
  expiryDate: { type: Date, required: true }, // renewing (new date) automatically re-enables reminders
  key: { type: String, required: true }, // '30', '15', ... or 'expired'
  sentAt: { type: Date, default: Date.now },
});
ReminderLogSchema.index({ project: 1, kind: 1, expiryDate: 1, key: 1 }, { unique: true });

module.exports = mongoose.model('ReminderLog', ReminderLogSchema);
