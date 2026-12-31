import mongoose from 'mongoose';

const timetableSchema = new mongoose.Schema({
  institution: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institution',
    required: true,
    unique: true
  },
  data: {
    type: Array,
    required: true
  }
}, {
  timestamps: true
});

export default mongoose.model('Timetable', timetableSchema);
