const { callCloud } = require("../../../utils/cloud");
const { getFriendlyCloudErrorMessage } = require("../../../utils/cloudError");
const { createVocabularyAudioPlayer } = require("../../../utils/vocabularyAudio");

const SCOPES = [
  { value: "smart", label: "智能" },
  { value: "due", label: "待复习" },
  { value: "new", label: "新短语" },
];

Page({
  data: {
    studentId: "",
    previewStudentId: "",
    mode: "",
    student: null,
    readOnly: true,
    loading: true,
    message: "",
    categories: [{ value: "all", label: "全部" }],
    category: "all",
    scopes: SCOPES,
    scope: "smart",
    items: [],
    currentIndex: 0,
    current: null,
    selected: "",
    answered: false,
    response: null,
    saving: false,
    completed: false,
    stats: { correct: 0, wrong: 0 },
    matchingCount: 0,
    playingAudioKey: "",
    audioLoadingKey: "",
  },

  onLoad(options) {
    this.retryCounts = {};
    this.initAudio();
    this.setData({
      studentId: String(options.studentId || ""),
      previewStudentId: String(options.previewStudentId || ""),
      mode: String(options.mode || ""),
    });
    this.loadPractice();
  },

  onUnload() {
    if (this.pronunciationPlayer) this.pronunciationPlayer.destroy();
  },

  initAudio() {
    this.pronunciationPlayer = createVocabularyAudioPlayer({
      onStateChange: ({ state, wordKey }) => {
        this.setData({
          playingAudioKey: state === "playing" ? wordKey : "",
          audioLoadingKey: ["loading", "waiting"].includes(state) ? wordKey : "",
        });
      },
      onError: () => wx.showToast({ title: "音频加载失败，请稍后重试", icon: "none" }),
    });
  },

  playSentence() {
    const current = this.data.current;
    if (!current || !current.sentenceAudioDurationMs) return;
    this.pronunciationPlayer.play({
      wordKey: `${current.id}:sentence`,
      directUrl: current.sentenceAudioUrl,
      directFileId: current.sentenceAudioFileId,
      directDurationMs: current.sentenceAudioDurationMs,
    });
  },

  requestData() {
    return {
      studentId: this.data.studentId,
      previewStudentId: this.data.previewStudentId,
      mode: this.data.mode,
      category: this.data.category,
      scope: this.data.scope,
    };
  },

  loadPractice() {
    if (!this.data.studentId) {
      this.setData({ loading: false, message: "缺少学生信息" });
      return;
    }
    this.retryCounts = {};
    this.setData({ loading: true, message: "", completed: false, current: null });
    callCloud({ type: "getVocabularyPhrasePractice", data: this.requestData() }).then((res) => {
      const result = res.result || {};
      if (!result.success) throw new Error(result.message || "暂时无法准备短语练习");
      const plan = result.plan || {};
      const items = (plan.items || []).map((item) => this.prepareItem(item));
      this.setData({
        loading: false,
        student: result.student || null,
        readOnly: result.readOnly === true || result.role === "teacher",
        categories: result.categories || this.data.categories,
        items,
        currentIndex: 0,
        current: items[0] || null,
        selected: "",
        answered: false,
        response: null,
        completed: !items.length,
        stats: { correct: 0, wrong: 0 },
        matchingCount: Number(plan.matchingCount) || 0,
      });
    }).catch((err) => {
      this.setData({ loading: false, message: getFriendlyCloudErrorMessage(err, "暂时无法准备短语练习") });
    });
  },

  prepareItem(item) {
    return Object.assign({}, item, {
      isRetry: item.isRetry === true,
      options: (item.options || []).map((label) => ({ label, state: "" })),
    });
  },

  selectCategory(e) {
    const category = String(e.currentTarget.dataset.value || "all");
    if (category === this.data.category || this.data.saving) return;
    this.setData({ category }, () => this.loadPractice());
  },

  selectScope(e) {
    const scope = String(e.currentTarget.dataset.value || "smart");
    if (!SCOPES.some((item) => item.value === scope) || scope === this.data.scope || this.data.saving) return;
    this.setData({ scope }, () => this.loadPractice());
  },

  selectOption(e) {
    if (this.data.answered || this.data.saving || !this.data.current) return;
    const selected = String(e.currentTarget.dataset.value || "");
    if (!this.data.current.options.some((item) => item.label === selected)) return;
    if (this.data.readOnly) {
      this.finishAnswer(selected, {
        correct: selected === this.data.current.answer,
        correctPhrase: this.data.current.answer,
        fullSentence: this.data.current.sentence.replace("____", this.data.current.answer),
        translation: this.data.current.translation,
      });
      return;
    }
    this.setData({ saving: true, selected });
    callCloud({
      type: "reviewVocabularyPhrase",
      data: Object.assign(this.requestData(), {
        phraseId: this.data.current.id,
        selected,
      }),
    }).then((res) => {
      const result = res.result || {};
      if (!result.success) throw new Error(result.message || "暂时无法保存练习结果");
      this.finishAnswer(selected, result);
    }).catch((err) => {
      wx.showToast({ title: getFriendlyCloudErrorMessage(err, "保存失败，请重试"), icon: "none" });
    }).finally(() => this.setData({ saving: false }));
  },

  finishAnswer(selected, response) {
    const current = this.data.current;
    if (!current) return;
    const correct = response.correct === true;
    const items = this.data.items.slice();
    if (!correct && Number(this.retryCounts[current.id] || 0) < 1) {
      this.retryCounts[current.id] = 1;
      items.push(this.prepareItem(Object.assign({}, current, { isRetry: true })));
    }
    const options = current.options.map((item) => ({
      label: item.label,
      state: item.label === response.correctPhrase ? "correct" : item.label === selected && !correct ? "wrong" : "",
    }));
    this.setData({
      items,
      current: Object.assign({}, current, { options }),
      selected,
      answered: true,
      response,
      stats: {
        correct: this.data.stats.correct + (correct ? 1 : 0),
        wrong: this.data.stats.wrong + (correct ? 0 : 1),
      },
    });
    if (this.data.readOnly) wx.showToast({ title: "预览作答，记录保持原状态", icon: "none" });
    this.playSentence();
  },

  nextQuestion() {
    if (this.data.saving) return;
    this.pronunciationPlayer.stop();
    const nextIndex = this.data.currentIndex + 1;
    const completed = nextIndex >= this.data.items.length;
    this.setData({
      currentIndex: nextIndex,
      current: completed ? null : this.data.items[nextIndex],
      selected: "",
      answered: false,
      response: null,
      completed,
    });
  },

  goArticle() {
    const query = this.buildQuery();
    wx.navigateTo({ url: `/vocabulary-lab/pages/article/index?${query}` });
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
