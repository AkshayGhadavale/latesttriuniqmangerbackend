const mongoose = require('mongoose');

const PaymentSchema = new mongoose.Schema({
  date: Date,
  amount: { type: Number, default: 0, min: 0 },
  mode: { type: String, trim: true },
  note: { type: String, trim: true },
});

const ExpenseSchema = new mongoose.Schema({
  date: Date,
  category: { type: String, trim: true },
  description: { type: String, trim: true },
  amount: { type: Number, default: 0, min: 0 },
  paidVia: { type: String, trim: true },
});

const ProjectSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    clientName: { type: String, trim: true },
    clientContact: { type: String, trim: true },
    type: { type: String, trim: true },
    startDate: Date,
    deliveryDate: Date,
    status: {
      type: String,
      enum: ['Not Started', 'In Progress', 'Completed', 'On Hold'],
      default: 'Not Started',
    },
    value: { type: Number, default: 0, min: 0 },

    domain: {
      name: { type: String, trim: true },
      platform: { type: String, trim: true },
      loginId: { type: String, trim: true },
      expiryDate: Date,
    },
    hosting: {
      platform: { type: String, trim: true },
      loginId: { type: String, trim: true },
      expiryDate: Date,
    },
    website: {
      cms: { type: String, trim: true },
      adminUrl: { type: String, trim: true },
      adminLoginId: { type: String, trim: true },
      // Only WHERE the password is kept (e.g. "Bitwarden"), never the password itself.
      passwordStoredIn: { type: String, trim: true },
    },

    // Profit distribution members (users who can receive profit share)
    members: [{
      userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      name: { type: String, trim: true },
      email: { type: String, trim: true },
      addedAt: { type: Date, default: Date.now },
    }],

    payments: [PaymentSchema],
    expenses: [ExpenseSchema],
    notes: { type: String, trim: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Project', ProjectSchema);
