const mongoose = require('mongoose');

const SubmissionFailureSchema = new mongoose.Schema({
  submissionId: {
    type: String,
    required: true,
    unique: true
  },
  version: {
    type: String,
    enum: ['full', 'quick'],
    required: true
  },
  testVersion: {
    type: String,
    required: true
  },
  official: {
    type: Boolean,
    required: true
  },
  name: {
    type: String,
    default: ''
  },
  email: {
    type: String,
    default: '',
    lowercase: true
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  isGuest: {
    type: Boolean,
    default: true
  },
  demographics: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  answers: {
    type: [Number],
    required: true
  },
  scores: {
    type: mongoose.Schema.Types.Mixed,
    required: true
  },
  language: {
    type: String,
    default: 'en'
  },
  bookVersion: {
    type: String,
    required: true
  },
  scoringVersion: {
    type: String,
    required: true
  },
  privacyConsent: {
    version: { type: String, required: true },
    acceptedAt: { type: Date, required: true },
    recordedAt: { type: Date, default: Date.now }
  },
  failureReason: {
    type: String,
    default: 'Could not record test response.'
  },
  status: {
    type: String,
    enum: ['pending', 'resolved'],
    default: 'pending'
  },
  attempts: {
    type: Number,
    default: 0
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  resolvedAt: {
    type: Date,
    default: null
  }
}, { versionKey: false });

SubmissionFailureSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('SubmissionFailure', SubmissionFailureSchema);
