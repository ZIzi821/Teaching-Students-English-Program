const assert = require("assert");
const vocabulary = require("../vocabulary");
const vocabularyLab = require("../vocabularyLab");
const phrases = require("../data/vocabulary-phrases.json");
const articles = require("../data/vocabulary-articles.json");

const library = vocabulary.loadVocabularyLibrary();
const currentKeys = new Set(library.words.map((word) => word.key));
const phraseIds = new Set();
const categories = new Set(vocabularyLab.PHRASE_CATEGORIES.map((item) => item.value));
phrases.forEach((phrase) => {
  assert(phrase.id && !phraseIds.has(phrase.id), `duplicate phrase id: ${phrase.id}`);
  phraseIds.add(phrase.id);
  assert(categories.has(phrase.category), `invalid phrase category: ${phrase.id}`);
  assert.strictEqual((phrase.sentence.match(/____/g) || []).length, 1, `phrase blank mismatch: ${phrase.id}`);
  assert.strictEqual(phrase.options.length, 4, `phrase option count mismatch: ${phrase.id}`);
  assert.strictEqual(new Set(phrase.options).size, 4, `duplicate phrase options: ${phrase.id}`);
  assert.strictEqual(phrase.options.filter((option) => option === phrase.answer).length, 1, `phrase answer mismatch: ${phrase.id}`);
  assert(phrase.translation && phrase.audiences.length, `missing phrase teaching content: ${phrase.id}`);
  phrase.focusWordKeys.forEach((key) => assert(currentKeys.has(key), `unknown phrase focus word '${key}': ${phrase.id}`));
});
const articleIds = new Set();
articles.forEach((article) => {
  assert(article.id && !articleIds.has(article.id), `duplicate article id: ${article.id}`);
  articleIds.add(article.id);
  assert(article.title && article.summary && article.paragraphs.length >= 3, `incomplete article: ${article.id}`);
  assert(article.questions.length >= 2, `article comprehension is missing: ${article.id}`);
  article.focusWordKeys.forEach((key) => assert(currentKeys.has(key), `unknown article focus word '${key}': ${article.id}`));
});

const nowMs = Date.UTC(2026, 11, 21, 8, 0, 0);
const learningDay = vocabulary.getLearningDay(nowMs);
const dueProgress = vocabularyLab.buildPhraseProgress(null, {
  phraseId: "pv-hurry-up",
  correct: false,
  targetRetention: 0.9,
}, nowMs - 86400000);
assert.strictEqual(dueProgress.entryType, "phrase");
assert.strictEqual(dueProgress.phraseId, "pv-hurry-up");
assert.strictEqual(dueProgress.wrongCount, 1);
const correctProgress = vocabularyLab.buildPhraseProgress(dueProgress, {
  phraseId: "pv-hurry-up",
  correct: true,
  targetRetention: 0.9,
}, nowMs);
assert.strictEqual(correctProgress.correctCount, 1);
assert.strictEqual(correctProgress.lastResult, "phraseCorrect");
assert.notStrictEqual(vocabularyLab.getPhraseProgressId("s1", "pv-hurry-up"), vocabulary.getProgressDocumentId("s1", "pv-hurry-up"));

const settings = { levelIds: ["1A"] };
const smartPlan = vocabularyLab.buildPhrasePlan({
  phrases,
  progressItems: [Object.assign({}, dueProgress, { nextReviewAtMs: nowMs - 1 })],
  settings,
  studentId: "s1",
  learningDay,
  nowMs,
});
assert(smartPlan.items.length > 0 && smartPlan.items.length <= 12);
assert.strictEqual(smartPlan.items[0].id, "pv-hurry-up", "due phrases must come first in smart mode");
const newPlan = vocabularyLab.buildPhrasePlan({ phrases, settings, scope: "new", learningDay, nowMs });
assert(newPlan.items.every((item) => item.reviewCount === 0));
const categoryPlan = vocabularyLab.buildPhrasePlan({ phrases, settings, category: "collocation", learningDay, nowMs });
assert(categoryPlan.items.every((item) => item.category === "collocation"));

const primaryArticleA = vocabularyLab.selectDailyArticle({ articles, settings, studentId: "s1", learningDay });
const primaryArticleB = vocabularyLab.selectDailyArticle({ articles, settings, studentId: "s1", learningDay });
assert.strictEqual(primaryArticleA.id, primaryArticleB.id, "daily article must be stable for the same learner and day");
assert.strictEqual(primaryArticleA.audience, "primary");
const requestedArticle = vocabularyLab.selectDailyArticle({
  articles,
  settings,
  articleId: "primary-class-picnic",
  studentId: "s1",
  learningDay,
});
assert.strictEqual(requestedArticle.id, "primary-class-picnic");
assert.strictEqual(vocabularyLab.getAudience({ levelIds: ["yilin-2024-7A"] }), "junior");
assert.strictEqual(vocabularyLab.getAudience({ levelIds: ["0A"] }), "beginner");

const dashboard = vocabularyLab.buildLearningDashboard({
  nowMs,
  dailyStats: [
    {
      learningDay: learningDay - 1,
      reviewedWordCount: 8,
      reviewActionCount: 10,
      spellingCounts: { correct: 7, wrong: 2 },
      phraseActionCount: 4,
      phraseCorrectCount: 3,
      articleReadIds: ["primary-class-picnic"],
      articleReadCount: 1,
    },
    {
      learningDay,
      reviewedWordCount: 5,
      reviewActionCount: 6,
      spellingCounts: { correct: 4, wrong: 1 },
      phraseActionCount: 2,
      phraseCorrectCount: 1,
    },
  ],
  quizSessions: [
    { learningDay, totalQuestions: 10, correctCount: 8, completedAtMs: nowMs },
  ],
  weeks: 12,
});
assert.strictEqual(dashboard.days.length, 84);
assert.strictEqual(dashboard.streakDays, 2);
assert.strictEqual(dashboard.recent7.reviewedWordCount, 13);
assert.strictEqual(dashboard.recent7.spellingAccuracy, 79);
assert.strictEqual(dashboard.recent7.phraseAccuracy, 67);
assert.strictEqual(dashboard.recent7.quizAccuracy, 80);
assert.strictEqual(dashboard.recent7.articleReadCount, 1);
assert.strictEqual(dashboard.days[dashboard.days.length - 1].activityCount, 8);
assert.strictEqual(dashboard.days[dashboard.days.length - 1].dateKey, "2026-12-21");
assert.strictEqual(dashboard.allTime.activeDayCount, 2);
assert.strictEqual(dashboard.allTime.reviewedWordCount, 13);
assert.strictEqual(dashboard.allTime.longestStreakDays, 2);

const longHistory = Array.from({ length: 100 }, (_, index) => ({
  learningDay: learningDay - 99 + index,
  reviewedWordCount: 1,
}));
const longDashboard = vocabularyLab.buildLearningDashboard({ dailyStats: longHistory, quizSessions: [], nowMs, weeks: 12 });
assert.strictEqual(longDashboard.days.length, 84, "The heatmap must stay within 12 weeks");
assert.strictEqual(longDashboard.streakDays, 100, "Current streak must include history before the heatmap window");
assert.strictEqual(longDashboard.allTime.activeDayCount, 100);
assert.strictEqual(longDashboard.allTime.longestStreakDays, 100);
assert.strictEqual(longDashboard.allTime.reviewedWordCount, 100);

console.log("vocabularyLab.test.js: passed");
