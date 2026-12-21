const assert = require("assert");
const { createVocabularyLabService } = require("../vocabularyLabService");
const vocabulary = require("../vocabulary");

const createMemoryDb = (initial) => {
  const collections = new Map();
  Object.keys(initial).forEach((name) => {
    collections.set(name, new Map(Object.entries(initial[name]).map(([id, doc]) => [id, Object.assign({ _id: id }, doc)])));
  });
  const collection = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    const store = collections.get(name);
    return {
      doc: (id) => ({
        get: async () => ({ data: store.has(id) ? Object.assign({}, store.get(id)) : null }),
        set: async ({ data }) => { store.set(id, Object.assign({ _id: id }, data)); },
        update: async ({ data }) => { store.set(id, Object.assign({}, store.get(id), data)); },
      }),
      where: (query) => {
        let skip = 0;
        let limit = 100;
        const chain = {
          skip: (value) => { skip = value; return chain; },
          limit: (value) => { limit = value; return chain; },
          get: async () => ({
            data: Array.from(store.values())
              .filter((doc) => Object.keys(query).every((key) => doc[key] === query[key]))
              .slice(skip, skip + limit),
          }),
        };
        return chain;
      },
    };
  };
  return {
    collections,
    collection,
    serverDate: () => "server-date",
    runTransaction: async (callback) => callback({ collection }),
  };
};

const student = {
  _id: "student-1",
  name: "测试学生",
  vocabularyEnabled: true,
  vocabularySettings: { levelIds: ["1A", "1B", "2A", "2B", "3A", "3B"], dailyGoal: 8 },
};
const db = createMemoryDb({
  students: { "student-1": student },
  vocabularyProgress: {},
  vocabularyDailyStats: {},
  vocabularyQuizSessions: {},
});
let identity = { role: "student", student };
const createError = (code, message) => Object.assign(new Error(message), { code });
const loadAllStudentDocuments = async (collectionName, studentId) => {
  const store = db.collections.get(collectionName) || new Map();
  return Array.from(store.values()).filter((item) => item.studentId === studentId);
};
const service = createVocabularyLabService({
  db,
  cloud: { getTempFileURL: async () => ({ fileList: [] }) },
  attachVocabularyAudioUrls: async (response) => response,
  createError,
  createOneCollection: async () => {},
  ensureStudentAccess: async () => {},
  getIdentity: async () => identity,
  getOptionalTransactionDocument: async (ref) => (await ref.get()).data,
  getVocabularyDailyStatsId: (studentId, learningDay) => `${studentId}-${learningDay}`,
  getVocabularyLibrary: () => vocabulary.loadVocabularyLibrary(),
  loadAllStudentDocuments,
  runTransaction: (callback) => db.runTransaction(callback),
  sanitizeStudent: (value) => value,
});

(async () => {
  const practice = await service.getPhrasePractice({ data: { studentId: "student-1" } });
  assert.strictEqual(practice.readOnly, false);
  assert(practice.plan.items.length > 0);
  const phrase = practice.plan.items[0];
  const wrong = await service.reviewPhrase({
    data: { studentId: "student-1", phraseId: phrase.id, selected: phrase.options.find((item) => item !== phrase.answer) },
  });
  assert.strictEqual(wrong.correct, false);
  const progressItems = await loadAllStudentDocuments("vocabularyProgress", "student-1");
  assert.strictEqual(progressItems.length, 1);
  assert.strictEqual(progressItems[0].entryType, "phrase");
  assert.strictEqual(progressItems[0].wrongCount, 1);
  let dailyStats = (await loadAllStudentDocuments("vocabularyDailyStats", "student-1"))[0];
  assert.strictEqual(dailyStats.phraseActionCount, 1);
  assert.strictEqual(dailyStats.phraseCorrectCount, 0);
  assert.strictEqual(dailyStats.reviewedWordCount, undefined, "phrase answers must not count as reviewed words");

  const correct = await service.reviewPhrase({
    data: { studentId: "student-1", phraseId: phrase.id, selected: phrase.answer },
  });
  assert.strictEqual(correct.correct, true);
  assert(correct.fullSentence.includes(phrase.answer));
  dailyStats = (await loadAllStudentDocuments("vocabularyDailyStats", "student-1"))[0];
  assert.strictEqual(dailyStats.phraseActionCount, 2);
  assert.strictEqual(dailyStats.phraseCorrectCount, 1);

  const articleResponse = await service.getDailyArticle({ data: { studentId: "student-1" } });
  assert(articleResponse.article && articleResponse.article.focusWords.length > 0);
  const completion = await service.completeArticle({
    data: { studentId: "student-1", articleId: articleResponse.article.id },
  });
  assert.strictEqual(completion.alreadyRead, false);
  const repeated = await service.completeArticle({
    data: { studentId: "student-1", articleId: articleResponse.article.id },
  });
  assert.strictEqual(repeated.alreadyRead, true);
  dailyStats = (await loadAllStudentDocuments("vocabularyDailyStats", "student-1"))[0];
  assert.strictEqual(dailyStats.articleReadCount, 1);

  const dashboardResponse = await service.getLearningDashboard({ data: { studentId: "student-1" } });
  assert.strictEqual(dashboardResponse.dashboard.recent7.phraseActionCount, 2);
  assert.strictEqual(dashboardResponse.dashboard.recent7.articleReadCount, 1);
  assert.strictEqual(dashboardResponse.dashboard.days.length, 84);

  identity = { role: "teacher" };
  const preview = await service.getPhrasePractice({
    data: { studentId: "student-1", previewStudentId: "student-1", mode: "teacherPreview" },
  });
  assert.strictEqual(preview.readOnly, true);
  await assert.rejects(
    service.reviewPhrase({ data: { studentId: "student-1", phraseId: phrase.id, selected: phrase.answer, mode: "teacherPreview" } }),
    /老师预览/
  );
  await assert.rejects(
    service.completeArticle({ data: { studentId: "student-1", articleId: articleResponse.article.id, mode: "teacherPreview" } }),
    /老师预览/
  );

  console.log("vocabularyLabService.test.js: passed");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
