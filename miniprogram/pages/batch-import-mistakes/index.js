const { callCloud } = require("../../utils/cloud");
const IMPORT_CHUNK_SIZE = 5;
const IMPORT_TRANSACTION_RETRY_DELAYS_MS = [800, 1600];

Page({
  data: {
    lessonId: "",
    studentId: "",
    lesson: null,
    lessons: [],
    lessonIndex: 0,
    lessonsLoading: true,
    importText: "",
    jsonFileName: "",
    jsonValid: false,
    previewCount: 0,
    missingQuestionTextNumbers: [],
    missingQuestionTextLabel: "",
    canImport: false,
    progressText: "",
    importedItemCount: 0,
    importTotalCount: 0,
    message: "",
    importing: false,
  },

  // 从课程页进入时默认选中那节课；从学生详情或错题照片页进入时默认选中最近一节课。
  onLoad(options) {
    this.setData({
      lessonId: options.lessonId || "",
      studentId: options.studentId || "",
    });
    this.loadLessons();
  },

  loadLessons() {
    if (!this.data.studentId) {
      this.setData({ lessonsLoading: false, message: "学生信息不完整，请返回后重试" });
      return;
    }
    callCloud({ type: "listLessons", data: { studentId: this.data.studentId } }).then((res) => {
      const result = res.result || {};
      if (!result.success) throw new Error(result.message || "课程读取失败");
      const lessons = (result.data || []).map((lesson) => ({
        _id: lesson._id,
        title: lesson.title || "英语课",
        lessonDate: lesson.lessonDate || "",
        label: [lesson.lessonDate, lesson.lessonNo ? `第 ${lesson.lessonNo} 节` : "", lesson.title].filter(Boolean).join(" · "),
      }));
      const matchedIndex = lessons.findIndex((lesson) => lesson._id === this.data.lessonId);
      const lessonIndex = matchedIndex >= 0 ? matchedIndex : 0;
      const lesson = lessons[lessonIndex] || null;
      this.setData({
        lessons,
        lessonIndex,
        lesson,
        lessonId: lesson ? lesson._id : "",
        lessonsLoading: false,
        message: lessons.length ? "" : "这位学生还没有课程记录，请先添加一节课再导入错题",
      });
    }).catch((err) => {
      console.error(err);
      this.setData({ lessonsLoading: false, message: err.message || "课程读取失败" });
    });
  },

  onLessonChange(e) {
    const lessonIndex = Number(e.detail.value) || 0;
    const lesson = this.data.lessons[lessonIndex];
    if (!lesson) return;
    this.setData({ lessonIndex, lesson, lessonId: lesson._id, progressText: "" });
  },

  parseImportText(importText) {
    const text = String(importText || "").replace(/^\uFEFF/, "");
    const parsed = JSON.parse(text);
    const items = Array.isArray(parsed) ? parsed : parsed && parsed.mistakes;
    if (!Array.isArray(items)) throw new Error("导入内容必须是 JSON 数组");
    return items;
  },

  refreshPreview(importText, extraData) {
    let items = [];
    let jsonValid = false;
    let parseMessage = "";
    try {
      items = this.parseImportText(importText);
      jsonValid = true;
    } catch (err) {
      parseMessage = importText ? "JSON 格式不正确：" + err.message : "";
    }
    const missingQuestionTextNumbers = jsonValid
      ? items.map((item, index) => (
        item && typeof item === "object" && String(item.questionText || "").trim() ? 0 : index + 1
      )).filter((index) => index)
      : [];
    const previewCount = jsonValid ? items.length : 0;
    this.setData(Object.assign({
      importText,
      jsonValid,
      previewCount,
      missingQuestionTextNumbers,
      missingQuestionTextLabel: missingQuestionTextNumbers.join("、"),
      canImport: jsonValid
        && previewCount > 0
        && previewCount <= 50
        && missingQuestionTextNumbers.length === 0,
      message: parseMessage,
    }, extraData || {}));
    return jsonValid;
  },

  onImportTextInput(e) {
    this.refreshPreview(e.detail.value, {
      jsonFileName: "",
      progressText: "",
    });
  },

  chooseJsonFile() {
    if (this.data.importing) return;
    wx.chooseMessageFile({
      count: 1,
      type: "file",
      extension: ["json"],
      success: (res) => {
        const file = res.tempFiles && res.tempFiles[0];
        const filePath = (file && (file.path || file.tempFilePath)) || "";
        if (!filePath) {
          wx.showToast({ title: "没有读取到 JSON 文件", icon: "none" });
          return;
        }
        wx.getFileSystemManager().readFile({
          filePath,
          encoding: "utf8",
          success: (readRes) => {
            const importText = typeof readRes.data === "string" ? readRes.data : String(readRes.data || "");
            this.refreshPreview(importText, {
              jsonFileName: file.name || "已选择 JSON",
              progressText: "",
            });
          },
          fail: (err) => {
            console.error(err);
            wx.showToast({ title: "JSON 文件读取失败", icon: "none" });
          },
        });
      },
      fail: (err) => {
        if (String((err && err.errMsg) || "").indexOf("cancel") < 0) {
          wx.showToast({ title: "JSON 文件选择失败", icon: "none" });
        }
      },
    });
  },

  hashText(text) {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16);
  },

  createImportBatchId(importText) {
    const source = this.data.lessonId + "|" + importText;
    return "import-" + this.hashText(source) + "-" + source.length;
  },

  isImportTransactionBusyError(err) {
    const code = String((err && (err.code || err.errCode || err.errcode)) || "").toUpperCase();
    const message = String((err && (err.message || err.errMsg)) || "");
    return code === "TRANSACTION_BUSY"
      || code === "-501001"
      || /\btransaction\s+(?:is\s+)?busy\b/i.test(message);
  },

  waitForImportRetry(waitMs) {
    return new Promise((resolve) => setTimeout(resolve, waitMs));
  },

  async requestMistakeImportChunk(payload, batchNo, batchTotal) {
    let lastError;
    for (let attempt = 0; attempt <= IMPORT_TRANSACTION_RETRY_DELAYS_MS.length; attempt += 1) {
      try {
        const res = await callCloud({ type: "batchImportMistakes", data: payload });
        const batchResult = res.result || {};
        if (!batchResult.success) {
          const error = new Error(batchResult.message || "第 " + batchNo + " 批导入失败");
          error.code = batchResult.code || "";
          throw error;
        }
        return batchResult;
      } catch (err) {
        lastError = err;
        if (!this.isImportTransactionBusyError(err) || attempt >= IMPORT_TRANSACTION_RETRY_DELAYS_MS.length) throw err;
        const waitMs = IMPORT_TRANSACTION_RETRY_DELAYS_MS[attempt];
        this.setData({
          progressText: "云端繁忙，正在自动重试第 " + batchNo + "/" + batchTotal
            + " 批（" + (attempt + 1) + "/" + IMPORT_TRANSACTION_RETRY_DELAYS_MS.length + "）",
        });
        wx.showLoading({ title: "正在重试 " + batchNo + "/" + batchTotal, mask: true });
        await this.waitForImportRetry(waitMs);
      }
    }
    throw lastError;
  },

  async importMistakeChunks(items, importBatchId) {
    const batchTotal = Math.ceil(items.length / IMPORT_CHUNK_SIZE);
    const result = { success: true, importedCount: 0, addedCount: 0, skippedCount: 0 };
    this.setData({ importedItemCount: 0, importTotalCount: items.length });
    for (let start = 0; start < items.length; start += IMPORT_CHUNK_SIZE) {
      const batchNo = Math.floor(start / IMPORT_CHUNK_SIZE) + 1;
      const end = Math.min(start + IMPORT_CHUNK_SIZE, items.length);
      this.setData({ progressText: "正在导入第 " + batchNo + "/" + batchTotal + " 批（" + (start + 1) + "-" + end + "题）" });
      wx.showLoading({ title: "导入 " + batchNo + "/" + batchTotal, mask: true });
      let batchResult;
      try {
        batchResult = await this.requestMistakeImportChunk({
          studentId: this.data.studentId,
          lessonId: this.data.lessonId,
          importBatchId,
          importItemOffset: start,
          items: items.slice(start, end),
        }, batchNo, batchTotal);
      } catch (error) {
        error.importedItemCount = start;
        throw error;
      }
      result.importedCount += Number(batchResult.importedCount) || 0;
      result.addedCount += Number(batchResult.addedCount) || 0;
      result.skippedCount += Number(batchResult.skippedCount) || 0;
      this.setData({ importedItemCount: end });
    }
    return result;
  },

  async importMistakes() {
    if (this.data.importing || !this.data.canImport) return;
    let items;
    try {
      items = this.parseImportText(this.data.importText);
    } catch (err) {
      wx.showToast({ title: "导入内容格式不正确", icon: "none" });
      return;
    }
    if (!this.data.studentId || !this.data.lessonId) {
      wx.showToast({ title: "缺少学生或课程信息", icon: "none" });
      return;
    }
    const importBatchId = this.createImportBatchId(this.data.importText);
    this.setData({
      importing: true,
      message: "",
      progressText: "正在导入文字内容",
      importedItemCount: 0,
      importTotalCount: items.length,
    });
    wx.showLoading({ title: "导入中", mask: true });
    let result;
    try {
      result = await this.importMistakeChunks(items, importBatchId);
    } catch (err) {
      console.error(err);
      const message = err.message || err.errMsg || "导入失败，请稍后重试";
      const completedCount = Number(err.importedItemCount) || this.data.importedItemCount || 0;
      this.setData({
        message,
        progressText: "已完成 " + completedCount + "/" + items.length + "，未完成部分可直接重试",
        importedItemCount: completedCount,
      });
      wx.showToast({ title: message, icon: "none" });
      return;
    } finally {
      wx.hideLoading();
      this.setData({ importing: false });
    }
    wx.showToast({ title: "已导入 " + result.importedCount + " 道", icon: "none" });
    setTimeout(() => wx.navigateBack(), 600);
  },
});
