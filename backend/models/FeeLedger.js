import mongoose from 'mongoose';

const monthlyFeeSchema = new mongoose.Schema({
  month_name: {
    type: String,
    enum: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    required: true
  },
  status: {
    type: String,
    enum: ['Paid', 'Unpaid', 'Partial/Pending'],
    default: 'Unpaid'
  },
  amount_paid: {
    type: Number,
    default: 0
  },
  payment_date: {
    type: Date,
    default: null
  },
  receipt_id: {
    type: String,
    default: null
  },
  transaction_method: {
    type: String,
    default: null
  },
  transactions: [{
    receipt_id: { type: String, required: true },
    amount: { type: Number, required: true },
    payment_date: { type: Date, default: Date.now },
    transaction_method: { type: String, default: 'Online Gateway' }
  }]
}, { _id: false });

const feeLedgerSchema = new mongoose.Schema({
  institution: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institution',
    required: true,
    index: true
  },
  student_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Student',
    required: true,
    unique: true
  },
  year: {
    type: Number,
    required: true,
    default: () => new Date(Date.now() + 5.5 * 60 * 60 * 1000).getUTCFullYear()
  },
  months: [monthlyFeeSchema],
  arrears_balance: {
    type: Number,
    default: 0,
    min: 0
  },
  arrears_paid: {
    type: Number,
    default: 0,
    min: 0
  },
  arrears_status: {
    type: String,
    enum: ['None', 'Pending', 'Cleared', 'Waived'],
    default: 'None'
  },
  arrears_receipt_id: {
    type: String,
    default: null
  },
  arrears_payment_date: {
    type: Date,
    default: null
  },
  arrears_transaction_method: {
    type: String,
    default: null
  }
}, {
  timestamps: true
});

feeLedgerSchema.index({ institution: 1, student_id: 1 }, { unique: true });
feeLedgerSchema.index({ institution: 1, 'months.month_name': 1, 'months.status': 1 });
feeLedgerSchema.index({ institution: 1, year: 1, 'months.month_name': 1, 'months.status': 1 });
feeLedgerSchema.index({ institution: 1, 'months.receipt_id': 1 });
feeLedgerSchema.index({ institution: 1, 'months.transactions.receipt_id': 1 });

export default mongoose.model('FeeLedger', feeLedgerSchema);
