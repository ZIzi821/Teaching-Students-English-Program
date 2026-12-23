const { buildDailyStudyFlow } = require("../../utils/studentLearningFlow");

Component({
  properties: {
    student: { type: Object, value: null },
    studentId: { type: String, value: "" },
    mode: { type: String, value: "" },
    previewStudentId: { type: String, value: "" },
    vocabularyPulse: { type: Object, value: null },
    vocabularyQuizPulse: { type: Object, value: null },
    pendingHomework: { type: Object, value: null },
    homeworkSummary: { type: Object, value: null },
    englishCourseEnabled: { type: Boolean, value: false },
    mistakeLearningEnabled: { type: Boolean, value: false },
  },

  data: {
    flowSteps: [],
    primaryAction: null,
  },

  observers: {
    "student, vocabularyPulse, vocabularyQuizPulse, pendingHomework, homeworkSummary, englishCourseEnabled, mistakeLearningEnabled": function () {
      this.refreshFlow();
    },
  },

  lifetimes: {
    attached() {
      this.refreshFlow();
    },
  },

  methods: {
    refreshFlow() {
      const props = this.properties || {};
      const flow = buildDailyStudyFlow({
        student: props.student || {},
        vocabularyPulse: props.vocabularyPulse || {},
        vocabularyQuizPulse: props.vocabularyQuizPulse || {},
        pendingHomework: props.pendingHomework || null,
        homeworkSummary: props.homeworkSummary || {},
        englishCourseEnabled: props.englishCourseEnabled === true,
        mistakeLearningEnabled: props.mistakeLearningEnabled === true,
      });
      this.setData({
        flowSteps: flow.steps,
        primaryAction: flow.primaryAction,
      });
    },

    buildUrl(basePath, extraParams = []) {
      const props = this.properties || {};
      const id = String(props.studentId || (props.student && props.student._id) || "");
      const params = [];
      if (id) params.push(`studentId=${encodeURIComponent(id)}`);
      extraParams.forEach((item) => params.push(item));
      if (props.mode === "teacherPreview" && props.previewStudentId) {
        params.push("mode=teacherPreview");
        params.push(`previewStudentId=${encodeURIComponent(props.previewStudentId)}`);
      }
      return basePath + (params.length ? `?${params.join("&")}` : "");
    },

    openFlowAction(action, studyMode) {
      if (action === "spell" || action === "study") {
        wx.navigateTo({ url: this.buildUrl("/pages/vocabulary-study/index", ["studyMode=spelling"]) });
      } else if (action === "audio") {
        wx.navigateTo({ url: this.buildUrl("/pages/vocabulary-study/index", ["studyMode=audio"]) });
      } else if (action === "quiz") {
        wx.navigateTo({ url: this.buildUrl("/pages/vocabulary-challenge/index") });
      } else if (action === "homework") {
        wx.navigateTo({ url: this.buildUrl("/pages/homework/index") });
      } else if (action === "mistakes") {
        wx.navigateTo({ url: this.buildUrl("/pages/review-dashboard/index") });
      } else if (action === "french") {
        wx.navigateTo({ url: this.buildUrl("/pages/french-learning/index") });
      } else if (studyMode) {
        wx.navigateTo({ url: this.buildUrl("/pages/vocabulary-study/index", [`studyMode=${studyMode}`]) });
      }
    },

    onStepTap(e) {
      const action = String(e.currentTarget.dataset.action || "");
      const studyMode = String(e.currentTarget.dataset.studyMode || "");
      this.openFlowAction(action, studyMode);
    },

    onPrimaryTap() {
      const primary = this.data.primaryAction || {};
      this.openFlowAction(primary.action, primary.studyMode);
    },
  },
});
