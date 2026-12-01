const mongoose = require('mongoose');
const User = require('../models/User');
const Submission = require('../models/Submission');
const SiteSettings = require('../models/SiteSettings');
const AuditEvent = require('../models/AuditEvent');
const SubmissionFailure = require('../models/SubmissionFailure');

let connectionPromise = null;

async function connectDB() {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }
  if (connectionPromise) return connectionPromise;

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI must be configured before connecting to MongoDB.');
  }
  if (process.env.VERCEL && /(?:localhost|127\.0\.0\.1)/i.test(uri)) {
    throw new Error('MONGODB_URI must point to a reachable MongoDB deployment on Vercel.');
  }
  connectionPromise = mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000
  }).then((connection) => {
    console.log(`[MongoDB] Connected successfully to database "${connection.connection.name}".`);
    return connection;
  }).catch((err) => {
    console.error(`[MongoDB] Connection failed (${err.name}): ${err.message}`);
    throw err;
  }).finally(() => {
    connectionPromise = null;
  });

  return connectionPromise;
}

// Unified Data Access Layer (DAL)
const db = {
  isConnected: () => mongoose.connection.readyState === 1,

  async findUserByEmail(email) {
    await connectDB();
    return User.findOne({ email: String(email).toLowerCase() });
  },

  async findUserById(id) {
    await connectDB();
    return User.findById(id).select('-password');
  },

  async createUser(userData) {
    await connectDB();
    const user = new User(userData);
    return user.save();
  },

  async createSubmission(subData) {
    await connectDB();
    const submission = new Submission(subData);
    return submission.save();
  },

  async findSubmissionById(submissionId) {
    await connectDB();
    return Submission.findOne({ submissionId });
  },

  async findSubmissionByParticipantEmail(email) {
    await connectDB();
    return Submission.findOne({
      email: String(email).toLowerCase(),
      isAnonymized: { $ne: true },
      researchParticipantId: { $exists: true, $ne: '' }
    }).select('researchParticipantId').lean();
  },

  async backfillParticipantIds(operations) {
    await connectDB();
    if (!operations.length) return { modifiedCount: 0 };
    return Submission.bulkWrite(operations, { ordered: false });
  },

  async deleteSubmission(submissionId) {
    await connectDB();
    return Submission.findOneAndDelete({ submissionId });
  },

  async anonymizeParticipant(email, userId) {
    await connectDB();
    const identityClauses = [];
    if (email) identityClauses.push({ email: String(email).toLowerCase() });
    if (userId) identityClauses.push({ userId });
    if (!identityClauses.length) return { modifiedCount: 0 };

    const query = { $or: identityClauses };
    const session = await mongoose.startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        const submissionResult = await Submission.updateMany(query, {
          $set: {
            name: '',
            email: '',
            isAnonymized: true,
            isGuest: true,
            answers: [],
            demographics: {
              age: '',
              gender: '',
              role: '',
              organization: '',
              qualification: '',
              course: '',
              stage: ''
            }
          },
          $unset: { userId: 1 }
        }, { session });
        const failureResult = email
          ? await SubmissionFailure.deleteMany({ email: String(email).toLowerCase() }, { session })
          : userId
            ? await SubmissionFailure.deleteMany({ userId }, { session })
            : { deletedCount: 0 };
        result = {
          modifiedCount: submissionResult.modifiedCount,
          removedFailureCount: failureResult.deletedCount
        };
      });
      return result;
    } finally {
      await session.endSession();
    }
  },

  async deleteParticipantData(email, userId) {
    await connectDB();
    const identityClauses = [];
    if (email) identityClauses.push({ email: String(email).toLowerCase() });
    if (userId) identityClauses.push({ userId });
    if (!identityClauses.length) return { deletedCount: 0 };
    const query = { $or: identityClauses };
    const session = await mongoose.startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        const submissionResult = await Submission.deleteMany(query, { session });
        const failureResult = email
          ? await SubmissionFailure.deleteMany({ email: String(email).toLowerCase() }, { session })
          : await SubmissionFailure.deleteMany({ userId }, { session });
        const userResult = userId
          ? await User.deleteOne({ _id: userId, role: 'user' }, { session })
          : email
            ? await User.deleteOne({ email: String(email).toLowerCase(), role: 'user' }, { session })
            : { deletedCount: 0 };
        result = {
          deletedCount: submissionResult.deletedCount,
          removedFailureCount: failureResult.deletedCount,
          deletedUserCount: userResult.deletedCount
        };
      });
      return result;
    } finally {
      await session.endSession();
    }
  },

  async getSubmissionsByEmail(email) {
    await connectDB();
    return Submission.find({ email: String(email).toLowerCase() }).sort({ createdAt: -1 });
  },

  async searchSubmissions(query, limit = 200) {
    await connectDB();
    const [submissions, total] = await Promise.all([
      Submission.find(query).sort({ createdAt: -1 }).limit(limit).lean(),
      Submission.countDocuments(query)
    ]);
    return { submissions, total };
  },

  async getAdminSubmissions({ query = {}, sortField, sortOrder, skip, limit }) {
    await connectDB();
    const [submissions, total] = await Promise.all([
      Submission.find(query)
        .select('submissionId name email demographics.organization demographics.role scores.huq scores.level isGuest version testVersion official language createdAt isAnonymized')
        .sort({ [sortField]: sortOrder, _id: sortOrder })
        .skip(skip)
        .limit(limit)
        .lean(),
      Submission.countDocuments(query)
    ]);
    return { submissions, total };
  },

  async getSiteSettings() {
    await connectDB();
    return SiteSettings.findOneAndUpdate(
      { _id: 'site' },
      { $setOnInsert: { _id: 'site' } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    ).lean();
  },

  async updateSiteSettings(updates, actorId) {
    await connectDB();
    return SiteSettings.findOneAndUpdate(
      { _id: 'site' },
      { $set: { ...updates, updatedBy: actorId || null, updatedAt: new Date() } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    ).lean();
  },

  async createAuditEvent(event) {
    await connectDB();
    return new AuditEvent(event).save();
  },

  async updateAuditOutcome(id, outcome, outcomeMessage = '') {
    await connectDB();
    return AuditEvent.findByIdAndUpdate(id, { outcome, outcomeMessage }, { new: true });
  },

  async updateAuditDetails(id, details) {
    await connectDB();
    return AuditEvent.findByIdAndUpdate(id, { $set: { details } }, { new: true });
  },

  async getParticipantSubmissionIds(email, userId) {
    await connectDB();
    const identityClauses = [];
    if (email) identityClauses.push({ email: String(email).toLowerCase() });
    if (userId) identityClauses.push({ userId });
    if (!identityClauses.length) return [];
    const submissions = await Submission.find({ $or: identityClauses }).select('submissionId').lean();
    return submissions.map((submission) => submission.submissionId);
  },

  async getAuditEvents({ skip = 0, limit = 100 } = {}) {
    await connectDB();
    const [events, total] = await Promise.all([
      AuditEvent.find().sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      AuditEvent.countDocuments()
    ]);
    return { events, total };
  },

  async createSubmissionFailure(data) {
    await connectDB();
    return SubmissionFailure.findOneAndUpdate(
      { submissionId: data.submissionId },
      { $setOnInsert: data },
      { new: true, upsert: true, runValidators: true }
    );
  },

  async listSubmissionFailures({ status = 'pending', skip = 0, limit = 100 } = {}) {
    await connectDB();
    const query = status === 'all' ? {} : { status };
    const [failures, total] = await Promise.all([
      SubmissionFailure.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      SubmissionFailure.countDocuments(query)
    ]);
    return { failures, total };
  },

  async getSubmissionFailure(id) {
    await connectDB();
    return SubmissionFailure.findById(id);
  },

  async resolveSubmissionFailure(id) {
    await connectDB();
    return SubmissionFailure.findByIdAndUpdate(id, {
      $set: { status: 'resolved', resolvedAt: new Date() },
      $inc: { attempts: 1 }
    }, { new: true, runValidators: true });
  },

  async resolveSubmissionFailureBySubmissionId(submissionId) {
    await connectDB();
    return SubmissionFailure.findOneAndUpdate(
      { submissionId, status: 'pending' },
      { $set: { status: 'resolved', resolvedAt: new Date() }, $inc: { attempts: 1 } },
      { new: true, runValidators: true }
    );
  },

  async getSubmissionsByUserId(userId) {
    await connectDB();
    return Submission.find({ userId }).sort({ createdAt: -1 });
  },

  async getAllSubmissions(query = {}) {
    await connectDB();
    return Submission.find(query).sort({ createdAt: -1 });
  },

  async countSubmissions(query = {}) {
    await connectDB();
    return Submission.countDocuments(query);
  },

  async countUsers() {
    await connectDB();
    return User.countDocuments();
  }
};

module.exports = { connectDB, db };
