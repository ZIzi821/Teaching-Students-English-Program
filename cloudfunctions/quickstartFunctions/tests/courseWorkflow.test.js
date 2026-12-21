const assert = require("assert");
const courseWorkflow = require("../courseWorkflow");

const genericProgress = courseWorkflow.buildLessonProgress({
  name: "测试学生",
  lessonPackageSize: 5,
  plannedLessonCount: 5,
  completedLessonCount: 3,
});
assert.strictEqual(genericProgress.lessonPackageSize, 5);
assert.strictEqual(genericProgress.remainingLessonCount, 2);
assert.strictEqual(genericProgress.lessonReminderThreshold, 2);
assert.strictEqual(genericProgress.progressTone, "near-end");
assert.strictEqual(genericProgress.progressMarkerPercent, 60);

const renewedGenericProgress = courseWorkflow.buildLessonProgress({
  name: "测试学生",
  lessonPackageSize: 5,
  plannedLessonCount: 10,
  completedLessonCount: 5,
});
assert.strictEqual(renewedGenericProgress.progressTone, "normal");
assert.strictEqual(renewedGenericProgress.progressMarkerPercent, 80);

const fengProgress = courseWorkflow.buildLessonProgress({
  name: "冯嘉文",
  plannedLessonCount: 3,
  completedLessonCount: 2,
});
assert.strictEqual(fengProgress.lessonPackageSize, 3);
assert.strictEqual(fengProgress.lessonReminderThreshold, 1);
assert.strictEqual(fengProgress.progressTone, "near-end");

const customProgress = courseWorkflow.buildLessonProgress({
  name: "测试学生",
  lessonPackageSize: 4,
  plannedLessonCount: 8,
  completedLessonCount: 8,
});
assert.strictEqual(customProgress.lessonPackageSize, 4);
assert.strictEqual(customProgress.progressTone, "complete");

assert.strictEqual(
  courseWorkflow.countLessonProgressRecords([
    { _id: "personal-legacy" },
    { _id: "personal-explicit", institutionCourse: false },
    { _id: "institution", institutionCourse: true },
  ]),
  2,
  "institution courses must stay in course records without increasing lesson progress"
);
assert.strictEqual(courseWorkflow.countsTowardLessonProgress({}), true, "legacy lessons must keep counting by default");
assert.strictEqual(courseWorkflow.countsTowardLessonProgress({ institutionCourse: true }), false);
assert.strictEqual(
  courseWorkflow.getEffectiveCompletedLessonCount(
    { completedLessonCount: 7, recordedLessonCount: 7 },
    4
  ),
  4,
  "marking three existing lessons as institution courses must remove them from progress"
);
assert.strictEqual(
  courseWorkflow.getEffectiveCompletedLessonCount(
    { completedLessonCount: 10, recordedLessonCount: 7 },
    4
  ),
  7,
  "manual lesson baseline must remain while institution lessons are excluded"
);
assert.strictEqual(
  courseWorkflow.getEffectiveCompletedLessonCount(
    { completedLessonCount: 4, recordedLessonCount: 4 },
    5
  ),
  5,
  "switching a lesson back to personal must restore one progress lesson"
);

assert.strictEqual(courseWorkflow.getLessonAccountingMode({ name: "徐浩成" }), "minute");
assert.strictEqual(
  courseWorkflow.usesLessonDurationMinutes({ name: "徐浩成" }, "general"),
  true,
  "Xu Haocheng's ordinary lessons must keep minute accounting"
);
assert.strictEqual(
  courseWorkflow.usesLessonDurationMinutes({ name: "冯嘉文" }, "vocabulary_coaching"),
  true,
  "vocabulary coaching must record its actual duration for every student"
);
assert.strictEqual(
  courseWorkflow.usesLessonDurationMinutes({ name: "冯嘉文" }, "feng_beginner"),
  false,
  "Feng Jiawen's ordinary lessons must not receive the minute-only field"
);
assert.deepStrictEqual(
  courseWorkflow.withApplicableLessonDuration(
    { lessonTemplateKey: "feng_beginner", durationMinutes: 60 },
    { name: "冯嘉文" }
  ),
  { lessonTemplateKey: "feng_beginner", durationMinutes: 0 },
  "legacy stray duration values must be hidden outside their valid context"
);
assert.strictEqual(
  courseWorkflow.withApplicableLessonDuration(
    { lessonTemplateKey: "general", durationMinutes: 45 },
    { name: "徐浩成" }
  ).durationMinutes,
  45
);
assert.strictEqual(
  courseWorkflow.getLessonAccountingMode({ name: "徐浩成", lessonAccountingMode: "lesson" }),
  "lesson",
  "an explicit accounting mode must override the compatibility name rule"
);
const xuCompatibilityProgress = courseWorkflow.buildLessonProgress({
  name: "徐浩成",
  plannedLessonCount: 10,
  completedLessonCount: 1,
});
assert.strictEqual(xuCompatibilityProgress.plannedLessonMinutes, 600);
assert.strictEqual(xuCompatibilityProgress.completedLessonMinutes, 60);
assert.strictEqual(xuCompatibilityProgress.progressText, "1 小时 / 10 小时");
assert.strictEqual(xuCompatibilityProgress.progressUnit, "minute");
assert.strictEqual(
  courseWorkflow.countLessonProgressMinutes([
    { durationMinutes: 35 },
    { durationMinutes: 45 },
    { durationMinutes: 60, institutionCourse: true },
    { durationMinutes: 7 },
  ]),
  80,
  "only valid five-minute private durations may consume the hour package"
);
assert.strictEqual(
  courseWorkflow.countLessonProgressMinutes([
    {},
    { durationMinutes: "" },
    { durationMinutes: 60, institutionCourse: true },
    { durationMinutes: 7 },
  ], 60),
  120,
  "legacy private lessons without a duration must count as one hour, while institution and invalid explicit durations do not"
);
assert.strictEqual(
  courseWorkflow.getEffectiveCompletedLessonMinutes(
    { completedLessonMinutes: 80, recordedLessonMinutes: 80 },
    90
  ),
  90,
  "editing a recorded duration from 35 to 45 minutes must add ten minutes"
);
assert.strictEqual(
  courseWorkflow.getEffectiveCompletedLessonMinutes(
    { completedLessonMinutes: 80, recordedLessonMinutes: 80 },
    45
  ),
  45,
  "marking one duration lesson as institution course must remove its minutes"
);
const legacyMinuteLessons = [{}, {}, {}];
const legacyBefore = courseWorkflow.countLessonProgressMinutes(legacyMinuteLessons, 60);
const legacyAfter = courseWorkflow.countLessonProgressMinutes([
  { institutionCourse: true },
  {},
  {},
], 60);
assert.strictEqual(legacyBefore, 180);
assert.strictEqual(
  courseWorkflow.getEffectiveCompletedLessonMinutes(
    { completedLessonMinutes: legacyBefore, recordedLessonMinutes: legacyBefore },
    legacyAfter
  ),
  120,
  "marking a legacy Xu lesson as an institution course must subtract one hour"
);
assert.strictEqual(courseWorkflow.normalizeLessonDurationMinutes(35), 35);
assert.strictEqual(courseWorkflow.normalizeLessonDurationMinutes(7), 0);
assert.strictEqual(courseWorkflow.normalizeLessonDurationMinutes(0), 0);

assert.strictEqual(
  courseWorkflow.getLessonMasterySummary({
    taughtContent: "今天简单认识了英文中的 Be 动词",
    summary: "今天简单认识了英文中的 Be 动词",
  }),
  "",
  "structured taught content must not be repeated as mastery"
);
assert.strictEqual(
  courseWorkflow.getLessonMasterySummary({
    taughtContent: "今天学习了新内容",
    masterySummary: "能够独立完成",
    summary: "能够独立完成",
  }),
  "能够独立完成",
  "explicit mastery must remain visible"
);
assert.strictEqual(
  courseWorkflow.getLessonMasterySummary({ summary: "旧版课程摘要" }),
  "旧版课程摘要",
  "legacy summary-only lessons must remain readable"
);

const lesson = {
  lessonDate: "2026-10-03",
  recordingTaskEnabled: true,
  homeworkDueDays: 2,
};
assert.strictEqual(courseWorkflow.getHomeworkDueDate(lesson), "2026-10-05");
assert.strictEqual(courseWorkflow.addDays("2026-01-31", 1), "2026-02-01");

const beforeDue = Date.UTC(2026, 9, 4, 4, 0, 0);
const dueDay = Date.UTC(2026, 9, 5, 4, 0, 0);
const afterDue = Date.UTC(2026, 9, 6, 4, 0, 0);
assert.strictEqual(
  courseWorkflow.buildHomeworkDeadlineState(lesson, beforeDue).homeworkDueLabel,
  "距截止还有 1 天"
);
assert.strictEqual(
  courseWorkflow.buildHomeworkDeadlineState(lesson, dueDay).homeworkDueLabel,
  "当天截止"
);
assert.strictEqual(
  courseWorkflow.buildHomeworkDeadlineState(lesson, afterDue).homeworkDueLabel,
  "已逾期 1 天"
);

const onTimeSubmission = Date.UTC(2026, 9, 5, 15, 59, 59);
const lateSubmission = Date.UTC(2026, 9, 5, 16, 0, 0);
assert.strictEqual(courseWorkflow.isLateHomeworkSubmission(lesson, onTimeSubmission), false);
assert.strictEqual(courseWorkflow.isLateHomeworkSubmission(lesson, lateSubmission), true);
assert.strictEqual(
  courseWorkflow.buildHomeworkDeadlineState(lesson, afterDue, onTimeSubmission).homeworkSubmittedOnTime,
  true
);
assert.strictEqual(
  courseWorkflow.buildHomeworkDeadlineState(lesson, afterDue, lateSubmission).homeworkSubmissionTimingLabel,
  "逾期提交"
);

assert.strictEqual(
  courseWorkflow.buildHomeworkDeadlineState({ homeworkDueDays: -1 }, afterDue, onTimeSubmission).homeworkHasSubmission,
  true,
  "submission state must remain visible even when the teacher did not set a deadline"
);

const homeworkGrouping = courseWorkflow.buildHomeworkListGrouping({
  pendingLessons: [
    { _id: "awaiting", homeworkTeacherReviewStatus: "unreviewed", homeworkHasSubmission: true, homeworkDueStatus: "overdue" },
    { _id: "no-deadline", homeworkTeacherReviewStatus: "unreviewed", homeworkHasSubmission: false, homeworkDueStatus: "none" },
    { _id: "upcoming", homeworkTeacherReviewStatus: "unreviewed", homeworkHasSubmission: false, homeworkDueStatus: "upcoming", homeworkDueDate: "2026-10-25" },
    { _id: "today", homeworkTeacherReviewStatus: "unreviewed", homeworkHasSubmission: false, homeworkDueStatus: "today" },
    { _id: "overdue-later", homeworkTeacherReviewStatus: "unreviewed", homeworkHasSubmission: false, homeworkDueStatus: "overdue", homeworkDueDate: "2026-10-20" },
    { _id: "returned", homeworkTeacherReviewStatus: "incomplete", homeworkHasSubmission: true, homeworkDueStatus: "overdue" },
    { _id: "overdue-earlier", homeworkTeacherReviewStatus: "unreviewed", homeworkHasSubmission: false, homeworkDueStatus: "overdue", homeworkDueDate: "2026-10-18" },
  ],
  completedLessons: [
    { _id: "completed-older", homeworkTeacherReviewStatus: "completed", homeworkDueDate: "2026-10-20", homeworkTeacherReviewedAtMs: 100 },
    { _id: "completed-newer", homeworkTeacherReviewStatus: "completed", homeworkDueDate: "2026-10-18", homeworkTeacherReviewedAtMs: 200 },
  ],
});
assert.deepStrictEqual(homeworkGrouping.groups.returned.map((item) => item._id), ["returned"]);
assert.deepStrictEqual(homeworkGrouping.groups.overdue.map((item) => item._id), ["overdue-earlier", "overdue-later"]);
assert.deepStrictEqual(homeworkGrouping.groups.today.map((item) => item._id), ["today"]);
assert.deepStrictEqual(homeworkGrouping.groups.upcoming.map((item) => item._id), ["upcoming"]);
assert.deepStrictEqual(homeworkGrouping.groups.noDeadline.map((item) => item._id), ["no-deadline"]);
assert.deepStrictEqual(homeworkGrouping.groups.awaitingReview.map((item) => item._id), ["awaiting"]);
assert.deepStrictEqual(
  homeworkGrouping.groups.completed.map((item) => item._id),
  ["completed-newer", "completed-older"],
  "completed homework history must keep the most recently reviewed work first"
);
assert.deepStrictEqual(
  homeworkGrouping.pendingLessons.map((item) => item._id),
  ["returned", "overdue-earlier", "overdue-later", "today", "upcoming", "no-deadline", "awaiting"],
  "homework must follow the same action-priority order on every student surface"
);
assert.strictEqual(homeworkGrouping.summary.actionableCount, 6);
assert.strictEqual(homeworkGrouping.summary.awaitingReviewCount, 1);
assert.strictEqual(homeworkGrouping.summary.urgentCount, 4);
assert.strictEqual(homeworkGrouping.summary.pendingCount, 7);
assert.strictEqual(homeworkGrouping.summary.completedCount, 2);
assert.strictEqual(
  courseWorkflow.getHomeworkListGroup({ homeworkTeacherReviewStatus: "incomplete", homeworkHasSubmission: true }),
  "returned",
  "teacher-returned work must take priority over an existing submission"
);

// 课程列表按上课日期从新到旧：12 月 16 日补录的 12 月 2 日课程排在 12 月 7 日之后，不因建立得晚而排到最前；
// 同一天的两节按节次，节次也相同时较晚建立的在前；没有节次的课按日期插入。
const orderedLessons = courseWorkflow.sortLessonsByDate([
  { _id: "d07", lessonNo: 26, lessonDate: "2026-12-07", createdAt: "2026-12-07T10:00:00Z" },
  { _id: "d14", lessonNo: 29, lessonDate: "2026-12-14", createdAt: "2026-12-14T10:00:00Z" },
  { _id: "makeup", lessonNo: 30, lessonDate: "2026-12-02", createdAt: "2026-12-16T09:00:00Z" },
  { _id: "d12", lessonNo: 28, lessonDate: "2026-12-12", createdAt: "2026-12-12T10:00:00Z" },
  { _id: "d09", lessonNo: 27, lessonDate: "2026-12-09", createdAt: "2026-12-09T10:00:00Z" },
  { _id: "sameDayLater", lessonNo: "25", lessonDate: "2026-12-01", createdAt: "2026-12-01T09:00:00Z" },
  { _id: "sameDayEarlier", lessonNo: 24, lessonDate: "2026-12-01", createdAt: "2026-12-01T12:00:00Z" },
  { _id: "coach", lessonNo: "", lessonDate: "2026-12-10", createdAt: "2026-12-10T10:00:00Z" },
]);
assert.deepStrictEqual(
  orderedLessons.map((lesson) => lesson._id),
  ["d14", "d12", "coach", "d09", "d07", "makeup", "sameDayLater", "sameDayEarlier"]
);
assert.deepStrictEqual(courseWorkflow.sortLessonsByDate([]), []);
assert.deepStrictEqual(
  courseWorkflow.sortLessonsByDate([
    { _id: "first", lessonDate: "2026-10-05", createdAt: "2026-10-05T08:00:00Z" },
    { _id: "second", lessonDate: "2026-10-05", createdAt: "2026-10-05T09:00:00Z" },
    { _id: "old", lessonDate: "2026-10-01" },
  ]).map((lesson) => lesson._id),
  ["second", "first", "old"]
);

// 课次按上课日期编号：12-02 补录的课（建立时拿到第 30 节）应变成第 26 节，12-07 起依次顺延。
const renumberSource = [
  { _id: "d01", lessonNo: "25", lessonDate: "2026-12-01" },
  { _id: "d07", lessonNo: "26", lessonDate: "2026-12-07" },
  { _id: "d09", lessonNo: "27", lessonDate: "2026-12-09" },
  { _id: "d12", lessonNo: "28", lessonDate: "2026-12-12" },
  { _id: "d14", lessonNo: "29", lessonDate: "2026-12-14" },
  { _id: "makeup", lessonNo: "30", lessonDate: "2026-12-02", createdAt: "2026-12-16T09:00:00Z" },
  { _id: "coach", lessonNo: "", lessonDate: "2026-12-03", lessonTemplateKey: "vocabulary_coaching" },
];
assert.deepStrictEqual(courseWorkflow.buildLessonNumberPlan(renumberSource), [
  { _id: "makeup", from: 30, to: 26 },
  { _id: "d07", from: 26, to: 27 },
  { _id: "d09", from: 27, to: 28 },
  { _id: "d12", from: 28, to: 29 },
  { _id: "d14", from: 29, to: 30 },
]);
const renumbered = renumberSource.map((lesson) => {
  const change = courseWorkflow.buildLessonNumberPlan(renumberSource).find((item) => item._id === lesson._id);
  return change ? Object.assign({}, lesson, { lessonNo: String(change.to) }) : lesson;
});
assert.deepStrictEqual(courseWorkflow.buildLessonNumberPlan(renumbered), [], "a second pass must change nothing");

// 编号从学生现有的最小课次开始；删除中间一节后后面的课次前移。
assert.deepStrictEqual(courseWorkflow.buildLessonNumberPlan([
  { _id: "a", lessonNo: 13, lessonDate: "2026-09-01" },
  { _id: "c", lessonNo: 15, lessonDate: "2026-09-15" },
]), [{ _id: "c", from: 15, to: 14 }]);
// 同一天两节保留老师原来的先后顺序。
assert.deepStrictEqual(courseWorkflow.buildLessonNumberPlan([
  { _id: "second", lessonNo: 2, lessonDate: "2026-09-01", createdAt: "2026-09-01T08:00:00Z" },
  { _id: "first", lessonNo: 1, lessonDate: "2026-09-01", createdAt: "2026-09-01T09:00:00Z" },
]), []);
// 正在删除的课和没有课次的旧课不参与编号。
assert.deepStrictEqual(courseWorkflow.buildLessonNumberPlan([
  { _id: "gone", lessonNo: 1, lessonDate: "2026-08-01", deleting: true },
  { _id: "legacy", lessonNo: "", lessonDate: "2026-08-02" },
  { _id: "b", lessonNo: 2, lessonDate: "2026-08-03" },
]), []);

// 新建课程的课次建议按所选日期插入。
assert.strictEqual(courseWorkflow.suggestLessonNoForDate(renumbered, "2026-12-16"), 31);
assert.strictEqual(courseWorkflow.suggestLessonNoForDate(renumbered, "2026-12-08"), 28);
assert.strictEqual(courseWorkflow.suggestLessonNoForDate(renumbered, "2026-11-30"), 25);
assert.strictEqual(courseWorkflow.suggestLessonNoForDate([], "2026-12-08"), 1);

console.log("courseWorkflow tests passed");
