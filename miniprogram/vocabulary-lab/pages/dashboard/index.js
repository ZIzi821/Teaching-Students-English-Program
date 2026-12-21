const { callCloud } = require("../../../utils/cloud");
const { getFriendlyCloudErrorMessage } = require("../../../utils/cloudError");

Page({
  data: {
    studentId: "",
    previewStudentId: "",
    mode: "",
    student: null,
    readOnly: true,
    loading: true,
    message: "",
    dashboard: null,
    summaryCards: [],
    heatmapWeeks: [],
    recentRows: [],
    selectedDay: null,
    rangeWeeks: 12,
    rangeOptions: [4, 12],
  },

  onLoad(options) {
    this.setData({
      studentId: String(options.studentId || ""),
      previewStudentId: String(options.previewStudentId || ""),
      mode: String(options.mode || ""),
    });
    this.loadDashboard();
  },

  loadDashboard() {
    if (!this.data.studentId) {
      this.setData({ loading: false, message: "缺少学生信息" });
      return;
    }
    this.setData({ loading: true, message: "" });
    callCloud({
      type: "getVocabularyLearningDashboard",
      data: {
        studentId: this.data.studentId,
        previewStudentId: this.data.previewStudentId,
        mode: this.data.mode,
      },
    }).then((res) => {
      const result = res.result || {};
      if (!result.success) throw new Error(result.message || "暂时无法整理学习看板");
      const dashboard = result.dashboard || {};
      this.setData({
        loading: false,
        student: result.student || null,
        readOnly: result.readOnly === true || result.role === "teacher",
        dashboard,
        summaryCards: this.buildSummaryCards(dashboard),
        heatmapWeeks: this.buildHeatmapWeeks(dashboard.days || [], this.data.rangeWeeks),
        recentRows: this.buildRecentRows(dashboard),
        selectedDay: (dashboard.days || [])[Math.max(0, (dashboard.days || []).length - 1)] || null,
      });
    }).catch((err) => {
      this.setData({ loading: false, message: getFriendlyCloudErrorMessage(err, "暂时无法整理学习看板") });
    });
  },

  buildSummaryCards(dashboard) {
    const totals = dashboard.totals || {};
    const allTime = dashboard.allTime || {};
    return [
      { label: "当前连续", value: `${Number(dashboard.streakDays) || 0} 天`, note: dashboard.streakPendingToday ? "今天还没学习" : "保持当前节奏" },
      { label: "最长连续", value: `${Number(allTime.longestStreakDays) || 0} 天`, note: "历史最佳" },
      { label: "累计学习", value: `${Number(allTime.activeDayCount) || 0} 天`, note: "全部记录" },
      { label: "复习词次", value: Number(allTime.reviewedWordCount) || 0, note: "全部记录" },
      { label: "拼写正确率", value: this.formatPercent(totals.spellingAccuracy), note: `${Number(totals.spellingActionCount) || 0} 次作答 · 12 周` },
      { label: "小测正确率", value: this.formatPercent(totals.quizAccuracy), note: `${Number(totals.quizSessionCount) || 0} 轮小测 · 12 周` },
      { label: "短语正确率", value: this.formatPercent(totals.phraseAccuracy), note: `${Number(totals.phraseActionCount) || 0} 次作答 · 12 周` },
      { label: "完成文章", value: Number(totals.articleReadCount) || 0, note: "近 12 周阅读" },
    ];
  },

  buildHeatmapWeeks(days, rangeWeeks) {
    const count = Math.max(1, Math.min(12, Number(rangeWeeks) || 4)) * 7;
    const visibleDays = days.slice(Math.max(0, days.length - count));
    const weeks = [];
    for (let index = 0; index < visibleDays.length; index += 7) {
      weeks.push({ id: index / 7, days: days.slice(index, index + 7) });
    }
    return weeks;
  },

  buildRecentRows(dashboard) {
    const recent = dashboard.recent7 || {};
    const previous = dashboard.previous7 || {};
    return [
      { label: "不同单词", recent: Number(recent.reviewedWordCount) || 0, previous: Number(previous.reviewedWordCount) || 0, unit: "个" },
      { label: "拼写作答", recent: Number(recent.spellingActionCount) || 0, previous: Number(previous.spellingActionCount) || 0, unit: "次" },
      { label: "单词小测", recent: Number(recent.quizSessionCount) || 0, previous: Number(previous.quizSessionCount) || 0, unit: "轮" },
      { label: "短语作答", recent: Number(recent.phraseActionCount) || 0, previous: Number(previous.phraseActionCount) || 0, unit: "次" },
      { label: "完成文章", recent: Number(recent.articleReadCount) || 0, previous: Number(previous.articleReadCount) || 0, unit: "篇" },
    ];
  },

  formatPercent(value) {
    return value === null || value === undefined ? "—" : `${value}%`;
  },

  selectDay(e) {
    const day = e.currentTarget.dataset.day;
    if (day) this.setData({ selectedDay: day });
  },

  goPhrases() {
    const query = this.buildQuery();
    wx.navigateTo({ url: `/vocabulary-lab/pages/phrases/index?${query}` });
  },

  goArticle() {
    const query = this.buildQuery();
    wx.navigateTo({ url: `/vocabulary-lab/pages/article/index?${query}` });
  },

  buildQuery() {
    const query = [`studentId=${encodeURIComponent(this.data.studentId)}`];
    if (this.data.previewStudentId) query.push(`previewStudentId=${encodeURIComponent(this.data.previewStudentId)}`);
    if (this.data.mode) query.push(`mode=${encodeURIComponent(this.data.mode)}`);
    return query.join("&");
  },
});
