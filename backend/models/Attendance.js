import mongoose from 'mongoose';

const attendanceRecordSchema = new mongoose.Schema({
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Student',
    required: true
  },
  status: {
    type: String,
    enum: ['Present', 'Absent', 'Late', 'Excused'],
    default: 'Present',
    required: true
  },
  remarks: {
    type: String,
    default: ''
  }
}, { _id: false });

const attendanceSchema = new mongoose.Schema({
  institution: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institution',
    required: true,
    index: true
  },
  class_level: {
    type: String,
    required: true
  },
  date: {
    type: Date,
    required: true
  },
  session_name: {
    type: String,
    default: 'Session 1',
    required: true
  },
  records: [attendanceRecordSchema]
}, {
  timestamps: true
});

// Ensure a single class can log multiple sessions per day (e.g., Session 1, Session 2)
// but prevents duplicate logging for the exact same session name on the same day
attendanceSchema.index({ institution: 1, class_level: 1, date: 1, session_name: 1 }, { unique: true });
// Speeds up per-student daily attendance history lookups
attendanceSchema.index({ institution: 1, 'records.student': 1, date: -1 });

const Attendance = mongoose.model('Attendance', attendanceSchema);

export default Attendance;
