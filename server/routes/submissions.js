const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const HUQ = require('../huq-data');
const { db } = require('../config/db');
const { optionalToken, authenticateToken } = require('../middleware/auth');
const SUPPORTED_LANGUAGES = new Set(['en', 'hi', 'te', 'ta', 'kn', 'ml', 'bn', 'es']);
const BOOK_VERSION = 'HuQ-1st-edition-revised';
const SCORING_VERSION = 'HuQ-scoring-v1';

function getSubmissionData(body, user, settings, { historical = false } = {}) {
  if (body.version !== undefined && !['full', 'quick'].includes(body.version)) {
    throw new Error('Invalid test version.');
  }
  const version = body.version === 'quick' ? 'quick' : 'full';
  const answers = body.answers;
  const expectedLength = version === 'quick' ? HUQ.quick.totalQuestions : HUQ.totalQuestions;
  if (!Array.isArray(answers) || answers.length !== expectedLength ||
      !answers.every((answer) => Number.isInteger(answer) && answer >= 1 && answer <= 5)) {
    throw new Error(version === 'quick'
      ? 'Invalid answers. Exactly 32 quick-test answers (1–5) required.'
      : 'Invalid answers. Exactly 96 full-test answers (1–5) required.');
  }

  const language = String(body.language || 'en').toLowerCase();
  if (!SUPPORTED_LANGUAGES.has(language) || (!historical && !settings.enabledLanguages.includes(language))) {
    throw new Error('This language is not currently available.');
  }
  if (!historical && version === 'quick' && !settings.quickPreviewEnabled) {
    throw new Error('The quick preview is currently unavailable.');
  }
  if (!historical && !settings.testOpen) {
    throw new Error('The test is temporarily closed. Please try again later.');
  }

  const privacyConsent = body.privacyConsent || {};
  const acceptedAt = new Date(privacyConsent.acceptedAt);
  if ((!historical && privacyConsent.version !== settings.privacyNoticeVersion) ||
      (historical && (typeof privacyConsent.version !== 'string' || !privacyConsent.version)) ||
      !privacyConsent.acceptedAt || Number.isNaN(acceptedAt.getTime()) || acceptedAt > new Date()) {
    throw new Error('Please review and accept the current privacy notice before submitting.');
  }

  const name = String(body.name || (user && user.name) || 'Anonymous').trim().slice(0, 80);
  const email = String((user && user.email) || '').trim().toLowerCase();

  const submissionId = body.submissionId;
  if (typeof submissionId !== 'string' || !submissionId.trim() || submissionId.trim().length > 100) {
    throw new Error('Invalid submission ID.');
  }

  const scores = version === 'quick' ? HUQ.quick.score(answers) : HUQ.score(answers);
  if (version === 'full') {
    scores.values.forEach((value, valueIndex) => {
      value.aspects = [0, 1, 2, 3].map((aspectIndex) => {
        const start = valueIndex * 12 + aspectIndex * 3;
        return answers.slice(start, start + 3).reduce((sum, answer) => sum + answer, 0);
      });
    });
  }
  return {
    version,
    testVersion: version === 'quick' ? 'HuQ-32-preview-v1' : 'HuQ-96-v1',
    official: version === 'full',
    submissionId: submissionId.trim(),
    userId: user ? (user._id || user.id) : null,
    name,
    email,
    isGuest: !user,
    demographics: body.demographics || {},
    answers,
    scores,
    language,
    bookVersion: BOOK_VERSION,
    scoringVersion: SCORING_VERSION,
    privacyConsent: {
      version: privacyConsent.version,
      acceptedAt,
      recordedAt: new Date()
    }
  };
}

function failureRecord(data, reason) {
  return {
    submissionId: data.submissionId,
    version: data.version,
    testVersion: data.testVersion,
    official: data.official,
    name: data.name,
    email: data.email,
    userId: data.userId,
    isGuest: data.isGuest,
    demographics: data.demographics,
    answers: data.answers,
    scores: data.scores,
    language: data.language,
    bookVersion: data.bookVersion,
    scoringVersion: data.scoringVersion,
    privacyConsent: data.privacyConsent,
    failureReason: reason
  };
}

function matchesSubmission(existing, answers, email, userId) {
  const existingUserId = String(existing?.userId || '');
  const expectedUserId = String(userId || '');
  const identityMatches = email
    ? String(existing?.email || '').toLowerCase() === email
    : !existingUserId || existingUserId === expectedUserId;
  return !!existing &&
    identityMatches &&
    Array.isArray(existing.answers) &&
    existing.answers.length === answers.length &&
    existing.answers.every((answer, index) => answer === answers[index]);
}

// GET /api/public-config
router.get('/public-config', async (req, res) => {
  try {
    const settings = await db.getSiteSettings();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      settings: {
        testOpen: settings.testOpen,
        quickPreviewEnabled: settings.quickPreviewEnabled,
        enabledLanguages: settings.enabledLanguages,
        privacyNoticeVersion: settings.privacyNoticeVersion,
        privacyNoticeText: settings.privacyNoticeText
      }
    });
  } catch (err) {
    console.error('Public settings error:', err);
    res.status(500).json({ ok: false, error: 'Could not load test settings.' });
  }
});

// POST /api/submit
router.post('/submit', optionalToken, async (req, res) => {
  let data;
  try {
    const settings = await db.getSiteSettings();
    data = getSubmissionData(req.body || {}, req.user, settings);
    const existing = await db.findSubmissionById(data.submissionId);
    if (existing) {
      if (!matchesSubmission(existing, data.answers, data.email, data.userId)) {
        return res.status(409).json({ ok: false, error: 'This submission ID is already associated with a different response.' });
      }
      await db.resolveSubmissionFailureBySubmissionId(existing.submissionId);
      return res.json({
        ok: true,
        id: data.submissionId,
        result: existing.scores || data.scores
      });
    }

    const priorParticipant = data.email ? await db.findSubmissionByParticipantEmail(data.email) : null;
    const researchParticipantId = priorParticipant?.researchParticipantId ||
      (typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex'));
    const submissionDoc = {
      ...data,
      researchParticipantId
    };

    const created = await db.createSubmission(submissionDoc);
    await db.resolveSubmissionFailureBySubmissionId(data.submissionId);

    res.json({
      ok: true,
      id: data.submissionId,
      result: created.scores
    });
  } catch (err) {
    if (err instanceof Error && /^(Invalid answers|Invalid test version|Invalid submission ID|This language|The quick preview|The test is|Please review)/.test(err.message)) {
      return res.status(400).json({ ok: false, error: err.message });
    }
    if (err && err.code === 11000 && data) {
      try {
        const existing = await db.findSubmissionById(data.submissionId);
        if (matchesSubmission(existing, data.answers, data.email, data.userId)) {
          return res.json({
            ok: true,
            id: data.submissionId,
            result: existing.scores || data.scores
          });
        }
      } catch (lookupErr) {
        console.error('Could not verify duplicate submission:', lookupErr);
      }
    }
    if (data) {
      try {
        const existing = await db.findSubmissionById(data.submissionId);
        if (matchesSubmission(existing, data.answers, data.email, data.userId)) {
          return res.json({
            ok: true,
            id: data.submissionId,
            result: existing.scores || data.scores
          });
        }
      } catch (lookupErr) {
        console.error('Could not verify saved submission after an error:', lookupErr);
      }
    }
    console.error('Submission error:', err);
    if (data) {
      try {
        await db.createSubmissionFailure(failureRecord(data, 'Could not record test response.'));
      } catch (failureErr) {
        console.error('Could not persist failed submission for admin review:', failureErr);
      }
    }
    res.status(500).json({ ok: false, error: 'Could not record test response.' });
  }
});

// POST /api/report-submission-failure; used after client retries are exhausted.
router.post('/report-submission-failure', optionalToken, async (req, res) => {
  try {
    const settings = await db.getSiteSettings();
    const data = getSubmissionData(req.body || {}, req.user, settings, { historical: true });
    const saved = await db.findSubmissionById(data.submissionId);
    if (saved) {
      if (!matchesSubmission(saved, data.answers, data.email, data.userId)) {
        return res.status(409).json({ ok: false, error: 'This submission ID is already associated with a different response.' });
      }
      await db.resolveSubmissionFailureBySubmissionId(data.submissionId);
      return res.json({ ok: true, id: data.submissionId, alreadySaved: true });
    }
    const failure = await db.createSubmissionFailure(failureRecord(data, 'The browser could not save this response after retrying.'));
    res.status(201).json({ ok: true, id: failure._id });
  } catch (err) {
    if (err instanceof Error && /^(Invalid answers|Invalid test version|Invalid submission ID|This language|The quick preview|The test is|Please review)/.test(err.message)) {
      return res.status(400).json({ ok: false, error: err.message });
    }
    console.error('Failed-submission report error:', err);
    res.status(500).json({ ok: false, error: 'Could not save the failed-submission report.' });
  }
});

// GET /api/my-submissions (logged-in user history)
router.get('/my-submissions', authenticateToken, async (req, res) => {
  try {
    const userId = req.user._id || req.user.id;
    let submissions = await db.getSubmissionsByUserId(userId);
    if (!submissions || submissions.length === 0) {
      submissions = await db.getSubmissionsByEmail(req.user.email);
    }
    res.json({ ok: true, submissions });
  } catch (err) {
    console.error('Fetch my submissions error:', err);
    res.status(500).json({ ok: false, error: 'Could not fetch your submission history.' });
  }
});

module.exports = router;
