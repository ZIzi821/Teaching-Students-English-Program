const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {
  buildDailyStudyFlow,
  buildHomeworkPlanStep,
  buildPrimaryLearningAction,
  getActionableHomeworkCount,
} = require(path.resolve(__dirname, "..", "miniprogram", "utils", "studentLearningFlow"));

const student = { vocabularyEnabled: true, englishCourseEnabled: true };
const initialFlow = buildDailyStudyFlow({
  student,
  vocabularyPulse: { goal: 10, reviewedCount: 0, spellingWordCount: 0, audioWordCount: 0 },
  vocabularyQuizPulse: { completed: false },
  englishCourseEnabled: true,
});
assert.deepStrictEqual(initialFlow.steps.map((item) => item.title), ["拼写训练", "听音回忆", "单词小测", "查看课后任务"]);
assert.strictEqual(initialFlow.primaryAction.action, "spell");
assert.strictEqual(initialFlow.primaryAction.label, "下一步：拼写训练");
assert.strictEqual(initialFlow.steps[0].state, "current");

const afterSpell = buildDailyStudyFlow({
  student,
  vocabularyPulse: { goal: 10, spellingWordCount: 10, audioWordCount: 2 },
  vocabularyQuizPulse: { completed: false },
});
assert.strictEqual(afterSpell.primaryAction.action, "audio", "Spelling must be followed by audio recall");
assert.strictEqual(afterSpell.steps[0].completed, true);
assert.strictEqual(afterSpell.steps[1].state, "current");

const afterAudio = buildDailyStudyFlow({
  student,
  vocabularyPulse: { goal: 10, spellingWordCount: 10, audioWordCount: 10 },
  vocabularyQuizPulse: { completed: false },
});
assert.strictEqual(afterAudio.primaryAction.action, "quiz");
assert.strictEqual(afterAudio.steps[2].title, "单词小测");

const afterQuiz = buildPrimaryLearningAction({
  student,
  vocabularyPulse: { goal: 10, spellingWordCount: 10, audioWordCount: 10 },
  vocabularyQuizPulse: { completed: true },
  homeworkSummary: { pendingCount: 2 },
  englishCourseEnabled: true,
});
assert.strictEqual(afterQuiz.action, "homework");
assert.strictEqual(afterQuiz.label, "查看课后任务");
assert.strictEqual(getActionableHomeworkCount({ pendingCount: 3, actionableCount: 0 }), 0);
assert(buildHomeworkPlanStep({
  homeworkSummary: { pendingCount: 1, actionableCount: 0, awaitingReviewCount: 1 },
}).hint.includes("等待老师检查"));

const root = path.resolve(__dirname, "..");
const home = fs.readFileSync(path.join(root, "miniprogram", "pages", "index", "index.js"), "utf8");
const quizPage = fs.readFileSync(path.join(root, "miniprogram", "pages", "vocabulary-challenge", "index.wxml"), "utf8");
assert(home.includes("buildDailyStudyFlow") && home.includes("vocabularyQuizPulse") && home.includes("studentPrimaryAction"));
assert(home.includes('goVocabularyStudy("audio")') && home.includes("studyMode=${studyMode}"), "Flow steps must deep-link into spelling or audio mode");
assert(!home.includes("sampleData"), "cloud failures must not expose sample students, lessons, or mistakes as real data");
const fallbackStart = home.indexOf("setFallbackData(message)");
const fallbackEnd = home.indexOf("prefetchTodayVocabularyAudio(studentId)", fallbackStart);
const fallbackBuilder = home.slice(fallbackStart, fallbackEnd);
assert(fallbackBuilder.includes('currentStudent: null'), "cloud failures must clear stale student identity data");
assert(fallbackBuilder.includes("recentLessons: []"), "cloud failures must clear stale lesson data");
assert(quizPage.includes("④ 查看课后任务"));

const backend = fs.readFileSync(path.join(root, "cloudfunctions", "quickstartFunctions", "index.js"), "utf8");
const homeBuilder = backend.slice(
  backend.indexOf("const buildStudentHomeData"),
  backend.indexOf("const getStudentHomeData")
);
assert(homeBuilder.includes('loadAllStudentDocuments("lessons", studentId)'), "homework summary must inspect all lessons");
assert(!homeBuilder.includes("limit(20)"), "older pending homework must not disappear from the home summary");

const detailWxml = fs.readFileSync(path.join(root, "miniprogram", "pages", "student-detail", "index.wxml"), "utf8");
const homeWxml = fs.readFileSync(path.join(root, "miniprogram", "pages", "index", "index.wxml"), "utf8");
const flowWxml = fs.readFileSync(path.join(root, "miniprogram", "components", "daily-study-flow", "index.wxml"), "utf8");
assert(homeWxml.includes("<daily-study-flow") && detailWxml.includes("<daily-study-flow"), "Home and teacher student-detail must share the same flow component");
assert(!detailWxml.includes("查看背词流程") && !detailWxml.includes("词库已掌握 {{vocabularyOverview"), "Legacy teacher vocabulary card must not remain");
assert(flowWxml.includes("今日学习流程") && flowWxml.includes("primaryAction.label"));

const vm = require("vm");
const flowSource = fs.readFileSync(path.join(root, "miniprogram", "components", "daily-study-flow", "index.js"), "utf8");
let flowDef;
const navUrls = [];
vm.runInNewContext(flowSource, {
  Component(config) { flowDef = config; },
  require: (request) => request.includes("studentLearningFlow") ? { buildDailyStudyFlow } : {},
  wx: { navigateTo(options) { navUrls.push(options.url); } },
});
const compInstance = {
  properties: {
    student: student,
    studentId: "s-1",
    mode: "teacherPreview",
    previewStudentId: "s-1",
    vocabularyPulse: { goal: 10, spellingWordCount: 0, audioWordCount: 0 },
    vocabularyQuizPulse: { completed: false },
    englishCourseEnabled: true,
  },
  data: JSON.parse(JSON.stringify(flowDef.data)),
  setData(patch) { Object.assign(this.data, patch); },
};
Object.keys(flowDef.methods).forEach((name) => { compInstance[name] = flowDef.methods[name].bind(compInstance); });
compInstance.refreshFlow();
assert.strictEqual(compInstance.data.flowSteps.length, 4);
compInstance.onStepTap({ currentTarget: { dataset: { action: "audio" } } });
compInstance.onStepTap({ currentTarget: { dataset: { action: "spell" } } });
compInstance.onStepTap({ currentTarget: { dataset: { action: "homework" } } });
assert(navUrls[0].includes("/pages/vocabulary-study/index?") && navUrls[0].includes("studyMode=audio") && navUrls[0].includes("mode=teacherPreview"), "Audio flow step must open audio study with preview params");
assert(navUrls[1].includes("studyMode=spelling"), "Spell flow step must open spelling study");
assert(navUrls[2].includes("/pages/homework/index"), "Homework flow step must open homework page");

console.log("student learning flow validation passed");
