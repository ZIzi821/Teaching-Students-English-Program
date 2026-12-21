const crypto = require("crypto");
const englishMemoryScheduler = require("./englishMemoryScheduler");
const vocabulary = require("./vocabulary");

const DAY_MS = 24 * 60 * 60 * 1000;
const PHRASE_CATEGORIES = Object.freeze([
  { value: "all", label: "全部" },
  { value: "phrasal_verb", label: "短语动词" },
  { value: "collocation", label: "固定搭配" },
  { value: "sentence_frame", label: "句型框架" },
  { value: "daily_expression", label: "日常表达" },
]);
const PHRASE_SCOPES = Object.freeze(["smart", "due", "new"]);

const asNumber = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
const stableNoise = (value) => {
  const digest = crypto.createHash("sha1").update(String(value || "")).digest("hex");
  return parseInt(digest.slice(0, 8), 16) / 0xffffffff;
};
const getLearningDay = (nowMs) => vocabulary.getLearningDay(nowMs);
const getDateKey = (learningDay) => new Date(Number(learningDay) * DAY_MS).toISOString().slice(0, 10);
const getDateLabel = (learningDay) => {
  const key = getDateKey(learningDay);
  return `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}`;
};
const getAudience = (settings = {}) => {
  const levelIds = new Set(Array.isArray(settings.levelIds) ? settings.levelIds : []);
  if (levelIds.has("yilin-2024-7A")) return "junior";
  if (levelIds.size === 1 && levelIds.has("0A")) return "beginner";
  return "primary";
};
const getPhraseProgressId = (studentId, phraseId) => crypto
  .createHash("sha1")
  .update(`${String(studentId || "")}\nphrase:${String(phraseId || "")}`)
  .digest("hex");

const buildPhraseProgress = (existing, options = {}, nowMs = Date.now()) => {
  const current = existing || {};
  const correct = options.correct === true;
  const scheduled = englishMemoryScheduler.scheduleReview(
    current,
    correct ? "known" : "forgot",
    nowMs,
    {
      source: correct ? "phrase_choice" : "phrase_choice_wrong",
      memoryFactor: options.memoryFactor,
      targetRetention: options.targetRetention,
    }
  );
  return Object.assign({}, scheduled, {
    entryType: "phrase",
    phraseId: String(options.phraseId || ""),
    correctCount: Math.max(0, asNumber(current.correctCount)) + (correct ? 1 : 0),
    wrongCount: Math.max(0, asNumber(current.wrongCount)) + (correct ? 0 : 1),
    lastResult: correct ? "phraseCorrect" : "phraseWrong",
  });
};

const buildPhrasePlan = ({
  phrases,
  progressItems = [],
  settings = {},
  scope = "smart",
  category = "all",
  studentId = "",
  learningDay = 0,
  nowMs = Date.now(),
  limit = 12,
}) => {
  const audience = getAudience(settings);
  const progressById = new Map((progressItems || [])
    .filter((item) => item && item.entryType === "phrase" && item.phraseId)
    .map((item) => [String(item.phraseId), item]));
  let candidates = (phrases || []).filter((phrase) => (
    phrase && Array.isArray(phrase.audiences) && phrase.audiences.includes(audience)
  ));
  if (category !== "all") candidates = candidates.filter((phrase) => phrase.category === category);
  const normalizedScope = PHRASE_SCOPES.includes(scope) ? scope : "smart";
  const decorated = candidates.map((phrase) => {
    const progress = progressById.get(phrase.id) || {};
    const reviewCount = Math.max(0, asNumber(progress.reviewCount));
    const isDue = reviewCount > 0 && (!asNumber(progress.nextReviewAtMs) || asNumber(progress.nextReviewAtMs) <= nowMs);
    return {
      phrase,
      progress,
      reviewCount,
      isDue,
      noise: stableNoise(`${studentId}:${learningDay}:${phrase.id}`),
    };
  });
  let selected;
  if (normalizedScope === "due") {
    selected = decorated.filter((item) => item.isDue);
  } else if (normalizedScope === "new") {
    selected = decorated.filter((item) => !item.reviewCount);
  } else {
    const due = decorated.filter((item) => item.isDue).sort((a, b) => (
      asNumber(a.progress.nextReviewAtMs) - asNumber(b.progress.nextReviewAtMs) || a.noise - b.noise
    ));
    const fresh = decorated.filter((item) => !item.reviewCount).sort((a, b) => a.noise - b.noise);
    const later = decorated.filter((item) => item.reviewCount > 0 && !item.isDue).sort((a, b) => a.noise - b.noise);
    selected = due.concat(fresh, later);
  }
  selected.sort((a, b) => normalizedScope === "smart" ? 0 : a.noise - b.noise);
  const maximum = Math.max(1, Math.min(20, Math.trunc(asNumber(limit)) || 12));
  return {
    audience,
    scope: normalizedScope,
    category,
    availableCount: candidates.length,
    matchingCount: selected.length,
    items: selected.slice(0, maximum).map((item) => Object.assign({}, item.phrase, {
      reviewCount: item.reviewCount,
      isDue: item.isDue,
      nextReviewAtMs: Math.max(0, asNumber(item.progress.nextReviewAtMs)),
    })),
  };
};

const selectDailyArticle = ({
  articles,
  settings = {},
  articleId = "",
  studentId = "",
  learningDay = 0,
}) => {
  const audience = getAudience(settings);
  const candidates = (articles || []).filter((article) => article && article.audience === audience);
  if (!candidates.length) return null;
  if (articleId) {
    const requested = candidates.find((article) => article.id === articleId);
    if (requested) return requested;
  }
  const ranked = candidates.slice().sort((left, right) => (
    stableNoise(`${studentId}:${learningDay}:${left.id}`) - stableNoise(`${studentId}:${learningDay}:${right.id}`)
  ));
  return ranked[0];
};

const sumCounts = (items, field) => items.reduce((sum, item) => sum + Math.max(0, asNumber(item[field])), 0);
const buildLearningDashboard = ({ dailyStats = [], quizSessions = [], nowMs = Date.now(), weeks = 12 }) => {
  const today = getLearningDay(nowMs);
  const dayCount = Math.max(1, Math.min(53, Math.trunc(asNumber(weeks)) || 12)) * 7;
  const statsByDay = new Map((dailyStats || []).map((item) => [Number(item.learningDay), item]));
  const quizByDay = new Map();
  (quizSessions || []).forEach((item) => {
    const day = Number(item.learningDay || getLearningDay(asNumber(item.completedAtMs)));
    if (!quizByDay.has(day)) quizByDay.set(day, []);
    quizByDay.get(day).push(item);
  });
  const days = [];
  for (let day = today - dayCount + 1; day <= today; day += 1) {
    const source = statsByDay.get(day) || {};
    const quizzes = quizByDay.get(day) || [];
    const reviewedWordCount = Math.max(0, asNumber(source.reviewedWordCount)
      || (Array.isArray(source.reviewedWordKeys) ? source.reviewedWordKeys.length : 0));
    const spellingCounts = source.spellingCounts || {};
    const phraseActionCount = Math.max(0, asNumber(source.phraseActionCount));
    const articleReadCount = Math.max(0, asNumber(source.articleReadCount)
      || (Array.isArray(source.articleReadIds) ? source.articleReadIds.length : 0));
    const spellingActionCount = Math.max(0, asNumber(spellingCounts.correct)) + Math.max(0, asNumber(spellingCounts.wrong));
    const activityCount = reviewedWordCount + phraseActionCount + articleReadCount + quizzes.length;
    days.push({
      learningDay: day,
      dateKey: getDateKey(day),
      label: getDateLabel(day),
      reviewedWordCount,
      reviewActionCount: Math.max(0, asNumber(source.reviewActionCount)),
      spellingActionCount,
      spellingCorrectCount: Math.max(0, asNumber(spellingCounts.correct)),
      phraseActionCount,
      phraseCorrectCount: Math.max(0, asNumber(source.phraseCorrectCount)),
      articleReadCount,
      quizSessionCount: quizzes.length,
      activityCount,
      activityLevel: activityCount === 0 ? 0 : activityCount < 5 ? 1 : activityCount < 12 ? 2 : activityCount < 25 ? 3 : 4,
    });
  }
  const recentDays = days.filter((day) => day.learningDay > today - 7);
  const previousDays = days.filter((day) => day.learningDay <= today - 7 && day.learningDay > today - 14);
  const summarize = (items) => {
    const quizzes = items.reduce((result, day) => result.concat(quizByDay.get(day.learningDay) || []), []);
    const spellingActionCount = sumCounts(items, "spellingActionCount");
    const phraseActionCount = sumCounts(items, "phraseActionCount");
    const quizQuestionCount = quizzes.reduce((sum, item) => sum + Math.max(0, asNumber(item.totalQuestions)), 0);
    const quizCorrectCount = quizzes.reduce((sum, item) => sum + Math.max(0, asNumber(item.correctCount)), 0);
    return {
      reviewedWordCount: sumCounts(items, "reviewedWordCount"),
      activeDayCount: items.filter((day) => day.activityCount > 0).length,
      spellingActionCount,
      spellingAccuracy: spellingActionCount ? Math.round(sumCounts(items, "spellingCorrectCount") / spellingActionCount * 100) : null,
      phraseActionCount,
      phraseAccuracy: phraseActionCount ? Math.round(sumCounts(items, "phraseCorrectCount") / phraseActionCount * 100) : null,
      articleReadCount: sumCounts(items, "articleReadCount"),
      quizSessionCount: quizzes.length,
      quizQuestionCount,
      quizAccuracy: quizQuestionCount ? Math.round(quizCorrectCount / quizQuestionCount * 100) : null,
    };
  };
  const allDailyItems = Array.from(statsByDay.values());
  const activityDays = allDailyItems
    .map((item) => Number(item.learningDay))
    .filter((day) => {
      const source = statsByDay.get(day) || {};
      const reviewed = Math.max(0, asNumber(source.reviewedWordCount)
        || (Array.isArray(source.reviewedWordKeys) ? source.reviewedWordKeys.length : 0));
      const other = Math.max(0, asNumber(source.phraseActionCount) + asNumber(source.articleReadCount));
      return reviewed + other > 0 || quizByDay.has(day);
    })
    .sort((a, b) => a - b);
  let longestStreakDays = 0;
  let runningStreak = 0;
  let previousDay = 0;
  activityDays.forEach((day) => {
    runningStreak = day === previousDay + 1 ? runningStreak + 1 : 1;
    longestStreakDays = Math.max(longestStreakDays, runningStreak);
    previousDay = day;
  });
  let streakDays = 0;
  const todaySource = days[days.length - 1];
  let cursor = todaySource.activityCount > 0 ? today : today - 1;
  const activityDaySet = new Set(activityDays);
  while (activityDaySet.has(cursor)) {
    streakDays += 1;
    cursor -= 1;
  }
  return {
    generatedAtMs: nowMs,
    todayLearningDay: today,
    days,
    streakDays,
    streakPendingToday: todaySource.activityCount === 0 && streakDays > 0,
    totals: summarize(days),
    allTime: Object.assign(summarize(allDailyItems), { activeDayCount: activityDays.length, longestStreakDays }),
    recent7: summarize(recentDays),
    previous7: summarize(previousDays),
  };
};

module.exports = {
  PHRASE_CATEGORIES,
  PHRASE_SCOPES,
  buildLearningDashboard,
  buildPhrasePlan,
  buildPhraseProgress,
  getAudience,
  getDateKey,
  getPhraseProgressId,
  selectDailyArticle,
};
