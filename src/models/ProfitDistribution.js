const mongoose = require('mongoose');

const AllocationSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  userName: { type: String, trim: true },
  userEmail: { type: String, trim: true },
  type: { type: String, enum: ['percentage', 'fixed'], required: true },
  value: { type: Number, required: true, min: 0 }, // percentage (0-100) or fixed amount
  allocatedAmount: { type: Number, default: 0, min: 0 }, // computed amount in INR
  paidAmount: { type: Number, default: 0, min: 0 },
  pendingAmount: { type: Number, default: 0, min: 0 },
  status: { type: String, enum: ['pending', 'partial', 'paid'], default: 'pending' },
  notes: { type: String, trim: true },
}, { _id: true, timestamps: true });

const DistributionSchema = new mongoose.Schema({
  projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
  projectName: { type: String, trim: true },
  // Snapshot of project profit at time of distribution
  projectProfit: { type: Number, default: 0 },
  projectValue: { type: Number, default: 0 },
  projectReceived: { type: Number, default: 0 },
  projectExpenses: { type: Number, default: 0 },
  allocations: [AllocationSchema],
  totalAllocated: { type: Number, default: 0, min: 0 },
  totalPaid: { type: Number, default: 0, min: 0 },
  totalPending: { type: Number, default: 0, min: 0 },
  unallocatedProfit: { type: Number, default: 0 },
  notes: { type: String, trim: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

DistributionSchema.index({ projectId: 1, createdAt: -1 });

module.exports = mongoose.model('ProfitDistribution', DistributionSchema);