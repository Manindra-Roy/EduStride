import mongoose from 'mongoose';

const attendanceHistorySchema = new mongoose.Schema({
  month: {
    type: String, // format: 'YYYY-MM'
    required: true
  },
  total_classes: {
    type: Number,
    required: true,
    default: 0
  },
  attended: {
    type: Number,
    required: true,
    default: 0
  }
}, { _id: false });

const testScoreSchema = new mongoose.Schema({
  subject: {
    type: String,
    required: true
  },
  test_name: {
    type: String,
    required: true
  },
  marks_obtained: {
    type: Number,
    required: true
  },
  total_marks: {
    type: Number,
    required: true
  },
  date: {
    type: Date,
    default: Date.now
  }
}, { _id: true });

const studentSchema = new mongoose.Schema({
  institution: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institution',
    required: true,
    index: true
  },
  name: {
    type: String,
    required: true,
    trim: true
  },
  roll_number: {
    type: String,
    required: true
  },
  class_level: {
    type: String,
    required: true
  },
  joining_date: {
    type: Date,
    default: Date.now
  },
  parent_name: {
    type: String,
    required: true
  },
  parent_email: {
    type: String,
    trim: true,
    lowercase: true,
    default: ''
  },
  primary_contact: {
    type: String,
    required: true
  },
  secondary_contact: {
    type: String,
    required: true
  },
  status: {
    type: String,
    enum: ['Active', 'Inactive'],
    default: 'Active'
  },
  monthly_fee: {
    type: Number,
    required: true,
    default: 0
  },
  is_free_tier: {
    type: Boolean,
    default: false
  },
  fee_billing_mode: {
    type: String,
    enum: ['inherit', 'prepaid', 'postpaid'],
    default: 'inherit'
  },
  current_session_start: {
    type: Date,
    default: null
  },
  graduation_year: {
    type: Number,
    default: null
  },
  attendance_history: [attendanceHistorySchema],
  test_scores: [testScoreSchema],
  tuition_test_scores: [testScoreSchema],
  academic_history: [{
    class_level: {
      type: String,
      required: true
    },
    academic_year: {
      type: Number,
      required: true
    },
    roll_number: {
      type: String,
      required: true
    },
    attendance_history: [attendanceHistorySchema],
    test_scores: [testScoreSchema],
    tuition_test_scores: [testScoreSchema],
    fee_ledger: [mongoose.Schema.Types.Mixed],
    promoted_at: {
      type: Date,
      default: Date.now
    },
    promotion_status: {
      type: String,
      enum: ['Promoted', 'Retained', 'Graduated'],
      default: 'Promoted'
    },
    promotion_batch_id: {
      type: String,
      default: ''
    },
    target_class_level: {
      type: String,
      default: ''
    },
    promoted_to_year: {
      type: Number,
      default: null
    },
    monthly_fee_snapshot: {
      type: Number,
      default: null
    },
    is_free_tier_snapshot: {
      type: Boolean,
      default: false
    },
    previous_session_start: {
      type: Date,
      default: null
    },
    previous_ledger_year: {
      type: Number,
      default: null
    },
    previous_arrears_snapshot: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },
    arrears_carried_forward: {
      type: Number,
      default: 0
    },
    removed_special_batch_ids: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SpecialBatch'
    }]
  }]
}, {
  timestamps: true
});

// Ensure roll number is unique per class within each institution
studentSchema.index({ institution: 1, class_level: 1, roll_number: 1 }, { unique: true });
// Speeds up active-class roster queries (attendance sync & roll recalculation)
studentSchema.index({ institution: 1, class_level: 1, status: 1 });
studentSchema.index({ institution: 1, status: 1 });
studentSchema.index({ institution: 1, 'academic_history.promotion_batch_id': 1 });

export default mongoose.model('Student', studentSchema);
