import mongoose from 'mongoose';

const subjectSchema = new mongoose.Schema({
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
  class_level: {
    type: String,
    required: true,
    trim: true
  },
  total_chapters: {
    type: Number,
    required: true,
    default: 4,
    min: 1
  }
}, {
  timestamps: true
});

// Compound index to ensure uniqueness of subject names per class within each institution
subjectSchema.index({ institution: 1, name: 1, class_level: 1 }, { unique: true });
subjectSchema.index({ institution: 1, class_level: 1, name: 1 });

export default mongoose.model('Subject', subjectSchema);
