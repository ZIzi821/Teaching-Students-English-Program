const { callCloud } = require("../../../utils/cloud");

const MAX_EXPORT_PHOTOS = 60;
const FILTERS = [
  { key: "pending", label: "未整理" },
  { key: "organized", label: "已整理" },
  { key: "all", label: "全部" },
];

const ensureSuccess = (res, fallback) => {
  const result = res.result || {};
  if (!result.success) throw Object.assign(new Error(result.message || fallback), { code: result.code || "" });
  return result;
};

// 老师端：查看某个学生的错题照片，选中后打包下载、标为已整理或删除。
Page({
  data: {
    studentId: "",
    student: null,
    state: "loading",
    message: "",
    filters: FILTERS,
    filter: "pending",
    retentionDays: 30,
    pendingCount: 0,
    organizedCount: 0,
    groups: [],
    selectedMap: {},
    selectedCount: 0,
    working: false,
    exportResult: null,
  },

  onLoad(options) {
    this.setData({ studentId: options.studentId || "" });
    this.loadPhotos();
  },

  onPullDownRefresh() {
    this.loadPhotos().finally(() => wx.stopPullDownRefresh());
  },

  loadPhotos() {
    if (!this.data.studentId) {
      this.setData({ state: "error", message: "学生信息不完整，请返回后重试" });
      return Promise.resolve();
    }
    return callCloud({ type: "listMistakePhotos", data: { studentId: this.data.studentId } }).then((res) => {
      const result = ensureSuccess(res, "错题照片读取失败");
      this.photos = result.photos || [];
      const validIds = new Set(this.photos.map((photo) => photo._id));
      const selectedMap = {};
      Object.keys(this.data.selectedMap).forEach((id) => { if (validIds.has(id)) selectedMap[id] = true; });
      this.setData({
        state: "ready",
        message: "",
        student: result.student,
        retentionDays: result.retentionDays || 30,
        pendingCount: result.pendingCount || 0,
        organizedCount: result.organizedCount || 0,
        selectedMap,
      }, () => this.refreshGroups());
    }).catch((err) => {
      console.error(err);
      this.setData({ state: "error", message: err.message || "错题照片读取失败" });
    });
  },

  refreshGroups() {
    const filter = this.data.filter;
    const visible = (this.photos || []).filter((photo) => filter === "all" || photo.status === filter);
    const groups = [];
    visible.forEach((photo) => {
      const last = groups[groups.length - 1];
      const item = Object.assign({}, photo, { selected: this.data.selectedMap[photo._id] === true });
      if (last && last.date === photo.uploadedDate) last.photos.push(item);
      else groups.push({ date: photo.uploadedDate, photos: [item] });
    });
    this.visibleIds = visible.map((photo) => photo._id);
    this.setData({
      groups,
      selectedCount: Object.keys(this.data.selectedMap).length,
    });
  },

  switchFilter(e) {
    const filter = String(e.currentTarget.dataset.key || "pending");
    this.setData({ filter, selectedMap: {}, exportResult: null }, () => this.refreshGroups());
  },

  toggleSelect(e) {
    const id = String(e.currentTarget.dataset.id || "");
    if (!id) return;
    const selectedMap = Object.assign({}, this.data.selectedMap);
    if (selectedMap[id]) delete selectedMap[id];
    else selectedMap[id] = true;
    this.setData({ selectedMap }, () => this.refreshGroups());
  },

  toggleSelectDate(e) {
    const date = String(e.currentTarget.dataset.date || "");
    const group = this.data.groups.find((item) => item.date === date);
    if (!group) return;
    const selectedMap = Object.assign({}, this.data.selectedMap);
    const allSelected = group.photos.every((photo) => selectedMap[photo._id]);
    group.photos.forEach((photo) => {
      if (allSelected) delete selectedMap[photo._id];
      else selectedMap[photo._id] = true;
    });
    this.setData({ selectedMap }, () => this.refreshGroups());
  },

  selectAllVisible() {
    const ids = this.visibleIds || [];
    const allSelected = ids.length && ids.every((id) => this.data.selectedMap[id]);
    const selectedMap = {};
    if (!allSelected) ids.forEach((id) => { selectedMap[id] = true; });
    this.setData({ selectedMap }, () => this.refreshGroups());
  },

  previewOriginal(e) {
    const url = String(e.currentTarget.dataset.url || "");
    if (!url) return;
    const urls = (this.photos || []).map((photo) => photo.originalUrl || photo.previewUrl).filter(Boolean);
    wx.previewImage({ urls, current: url });
  },

  getSelectedIds() {
    return Object.keys(this.data.selectedMap);
  },

  exportSelected() {
    const photoIds = this.getSelectedIds();
    if (this.data.working || !photoIds.length) return;
    if (photoIds.length > MAX_EXPORT_PHOTOS) {
      wx.showToast({ title: `一次最多打包 ${MAX_EXPORT_PHOTOS} 张，请分批选择`, icon: "none" });
      return;
    }
    this.setData({ working: true, exportResult: null });
    wx.showLoading({ title: "正在打包", mask: true });
    callCloud({
      type: "exportMistakePhotosZip",
      data: { studentId: this.data.studentId, photoIds },
    }).then((res) => {
      const result = ensureSuccess(res, "打包失败");
      const sizeMb = (Number(result.zipBytes || 0) / 1024 / 1024).toFixed(1);
      this.setData({
        exportResult: {
          url: result.downloadUrl,
          fileName: result.fileName,
          photoCount: result.photoCount,
          sizeLabel: `${sizeMb} MB`,
          linkMinutes: result.linkMinutes || 120,
        },
      });
      wx.hideLoading();
      this.copyExportLink();
    }).catch((err) => {
      console.error(err);
      wx.hideLoading();
      wx.showModal({ title: "打包没有完成", content: err.message || "请稍后重试", showCancel: false });
    }).finally(() => {
      this.setData({ working: false });
    });
  },

  copyExportLink() {
    const result = this.data.exportResult;
    if (!result || !result.url) return;
    wx.setClipboardData({
      data: result.url,
      success: () => {
        wx.showModal({
          title: "下载链接已复制",
          content: `在电脑浏览器地址栏粘贴并打开，就会下载 ${result.photoCount} 张照片的压缩包。链接 ${result.linkMinutes} 分钟内有效。`,
          showCancel: false,
        });
      },
    });
  },

  markOrganized(e) {
    const organized = e.currentTarget.dataset.value !== "false";
    const photoIds = this.getSelectedIds();
    if (this.data.working || !photoIds.length) return;
    this.setData({ working: true });
    callCloud({
      type: "markMistakePhotosOrganized",
      data: { studentId: this.data.studentId, photoIds, organized },
    }).then((res) => {
      const result = ensureSuccess(res, "保存失败");
      wx.showToast({
        title: organized ? `已标为整理完成 ${result.updatedCount} 张` : `已改回未整理 ${result.updatedCount} 张`,
        icon: "none",
      });
      this.setData({ selectedMap: {}, exportResult: null });
      return this.loadPhotos();
    }).catch((err) => {
      console.error(err);
      wx.showToast({ title: err.message || "保存失败", icon: "none" });
    }).finally(() => {
      this.setData({ working: false });
    });
  },

  deleteSelected() {
    const photoIds = this.getSelectedIds();
    if (this.data.working || !photoIds.length) return;
    wx.showModal({
      title: `删除 ${photoIds.length} 张照片`,
      content: "照片会从云存储彻底删除，无法恢复；已经整理进错题本的题目不受影响。",
      confirmText: "删除",
      confirmColor: "#b0432f",
      success: (res) => {
        if (!res.confirm) return;
        this.setData({ working: true });
        callCloud({
          type: "deleteMistakePhotos",
          data: { studentId: this.data.studentId, photoIds },
        }).then((callRes) => {
          const result = ensureSuccess(callRes, "删除失败");
          wx.showToast({ title: `已删除 ${result.deletedCount} 张`, icon: "none" });
          this.setData({ selectedMap: {}, exportResult: null });
          return this.loadPhotos();
        }).catch((err) => {
          console.error(err);
          wx.showToast({ title: err.message || "删除失败", icon: "none" });
        }).finally(() => {
          this.setData({ working: false });
        });
      },
    });
  },

  goBatchImport() {
    wx.navigateTo({
      url: `/pages/batch-import-mistakes/index?studentId=${encodeURIComponent(this.data.studentId)}`,
    });
  },
});
