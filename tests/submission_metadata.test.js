process.env.JWT_SECRET = 'test-secret-with-more-than-thirty-two-characters';

const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const express = require('express');
const { db } = require('../server/config/db');
const submissionRoutes = require('../server/routes/submissions');

const originalDbMethods = {};
let server;
let baseUrl;
let savedRecord;
let testSettings;

before(async () => {
  ['getSiteSettings', 'findSubmissionById', 'findSubmissionByParticipantEmail', 'createSubmission', 'resolveSubmissionFailureBySubmissionId']
    .forEach((method) => { originalDbMethods[method] = db[method]; });
  testSettings = {
    testOpen: true,
    quickPreviewEnabled: true,
    enabledLanguages: ['en', 'hi'],
    privacyNoticeVersion: 'huq-privacy-v1-provisional',
    privacyNoticeText: 'Test notice'
  };
  db.getSiteSettings = async () => testSettings;
  db.findSubmissionById = async () => null;
  db.findSubmissionByParticipantEmail = async () => null;
  db.createSubmission = async (record) => {
    savedRecord = record;
    return record;
  };
  db.resolveSubmissionFailureBySubmissionId = async () => null;

  const app = express();
  app.use(express.json());
  app.use('/api', submissionRoutes);
  server = await new Promise((resolve) => {
    const listener = app.listen(0, () => resolve(listener));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  Object.entries(originalDbMethods).forEach(([method, implementation]) => {
    db[method] = implementation;
  });
});

test('full submissions store consent, language, scoring versions and aspect scores as official', async () => {
  const response = await fetch(`${baseUrl}/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      submissionId: 'metadata-full-test',
      version: 'full',
      answers: Array(96).fill(3),
      name: 'Participant',
      email: 'legacy-form@example.edu',
      language: 'hi',
      privacyConsent: {
        version: testSettings.privacyNoticeVersion,
        acceptedAt: new Date().toISOString()
      }
    })
  });
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.ok, true);
  assert.equal(data.email, undefined);
  assert.equal(data.emailed, undefined);
  assert.equal(savedRecord.email, '');
  assert.equal(savedRecord.emailRequested, undefined);
  assert.equal(savedRecord.official, true);
  assert.equal(savedRecord.testVersion, 'HuQ-96-v1');
  assert.equal(savedRecord.language, 'hi');
  assert.equal(savedRecord.bookVersion, 'HuQ-1st-edition-revised');
  assert.equal(savedRecord.scoringVersion, 'HuQ-scoring-v1');
  assert.equal(savedRecord.privacyConsent.version, testSettings.privacyNoticeVersion);
  assert.ok(savedRecord.privacyConsent.recordedAt instanceof Date);
  assert.equal(savedRecord.scores.values[0].aspects.length, 4);
  assert.deepEqual(savedRecord.scores.values[0].aspects, [9, 9, 9, 9]);
});

test('quick submissions are explicitly unofficial and settings gate paused collection', async () => {
  const previewResponse = await fetch(`${baseUrl}/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      submissionId: 'metadata-preview-test',
      version: 'quick',
      answers: Array(32).fill(3),
      name: 'Participant',
      language: 'en',
      privacyConsent: {
        version: testSettings.privacyNoticeVersion,
        acceptedAt: new Date().toISOString()
      }
    })
  });
  assert.equal(previewResponse.status, 200);
  assert.equal(savedRecord.official, false);
  assert.equal(savedRecord.testVersion, 'HuQ-32-preview-v1');

  testSettings.testOpen = false;
  const closedResponse = await fetch(`${baseUrl}/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      submissionId: 'metadata-closed-test',
      version: 'full',
      answers: Array(96).fill(3),
      name: 'Participant',
      language: 'en',
      privacyConsent: {
        version: testSettings.privacyNoticeVersion,
        acceptedAt: new Date().toISOString()
      }
    })
  });
  assert.equal(closedResponse.status, 400);
});

test('report-email sharing endpoint is no longer available', async () => {
  const response = await fetch(`${baseUrl}/share-report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetEmail: 'recipient@example.edu', results: { huq: 7 } })
  });
  assert.equal(response.status, 404);
});

test('legacy guest submissions remain retryable without collecting address data', async () => {
  testSettings.testOpen = true;
  const findSubmissionById = db.findSubmissionById;
  const answers = Array(96).fill(3);
  db.findSubmissionById = async () => ({
    email: 'legacy-form@example.edu',
    userId: null,
    answers,
    scores: { huq: 6.0 }
  });
  try {
    const response = await fetch(`${baseUrl}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        submissionId: 'legacy-guest-retry',
        version: 'full',
        answers,
        name: 'Participant',
        language: 'en',
        privacyConsent: {
          version: testSettings.privacyNoticeVersion,
          acceptedAt: new Date().toISOString()
        }
      })
    });
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.result.huq, 6);
  } finally {
    db.findSubmissionById = findSubmissionById;
  }
});
