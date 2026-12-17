const { callCloud } = require("../../../utils/cloud");
const {
  MAX_PHOTOS_PER_SUBMIT,
  chooseImages,
  uploadMistakePhoto,
} = require("../../../utils/mistakePhotoUpload");

// 家长端：拍照或从相册选错题照片上传；查看已上传的照片和老师整理状态。
const groupByDate = (photos) => {
  const groups = [];
  (photos || []).forEach((photo) => {
    const last = groups[groups.length - 1];
    if (last && last.date === photo.uploadedDate) last.photos.push(photo);
    else groups.push({ date: photo.uploadedDate, photos: [photo] });
  });
  return groups;
};

Page({
  data: {
    mode: "",
    previewStudentId: "",
    isTeacherPreview: false,
    canUpload: false,
    state: "loading",
    message: "",
    student: null,
    retentionDays: 30,
    pendingCount: 0,
    organizedCount: 0,
    groups: [],
    selected: [],
    maxPhotos: MAX_PHOTOS_PER_SUBMIT,
    note: "",
    uploading: false,
    uploadText: "",
  },

  onLoad(options) {
    this.setData({
      mode: options.mode || "",
      previewStudentId: options.previewStudentId || "",
      isTeacherPreview: options.mode === "teacherPreview",
    });
    this.loadPhotos();
  },

  onPullDownRefresh() {
    this.loadPhotos().finally(() => wx.stopPullDownRefresh());
  },

  loadPhotos() {
    return callCloud({
      type: "listMistakePhotos",
      data: { mode: this.data.mode, previewStudentId: this.data.previewStudentId },
    }).then((res) => {
      const result = res.result || {};
      if (!result.success) throw new Error(result.message || "错题照片读取失败");
      this.photos = result.photos || [];
      this.setData({
        state: "ready",
        message: "",
        student: result.student,
        canUpload: result.canUpload === true,
        isTeacherPreview: result.isTeacherPreview === true,
        retentionDays: result.retentionDays || 30,
        pendingCount: result.pendingCount || 0,
        organizedCount: result.organizedCount || 0,
        groups: groupByDate(this.photos),
      });
    }).catch((err) => {
      console.error(err);
      this.setData({ state: "error", message: err.message || "错题照片读取失败" });
    });
  },

  choosePhotos() {
    if (!this.data.canUpload || this.data.uploading) return;
    const room = MAX_PHOTOS_PER_SUBMIT - this.data.selected.length;
    if (room <= 0) {
      wx.showToast({ title: `一次最多 ${MAX_PHOTOS_PER_SUBMIT} 张，先上传这一批`, icon: "none" });
      return;
    }
    chooseImages(room).then((paths) => {
      if (paths.length) this.setData({ selected: this.data.selected.concat(paths).slice(0, MAX_PHOTOS_PER_SUBMIT) });
    }).catch((err) => {
      console.error(err);
      wx.showToast({ title: "没有选到照片，请重试", icon: "none" });
    });
  },

  removeSelected(e) {
    if (this.data.uploading) return;
    const index = Number(e.currentTarget.dataset.index);
    const selected = this.data.selected.slice();
    selected.splice(index, 1);
    this.setData({ selected });
  },

  previewSelected(e) {
    const url = this.data.selected[Number(e.currentTarget.dataset.index)];
    if (url) wx.previewImage({ urls: this.data.selected, current: url });
  },

  onNoteInput(e) {
    this.setData({ note: String(e.detail.value || "").slice(0, 100) });
  },

  submitPhotos() {
    if (!this.data.canUpload || this.data.uploading || !this.data.selected.length) return;
    const studentId = this.data.student && this.data.student._id;
    if (!studentId) return;
    if (!this.requestId) this.requestId = `photo-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    if (!this.uploadStamp) this.uploadStamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    if (!this.uploadedByPath) this.uploadedByPath = {};
    const paths = this.data.selected.slice();
    this.setData({ uploading: true, uploadText: `正在上传 0 / ${paths.length}` });
    wx.showLoading({ title: "上传中", mask: true });
    const uploadNext = (index) => {
      if (index >= paths.length) return Promise.resolve();
      if (this.uploadedByPath[paths[index]]) return uploadNext(index + 1);
      return uploadMistakePhoto(studentId, paths[index], index, this.uploadStamp).then((photo) => {
        this.uploadedByPath[paths[index]] = photo;
        this.setData({ uploadText: `正在上传 ${Object.keys(this.uploadedByPath).length} / ${paths.length}` });
        return uploadNext(index + 1);
      });
    };
    uploadNext(0).then(() => {
      this.setData({ uploadText: "正在检查照片…" });
      return callCloud({
        type: "submitMistakePhotos",
        data: {
          requestId: this.requestId,
          note: this.data.note,
          photos: paths.map((path) => this.uploadedByPath[path]),
        },
      });
    }).then((res) => {
      const result = res.result || {};
      if (!result.success) {
        throw Object.assign(new Error(result.message || "照片提交失败"), { code: result.code || "" });
      }
      this.requestId = "";
      this.uploadStamp = "";
      this.uploadedByPath = {};
      this.setData({ selected: [], note: "", uploadText: "" });
      wx.showToast({ title: `已上传 ${paths.length} 张`, icon: "none" });
      return this.loadPhotos();
    }).catch((err) => {
      console.error(err);
      // 内容检查没通过时云端已删除这批文件，换照片后需要重新上传。
      if (err && err.code === "CONTENT_RISK") {
        this.requestId = "";
        this.uploadStamp = "";
        this.uploadedByPath = {};
      }
      this.setData({ uploadText: "" });
      wx.showModal({ title: "照片还没有上传成功", content: err.message || "请检查网络后重试", showCancel: false });
    }).finally(() => {
      wx.hideLoading();
      this.setData({ uploading: false });
    });
  },

  previewPhoto(e) {
    const url = String(e.currentTarget.dataset.url || "");
    if (!url) return;
    const urls = (this.photos || []).map((photo) => photo.previewUrl).filter(Boolean);
    wx.previewImage({ urls, current: url });
  },

  deletePhoto(e) {
    if (!this.data.canUpload) return;
    const photoId = String(e.currentTarget.dataset.id || "");
    if (!photoId) return;
    wx.showModal({
      title: "删除这张照片",
      content: "删除后老师就看不到这张照片了，照片无法恢复。",
      confirmText: "删除",
      confirmColor: "#b0432f",
      success: (res) => {
        if (!res.confirm) return;
        callCloud({ type: "deleteMistakePhotos", data: { photoIds: [photoId] } }).then((callRes) => {
          const result = callRes.result || {};
          if (!result.success) throw new Error(result.message || "删除失败");
          wx.showToast({ title: result.deletedCount ? "已删除" : "老师已整理，照片保留", icon: "none" });
          this.loadPhotos();
        }).catch((err) => {
          console.error(err);
          wx.showToast({ title: err.message || "删除失败", icon: "none" });
        });
      },
    });
  },
});
