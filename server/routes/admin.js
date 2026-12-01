const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const ExcelJS = require('exceljs');
const HUQ = require('../huq-data');
const { db } = require('../config/db');
const { authenticateToken, requireAdmin, requireOwner, isOwner } = require('../middleware/auth');

const ADMIN_SUBMISSION_SORT_FIELDS = {
  name: 'name',
  email: 'email',
  organization: 'demographics.organization',
  role: 'demographics.role',
  huq: 'scores.huq',
  careLevel: 'scores.level',
  version: 'version',
  language: 'language',
  createdAt: 'createdAt'
};
const LANGUAGES = new Set(['en', 'hi', 'te', 'ta', 'kn', 'ml', 'bn', 'es']);
const OFFICIAL_FILTER = {
  $or: [
    { official: true, version: { $ne: 'quick' } },
    { official: { $exists: false }, version: { $ne: 'quick' } }
  ]
};
const PREVIEW_FILTER = {
  $or: [{ version: 'quick' }, { official: false }]
};

function actor(req) {
  return {
    actorUserId: req.user?.id || req.user?._id || null,
    actorEmail: String(req.user?.email || '').toLowerCase(),
    actorRole: req.user?.role || 'unknown'
  };
}

async function beginAudit(req, action, targetSubmissionId = '', details = {}) {
  return db.createAuditEvent({
    ...actor(req),
    action,
    targetSubmissionId,
    details,
    outcome: 'pending'
  });
}

async function finishAudit(event, outcome, message = '') {
  if (event) await db.updateAuditOutcome(event._id, outcome, message);
}

async function setAuditDetails(event, details) {
  if (event) await db.updateAuditDetails(event._id, details);
}

function buildSubmissionQuery(queryParams, { officialOnly = false } = {}) {
  const clauses = [];
  const testType = String(queryParams.testType || (officialOnly ? 'official' : 'official')).toLowerCase();
  if (!['official', 'preview', 'all'].includes(testType)) {
    throw new Error('Test type must be official, preview, or all.');
  }
  if (officialOnly || testType === 'official') clauses.push(OFFICIAL_FILTER);
  if (!officialOnly && testType === 'preview') clauses.push(PREVIEW_FILTER);

  const language = queryParams.language ? String(queryParams.language).toLowerCase() : '';
  if (language) {
    if (!LANGUAGES.has(language)) throw new Error('Unsupported language filter.');
    clauses.push({ language });
  }

  const role = queryParams.role ? String(queryParams.role).trim() : '';
  if (role) {
    if (role.length > 100) throw new Error('Role filter must be 100 characters or fewer.');
    clauses.push({ 'demographics.role': { $regex: role.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } });
  }

  const level = queryParams.level === undefined || queryParams.level === '' ? null : Number(queryParams.level);
  if (level !== null) {
    if (!Number.isInteger(level) || level < 0 || level > 2) throw new Error('Care level must be between 0 and 2.');
    clauses.push({ 'scores.level': level });
  }

  const dateRange = {};
  for (const [parameter, operator] of [['fromDate', '$gte'], ['toDate', '$lte']]) {
    const raw = queryParams[parameter];
    if (!raw) continue;
    const date = new Date(String(raw));
    if (Number.isNaN(date.getTime())) throw new Error(`${parameter} must be a valid date.`);
    if (parameter === 'toDate' && /^\d{4}-\d{2}-\d{2}$/.test(String(raw))) {
      date.setUTCHours(23, 59, 59, 999);
    }
    dateRange[operator] = date;
  }
  if (dateRange.$gte && dateRange.$lte && dateRange.$gte > dateRange.$lte) {
    throw new Error('Start date cannot be after end date.');
  }
  if (Object.keys(dateRange).length) clauses.push({ createdAt: dateRange });

  return clauses.length === 0 ? {} : clauses.length === 1 ? clauses[0] : { $and: clauses };
}

function isOfficialSubmission(submission) {
  if (submission.version === 'quick' || submission.official === false) return false;
  return submission.official === true || submission.official === undefined;
}

function researchExportColumns(includeIdentity) {
  const columns = [
    { key: 'participantId', header: 'Participant ID' },
    { key: 'official', header: 'Official' },
    { key: 'testVersion', header: 'Test Version' },
    { key: 'submittedAt', header: 'Submitted At' },
    { key: 'language', header: 'Language' },
    { key: 'bookVersion', header: 'Book Version' },
    { key: 'scoringVersion', header: 'Scoring Version' },
    { key: 'consentVersion', header: 'Privacy Notice Version' },
    { key: 'consentAcceptedAt', header: 'Consent Accepted At' }
  ];
  if (includeIdentity) {
    columns.splice(1, 0,
      { key: 'name', header: 'Name' },
      { key: 'email', header: 'Email' }
    );
  }
  HUQ.values.forEach((value) => {
    for (let aspect = 1; aspect <= 4; aspect++) {
      columns.push({ key: `${value.key}_aspect_${aspect}`, header: `${value.name} Aspect ${aspect} (/15)` });
    }
    columns.push(
      { key: `${value.key}_score`, header: `${value.name} Score (/60)` },
      { key: `${value.key}_quotient`, header: `${value.name} Quotient (/10)` },
      { key: `${value.key}_level`, header: `${value.name} Care Level` }
    );
  });
  for (let index = 1; index <= HUQ.totalQuestions; index++) {
    columns.push({ key: `q${String(index).padStart(2, '0')}`, header: `Q${String(index).padStart(2, '0')}` });
  }
  columns.push(
    { key: 'huqTotal', header: 'HuQ Total (/480)' },
    { key: 'huq', header: 'HuQ (/10)' },
    { key: 'careLevel', header: 'Overall Care Level' }
  );
  return columns;
}

function researchExportRow(submission, includeIdentity) {
  const row = {
    participantId: submission.researchParticipantId || '',
    official: isOfficialSubmission(submission),
    testVersion: submission.testVersion || (submission.version === 'quick' ? 'HuQ-32-preview-v1' : 'legacy'),
    submittedAt: new Date(submission.createdAt).toISOString(),
    language: submission.language || 'unknown',
    bookVersion: submission.bookVersion || 'legacy',
    scoringVersion: submission.scoringVersion || 'legacy',
    consentVersion: submission.privacyConsent?.version || '',
    consentAcceptedAt: submission.privacyConsent?.acceptedAt
      ? new Date(submission.privacyConsent.acceptedAt).toISOString()
      : ''
  };
  if (includeIdentity) {
    row.name = submission.name || '';
    row.email = submission.email || '';
  }
  const scoreByKey = new Map((submission.scores?.values || []).map((value) => [value.key, value]));
  HUQ.values.forEach((value, valueIndex) => {
    const scored = scoreByKey.get(value.key) || {};
    const aspects = Array.isArray(scored.aspects) && scored.aspects.length === 4
      ? scored.aspects
      : [0, 1, 2, 3].map((aspectIndex) => {
        const start = valueIndex * 12 + aspectIndex * 3;
        return (submission.answers || []).slice(start, start + 3).reduce((sum, answer) => sum + answer, 0);
      });
    aspects.forEach((score, aspectIndex) => { row[`${value.key}_aspect_${aspectIndex + 1}`] = score; });
    row[`${value.key}_score`] = scored.score ?? '';
    row[`${value.key}_quotient`] = scored.quotient ?? '';
    row[`${value.key}_level`] = Number.isInteger(scored.level) ? HUQ.levels[scored.level]?.name || '' : '';
  });
  for (let index = 0; index < HUQ.totalQuestions; index++) {
    row[`q${String(index + 1).padStart(2, '0')}`] = submission.answers?.[index] ?? '';
  }
  row.huqTotal = submission.scores?.total ?? '';
  row.huq = submission.scores?.huq ?? '';
  row.careLevel = Number.isInteger(submission.scores?.level) ? HUQ.levels[submission.scores.level]?.name || '' : '';
  return row;
}

async function ensureResearchParticipantIds(submissions) {
  const participantIdsByEmail = new Map();
  const operations = [];
  submissions.forEach((submission) => {
    const email = String(submission.email || '').trim().toLowerCase();
    if (email && submission.researchParticipantId && !participantIdsByEmail.has(email)) {
      participantIdsByEmail.set(email, submission.researchParticipantId);
    }
  });
  submissions.forEach((submission) => {
    if (submission.researchParticipantId) return;
    const email = String(submission.email || '').trim().toLowerCase();
    const participantId = (email && participantIdsByEmail.get(email)) ||
      (typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex'));
    if (email) participantIdsByEmail.set(email, participantId);
    submission.researchParticipantId = participantId;
    operations.push({
      updateOne: {
        filter: {
          submissionId: submission.submissionId,
          $or: [
            { researchParticipantId: { $exists: false } },
            { researchParticipantId: null },
            { researchParticipantId: '' }
          ]
        },
        update: { $set: { researchParticipantId: participantId } }
      }
    });
  });
  await db.backfillParticipantIds(operations);
}

function csvCell(value) {
  let text = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

// GET /api/admin/overview
router.get('/overview', authenticateToken, requireAdmin, async (req, res) => {
  let auditEvent;
  try {
    auditEvent = await beginAudit(req, 'overview.viewed', '', { officialOnly: true });
    const [submissions, totalUsers, totalRecords] = await Promise.all([
      db.getAllSubmissions(OFFICIAL_FILTER),
      db.countUsers(),
      db.countSubmissions()
    ]);
    const totalSubmissions = submissions.length;
    await setAuditDetails(auditEvent, {
      officialOnly: true,
      recordCount: totalSubmissions,
      recentSubmissionIds: submissions.slice(0, 8).map((submission) => submission.submissionId)
    });

    let totalHuqSum = 0;
    const valueSums = { se: 0, em: 0, in: 0, ac: 0, re: 0, eq: 0, di: 0, ic: 0 };
    const levelCounts = [0, 0, 0]; // 0: Self, 1: Socio, 2: Universal
    let guestCount = 0;

    submissions.forEach((sub) => {
      if (sub.isGuest) guestCount++;
      const sc = sub.scores;
      if (sc) {
        totalHuqSum += sc.total || 0;
        if (typeof sc.level === 'number' && sc.level >= 0 && sc.level <= 2) {
          levelCounts[sc.level]++;
        }
        if (Array.isArray(sc.values)) {
          sc.values.forEach((v) => {
            if (valueSums[v.key] !== undefined) {
              valueSums[v.key] += (v.score || 0);
            }
          });
        }
      }
    });

    const avgOverallHuq = totalSubmissions ? (totalHuqSum / totalSubmissions / 48) : 0;
    const quotientAverages = HUQ.values.map((v) => {
      const sum = valueSums[v.key] || 0;
      const avgScore = totalSubmissions ? (sum / totalSubmissions) : 0;
      return {
        key: v.key,
        code: v.code,
        name: v.name,
        averageScore: Math.round(avgScore * 10) / 10,
        averageQuotient: Math.round((avgScore / 6) * 10) / 10
      };
    });

    await finishAudit(auditEvent, 'completed');
    res.json({
      ok: true,
      stats: {
        totalSubmissions,
        previewSubmissions: Math.max(0, totalRecords - totalSubmissions),
        totalUsers,
        guestSubmissions: guestCount,
        registeredSubmissions: totalSubmissions - guestCount,
        avgHuq: Math.round(avgOverallHuq * 10) / 10,
        careLevels: {
          selfCare: levelCounts[0],
          socioCare: levelCounts[1],
          universalCare: levelCounts[2]
        },
        quotientAverages,
        recentSubmissions: submissions.slice(0, 8).map((s) => ({
          id: s.submissionId || s.id,
          name: s.name,
          email: s.email,
          huq: s.scores ? Math.round(s.scores.huq * 10) / 10 : 0,
          careLevel: s.scores ? HUQ.levels[s.scores.level]?.name : 'N/A',
          isGuest: s.isGuest,
          version: s.version || 'full',
          createdAt: s.createdAt
        }))
      }
    });
  } catch (err) {
    if (auditEvent) {
      try { await finishAudit(auditEvent, 'failed', 'Could not load overview.'); } catch (auditErr) { console.error('Could not update audit event:', auditErr); }
    }
    console.error('Admin overview error:', err);
    res.status(500).json({ ok: false, error: 'Failed to generate overview statistics.' });
  }
});

// GET /api/admin/submissions?page=1&limit=50&sortBy=createdAt&sortOrder=desc
router.get('/submissions', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const sortBy = req.query.sortBy ? String(req.query.sortBy) : 'createdAt';
    const sortOrder = req.query.sortOrder ? String(req.query.sortOrder).toLowerCase() : 'desc';
    const page = req.query.page === undefined ? 1 : Number(req.query.page);
    const limit = req.query.limit === undefined ? 50 : Number(req.query.limit);

    if (!Object.prototype.hasOwnProperty.call(ADMIN_SUBMISSION_SORT_FIELDS, sortBy)) {
      return res.status(400).json({ ok: false, error: 'Unsupported submissions sort field.' });
    }
    if (!['asc', 'desc'].includes(sortOrder)) {
      return res.status(400).json({ ok: false, error: 'Sort order must be asc or desc.' });
    }
    if (!Number.isInteger(page) || page < 1) {
      return res.status(400).json({ ok: false, error: 'Page must be a positive integer.' });
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({ ok: false, error: 'Page size must be between 1 and 100.' });
    }

    let query;
    try {
      query = buildSubmissionQuery(req.query);
    } catch (filterErr) {
      return res.status(400).json({ ok: false, error: filterErr.message });
    }

    const auditEvent = await beginAudit(req, 'submissions.listed', '', {
      filters: {
        testType: req.query.testType || 'official',
        language: req.query.language || '',
        role: req.query.role || '',
        level: req.query.level || '',
        fromDate: req.query.fromDate || '',
        toDate: req.query.toDate || ''
      },
      page,
      limit
    });
    const { submissions, total } = await db.getAdminSubmissions({
      query,
      sortField: ADMIN_SUBMISSION_SORT_FIELDS[sortBy],
      sortOrder: sortOrder === 'asc' ? 1 : -1,
      skip: (page - 1) * limit,
      limit
    });
    await setAuditDetails(auditEvent, {
      ...auditEvent.details,
      submissionIds: submissions.map((submission) => submission.submissionId)
    });
    await finishAudit(auditEvent, 'completed');

    res.json({
      ok: true,
      data: {
        submissions: submissions.map((submission) => ({
          id: submission.submissionId || submission.id,
          name: submission.name,
          email: submission.email,
          organization: submission.demographics?.organization || '',
          huq: Number.isFinite(submission.scores?.huq)
            ? Math.round(submission.scores.huq * 10) / 10
            : 0,
          careLevel: HUQ.levels[submission.scores?.level]?.name || 'N/A',
          isGuest: submission.isGuest,
          version: submission.version || 'full',
          official: isOfficialSubmission(submission),
          testVersion: submission.testVersion || (submission.version === 'quick' ? 'HuQ-32-preview-v1' : 'legacy'),
          language: submission.language || 'unknown',
          role: submission.demographics?.role || '',
          isAnonymized: !!submission.isAnonymized,
          createdAt: submission.createdAt
        })),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit)
        }
      }
    });

  } catch (err) {
    console.error('Admin submissions query error:', err);
    res.status(500).json({ ok: false, error: 'Failed to fetch submissions.' });
  }
});

// GET /api/admin/submissions/:id
router.get('/submissions/:id', authenticateToken, requireAdmin, async (req, res) => {
  let auditEvent;
  try {
    const submission = await db.findSubmissionById(String(req.params.id));
    if (!submission) return res.status(404).json({ ok: false, error: 'Submission not found.' });
    auditEvent = await beginAudit(req, 'submission.viewed', submission.submissionId, {
      official: isOfficialSubmission(submission),
      version: submission.version || 'full'
    });
    await finishAudit(auditEvent, 'completed');
    res.json({
      ok: true,
      submission: {
        id: submission.submissionId,
        name: submission.name || '',
        email: submission.email || '',
        isAnonymized: !!submission.isAnonymized,
        isGuest: !!submission.isGuest,
        demographics: submission.demographics || {},
        version: submission.version || 'full',
        testVersion: submission.testVersion || (submission.version === 'quick' ? 'HuQ-32-preview-v1' : 'legacy'),
        official: isOfficialSubmission(submission),
        language: submission.language || 'unknown',
        bookVersion: submission.bookVersion || 'legacy',
        scoringVersion: submission.scoringVersion || 'legacy',
        privacyConsent: submission.privacyConsent || { version: '', acceptedAt: null },
        answers: submission.answers || [],
        scores: submission.scores || {},
        createdAt: submission.createdAt
      }
    });
  } catch (err) {
    if (auditEvent) {
      try { await finishAudit(auditEvent, 'failed', 'Could not load the record.'); } catch (auditErr) { console.error('Could not update audit event:', auditErr); }
    }
    console.error('Admin record detail error:', err);
    res.status(500).json({ ok: false, error: 'Failed to load submission details.' });
  }
});

router.get('/settings', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const settings = await db.getSiteSettings();
    res.json({
      ok: true,
      settings: {
        testOpen: settings.testOpen,
        quickPreviewEnabled: settings.quickPreviewEnabled,
        enabledLanguages: settings.enabledLanguages,
        privacyNoticeVersion: settings.privacyNoticeVersion,
        privacyNoticeText: settings.privacyNoticeText,
        updatedAt: settings.updatedAt,
        isOwner: isOwner(req.user)
      }
    });
  } catch (err) {
    console.error('Admin settings read error:', err);
    res.status(500).json({ ok: false, error: 'Could not load research settings.' });
  }
});

router.patch('/settings', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const updates = {};
    for (const key of ['testOpen', 'quickPreviewEnabled']) {
      if (req.body[key] !== undefined) {
        if (typeof req.body[key] !== 'boolean') {
          return res.status(400).json({ ok: false, error: `${key} must be true or false.` });
        }
        updates[key] = req.body[key];
      }
    }
    if (req.body.enabledLanguages !== undefined) {
      if (!Array.isArray(req.body.enabledLanguages) ||
          req.body.enabledLanguages.some((code) => !LANGUAGES.has(code)) ||
          !req.body.enabledLanguages.includes('en')) {
        return res.status(400).json({ ok: false, error: 'Enabled languages must be supported language codes and must include English.' });
      }
      updates.enabledLanguages = [...new Set(req.body.enabledLanguages)];
    }
    if (!Object.keys(updates).length) {
      return res.status(400).json({ ok: false, error: 'Provide at least one supported setting to update.' });
    }

    const auditEvent = await beginAudit(req, 'settings.updated', '', {
      changes: updates
    });
    const settings = await db.updateSiteSettings(updates, req.user.id || req.user._id);
    await finishAudit(auditEvent, 'completed');
    res.json({
      ok: true,
      settings: {
        testOpen: settings.testOpen,
        quickPreviewEnabled: settings.quickPreviewEnabled,
        enabledLanguages: settings.enabledLanguages,
        privacyNoticeVersion: settings.privacyNoticeVersion,
        privacyNoticeText: settings.privacyNoticeText,
        updatedAt: settings.updatedAt,
        isOwner: isOwner(req.user)
      }
    });
  } catch (err) {
    console.error('Admin settings update error:', err);
    res.status(500).json({ ok: false, error: 'Could not update research settings.' });
  }
});

router.get('/failed-submissions', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const page = req.query.page === undefined ? 1 : Number(req.query.page);
    const limit = req.query.limit === undefined ? 50 : Number(req.query.limit);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({ ok: false, error: 'Invalid failed-submission pagination.' });
    }
    const failures = await db.listSubmissionFailures({
      status: 'pending',
      skip: (page - 1) * limit,
      limit
    });
    const auditEvent = await beginAudit(req, 'failed_submissions.viewed', '', {
      failedSubmissions: failures.total,
      page,
      limit
    });
    await setAuditDetails(auditEvent, {
      ...auditEvent.details,
      failedSubmissionIds: failures.failures.map((failure) => failure.submissionId)
    });
    await finishAudit(auditEvent, 'completed');
    res.json({
      ok: true,
      failures: failures.failures.map((failure) => ({
        id: failure._id,
        submissionId: failure.submissionId,
        name: failure.name,
        version: failure.version,
        official: failure.official,
        language: failure.language,
        answerCount: failure.answers.length,
        failureReason: failure.failureReason,
        createdAt: failure.createdAt
      })),
      pagination: {
        page,
        limit,
        total: failures.total,
        totalPages: Math.ceil(failures.total / limit)
      }
    });
  } catch (err) {
    console.error('Admin failed-submission list error:', err);
    res.status(500).json({ ok: false, error: 'Could not load failed submissions.' });
  }
});

router.post('/failed-submissions/:id/retry', authenticateToken, requireAdmin, async (req, res) => {
  let auditEvent;
  try {
    const failure = await db.getSubmissionFailure(req.params.id);
    if (!failure || failure.status !== 'pending') {
      return res.status(404).json({ ok: false, error: 'Pending failed submission was not found.' });
    }
    auditEvent = await beginAudit(req, 'submission.retry_requested', failure.submissionId);
    const existing = await db.findSubmissionById(failure.submissionId);
    if (!existing) {
      const priorParticipant = failure.email ? await db.findSubmissionByParticipantEmail(failure.email) : null;
      await db.createSubmission({
        version: failure.version,
        testVersion: failure.testVersion,
        official: failure.official,
        submissionId: failure.submissionId,
        userId: failure.userId,
        name: failure.name,
        email: failure.email,
        isGuest: failure.isGuest,
        demographics: failure.demographics,
        answers: failure.answers,
        scores: failure.scores,
        researchParticipantId: priorParticipant?.researchParticipantId ||
          (typeof require('crypto').randomUUID === 'function'
            ? require('crypto').randomUUID()
            : require('crypto').randomBytes(16).toString('hex')),
        language: failure.language,
        bookVersion: failure.bookVersion,
        scoringVersion: failure.scoringVersion,
        privacyConsent: failure.privacyConsent
      });
    }
    await db.resolveSubmissionFailure(failure._id);
    await finishAudit(auditEvent, 'completed');
    res.json({ ok: true, submissionId: failure.submissionId });
  } catch (err) {
    if (auditEvent) {
      try { await finishAudit(auditEvent, 'failed', 'Could not save failed submission.'); } catch (auditErr) { console.error('Could not update audit event:', auditErr); }
    }
    console.error('Admin failed-submission retry error:', err);
    res.status(500).json({ ok: false, error: 'Could not retry the failed submission.' });
  }
});

router.get('/failed-submissions/:id', authenticateToken, requireAdmin, async (req, res) => {
  let auditEvent;
  try {
    const failure = await db.getSubmissionFailure(req.params.id);
    if (!failure) return res.status(404).json({ ok: false, error: 'Failed submission was not found.' });
    auditEvent = await beginAudit(req, 'failed_submission.viewed', failure.submissionId, {
      status: failure.status,
      version: failure.version
    });
    await finishAudit(auditEvent, 'completed');
    res.json({
      ok: true,
      failure: {
        id: failure._id,
        submissionId: failure.submissionId,
        name: failure.name,
        demographics: failure.demographics,
        version: failure.version,
        testVersion: failure.testVersion,
        official: failure.official,
        language: failure.language,
        bookVersion: failure.bookVersion,
        scoringVersion: failure.scoringVersion,
        privacyConsent: failure.privacyConsent,
        answers: failure.answers,
        scores: failure.scores,
        failureReason: failure.failureReason,
        status: failure.status,
        createdAt: failure.createdAt
      }
    });
  } catch (err) {
    if (auditEvent) {
      try { await finishAudit(auditEvent, 'failed', 'Could not load failed submission.'); } catch (auditErr) { console.error('Could not update audit event:', auditErr); }
    }
    console.error('Admin failed-submission detail error:', err);
    res.status(500).json({ ok: false, error: 'Could not load failed submission details.' });
  }
});

router.delete('/failed-submissions/:id', authenticateToken, requireOwner, async (req, res) => {
  let auditEvent;
  try {
    const failure = await db.getSubmissionFailure(req.params.id);
    if (!failure) return res.status(404).json({ ok: false, error: 'Failed submission was not found.' });
    const submissionIds = await db.getParticipantSubmissionIds(failure.email, failure.userId);
    auditEvent = await beginAudit(req, 'privacy.delete_failed_submission', failure.submissionId, {
      submissionIds,
      failedSubmissionId: failure.submissionId
    });
    const result = await db.deleteParticipantData(failure.email, failure.userId);
    await finishAudit(auditEvent, 'completed', `Deleted ${result.deletedCount} submission(s) and ${result.removedFailureCount} failed save(s).`);
    res.json({
      ok: true,
      deletedSubmissions: result.deletedCount,
      removedFailedSubmissions: result.removedFailureCount,
      deletedAccounts: result.deletedUserCount
    });
  } catch (err) {
    if (auditEvent) {
      try { await finishAudit(auditEvent, 'failed', 'Failed-save deletion failed.'); } catch (auditErr) { console.error('Could not update audit event:', auditErr); }
    }
    console.error('Delete failed submission error:', err);
    res.status(500).json({ ok: false, error: 'Could not delete participant data.' });
  }
});

router.post('/submissions/:id/anonymize', authenticateToken, requireOwner, async (req, res) => {
  let auditEvent;
  try {
    const submission = await db.findSubmissionById(String(req.params.id));
    if (!submission) return res.status(404).json({ ok: false, error: 'Submission not found.' });
    if (!submission.email && !submission.userId) {
      return res.status(400).json({ ok: false, error: 'No identifying account or email is available for this record.' });
    }
    const submissionIds = await db.getParticipantSubmissionIds(submission.email, submission.userId);
    auditEvent = await beginAudit(req, 'privacy.anonymize_requested', submission.submissionId, { submissionIds });
    const result = await db.anonymizeParticipant(submission.email, submission.userId);
    await finishAudit(auditEvent, 'completed', `Anonymized ${result.modifiedCount} submission(s).`);
    res.json({
      ok: true,
      anonymizedSubmissions: result.modifiedCount,
      removedFailedSubmissions: result.removedFailureCount
    });
  } catch (err) {
    if (auditEvent) {
      try { await finishAudit(auditEvent, 'failed', 'Anonymization failed.'); } catch (auditErr) { console.error('Could not update audit event:', auditErr); }
    }
    console.error('Anonymize request error:', err);
    res.status(500).json({ ok: false, error: 'Could not anonymize participant data.' });
  }
});

router.delete('/submissions/:id', authenticateToken, requireOwner, async (req, res) => {
  let auditEvent;
  try {
    const submission = await db.findSubmissionById(String(req.params.id));
    if (!submission) return res.status(404).json({ ok: false, error: 'Submission not found.' });
    const submissionIds = submission.isAnonymized
      ? [submission.submissionId]
      : await db.getParticipantSubmissionIds(submission.email, submission.userId);
    auditEvent = await beginAudit(req, 'privacy.delete_requested', submission.submissionId, { submissionIds });
    let result;
    if (submission.isAnonymized) {
      const deleted = await db.deleteSubmission(submission.submissionId);
      result = { deletedCount: deleted ? 1 : 0, removedFailureCount: 0, deletedUserCount: 0 };
    } else {
      result = await db.deleteParticipantData(submission.email, submission.userId);
    }
    if (!result.deletedCount && !submission.isAnonymized) {
      await finishAudit(auditEvent, 'failed', 'No participant data was deleted.');
      return res.status(404).json({ ok: false, error: 'No participant data was found for deletion.' });
    }
    await finishAudit(auditEvent, 'completed', `Deleted ${result.deletedCount} submission(s).`);
    res.json({
      ok: true,
      deletedSubmissions: result.deletedCount,
      removedFailedSubmissions: result.removedFailureCount,
      deletedAccounts: result.deletedUserCount
    });
  } catch (err) {
    if (auditEvent) {
      try { await finishAudit(auditEvent, 'failed', 'Deletion failed.'); } catch (auditErr) { console.error('Could not update audit event:', auditErr); }
    }
    console.error('Delete request error:', err);
    res.status(500).json({ ok: false, error: 'Could not delete participant data.' });
  }
});

router.get('/audit', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const page = req.query.page === undefined ? 1 : Number(req.query.page);
    const limit = req.query.limit === undefined ? 100 : Number(req.query.limit);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 200) {
      return res.status(400).json({ ok: false, error: 'Invalid audit-log pagination.' });
    }
    const { events, total } = await db.getAuditEvents({ skip: (page - 1) * limit, limit });
    res.json({ ok: true, events, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (err) {
    console.error('Admin audit-log error:', err);
    res.status(500).json({ ok: false, error: 'Could not load the audit log.' });
  }
});

// GET /api/admin/user-data?name=...&organization=...&...
router.get('/user-data', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const email = req.query.email ? String(req.query.email).trim().toLowerCase() : '';
    const textFilters = {
      name: 'name',
      email: 'email',
      organization: 'demographics.organization',
      role: 'demographics.role',
      age: 'demographics.age',
      gender: 'demographics.gender',
      qualification: 'demographics.qualification',
      course: 'demographics.course',
      submissionId: 'submissionId'
    };
    const clauses = [];

    for (const [parameter, field] of Object.entries(textFilters)) {
      const value = req.query[parameter] ? String(req.query[parameter]).trim() : '';
      if (!value) continue;
      if (value.length > 100) {
        return res.status(400).json({ ok: false, error: `${parameter} must be 100 characters or fewer.` });
      }
      const escapedValue = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      clauses.push({ [field]: { $regex: escapedValue, $options: 'i' } });
    }

    const version = req.query.version ? String(req.query.version).trim().toLowerCase() : '';
    if (version) {
      if (!['full', 'quick'].includes(version)) {
        return res.status(400).json({ ok: false, error: 'Test type must be full or quick.' });
      }
      clauses.push({ version });
    }

    const careLevel = req.query.careLevel === undefined || req.query.careLevel === ''
      ? null
      : Number(req.query.careLevel);
    if (careLevel !== null) {
      if (!Number.isInteger(careLevel) || careLevel < 0 || careLevel > 2) {
        return res.status(400).json({ ok: false, error: 'Care level must be between 0 and 2.' });
      }
      clauses.push({ 'scores.level': careLevel });
    }

    const language = req.query.language ? String(req.query.language).toLowerCase() : '';
    if (language) {
      if (!LANGUAGES.has(language)) {
        return res.status(400).json({ ok: false, error: 'Unsupported language filter.' });
      }
      clauses.push({ language });
    }

    for (const [parameter, operator] of [['fromDate', '$gte'], ['toDate', '$lte']]) {
      if (!req.query[parameter]) continue;
      const date = new Date(String(req.query[parameter]));
      if (Number.isNaN(date.getTime())) {
        return res.status(400).json({ ok: false, error: `${parameter} must be a valid date.` });
      }
      if (parameter === 'toDate' && /^\d{4}-\d{2}-\d{2}$/.test(String(req.query[parameter]))) {
        date.setUTCHours(23, 59, 59, 999);
      }
      if (!clauses.some((clause) => clause.createdAt)) clauses.push({ createdAt: {} });
      const dateClause = clauses.find((clause) => clause.createdAt);
      dateClause.createdAt[operator] = date;
    }

    const scoreRange = {};
    for (const parameter of ['minHuq', 'maxHuq']) {
      if (req.query[parameter] === undefined || req.query[parameter] === '') continue;
      const score = Number(req.query[parameter]);
      if (!Number.isFinite(score) || score < 0 || score > 10) {
        return res.status(400).json({ ok: false, error: `${parameter} must be a number from 0 to 10.` });
      }
      scoreRange[parameter === 'minHuq' ? '$gte' : '$lte'] = score;
    }
    if (Object.keys(scoreRange).length) clauses.push({ 'scores.huq': scoreRange });

    if (!clauses.length) {
      return res.status(400).json({ ok: false, error: 'Enter at least one search filter.' });
    }
    if (scoreRange.$gte !== undefined && scoreRange.$lte !== undefined && scoreRange.$gte > scoreRange.$lte) {
      return res.status(400).json({ ok: false, error: 'HuQ minimum cannot be greater than HuQ maximum.' });
    }
    if (!['true', '1'].includes(String(req.query.includePreview || '').toLowerCase())) {
      clauses.push(OFFICIAL_FILTER);
    }

    const query = clauses.length === 1 ? clauses[0] : { $and: clauses };
    const auditEvent = await beginAudit(req, 'submission.search', '', {
      filters: Object.keys(req.query).filter((key) => key !== 'includePreview')
    });
    const { submissions, total } = await db.searchSubmissions(query);
    await setAuditDetails(auditEvent, {
      ...auditEvent.details,
      submissionIds: submissions.map((submission) => submission.submissionId)
    });
    await finishAudit(auditEvent, 'completed', `${submissions.length} record(s) returned.`);
    const exactEmailOnly = email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && req.query.name === undefined &&
      req.query.organization === undefined && req.query.role === undefined && req.query.age === undefined &&
      req.query.gender === undefined && req.query.qualification === undefined && req.query.course === undefined &&
      req.query.submissionId === undefined && req.query.version === undefined && req.query.careLevel === undefined &&
      req.query.minHuq === undefined && req.query.maxHuq === undefined && req.query.language === undefined &&
      req.query.fromDate === undefined && req.query.toDate === undefined && req.query.includePreview === undefined;
    const registeredUser = exactEmailOnly
      ? await db.findUserByEmail(email)
      : null;

    res.json({
      ok: true,
      data: {
        email: exactEmailOnly ? email : '',
        isRegistered: !!registeredUser,
        user: registeredUser ? {
          id: registeredUser._id || registeredUser.id,
          name: registeredUser.name,
          email: registeredUser.email,
          role: registeredUser.role,
          createdAt: registeredUser.createdAt
        } : null,
        totalMatches: total,
        truncated: total > submissions.length,
        submissions: submissions.map((s) => ({
          submissionId: s.submissionId || s.id,
          name: s.name,
          email: s.email,
          demographics: s.demographics,
          scores: s.scores,
          ...(exactEmailOnly ? { answers: s.answers } : {}),

          createdAt: s.createdAt
        }))
      }
    });
  } catch (err) {
    console.error('Admin user-data error:', err);
    res.status(500).json({ ok: false, error: 'Failed to fetch user data.' });
  }
});

async function exportResearchData(req, res, format) {
  let auditEvent;
  try {
    const identified = ['true', '1'].includes(String(req.query.identified || '').toLowerCase());
    if (identified && !process.env.OWNER_EMAILS) {
      return res.status(503).json({ ok: false, error: 'Owner access is not configured. Set OWNER_EMAILS in the deployment environment.' });
    }
    if (identified && !isOwner(req.user)) {
      return res.status(403).json({ ok: false, error: 'Owner access is required for identified exports.' });
    }
    const query = buildSubmissionQuery(req.query, { officialOnly: true });
    auditEvent = await beginAudit(req, 'export.created', '', {
      format,
      identified,
      testType: 'official',
      filters: ['language', 'role', 'level', 'fromDate', 'toDate']
        .reduce((filters, key) => {
          if (req.query[key]) filters[key] = String(req.query[key]);
          return filters;
        }, {})
    });
    const submissions = await db.getAllSubmissions(query);
    await ensureResearchParticipantIds(submissions);
    await setAuditDetails(auditEvent, {
      ...auditEvent.details,
      submissionIds: submissions.map((submission) => submission.submissionId)
    });
    const columns = researchExportColumns(identified);
    const rows = submissions.map((submission) => researchExportRow(submission, identified));

    if (format === 'csv') {
      const csv = [
        columns.map((column) => csvCell(column.header)).join(','),
        ...rows.map((row) => columns.map((column) => csvCell(row[column.key])).join(','))
      ].join('\r\n');
      await finishAudit(auditEvent, 'completed', `${rows.length} official record(s) exported.`);
      const filename = identified ? 'HuQ_Research_Identified.csv' : 'HuQ_Research_Anonymized.csv';
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename=${filename}`);
      return res.send(`\uFEFF${csv}`);
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Humane Quotient Website';
    const worksheet = workbook.addWorksheet('Official Responses');
    worksheet.columns = columns.map((column) => ({
      header: column.header,
      key: column.key,
      width: column.key.startsWith('q') && /^q\d{2}$/.test(column.key) ? 8 : 20
    }));
    rows.forEach((row) => worksheet.addRow(row));
    await finishAudit(auditEvent, 'completed', `${rows.length} official record(s) exported.`);
    const filename = identified ? 'HuQ_Research_Identified.xlsx' : 'HuQ_Research_Anonymized.xlsx';
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=${filename}`);
    await workbook.xlsx.write(res);
    return res.end();
  } catch (err) {
    if (auditEvent) {
      try { await finishAudit(auditEvent, 'failed', 'Export generation failed.'); } catch (auditErr) { console.error('Could not update audit event:', auditErr); }
    }
    console.error('Research export error:', err);
    if (!res.headersSent) res.status(500).json({ ok: false, error: 'Could not generate research export.' });
  }
}

router.get('/exports.csv', authenticateToken, requireAdmin, (req, res) => exportResearchData(req, res, 'csv'));
router.get('/exports.xlsx', authenticateToken, requireAdmin, (req, res) => exportResearchData(req, res, 'xlsx'));
router.get('/download-excel', authenticateToken, requireAdmin, (req, res) => exportResearchData(req, res, 'xlsx'));

module.exports = router;
