const mongoose = require('mongoose');

const AuditEventSchema = new mongoose.Schema({
  actorUserId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  actorEmail: {
    type: String,
    required: true,
    lowercase: true,
    trim: true
  },
  actorRole: {
    type: String,
    required: true
  },
  action: {
    type: String,
    required: true,
    index: true
  },
  targetSubmissionId: {
    type: String,
    default: ''
  },
  details: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  outcome: {
    type: String,
    enum: ['pending', 'completed', 'failed'],
    default: 'completed'
  },
  outcomeMessage: {
    type: String,
    default: ''
  },
  createdAt: {
    type: Date,
    default: Date.now,
    immutable: true
  }
}, { versionKey: false });

AuditEventSchema.index({ createdAt: -1 });

module.exports = mongoose.model('AuditEvent', AuditEventSchema);
