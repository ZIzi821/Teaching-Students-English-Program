const assert = require("assert");
const learningRadar = require("../learningRadar");

assert.deepStrictEqual(learningRadar.validatePlanConfiguration(), []);
assert.strictEqual(learningRadar.normalizeObservationStatus("暂未掌握"), "not_yet");
assert.strictEqual(learningRadar.normalizeObservationStatus("暂时不会"), "not_yet");
assert.strictEqual(learningRadar.getPlanByKey("removed_retired_plan"), null);

const emptyFeng = learningRadar.buildLearningRadar({
  student: { lessonTemplateKey: "feng_beginner" },
});
assert.strictEqual(emptyFeng.available, true);
assert.strictEqual(emptyFeng.lessonDurationMinutes, 40);
assert.strictEqual(emptyFeng.currentStage.stageId, "feng_stage_0");
assert.strictEqual(emptyFeng.evidenceSummary.assessedSkillCount, 0);
assert.strictEqual(emptyFeng.dimensions[0].score, null);
assert.strictEqual(emptyFeng.dimensions[0].state, "unassessed");
assert.strictEqual(emptyFeng.prepSuggestion.totalMinutes, 40);
assert(!Object.prototype.hasOwnProperty.call(emptyFeng.currentStage, "recommendedWeeks"));
assert(emptyFeng.skillCatalog.some((item) => item.skillId === "feng_s6_short_reading"));

const stageOneStudent = {
  lessonTemplateKey: "feng_beginner",
  learningPlan: { planKey: "feng_beginner", currentStageId: "feng_stage_1" },
};
const oneLesson = learningRadar.buildLearningRadar({
  student: stageOneStudent,
  lessons: [{
    _id: "lesson-1",
    lessonDate: "2026-10-01",
    learningObservations: [{
      skillId: "feng_s1_letter_names",
      content: "随机听辨字母",
      status: "独立完成",
    }],
  }],
});
const oneLessonSkill = oneLesson.skills.find((item) => item.skillId === "feng_s1_letter_names");
assert.strictEqual(oneLessonSkill.score, 100);
assert.strictEqual(oneLessonSkill.state, "insufficient");
assert.strictEqual(oneLessonSkill.teacherLessonCount, 1);

const twoLessons = learningRadar.buildLearningRadar({
  student: stageOneStudent,
  lessons: [
    {
      _id: "lesson-2",
      lessonDate: "2026-10-08",
      learningObservations: [{
        skillId: "feng_s1_letter_names",
        content: "随机听辨字母",
        status: "独立完成",
      }],
    },
    {
      _id: "lesson-1",
      lessonDate: "2026-10-01",
      learningObservations: [{
        skillId: "feng_s1_letter_names",
        content: "字母名与字形配对",
        status: "独立完成",
      }],
    },
  ],
});
const stableSkill = twoLessons.skills.find((item) => item.skillId === "feng_s1_letter_names");
assert.strictEqual(stableSkill.state, "stable");
assert.strictEqual(stableSkill.independentLessonCount, 2);

const repeatedDifficulty = learningRadar.buildLearningRadar({
  student: stageOneStudent,
  lessons: [
    {
      _id: "lesson-2",
      lessonDate: "2026-10-08",
      learningObservations: [{
        skillId: "feng_s1_case_pair",
        content: "大小写字母配对",
        status: "暂时不会",
      }],
    },
    {
      _id: "lesson-1",
      lessonDate: "2026-10-01",
      learningObservations: [{
        skillId: "feng_s1_case_pair",
        content: "大小写字母配对",
        status: "暂未掌握",
      }],
    },
  ],
});
const difficultSkill = repeatedDifficulty.skills.find((item) => item.skillId === "feng_s1_case_pair");
assert.strictEqual(difficultSkill.latestTwoNotYet, true);
assert.strictEqual(difficultSkill.state, "priority");
assert(repeatedDifficulty.priorities[0].priorityScore >= 70);
assert.strictEqual(repeatedDifficulty.prepSuggestion.focusType, "foundation");
assert.strictEqual(repeatedDifficulty.prepSuggestion.totalMinutes, 40);

const fengPlan = learningRadar.getPlanByKey("feng_beginner");
const fengStageOne = fengPlan.stages.find((stage) => stage.stageId === "feng_stage_1");
const coreSkillIds = fengStageOne.skills.filter((item) => item.core).map((item) => item.skillId);
const readyFeng = learningRadar.buildLearningRadar({
  student: stageOneStudent,
  lessons: ["2026-10-08", "2026-10-01"].map((lessonDate, index) => ({
    _id: `ready-${index}`,
    lessonDate,
    learningObservations: coreSkillIds.map((skillId) => ({
      skillId,
      content: "阶段达标观察",
      status: "独立完成",
    })),
  })),
});
assert.strictEqual(readyFeng.stageReadiness.eligibleForTeacherConfirmation, true);
assert.strictEqual(readyFeng.stageReadiness.teacherConfirmationRequired, true);
assert.strictEqual(readyFeng.stageReadiness.nextStageId, "feng_stage_2");

const automatedOnly = learningRadar.buildLearningRadar({
  student: {
    lessonTemplateKey: "feng_beginner",
    learningPlan: { planKey: "feng_beginner", currentStageId: "feng_stage_2" },
  },
  quizSessions: [
    {
      _id: "quiz-1",
      completedAtMs: 100,
      results: [
        { questionType: "wordToMeaning", answerMode: "choice", correct: true },
        { questionType: "meaningToWord", answerMode: "choice", correct: true },
      ],
    },
    {
      _id: "quiz-2",
      completedAtMs: 200,
      results: [
        { questionType: "wordToMeaning", answerMode: "choice", correct: true },
        { questionType: "meaningToWord", answerMode: "choice", correct: true },
      ],
    },
  ],
});
const automatedSkill = automatedOnly.skills.find((item) => item.skillId === "feng_s2_listen_point");
assert.strictEqual(automatedSkill.score, 100);
assert.strictEqual(automatedSkill.state, "basic");
assert.strictEqual(automatedSkill.teacherLessonCount, 0);
assert.strictEqual(automatedOnly.stageReadiness.eligibleForTeacherConfirmation, false);
assert.strictEqual(automatedOnly.lessonDurationMinutes, 40);
assert.strictEqual(automatedOnly.prepSuggestion.totalMinutes, 40);
const inactiveDimension = automatedOnly.dimensions.find((item) => item.dimensionId === "foundation");
assert.strictEqual(inactiveDimension.active, false);
assert.strictEqual(inactiveDimension.score, null);
assert.strictEqual(inactiveDimension.state, "inactive");

const changedStage = learningRadar.normalizeLearningPlan({
  lessonTemplateKey: "feng_beginner",
  learningPlan: {
    planKey: "feng_beginner",
    currentStageId: "feng_stage_4",
    teacherPinnedSkillIds: ["feng_s4_like_this", "unknown"],
  },
});
assert.strictEqual(changedStage.currentStageId, "feng_stage_4");
assert.deepStrictEqual(changedStage.teacherPinnedSkillIds, ["feng_s4_like_this"]);

const previousStageEvidence = learningRadar.buildLearningRadar({
  student: {
    lessonTemplateKey: "feng_beginner",
    learningPlan: { planKey: "feng_beginner", currentStageId: "feng_stage_2" },
  },
  lessons: [{
    _id: "old-stage-lesson",
    lessonDate: "2026-09-01",
    learningObservations: [{
      skillId: "feng_s1_letter_names",
      content: "第一阶段字母观察",
      status: "独立完成",
    }],
  }],
});
assert.strictEqual(previousStageEvidence.evidenceSummary.assessedSkillCount, 0);
assert.strictEqual(previousStageEvidence.evidenceSummary.unlinkedObservationCount, 0);

console.log("learningRadar.test.js: passed");
