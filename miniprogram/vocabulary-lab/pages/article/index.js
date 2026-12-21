const { callCloud } = require("../../../utils/cloud");
const { getFriendlyCloudErrorMessage } = require("../../../utils/cloudError");
const { createVocabularyAudioPlayer } = require("../../../utils/vocabularyAudio");

Page({
  data: {
    studentId: "",
    previewStudentId: "",
    mode: "",
    student: null,
    readOnly: true,
    loading: true,
    message: "",
    article: null,
    alternatives: [],
    completed: false,
    completing: false,
    playingWordKey: "",
    audioLoadingWordKey: "",
  },

  onLoad(options) {
    this.setData({
      studentId: String(options.studentId || ""),
      previewStudentId: String(options.previewStudentId || ""),
      mode: String(options.mode || ""),
    });
    this.initAudio();
    this.loadArticle();
  },

  onUnload() {
    if (this.pronunciationPlayer) this.pronunciationPlayer.destroy();
  },

  requestData(articleId) {
    return {
      studentId: this.data.studentId,
      previewStudentId: this.data.previewStudentId,
      mode: this.data.mode,
      articleId: articleId || "",
    };
  },

  prepareArticle(article) {
    return Object.assign({}, article, {
      paragraphs: (article.paragraphs || []).map((item, index) => Object.assign({}, item, {
        id: index,
        showTranslation: false,
      })),
      questions: (article.questions || []).map((item, index) => Object.assign({}, item, {
        id: index,
        showAnswer: false,
      })),
    });
  },

  loadArticle(articleId) {
    if (!this.data.studentId) {
      this.setData({ loading: false, message: "缺少学生信息" });
      return;
    }
    this.setData({ loading: true, message: "", completed: false });
    callCloud({ type: "getVocabularyDailyArticle", data: this.requestData(articleId) }).then((res) => {
      const result = res.result || {};
      if (!result.success) throw new Error(result.message || "暂时无法准备今日文章");
      this.setData({
        loading: false,
        student: result.student || null,
        readOnly: result.readOnly === true || result.role === "teacher",
        article: this.prepareArticle(result.article || {}),
        alternatives: result.alternatives || [],
      });
    }).catch((err) => {
      this.setData({ loading: false, message: getFriendlyCloudErrorMessage(err, "暂时无法准备今日文章") });
    });
  },

  selectArticle(e) {
    const articleId = String(e.currentTarget.dataset.id || "");
    if (!articleId || this.data.completing) return;
    this.loadArticle(articleId);
  },

  toggleParagraph(e) {
    const index = Number(e.currentTarget.dataset.index);
    const key = `article.paragraphs[${index}].showTranslation`;
    this.setData({ [key]: !this.data.article.paragraphs[index].showTranslation });
  },

  toggleQuestion(e) {
    const index = Number(e.currentTarget.dataset.index);
    const key = `article.questions[${index}].showAnswer`;
    this.setData({ [key]: !this.data.article.questions[index].showAnswer });
  },

  completeReading() {
    if (this.data.completed || this.data.completing || !this.data.article) return;
    if (this.data.readOnly) {
      this.setData({ completed: true });
      wx.showToast({ title: "预览阅读已完成，记录保持原状态", icon: "none" });
      return;
    }
    this.setData({ completing: true });
    callCloud({
      type: "completeVocabularyArticle",
      data: Object.assign(this.requestData(), { articleId: this.data.article.id }),
    }).then((res) => {
      const result = res.result || {};
      if (!result.success) throw new Error(result.message || "暂时无法保存阅读记录");
      this.setData({ completed: true });
      wx.showToast({ title: result.alreadyRead ? "今天已经读过这篇" : "已记录今日阅读", icon: "none" });
    }).catch((err) => {
      wx.showToast({ title: getFriendlyCloudErrorMessage(err, "保存失败，请重试"), icon: "none" });
    }).finally(() => this.setData({ completing: false }));
  },

  initAudio() {
    this.pronunciationPlayer = createVocabularyAudioPlayer({
      onStateChange: ({ state, wordKey }) => {
        this.setData({
          playingWordKey: state === "playing" ? wordKey : "",
          audioLoadingWordKey: ["loading", "waiting"].includes(state) ? wordKey : "",
        });
      },
      onError: () => wx.showToast({ title: "发音加载失败，请稍后重试", icon: "none" }),
    });
  },

  playFocusWord(e) {
    const index = Number(e.currentTarget.dataset.index);
    const word = this.data.article.focusWords[index];
    if (!word) return;
    this.pronunciationPlayer.play({
      wordKey: word.key,
      directUrl: word.pronunciationDirectUrl,
      directFileId: word.pronunciationDirectFileId,
      directDurationMs: word.pronunciationDirectDurationMs,
      fallbackUrl: word.pronunciationUrl,
      fallbackFileId: word.pronunciationFileId,
      startMs: word.pronunciationStartMs,
      durationMs: word.pronunciationDurationMs,
    });
  },

  playParagraph(e) {
    const index = Number(e.currentTarget.dataset.index);
    const paragraph = this.data.article.paragraphs[index];
    if (!paragraph || !paragraph.audioDurationMs) return;
    this.pronunciationPlayer.play({
      wordKey: `${this.data.article.id}:p${index + 1}`,
      directUrl: paragraph.audioUrl,
      directFileId: paragraph.audioFileId,
      directDurationMs: paragraph.audioDurationMs,
    });
  },

  goPhrases() {
    const query = this.buildQuery();
    wx.navigateTo({ url: `/vocabulary-lab/pages/phrases/index?${query}` });
  },

  goDashboard() {
    const query = this.buildQuery();
    wx.navigateTo({ url: `/vocabulary-lab/pages/dashboard/index?${query}` });
  },

  buildQuery() {
    const query = [`studentId=${encodeURIComponent(this.data.studentId)}`];
    if (this.data.previewStudentId) query.push(`previewStudentId=${encodeURIComponent(this.data.previewStudentId)}`);
    if (this.data.mode) query.push(`mode=${encodeURIComponent(this.data.mode)}`);
    return query.join("&");
  },
});
