const mongoose = require('mongoose');

const SubmissionSchema = new mongoose.Schema({
  version: {
    type: String,
    enum: ['full', 'quick'],
    default: 'full'
  },
  testVersion: {
    type: String,
    default: function () { return this.version === 'quick' ? 'HuQ-32-preview-v1' : 'HuQ-96-v1'; }
  },
  official: {
    type: Boolean,
    default: function () { return this.version !== 'quick'; }
  },
  submissionId: {
    type: String,
    required: true,
    unique: true
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  name: {
    type: String,
    trim: true
  },
  email: {
    type: String,
    trim: true,
    lowercase: true
  },
  researchParticipantId: {
    type: String,
    required: true,
    index: true
  },
  isAnonymized: {
    type: Boolean,
    default: false
  },
  language: {
    type: String
  },
  bookVersion: {
    type: String
  },
  scoringVersion: {
    type: String
  },
  privacyConsent: {
    version: { type: String, default: '' },
    acceptedAt: { type: Date, default: null },
    recordedAt: { type: Date, default: null }
  },
  isGuest: {
    type: Boolean,
    default: true
  },
  demographics: {
    age: { type: String, default: '' },
    gender: { type: String, default: '' },
    role: { type: String, default: '' },
    organization: { type: String, default: '' },
    qualification: { type: String, default: '' },
    course: { type: String, default: '' },
    stage: { type: String, default: '' }
  },
  answers: {
    type: [Number],
    required: true
  },
  scores: {
    values: [{
      key: String,
      code: String,
      name: String,
      score: Number,
      quotient: Number,
      level: Number,
      raw: Number,
      aspects: [Number]
    }],
    total: Number,
    huq: Number,
    level: Number,
    strongest: [String],
    max: Number
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

SubmissionSchema.index({ official: 1, createdAt: -1 });
SubmissionSchema.index({ language: 1, createdAt: -1 });

module.exports = mongoose.model('Submission', SubmissionSchema);
