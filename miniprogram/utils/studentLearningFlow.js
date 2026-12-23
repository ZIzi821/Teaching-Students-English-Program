const getActionableHomeworkCount = (homeworkSummary = {}) => {
  const source = homeworkSummary || {};
  const value = Object.prototype.hasOwnProperty.call(source, "actionableCount")
    ? source.actionableCount
    : source.pendingCount;
  return Math.max(0, Number(value) || 0);
};

const buildHomeworkPlanStep = ({ pendingHomework = null, homeworkSummary = {} } = {}) => {
  const summary = homeworkSummary || {};
  const awaitingReviewCount = Math.max(0, Number(summary.awaitingReviewCount) || 0);
  const completedCount = Math.max(0, Number(summary.completedCount) || 0);
  if (pendingHomework) {
    return {
      title: "查看课后任务",
      hint: `${pendingHomework.title || "最近英语课"} · ${pendingHomework.recordingTaskEnabled ? "需要提交任务" : "待完成"}`,
      actionLabel: "去完成",
    };
  }
  if (awaitingReviewCount > 0) {
    return {
      title: "查看课后任务",
      hint: `已提交 ${awaitingReviewCount} 项，等待老师检查`,
      actionLabel: "查看",
    };
  }
  return {
    title: "查看课后任务",
    hint: completedCount > 0 ? "没有待完成任务，可查看历史记录" : "老师布置后会显示在这里",
    actionLabel: "查看",
  };
};

const buildDailyStudyFlow = ({
  student = {},
  vocabularyPulse = {},
  vocabularyQuizPulse = {},
  pendingHomework = null,
  homeworkSummary = {},
  englishCourseEnabled = false,
  mistakeLearningEnabled = false,
} = {}) => {
  const pulse = vocabularyPulse || {};
  const quizPulse = vocabularyQuizPulse || {};
  const goal = Math.max(1, Number(pulse.goal) || 1);
  const spellingCount = typeof pulse.spellingWordCount === "number"
    ? Math.max(0, pulse.spellingWordCount)
    : Math.max(0, Number(pulse.reviewedCount) || 0);
  const audioCount = typeof pulse.audioWordCount === "number"
    ? Math.max(0, pulse.audioWordCount)
    : Math.max(0, Number(pulse.reviewedCount) || 0);

  if (student && student.vocabularyEnabled === true) {
    const spellDone = spellingCount >= goal;
    const audioDone = audioCount >= goal;
    const quizDone = quizPulse.completed === true;
    const steps = [
      {
        action: "spell",
        studyMode: "spelling",
        title: "拼写训练",
        completed: spellDone,
        hint: spellDone ? `已完成 ${spellingCount}/${goal} 个` : `已拼写 ${spellingCount}/${goal} 个`,
      },
      {
        action: "audio",
        studyMode: "audio",
        title: "听音回忆",
        completed: audioDone,
        hint: audioDone ? `已完成 ${audioCount}/${goal} 个` : `听音回想词义 · ${audioCount}/${goal}`,
      },
      {
        action: "quiz",
        studyMode: "",
        title: "单词小测",
        completed: quizDone,
        hint: quizDone
          ? `已完成 ${Number(quizPulse.attemptCount) || 1} 轮 · 最好 ${Number(quizPulse.bestAccuracy) || 0}%`
          : "检查前两步的学习效果",
      },
      Object.assign({
        action: "homework",
        studyMode: "",
        completed: false,
      }, buildHomeworkPlanStep({ pendingHomework, homeworkSummary })),
    ];
    const currentIndex = steps[0].completed ? steps[1].completed ? steps[2].completed ? 3 : 2 : 1 : 0;
    steps.forEach((step, index) => {
      step.number = index + 1;
      step.state = index === currentIndex ? "current" : step.completed || index < currentIndex ? "done" : "next";
    });
    const currentStep = steps[currentIndex];
    return {
      steps,
      primaryAction: {
        action: currentStep.action,
        studyMode: currentStep.studyMode || "",
        label: currentIndex === 3 ? "查看课后任务" : `下一步：${currentStep.title}`,
      },
    };
  }

  const courseEnabled = typeof student.englishCourseEnabled === "boolean"
    ? student.englishCourseEnabled
    : englishCourseEnabled;
  if (courseEnabled) {
    return {
      steps: [],
      primaryAction: { action: "homework", studyMode: "", label: "查看课后任务" },
    };
  }
  if (mistakeLearningEnabled) {
    return { steps: [], primaryAction: { action: "mistakes", studyMode: "", label: "开始错题复习" } };
  }
  if (student && student.frenchLearningEnabled === true) {
    return { steps: [], primaryAction: { action: "french", studyMode: "", label: "进入法语学习" } };
  }
  return { steps: [], primaryAction: null };
};

const buildPrimaryLearningAction = (options = {}) => buildDailyStudyFlow(options).primaryAction;

module.exports = {
  buildDailyStudyFlow,
  buildHomeworkPlanStep,
  buildPrimaryLearningAction,
  getActionableHomeworkCount,
};
