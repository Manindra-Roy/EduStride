import mongoose from 'mongoose';

const systemSettingSchema = new mongoose.Schema({
  institution: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institution',
    default: null,
    index: true
  },
  key: {
    type: String,
    required: true
  },
  value: {
    type: mongoose.Schema.Types.Mixed,
    required: true
  }
}, {
  timestamps: true
});

systemSettingSchema.index({ institution: 1, key: 1 }, { unique: true });

export default mongoose.model('SystemSetting', systemSettingSchema);
