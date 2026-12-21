const assert = require("assert");
const examplesData = require("../data/word-examples.json");
const wordExamples = require("../wordExamples");
const vocabulary = require("../vocabulary");
const scheduler = require("../englishMemoryScheduler");

const nowMs = Date.UTC(2026, 11, 21, 8, 0, 0);
const DAY_MS = scheduler.DAY_MS;

// 1. 拼写答案与字母序列规则
assert.strictEqual(wordExamples.spellingAnswerForKey("letter-a"), "a");
assert.strictEqual(wordExamples.spellingAnswerForKey("number-zero"), "zero");
assert.strictEqual(wordExamples.spellingAnswerForKey("hot dog"), "hot dog");
assert.strictEqual(wordExamples.spellingAnswerForKey("t-shirt"), "t-shirt");
assert.strictEqual(wordExamples.spellingLettersForAnswer("hot dog"), "hotdog");
assert.strictEqual(wordExamples.spellingLettersForAnswer("t-shirt"), "tshirt");

// 2. 词库 1202 个唯一 key 例句 100% 覆盖，格式与挖空答案严格合规
const library = vocabulary.loadVocabularyLibrary();
const uniqueKeys = Array.from(new Set(library.words.map((item) => item.key)));
assert.strictEqual(uniqueKeys.length, 1202, "library should keep 1202 unique word keys");
const attached = wordExamples.attachExamples([
  { key: "hot dog", meaning: "热狗" },
  { key: "t-shirt", meaning: "短袖" },
  { key: "letter-a", meaning: "字母 A" },
]);
assert.strictEqual(attached[0].spellingAnswer, "hot dog");
assert.ok(attached[0].exampleSentence.indexOf("____") >= 0);
assert.strictEqual(attached[0].meaning, "热狗");

uniqueKeys.forEach((key) => {
  const entry = examplesData[key];
  assert(entry && entry.s && entry.t, `missing example for ${key}`);
  assert.strictEqual((entry.s.match(/____/g) || []).length, 1, `blank count for ${key}`);
  assert(!/[()—]/.test(entry.s), `parentheses or dash in example for ${key}`);
  const letters = wordExamples.spellingLettersForAnswer(wordExamples.spellingAnswerForKey(key));
  assert(letters.length > 0, `spelling letters must be non-empty for ${key}`);
  const rest = entry.s.replace(/____/g, " ");
  const tokens = wordExamples.spellingAnswerForKey(key).split(/[\s-]+/).filter(Boolean);
  tokens.forEach((token) => {
    const re = new RegExp(`(^|[^a-zA-Z])${token.replace(/'/g, "'")}([^a-zA-Z]|$)`, "i");
    assert(!re.test(rest), `example leaks answer token '${token}' for ${key}`);
  });
});
assert.strictEqual(Object.keys(examplesData).length, uniqueKeys.length, "no extra example keys");

// 3. 目标记忆保留率规范化与换算因子
assert.strictEqual(scheduler.normalizeTargetRetention(undefined), 0.9);
assert.strictEqual(scheduler.normalizeTargetRetention(0.8), 0.9);
assert.strictEqual(scheduler.normalizeTargetRetention("0.95"), 0.95);
assert.strictEqual(scheduler.normalizeTargetRetention(0.93), 0.93);
assert.strictEqual(scheduler.getRetentionIntervalFactor(0.9), 1);
assert(scheduler.getRetentionIntervalFactor(0.85) > 1);
assert(scheduler.getRetentionIntervalFactor(0.93) < 1);
assert(scheduler.getRetentionIntervalFactor(0.95) < scheduler.getRetentionIntervalFactor(0.93));

// 4. 默认 0.9 调度结果与旧行为一致；85% 间隔 > 90% > 95%
const first = scheduler.scheduleReview(null, "known", nowMs, { memoryFactor: 1 });
const followUpAt = nowMs + 2 * DAY_MS;
const defaultSchedule = scheduler.scheduleReview(first, "known", followUpAt, { memoryFactor: 1 });
const explicitNinety = scheduler.scheduleReview(first, "known", followUpAt, {
  memoryFactor: 1,
  targetRetention: 0.9,
});
assert.strictEqual(defaultSchedule.nextReviewAtMs, explicitNinety.nextReviewAtMs);
assert.strictEqual(defaultSchedule.currentIntervalDays, explicitNinety.currentIntervalDays);
assert.strictEqual(defaultSchedule.stabilityDays, explicitNinety.stabilityDays);

const runAtRetention = (targetRetention, rating = "known") => scheduler.scheduleReview(first, rating, followUpAt, {
  memoryFactor: 1,
  targetRetention,
});
const easyGoing = runAtRetention(0.85);
const balanced = runAtRetention(0.9);
const extreme = runAtRetention(0.95);
assert(easyGoing.nextReviewAtMs > balanced.nextReviewAtMs, "85% retention must give longer interval than 90%");
assert(balanced.nextReviewAtMs > extreme.nextReviewAtMs, "90% retention must give longer interval than 95%");
assert.strictEqual(extreme.reviewHistory[extreme.reviewHistory.length - 1].targetRetention, 0.95);

// 5. buildReviewProgress / buildQuizProgress 透传目标保留率
const reviewedProgress = runAtRetention(0.9);
const relaxedReview = vocabulary.buildReviewProgress(reviewedProgress, "known", followUpAt, 1, { targetRetention: 0.85 });
const strictReview = vocabulary.buildReviewProgress(reviewedProgress, "known", followUpAt, 1, { targetRetention: 0.95 });
assert(relaxedReview.nextReviewAtMs > strictReview.nextReviewAtMs);

const relaxedQuiz = vocabulary.buildQuizProgress(reviewedProgress, {
  correct: true,
  questionType: "spelling",
  answerMode: "input",
  targetRetention: 0.85,
  learningDay: 20000,
}, followUpAt);
const strictQuiz = vocabulary.buildQuizProgress(reviewedProgress, {
  correct: true,
  questionType: "spelling",
  answerMode: "input",
  targetRetention: 0.95,
  learningDay: 20000,
}, followUpAt);
assert(relaxedQuiz.nextReviewAtMs > strictQuiz.nextReviewAtMs);
assert.strictEqual(relaxedQuiz.reviewHistory[relaxedQuiz.reviewHistory.length - 1].source, "quiz_input");
assert.strictEqual(relaxedQuiz.reviewHistory[relaxedQuiz.reviewHistory.length - 1].targetRetention, 0.85);
const wrongSpelling = vocabulary.buildQuizProgress(reviewedProgress, {
  correct: false,
  questionType: "spelling",
  answerMode: "input",
  learningDay: 20001,
}, followUpAt);
assert.strictEqual(wrongSpelling.reviewHistory[wrongSpelling.reviewHistory.length - 1].source, "quiz_input_wrong");

// 6. 学生保留率读取默认回退 0.9
assert.strictEqual(scheduler.getStudentTargetRetention({}), 0.9);
assert.strictEqual(scheduler.getStudentTargetRetention({ englishTargetRetention: 0.93 }), 0.93);
assert.strictEqual(scheduler.getStudentTargetRetention({ englishTargetRetention: 0.5 }), 0.9);

console.log("word spelling and target retention tests passed");
