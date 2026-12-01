process.env.JWT_SECRET = 'test-secret-with-more-than-thirty-two-characters';
process.env.OWNER_EMAILS = 'owner@example.edu';

const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const ExcelJS = require('exceljs');
const HUQ = require('../server/huq-data');
const { db } = require('../server/config/db');
const adminRoutes = require('../server/routes/admin');

const originalDbMethods = {};
let server;
let baseUrl;
let lastQuery;
let lastExportQuery;

function authHeader(email) {
  const token = jwt.sign({ id: '000000000000000000000001', email, role: 'admin' }, process.env.JWT_SECRET);
  return { Authorization: `Bearer ${token}` };
}

before(async () => {
  [
    'getAdminSubmissions',
    'createAuditEvent',
    'updateAuditOutcome',
    'updateAuditDetails',
    'getAllSubmissions',
    'backfillParticipantIds',
    'findSubmissionById',
    'getSubmissionFailure',
    'listSubmissionFailures',
    'getParticipantSubmissionIds',
    'deleteParticipantData'
  ].forEach((method) => {
    originalDbMethods[method] = db[method];
  });
  db.createAuditEvent = async (event) => ({ ...event, _id: 'audit-id' });
  db.updateAuditOutcome = async () => ({});
  db.updateAuditDetails = async () => ({});
  db.getAdminSubmissions = async ({ query }) => {
    lastQuery = query;
    return { submissions: [], total: 0 };
  };
  db.getAllSubmissions = async (query) => {
    lastExportQuery = query;
    return [{
    submissionId: 'submission-1',
    researchParticipantId: 'participant-1',
    name: 'Research Participant',
    email: 'participant@example.edu',
    version: 'full',
    official: true,
    language: 'en',
    bookVersion: 'HuQ-1st-edition-revised',
    scoringVersion: 'HuQ-scoring-v1',
    createdAt: new Date('2025-01-02T03:04:05.000Z'),
    answers: Array(96).fill(4),
    scores: HUQ.score(Array(96).fill(4))
    }];
  };
  db.backfillParticipantIds = async () => ({ modifiedCount: 0 });
  db.getSubmissionFailure = async () => ({
    _id: 'failure-id',
    submissionId: 'failed-submission',
    email: 'participant@example.edu',
    userId: null,
    name: 'Research Participant',
    demographics: { role: 'Teacher' },
    version: 'full',
    testVersion: 'HuQ-96-v1',
    official: true,
    language: 'en',
    bookVersion: 'HuQ-1st-edition-revised',
    scoringVersion: 'HuQ-scoring-v1',
    privacyConsent: { version: 'huq-privacy-v1-provisional', acceptedAt: new Date() },
    answers: Array(96).fill(4),
    scores: HUQ.score(Array(96).fill(4)),
    failureReason: 'Temporary database error',
    status: 'pending',
    createdAt: new Date('2025-01-02T03:04:05.000Z')
  });
  db.listSubmissionFailures = async () => ({ failures: [], total: 0 });
  db.getParticipantSubmissionIds = async () => ['saved-submission'];
  db.deleteParticipantData = async () => ({
    deletedCount: 1,
    removedFailureCount: 1,
    deletedUserCount: 0
  });
  db.findSubmissionById = async () => ({
    submissionId: 'submission-1',
    name: 'Research Participant',
    email: 'participant@example.edu',
    version: 'full',
    official: true,
    demographics: { role: 'Teacher' },
    language: 'en',
    answers: Array(96).fill(4),
    scores: HUQ.score(Array(96).fill(4)),
    privacyConsent: { version: 'huq-privacy-v1-provisional', acceptedAt: new Date() },
    createdAt: new Date('2025-01-02T03:04:05.000Z')
  });

  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  server = await new Promise((resolve) => {
    const listener = app.listen(0, () => resolve(listener));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api/admin`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  Object.entries(originalDbMethods).forEach(([method, implementation]) => {
    db[method] = implementation;
  });
});

test('submission list defaults to official records and supports research filters', async () => {
  const response = await fetch(`${baseUrl}/submissions?page=1&limit=10&language=hi&role=teacher&level=1&fromDate=2025-01-01&toDate=2025-01-31`, {
    headers: authHeader('admin@example.edu')
  });
  assert.equal(response.status, 200);
  assert.match(JSON.stringify(lastQuery), /"official":true/);
  assert.match(JSON.stringify(lastQuery), /"version":\{"\\?\$ne":"quick"\}/);
  assert.match(JSON.stringify(lastQuery), /"language":"hi"/);
  assert.match(JSON.stringify(lastQuery), /"scores.level":1/);
});

test('preview records require an explicit preview filter', async () => {
  const response = await fetch(`${baseUrl}/submissions?testType=preview`, {
    headers: authHeader('admin@example.edu')
  });
  assert.equal(response.status, 200);
  assert.deepEqual(lastQuery, { $or: [{ version: 'quick' }, { official: false }] });
});

test('single-record view returns answers and the generated profile', async () => {
  const response = await fetch(`${baseUrl}/submissions/submission-1`, {
    headers: authHeader('admin@example.edu')
  });
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.submission.id, 'submission-1');
  assert.equal(data.submission.answers.length, 96);
  assert.equal(data.submission.scores.values.length, 8);
  assert.equal(data.submission.privacyConsent.version, 'huq-privacy-v1-provisional');
});

test('failed-submission detail exposes the response for an audited review', async () => {
  const response = await fetch(`${baseUrl}/failed-submissions/failure-id`, {
    headers: authHeader('admin@example.edu')
  });
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.failure.submissionId, 'failed-submission');
  assert.equal(data.failure.answers.length, 96);
  assert.equal(data.failure.scores.values.length, 8);
  assert.equal(data.failure.failureReason, 'Temporary database error');
});

test('failed-save panel no longer exposes message-delivery controls', async () => {
  const response = await fetch(`${baseUrl}/failed-submissions`, {
    headers: authHeader('admin@example.edu')
  });
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(data.failures, []);
  assert.equal(data.failedEmails, undefined);
  assert.equal(data.bounceTrackingAvailable, undefined);

  const legacyRoute = await fetch(`${baseUrl}/delivery`, {
    headers: authHeader('admin@example.edu')
  });
  assert.equal(legacyRoute.status, 404);

  const resendRoute = await fetch(`${baseUrl}/submissions/submission-1/resend-email`, {
    method: 'POST',
    headers: authHeader('admin@example.edu')
  });
  assert.equal(resendRoute.status, 404);
});

test('anonymous CSV exports exclude identities and include all research measures', async () => {
  const response = await fetch(`${baseUrl}/exports.csv`, { headers: authHeader('admin@example.edu') });
  assert.equal(response.status, 200);
  const csv = await response.text();
  assert.match(csv, /Participant ID/);
  assert.match(csv, /Selflessness Aspect 1 \(\/15\)/);
  assert.match(csv, /Q96/);
  assert.match(csv, /Scoring Version/);
  assert.doesNotMatch(csv, /Research Participant|participant@example\.edu|Name|Email/);
  assert.match(JSON.stringify(lastExportQuery), /"official":true/);
});

test('anonymous Excel export contains the same research measures', async () => {
  const response = await fetch(`${baseUrl}/exports.xlsx`, { headers: authHeader('admin@example.edu') });
  assert.equal(response.status, 200);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()));
  const worksheet = workbook.getWorksheet('Official Responses');
  const headers = worksheet.getRow(1).values.slice(1);
  assert.ok(headers.includes('Selflessness Aspect 1 (/15)'));
  assert.ok(headers.includes('Q96'));
  assert.ok(headers.includes('Privacy Notice Version'));
  assert.ok(!headers.includes('Name'));
  assert.ok(!headers.includes('Email'));
});

test('identified exports are denied to non-owners and available to allowlisted owners', async () => {
  const denied = await fetch(`${baseUrl}/exports.csv?identified=true`, {
    headers: authHeader('admin@example.edu')
  });
  assert.equal(denied.status, 403);

  const allowed = await fetch(`${baseUrl}/exports.csv?identified=true`, {
    headers: authHeader('owner@example.edu')
  });
  assert.equal(allowed.status, 200);
  const csv = await allowed.text();
  assert.match(csv, /Name/);
  assert.match(csv, /Email/);
  assert.match(csv, /Research Participant/);
  assert.match(csv, /participant@example\.edu/);
});

test('failed-save privacy deletion requires an allowlisted owner', async () => {
  const denied = await fetch(`${baseUrl}/failed-submissions/failure-id`, {
    method: 'DELETE',
    headers: authHeader('admin@example.edu')
  });
  assert.equal(denied.status, 403);

  const allowed = await fetch(`${baseUrl}/failed-submissions/failure-id`, {
    method: 'DELETE',
    headers: authHeader('owner@example.edu')
  });
  const data = await allowed.json();
  assert.equal(allowed.status, 200);
  assert.equal(data.deletedSubmissions, 1);
  assert.equal(data.removedFailedSubmissions, 1);
});
