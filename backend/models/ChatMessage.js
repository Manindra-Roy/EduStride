import mongoose from 'mongoose';

const chatMessageSchema = new mongoose.Schema({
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
  sender_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  sender_name: {
    type: String,
    required: true
  },
  sender_role: {
    type: String,
    enum: ['SuperAdmin', 'Teacher', 'Student'],
    required: true
  },
  message_text: {
    type: String,
    required: true
  },
  reply_to: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ChatMessage',
    default: null
  },
  reactions: [
    {
      emoji: String,
      sender_name: String,
      sender_id: {
        type: String,
        default: ''
      }
    }
  ],
  created_at: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true
});

chatMessageSchema.index({ institution: 1, class_level: 1, created_at: -1 });

export default mongoose.model('ChatMessage', chatMessageSchema);
