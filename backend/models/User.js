import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  institution: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institution',
    default: null,
    index: true,
    required: function () {
      return this.role !== 'PlatformAdmin';
    }
  },
  email: {
    type: String,
    required: true,
    trim: true,
    lowercase: true
  },
  password: {
    type: String,
    required: true
  },
  role: {
    type: String,
    enum: ['PlatformAdmin', 'SuperAdmin', 'Teacher', 'Student'],
    required: true
  },
  studentProfile: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Student',
    default: null
  },
  profile_pic: {
    type: String,
    default: null
  },
  theme_color: {
    type: String,
    enum: ['indigo', 'emerald', 'amber', 'rose', 'violet', 'cyan', null],
    default: null
  },
  tokenVersion: {
    type: Number,
    default: 0
  }
}, {
  timestamps: true
});

userSchema.pre('validate', function enforceInstitutionRole() {
  if (this.role === 'PlatformAdmin') {
    this.institution = null;
  } else if (!this.institution) {
    this.invalidate('institution', 'Non-PlatformAdmin users must belong to an institution');
  }
});

userSchema.index(
  { institution: 1, email: 1 },
  { unique: true, name: 'unique_institution_email' }
);
userSchema.index({ email: 1 });
userSchema.index(
  { studentProfile: 1 },
  { unique: true, partialFilterExpression: { studentProfile: { $type: 'objectId' } }, name: 'unique_student_profile' }
);
userSchema.index({ institution: 1, role: 1 });
userSchema.index(
  { institution: 1, role: 1 },
  {
    unique: true,
    partialFilterExpression: { role: 'SuperAdmin', institution: { $type: 'objectId' } },
    name: 'unique_institution_superadmin'
  }
);

export default mongoose.model('User', userSchema);
