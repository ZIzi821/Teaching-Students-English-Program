const DAY_MS = 24 * 60 * 60 * 1000;
const HONG_KONG_OFFSET_MS = 8 * 60 * 60 * 1000;
const MAX_HOMEWORK_DUE_DAYS = 7;
const HOMEWORK_LIST_GROUPS = Object.freeze({
  returned: "returned",
  overdue: "overdue",
  today: "today",
  upcoming: "upcoming",
  noDeadline: "noDeadline",
  awaitingReview: "awaitingReview",
  completed: "completed",
});
const HOMEWORK_LIST_GROUP_ORDER = Object.freeze([
  HOMEWORK_LIST_GROUPS.returned,
  HOMEWORK_LIST_GROUPS.overdue,
  HOMEWORK_LIST_GROUPS.today,
  HOMEWORK_LIST_GROUPS.upcoming,
  HOMEWORK_LIST_GROUPS.noDeadline,
  HOMEWORK_LIST_GROUPS.awaitingReview,
  HOMEWORK_LIST_GROUPS.completed,
]);
const LESSON_ACCOUNTING_MODES = Object.freeze({
  lesson: "lesson",
  minute: "minute",
});

const toSafeCount = (value) => {
  const number = Number(value || 0);
  return Number.isFinite(number) && number > 0 ? number : 0;
};

const countsTowardLessonProgress = (lesson = {}) => lesson.institutionCourse !== true;

const countLessonProgressRecords = (lessons = []) => (
  (Array.isArray(lessons) ? lessons : []).filter(countsTowardLessonProgress).length
);

const getLessonAccountingMode = (student = {}) => {
  if (student.lessonAccountingMode === LESSON_ACCOUNTING_MODES.minute) return LESSON_ACCOUNTING_MODES.minute;
  if (student.lessonAccountingMode === LESSON_ACCOUNTING_MODES.lesson) return LESSON_ACCOUNTING_MODES.lesson;
  const name = `${student.name || ""} ${student.nickname || ""}`.trim().toLowerCase();
  return name.includes("徐浩成") ? LESSON_ACCOUNTING_MODES.minute : LESSON_ACCOUNTING_MODES.lesson;
};

const usesLessonDurationMinutes = (student = {}, lessonTemplateKey = "") => (
  String(lessonTemplateKey || "") === "vocabulary_coaching"
  || getLessonAccountingMode(student) === LESSON_ACCOUNTING_MODES.minute
);

const normalizeLessonDurationMinutes = (value) => {
  const minutes = Number(value);
  if (!Number.isInteger(minutes) || minutes <= 0 || minutes > 300 || minutes % 5 !== 0) return 0;
  return minutes;
};

const withApplicableLessonDuration = (lesson = {}, student = {}) => (
  usesLessonDurationMinutes(student, lesson.lessonTemplateKey)
    ? lesson
    : Object.assign({}, lesson, { durationMinutes: 0 })
);

const getLessonMasterySummary = (lesson = {}) => {
  const explicitMastery = String(lesson.masterySummary || "").trim();
  if (explicitMastery) return explicitMastery;
  const hasStructuredRecord = Boolean(
    String(lesson.reviewContent || "").trim()
    || String(lesson.taughtContent || "").trim()
    || String(lesson.oralTopic || "").trim()
    || String(lesson.targetExpression || "").trim()
    || String(lesson.independentOutput || "").trim()
    || String(lesson.correctionNotes || "").trim()
    || String(lesson.ketSkill || "").trim()
    || String(lesson.nextReview || "").trim()
    || String(lesson.homeworkTask || "").trim()
    || (Array.isArray(lesson.learningObservations) && lesson.learningObservations.length)
  );
  return hasStructuredRecord ? "" : String(lesson.summary || "").trim();
};

const countLessonProgressMinutes = (lessons = [], legacyLessonMinutes = 0) => (
  (Array.isArray(lessons) ? lessons : []).reduce((total, lesson) => {
    if (!countsTowardLessonProgress(lesson)) return total;
    const duration = normalizeLessonDurationMinutes(lesson && lesson.durationMinutes);
    if (duration) return total + duration;
    const rawDuration = lesson && lesson.durationMinutes;
    const isLegacyMissingDuration = rawDuration === undefined
      || rawDuration === null
      || rawDuration === ""
      || Number(rawDuration) === 0;
    const fallback = isLegacyMissingDuration
      ? normalizeLessonDurationMinutes(legacyLessonMinutes)
      : 0;
    return total + fallback;
  }, 0)
);

const getEffectiveCompletedLessonCount = (student = {}, recordedLessonCount = 0) => {
  const storedCount = toSafeCount(student.completedLessonCount);
  const countedCount = toSafeCount(recordedLessonCount);
  const hasRecordedSnapshot = Object.prototype.hasOwnProperty.call(student, "recordedLessonCount")
    && Number.isFinite(Number(student.recordedLessonCount));
  if (!hasRecordedSnapshot) return Math.max(storedCount, countedCount);
  const previousRecordedCount = Math.max(0, Number(student.recordedLessonCount) || 0);
  return Math.max(0, countedCount, storedCount + countedCount - previousRecordedCount);
};

const getEffectiveCompletedLessonMinutes = (student = {}, recordedLessonMinutes = 0) => {
  const storedMinutes = Object.prototype.hasOwnProperty.call(student, "completedLessonMinutes")
    && Number.isFinite(Number(student.completedLessonMinutes))
    ? Math.max(0, Number(student.completedLessonMinutes) || 0)
    : toSafeCount(student.completedLessonCount) * 60;
  const countedMinutes = Math.max(0, Number(recordedLessonMinutes) || 0);
  const hasRecordedSnapshot = Object.prototype.hasOwnProperty.call(student, "recordedLessonMinutes")
    && Number.isFinite(Number(student.recordedLessonMinutes));
  if (!hasRecordedSnapshot) return Math.max(storedMinutes, countedMinutes);
  const previousRecordedMinutes = Math.max(0, Number(student.recordedLessonMinutes) || 0);
  return Math.max(0, countedMinutes, storedMinutes + countedMinutes - previousRecordedMinutes);
};

const getPlannedLessonMinutes = (student = {}) => {
  if (
    Object.prototype.hasOwnProperty.call(student, "plannedLessonMinutes")
    && Number.isFinite(Number(student.plannedLessonMinutes))
  ) {
    return Math.max(0, Number(student.plannedLessonMinutes) || 0);
  }
  return toSafeCount(student.plannedLessonCount) * 60;
};

const formatLessonMinutes = (value) => {
  const minutes = Math.max(0, Math.round(Number(value) || 0));
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (!remainder) return `${hours} 小时`;
  if (!hours) return `${remainder} 分钟`;
  return `${hours} 小时 ${remainder} 分钟`;
};

const getDefaultLessonPackageSize = (student) => {
  const name = `${(student && student.name) || ""} ${(student && student.nickname) || ""}`
    .trim()
    .toLowerCase();
  if (name.includes("molly")) return 5;
  if (name.includes("冯嘉文")) return 3;
  return 0;
};

const getLessonPackageSize = (student) => {
  const stored = Number(student && student.lessonPackageSize);
  if (Number.isInteger(stored) && stored >= 0 && stored <= 100) return stored;
  return getDefaultLessonPackageSize(student);
};

const buildLessonProgress = (student = {}) => {
  const lessonAccountingMode = getLessonAccountingMode(student);
  const plannedLessonCount = toSafeCount(student.plannedLessonCount);
  const completedLessonCount = toSafeCount(student.completedLessonCount);
  if (lessonAccountingMode === LESSON_ACCOUNTING_MODES.minute) {
    const plannedLessonMinutes = getPlannedLessonMinutes(student);
    const completedLessonMinutes = Object.prototype.hasOwnProperty.call(student, "completedLessonMinutes")
      && Number.isFinite(Number(student.completedLessonMinutes))
      ? Math.max(0, Number(student.completedLessonMinutes) || 0)
      : completedLessonCount * 60;
    const remainingLessonMinutes = plannedLessonMinutes
      ? Math.max(0, plannedLessonMinutes - completedLessonMinutes)
      : 0;
    const lessonReminderThresholdMinutes = plannedLessonMinutes > 60 ? 60 : 0;
    const showProgressMarker = lessonReminderThresholdMinutes > 0;
    const progressMarkerPercent = showProgressMarker
      ? Math.max(0, Math.min(100, Math.round(
        ((plannedLessonMinutes - lessonReminderThresholdMinutes) / plannedLessonMinutes) * 100
      )))
      : 0;
    let progressTone = plannedLessonMinutes > 0 ? "normal" : "unset";
    if (plannedLessonMinutes > 0 && remainingLessonMinutes === 0) progressTone = "complete";
    else if (lessonReminderThresholdMinutes && remainingLessonMinutes <= lessonReminderThresholdMinutes) {
      progressTone = "near-end";
    }
    const completedLabel = formatLessonMinutes(completedLessonMinutes);
    const plannedLabel = formatLessonMinutes(plannedLessonMinutes);
    return {
      lessonAccountingMode,
      progressUnit: "minute",
      progressUnitLabel: "小时",
      plannedLessonCount,
      completedLessonCount,
      plannedLessonMinutes,
      completedLessonMinutes,
      remainingLessonMinutes,
      progressPercent: plannedLessonMinutes
        ? Math.min(100, Math.round((completedLessonMinutes / plannedLessonMinutes) * 100))
        : 0,
      progressText: `${completedLabel} / ${plannedLabel}`,
      progressLabel: plannedLessonMinutes
        ? `已上 ${completedLabel} / ${plannedLabel}`
        : `已上 ${completedLabel}，总课时未设置`,
      lessonPackageSize: 0,
      remainingLessonCount: 0,
      lessonReminderThreshold: 0,
      showProgressMarker,
      progressMarkerPercent,
      progressTone,
    };
  }
  const progressPercent = plannedLessonCount
    ? Math.min(100, Math.round((completedLessonCount / plannedLessonCount) * 100))
    : 0;
  const lessonPackageSize = getLessonPackageSize(student);
  const remainingLessonCount = plannedLessonCount
    ? Math.max(0, plannedLessonCount - completedLessonCount)
    : 0;
  const lessonReminderThreshold = lessonPackageSize >= 5
    ? 2
    : lessonPackageSize > 0 ? 1 : 0;
  const showProgressMarker = plannedLessonCount > 0
    && lessonReminderThreshold > 0
    && lessonReminderThreshold < plannedLessonCount;
  const progressMarkerPercent = showProgressMarker
    ? Math.max(0, Math.min(100, Math.round(
      ((plannedLessonCount - lessonReminderThreshold) / plannedLessonCount) * 100
    )))
    : 0;
  let progressTone = plannedLessonCount > 0 ? "normal" : "unset";
  if (plannedLessonCount > 0 && remainingLessonCount === 0) progressTone = "complete";
  else if (
    plannedLessonCount > 0
    && lessonReminderThreshold > 0
    && remainingLessonCount <= lessonReminderThreshold
  ) progressTone = "near-end";

  return {
    lessonAccountingMode,
    progressUnit: "lesson",
    progressUnitLabel: "节",
    plannedLessonCount,
    completedLessonCount,
    progressPercent,
    progressText: `${completedLessonCount} / ${plannedLessonCount}`,
    progressLabel: plannedLessonCount
      ? `已上 ${completedLessonCount} / ${plannedLessonCount} 节`
      : `已上 ${completedLessonCount} 节，总课时未设置`,
    lessonPackageSize,
    remainingLessonCount,
    lessonReminderThreshold,
    showProgressMarker,
    progressMarkerPercent,
    progressTone,
  };
};

const parseDay = (day) => {
  const matched = String(day || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!matched) return null;
  const year = Number(matched[1]);
  const month = Number(matched[2]);
  const date = Number(matched[3]);
  const serial = Date.UTC(year, month - 1, date);
  const check = new Date(serial);
  if (
    check.getUTCFullYear() !== year
    || check.getUTCMonth() !== month - 1
    || check.getUTCDate() !== date
  ) return null;
  return { year, month, date, serial };
};

const formatDay = (serial) => {
  const date = new Date(serial);
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
};

const addDays = (day, count) => {
  const parsed = parseDay(day);
  if (!parsed) return "";
  return formatDay(parsed.serial + Number(count || 0) * DAY_MS);
};

const formatHongKongDay = (timestamp) => {
  const date = new Date(Number(timestamp) + HONG_KONG_OFFSET_MS);
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
};

const getHomeworkDueDate = (lesson) => {
  if (!lesson || lesson.recordingTaskEnabled !== true) return "";
  const dueDays = Number(lesson.homeworkDueDays);
  if (!Number.isInteger(dueDays) || dueDays < 0 || dueDays > MAX_HOMEWORK_DUE_DAYS) return "";
  return addDays(lesson.lessonDate, dueDays);
};

const getHongKongDayEndMs = (day) => {
  const parsed = parseDay(day);
  if (!parsed) return 0;
  const startAtMs = parsed.serial - HONG_KONG_OFFSET_MS;
  return startAtMs + DAY_MS - 1;
};

const isLateHomeworkSubmission = (lesson, submittedAtMs) => {
  const dueDate = getHomeworkDueDate(lesson);
  const dueAtMs = getHongKongDayEndMs(dueDate);
  return Boolean(dueAtMs && Number(submittedAtMs || 0) > dueAtMs);
};

const buildHomeworkDeadlineState = (lesson, now = Date.now(), firstSubmittedAtMs) => {
  const homeworkDueDate = getHomeworkDueDate(lesson);
  const submittedAtMs = Number(
    firstSubmittedAtMs === undefined
      ? lesson && lesson.homeworkFirstSubmittedAtMs
      : firstSubmittedAtMs
  ) || 0;
  if (!homeworkDueDate) {
    return {
      homeworkDueDate: "",
      homeworkDueAtMs: 0,
      homeworkDueStatus: "none",
      homeworkDueLabel: "",
      homeworkHasSubmission: submittedAtMs > 0,
      homeworkSubmittedOnTime: false,
      homeworkSubmittedLate: false,
      homeworkSubmissionTimingLabel: "",
    };
  }

  const today = parseDay(formatHongKongDay(now));
  const due = parseDay(homeworkDueDate);
  const daysUntilDue = today && due ? Math.round((due.serial - today.serial) / DAY_MS) : 0;
  let homeworkDueStatus = "today";
  let homeworkDueLabel = "当天截止";
  if (daysUntilDue > 0) {
    homeworkDueStatus = "upcoming";
    homeworkDueLabel = `距截止还有 ${daysUntilDue} 天`;
  } else if (daysUntilDue < 0) {
    homeworkDueStatus = "overdue";
    homeworkDueLabel = `已逾期 ${Math.abs(daysUntilDue)} 天`;
  }
  const homeworkDueAtMs = getHongKongDayEndMs(homeworkDueDate);
  const homeworkHasSubmission = submittedAtMs > 0;
  const homeworkSubmittedLate = Boolean(submittedAtMs && submittedAtMs > homeworkDueAtMs);
  return {
    homeworkDueDate,
    homeworkDueAtMs,
    homeworkDueStatus,
    homeworkDueLabel,
    homeworkHasSubmission,
    homeworkSubmittedOnTime: homeworkHasSubmission && !homeworkSubmittedLate,
    homeworkSubmittedLate,
    homeworkSubmissionTimingLabel: homeworkSubmittedLate ? "逾期提交" : "",
  };
};

const getHomeworkListGroup = (lesson = {}, completed = false) => {
  if (completed) return HOMEWORK_LIST_GROUPS.completed;
  if (String(lesson.homeworkTeacherReviewStatus || "") === "incomplete") {
    return HOMEWORK_LIST_GROUPS.returned;
  }
  const hasSubmission = lesson.homeworkHasSubmission === true
    || Number(lesson.homeworkFirstSubmittedAtMs || 0) > 0;
  if (hasSubmission) return HOMEWORK_LIST_GROUPS.awaitingReview;
  const dueStatus = String(lesson.homeworkDueStatus || "none");
  if (dueStatus === "overdue") return HOMEWORK_LIST_GROUPS.overdue;
  if (dueStatus === "today") return HOMEWORK_LIST_GROUPS.today;
  if (dueStatus === "upcoming") return HOMEWORK_LIST_GROUPS.upcoming;
  return HOMEWORK_LIST_GROUPS.noDeadline;
};

const sortHomeworkLessons = (lessons = [], completed = false) => {
  const groupOrder = new Map(HOMEWORK_LIST_GROUP_ORDER.map((group, index) => [group, index]));
  return (Array.isArray(lessons) ? lessons : []).slice().sort((left, right) => {
    const leftGroup = getHomeworkListGroup(left, completed);
    const rightGroup = getHomeworkListGroup(right, completed);
    const groupDiff = (groupOrder.get(leftGroup) || 0) - (groupOrder.get(rightGroup) || 0);
    if (groupDiff) return groupDiff;

    if (!completed) {
      const leftDueDate = String(left && left.homeworkDueDate || "");
      const rightDueDate = String(right && right.homeworkDueDate || "");
      if (leftDueDate && rightDueDate && leftDueDate !== rightDueDate) {
        return leftDueDate.localeCompare(rightDueDate);
      }
    }

    const leftActivityAtMs = Math.max(
      0,
      Number(left && left.homeworkLastSubmittedAtMs) || 0,
      Number(left && left.homeworkTeacherReviewedAtMs) || 0
    );
    const rightActivityAtMs = Math.max(
      0,
      Number(right && right.homeworkLastSubmittedAtMs) || 0,
      Number(right && right.homeworkTeacherReviewedAtMs) || 0
    );
    if (leftActivityAtMs !== rightActivityAtMs) return rightActivityAtMs - leftActivityAtMs;

    const lessonDateDiff = String(right && right.lessonDate || "")
      .localeCompare(String(left && left.lessonDate || ""));
    if (lessonDateDiff) return lessonDateDiff;
    return String(left && left._id || "").localeCompare(String(right && right._id || ""));
  });
};

const buildHomeworkListGrouping = ({ pendingLessons = [], completedLessons = [] } = {}) => {
  const groups = Object.keys(HOMEWORK_LIST_GROUPS).reduce((result, key) => {
    result[HOMEWORK_LIST_GROUPS[key]] = [];
    return result;
  }, {});
  const decoratedPendingLessons = sortHomeworkLessons(pendingLessons, false).map((lesson) => {
    const homeworkListGroup = getHomeworkListGroup(lesson, false);
    const decorated = Object.assign({}, lesson, { homeworkListGroup });
    groups[homeworkListGroup].push(decorated);
    return decorated;
  });
  const decoratedCompletedLessons = sortHomeworkLessons(completedLessons, true).map((lesson) => {
    const decorated = Object.assign({}, lesson, {
      homeworkListGroup: HOMEWORK_LIST_GROUPS.completed,
    });
    groups[HOMEWORK_LIST_GROUPS.completed].push(decorated);
    return decorated;
  });
  const actionableCount = groups.returned.length
    + groups.overdue.length
    + groups.today.length
    + groups.upcoming.length
    + groups.noDeadline.length;
  return {
    pendingLessons: decoratedPendingLessons,
    completedLessons: decoratedCompletedLessons,
    groups,
    summary: {
      actionableCount,
      awaitingReviewCount: groups.awaitingReview.length,
      urgentCount: groups.returned.length + groups.overdue.length + groups.today.length,
      pendingCount: decoratedPendingLessons.length,
      completedCount: decoratedCompletedLessons.length,
      totalCount: decoratedPendingLessons.length + decoratedCompletedLessons.length,
    },
  };
};

const getLessonNumber = (lesson) => {
  const text = String(lesson && lesson.lessonNo !== undefined && lesson.lessonNo !== null ? lesson.lessonNo : "").trim();
  return /^\d+$/.test(text) && Number(text) > 0 ? Number(text) : 0;
};

const getLessonCreatedAtMs = (lesson) => {
  const value = lesson && (lesson.createdAtMs || lesson.createdAt);
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const parsed = Date.parse(String(value || ""));
  return Number.isNaN(parsed) ? 0 : parsed;
};

// 单个学生的课程列表按上课日期从新到旧排列；补录的课按它的上课日期回到对应位置，不因建立得晚而排到最前。
// 同一天有多节时，节次大的在前；再相同时较晚建立的在前。
const compareLessonDateDesc = (left, right) => (
  String(right.lessonDate || "").localeCompare(String(left.lessonDate || ""))
  || getLessonNumber(right) - getLessonNumber(left)
  || getLessonCreatedAtMs(right) - getLessonCreatedAtMs(left)
  || String(right._id || "").localeCompare(String(left._id || ""))
);

const sortLessonsByDate = (lessons = []) => (
  (Array.isArray(lessons) ? lessons.filter(Boolean) : []).slice().sort(compareLessonDateDesc)
);

// 参与课次编号的课程：已有正整数课次的课；单词陪练和正在删除的课不参与。
const getNumberedLessons = (lessons = []) => (Array.isArray(lessons) ? lessons : []).filter((lesson) => (
  lesson
  && lesson.deleting !== true
  && lesson.lessonTemplateKey !== "vocabulary_coaching"
  && getLessonNumber(lesson) > 0
));

// 课次按上课日期从早到晚编号；同一天先保留原课次顺序，再按建立时间。
const compareLessonDateAsc = (left, right) => (
  String(left.lessonDate || "").localeCompare(String(right.lessonDate || ""))
  || getLessonNumber(left) - getLessonNumber(right)
  || getLessonCreatedAtMs(left) - getLessonCreatedAtMs(right)
  || String(left._id || "").localeCompare(String(right._id || ""))
);

// 起始课次沿用学生现有的最小课次（通常是 1；若从第 13 节开始记录，就从 13 开始）。
const getLessonNumberBase = (numbered) => (
  numbered.length ? Math.min(...numbered.map(getLessonNumber)) - 1 : 0
);

// 返回需要改课次的课程：[{ _id, from, to }]。补录或改日期后，后面的课次依次顺延；删除后依次前移。
const buildLessonNumberPlan = (lessons = []) => {
  const numbered = getNumberedLessons(lessons).slice().sort(compareLessonDateAsc);
  const base = getLessonNumberBase(numbered);
  return numbered
    .map((lesson, index) => ({ _id: lesson._id, from: getLessonNumber(lesson), to: base + index + 1 }))
    .filter((item) => item._id && item.from !== item.to);
};

// 新建课程时按所选上课日期给出的课次：排在同一天及更早课程之后。
const suggestLessonNoForDate = (lessons = [], lessonDate = "") => {
  const numbered = getNumberedLessons(lessons);
  const base = numbered.length ? getLessonNumberBase(numbered) : 0;
  const date = String(lessonDate || "").trim();
  if (!date) return base + numbered.length + 1;
  return base + numbered.filter((lesson) => String(lesson.lessonDate || "") <= date).length + 1;
};

module.exports = {
  DAY_MS,
  HOMEWORK_LIST_GROUPS,
  MAX_HOMEWORK_DUE_DAYS,
  LESSON_ACCOUNTING_MODES,
  addDays,
  buildHomeworkDeadlineState,
  buildHomeworkListGrouping,
  buildLessonProgress,
  countLessonProgressMinutes,
  countLessonProgressRecords,
  countsTowardLessonProgress,
  formatHongKongDay,
  formatLessonMinutes,
  getDefaultLessonPackageSize,
  getEffectiveCompletedLessonCount,
  getEffectiveCompletedLessonMinutes,
  getHomeworkDueDate,
  getHongKongDayEndMs,
  getHomeworkListGroup,
  getLessonPackageSize,
  getLessonAccountingMode,
  getLessonMasterySummary,
  getPlannedLessonMinutes,
  isLateHomeworkSubmission,
  normalizeLessonDurationMinutes,
  sortHomeworkLessons,
  sortLessonsByDate,
  buildLessonNumberPlan,
  suggestLessonNoForDate,
  usesLessonDurationMinutes,
  withApplicableLessonDuration,
};
