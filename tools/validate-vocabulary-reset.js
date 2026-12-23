const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vocabulary = require("../cloudfunctions/quickstartFunctions/vocabulary");

const root = path.resolve(__dirname, "..");
const backend = fs.readFileSync(path.join(root, "cloudfunctions", "quickstartFunctions", "index.js"), "utf8");
assert(backend.includes("const resetVocabularyMastery = async"), "Missing batch mastery reset handler");
assert(backend.includes('case "resetVocabularyMastery"'), "Batch mastery reset is not registered");
const resetHandler = backend.slice(
  backend.indexOf("const resetVocabularyMastery = async"),
  backend.indexOf("const setMistakeLearningSettings =")
);
assert(resetHandler.includes("vocabulary.buildPushBackProgress(work.item || {}, nowMs)"), "Push-back must use non-counting push-back progress");
assert(!resetHandler.includes('buildReviewProgress(item, "hard"'), "Push-back must not record a fake review");
assert(resetHandler.includes("data.wordKeys") && resetHandler.includes('identity.role === "student"'), "Selected-word push-back and student permission checks are required");
assert(backend.includes("supportsPushBackSelection: true"), "Capability flag must be returned for safe frontend push-back");
const overviewBuilder = backend.slice(
  backend.indexOf("const buildStudentVocabularyOverview = async"),
  backend.indexOf("const buildVocabularyUnits =")
);
assert(overviewBuilder.includes("getTodayStatsForPlan(dailyStats, dailyPlan)") && overviewBuilder.includes("reviewedWordKeys:") && overviewBuilder.includes("applyDailyProgressToSummary"), "Teacher student-detail vocabulary card must use daily stats progress just like home");
assert(backend.includes("summary: applyDailyProgressToSummary(view.summary, todayDailyStats, dailyPlan.dailyGoal)"), "Vocabulary data API summary must share the same daily count as home and student detail");

const now = Date.now();
const pushed = vocabulary.buildPushBackProgress({
  stage: 5,
  isEasy: true,
  reviewCount: 10,
  correctCount: 8,
  wrongCount: 2,
  lastReviewedAtMs: now - 3600000,
}, now);
assert.strictEqual(pushed.isEasy, false);
assert.strictEqual(pushed.stage, 2);
assert.strictEqual(pushed.reviewCount, 10, "Push-back must not change review count");
assert.strictEqual(pushed.lastReviewedAtMs, now - 3600000, "Push-back must not change lastReviewedAtMs");
assert(pushed.nextReviewAtMs <= now, "Pushed-back word must be due for review immediately");

const library = vocabulary.loadVocabularyLibrary();
const settings = vocabulary.normalizeVocabularySettings(null, library, {});
const sampleKeys = vocabulary.buildVocabularyView({
  library,
  settings,
  mistakes: [],
  progressItems: [],
  isTeacher: true,
  student: { _id: "pushback-test", vocabularyEnabled: true },
  nowMs: now,
}).words.slice(0, 3).map((item) => item.key);
assert.strictEqual(sampleKeys.length, 3, "Fixture must pick words enabled in the default settings");
const progressItems = sampleKeys.map((key, index) => ({
  wordKey: key,
  stage: 5,
  isEasy: true,
  reviewCount: 4,
  lastReviewedAtMs: now - index * 1000,
  nextReviewAtMs: now + 86400000,
}));
const viewWithoutKeys = vocabulary.buildVocabularyView({
  library,
  settings,
  mistakes: [],
  progressItems,
  isTeacher: true,
  student: { _id: "pushback-test", vocabularyEnabled: true },
  nowMs: now,
});
assert.strictEqual(viewWithoutKeys.summary.todayReviewedCount, 3, "Legacy fallback without daily stats keys uses timestamps");
const viewWithEmptyKeys = vocabulary.buildVocabularyView({
  library,
  settings,
  mistakes: [],
  progressItems,
  isTeacher: true,
  student: { _id: "pushback-test", vocabularyEnabled: true },
  nowMs: now,
  reviewedWordKeys: [],
});
assert.strictEqual(viewWithEmptyKeys.summary.todayReviewedCount, 0, "Pushed-back words with no daily completion credit must show 0 today");
assert.strictEqual(viewWithEmptyKeys.todayReviewedWords.length, 0, "Pushed-back words must not appear as today's learned words");

const pageJs = fs.readFileSync(path.join(root, "miniprogram", "pages", "vocabulary", "index.js"), "utf8");
assert(pageJs.includes('detailSection: "stats"'), "Progress must be the default vocabulary detail section");
assert(pageJs.includes("const PAGE_SIZE = 12"), "Vocabulary list must be limited to 12 items per page");
for (const method of ["openPushBackSheet", "togglePushBackItem", "toggleAllPushBack", "confirmSelectedPushBack", "pushBackSingleWord", "resetMasteredWords", "goBack"]) {
  assert(pageJs.includes(`${method}(`), `Missing vocabulary push-back method ${method}`);
}
const pageWxml = fs.readFileSync(path.join(root, "miniprogram", "pages", "vocabulary", "index.wxml"), "utf8");
assert(pageWxml.includes("选择单词打回") && pageWxml.includes("全部打回已掌握") && pageWxml.includes("全选当前列表") && pageWxml.includes("‹ 返回"));
assert(pageJs.includes('browseTab: "all"') && pageJs.includes("onPushBackSearchInput") && pageWxml.includes("visiblePushBackCandidates"), "Push-back picker must cover the whole vocabulary with search, not only mastered words");
const studyJs = fs.readFileSync(path.join(root, "miniprogram", "pages", "vocabulary-study", "index.js"), "utf8");
assert(studyJs.includes("const plannedWords = (result.todayWords || [])") && !studyJs.includes("item.isDue !== false"), "Audio recall queue must not drop non-due words such as letter-i");
assert(!pageWxml.includes("item.isEasy"), "All mastered words must allow selection");

console.log("Vocabulary detail defaults, selectable push-back and non-counting push-back validation passed");
