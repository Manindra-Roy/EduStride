import mongoose from 'mongoose';

const institutionSchema = new mongoose.Schema({
  code: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    uppercase: true,
    match: [/^[A-Z0-9][A-Z0-9_-]{1,23}$/, 'Institution code must be 2-24 chars (A-Z, 0-9, _, -)']
  },
  name: {
    type: String,
    required: true,
    trim: true
  },
  tagline: {
    type: String,
    trim: true,
    default: 'Institutional Intranet Portal'
  },
  logo_url: {
    type: String,
    default: null
  },
  theme_color: {
    type: String,
    enum: ['indigo', 'emerald', 'amber', 'rose', 'violet', 'cyan'],
    default: 'indigo'
  },
  contact_email: {
    type: String,
    trim: true,
    lowercase: true,
    default: ''
  },
  contact_phone: {
    type: String,
    trim: true,
    default: ''
  },
  address: {
    type: String,
    trim: true,
    default: ''
  },
  status: {
    type: String,
    enum: ['Active', 'Suspended'],
    default: 'Active'
  },
  plan: {
    type: String,
    enum: ['Free', 'Pro', 'Enterprise'],
    default: 'Pro'
  },
  limits: {
    max_students: { type: Number, default: 500, min: 1 },
    max_teachers: { type: Number, default: 50, min: 1 },
    max_devices: { type: Number, default: 5, min: 0 },
    max_batches: { type: Number, default: 20, min: 0 }
  },
  settings: {
    fee_billing_mode: {
      type: String,
      enum: ['prepaid', 'postpaid'],
      default: 'prepaid'
    },
    student_calls_enabled: {
      type: Boolean,
      default: true
    }
  },
  created_by: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  }
}, {
  timestamps: true
});

institutionSchema.index({ status: 1, name: 1 });

export default mongoose.model('Institution', institutionSchema);
