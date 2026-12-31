import mongoose from 'mongoose';

const classLevelSchema = new mongoose.Schema({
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
  order: {
    type: Number,
    default: 0
  }
}, {
  timestamps: true
});

classLevelSchema.index({ institution: 1, name: 1 }, { unique: true });
classLevelSchema.index({ institution: 1, order: 1 });

export default mongoose.model('ClassLevel', classLevelSchema);
