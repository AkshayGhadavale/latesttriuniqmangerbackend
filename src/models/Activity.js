const mongoose = require('mongoose');

// Append-only audit trail. There is no API to edit or delete these rows.
const ChangeSchema = new mongoose.Schema({ field: String, from: String, to: String }, { _id: false });

const ActivitySchema = new mongoose.Schema(
  {
    userId: mongoose.Schema.Types.ObjectId,
    userEmail: { type: String, default: 'system' },
    userName: { type: String, default: '' },
    action: { type: String, enum: ['create', 'update', 'delete', 'import', 'login', 'export', 'backup'], required: true },
    entity: { type: String, enum: ['project', 'user', 'system'], default: 'project' },
    entityId: String,
    entityName: String,
    summary: String,
    changes: [ChangeSchema],
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
ActivitySchema.index({ entityId: 1, _id: -1 });
ActivitySchema.index({ entity: 1, _id: -1 });

module.exports = mongoose.model('Activity', ActivitySchema);
