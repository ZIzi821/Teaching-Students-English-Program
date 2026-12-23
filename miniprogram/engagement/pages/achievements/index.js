const { callCloud } = require("../../../utils/cloud");
Page({
  data: {
    loading: true,
    studentTabReady: false,
    message: "",
    mode: "",
    previewStudentId: "",
    isTeacherPreview: false,
    student: null,
    dashboard: null,
  },

  onLoad(options) {
    const mode = String(options.mode || "");
    const previewStudentId = String(options.previewStudentId || "");
    const app = getApp();
    const surface = app && app.globalData && app.globalData.homeTabSurface;
    this.setData({
      mode,
      previewStudentId,
      studentTabReady: Boolean(surface && surface.isStudent && surface.mode === mode && surface.previewStudentId === previewStudentId),
    });
  },

  onShow() {
    this.loadEngagement({ silent: this.hasLoadedEngagement === true });
  },

  onPullDownRefresh() {
    this.loadEngagement({ stopRefresh: true });
  },

  loadEngagement(options = {}) {
    const silent = options.silent === true;
    if (!silent) this.setData({ loading: true, message: "" });
    callCloud({
      type: "getStudentEngagement",
      data: {
        mode: this.data.mode,
        previewStudentId: this.data.previewStudentId,
      },
    }).then((res) => {
      const result = res.result || {};
      if (!result.success) throw new Error(result.message || "成就数据暂时无法加载");
      this.hasLoadedEngagement = true;
      const dashboard = result.dashboard || {};
      this.setData({
        loading: false,
        message: "",
        isTeacherPreview: result.isTeacherPreview === true,
        student: result.student || null,
        dashboard: Object.assign({}, dashboard, {
          weeklyRanking: (dashboard.weeklyRanking || []).map((item) => Object.assign({}, item, {
            rankMark: item.rank === 1 ? "冠" : item.rank === 2 ? "亚" : item.rank === 3 ? "季" : item.rank,
          })),
        }),
      });
    }).catch((err) => {
      if (silent) {
        console.warn("silent achievement refresh failed", err);
        return;
      }
      console.error(err);
      this.setData({
        loading: false,
        message: err.message || "成就数据暂时无法加载",
        student: null,
        dashboard: null,
      });
    }).finally(() => {
      if (options.stopRefresh) wx.stopPullDownRefresh();
    });
  },

  retry() {
    this.loadEngagement();
  },

  goBackToTeacher() {
    wx.navigateBack({
      fail() {
        wx.reLaunch({ url: "/pages/index/index" });
      },
    });
  },
});
