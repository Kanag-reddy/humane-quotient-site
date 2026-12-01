const mongoose = require('mongoose');

const LANGUAGES = ['en', 'hi', 'te', 'ta', 'kn', 'ml', 'bn', 'es'];

const SiteSettingsSchema = new mongoose.Schema({
  _id: {
    type: String,
    default: 'site'
  },
  testOpen: {
    type: Boolean,
    default: true
  },
  quickPreviewEnabled: {
    type: Boolean,
    default: true
  },
  enabledLanguages: {
    type: [String],
    enum: LANGUAGES,
    default: LANGUAGES
  },
  privacyNoticeVersion: {
    type: String,
    default: 'huq-privacy-v1-provisional'
  },
  privacyNoticeText: {
    type: String,
    default: 'I understand that my responses and the details I provide will be stored for my HuQ profile and research. I can contact the study team to request deletion or anonymisation. This provisional notice needs university legal and IT review.'
  },
  updatedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
}, { versionKey: false });

module.exports = mongoose.model('SiteSettings', SiteSettingsSchema);
