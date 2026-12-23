const { createVocabularyAudioPlayer, prefetchVocabularyAudio } = require("../../utils/vocabularyAudio");
const { getFriendlyCloudErrorMessage } = require("../../utils/cloudError");
const { callCloud } = require("../../utils/cloud");
const vocabularySession = require("../../utils/vocabularySession");
const { cleanWordDisplayLabel } = require("../../utils/wordLabel");

const MAX_SESSION_WORDS = 30;
const AUDIO_PREFETCH_AHEAD = 3;
const MAX_SPELL_SESSION_WORDS = 30;
const STUDY_MODE_STORAGE_KEY = "vocabStudyMode";
const SPELL_HINT_STORAGE_KEY = "vocabSpellFirstHint";
const SPELL_CONFETTI_STORAGE_KEY = "vocabSpellConfetti";
const SPELL_SCOPES = [
  { key: "smart", label: "智能", hint: "复习与新词约 3:1" },
  { key: "due", label: "待复习", hint: "仅到期词" },
  { key: "new", label: "新词", hint: "仅未学词" },
];
const CONFETTI_PIECES = Array.from({ length: 24 }, (_, index) => ({
  left: 4 + ((index * 4) % 92),
  delay: (index % 8) * 75,
}));

const readStorage = (key, fallback) => {
  try {
    if (typeof wx.getStorageSync !== "function") return fallback;
    const value = wx.getStorageSync(key);
    return value === "" || value === undefined || value === null ? fallback : value;
  } catch (err) {
    return fallback;
  }
};

const writeStorage = (key, value) => {
  try {
    if (typeof wx.setStorageSync === "function") wx.setStorageSync(key, value);
  } catch (err) {
    // 本地偏好缓存失败不影响学习流程
  }
};

const normalizeSpellingLetters = (value) => String(value || "").toLowerCase().replace(/[^a-z]/g, "");
const normalizeSpellingInput = (value) => String(value || "").replace(/[^a-zA-Z]/g, "");

const fallbackSpellingAnswer = (key) => {
  const cleanKey = String(key || "").trim();
  if (cleanKey.indexOf("letter-") === 0 || cleanKey.indexOf("number-") === 0) return cleanKey.slice(7);
  return cleanKey;
};

Page({
  data: {
    studentId: "",
    previewStudentId: "",
    mode: "",
    studyMode: "spelling",
    loading: true,
    message: "",
    student: null,
    readOnly: true,
    canReview: false,
    words: [],
    currentIndex: 0,
    currentWord: null,
    answerShown: false,
    sessionDone: false,
    sessionPosition: 0,
    sessionTotal: 0,
    progressPercent: 0,
    reviewing: false,
    playingWordKey: "",
    audioLoadingWordKey: "",
    audioPreloadState: "idle",
    audioPreloadLabel: "",
    resultCounts: {
      forgot: 0,
      hard: 0,
      known: 0,
      easy: 0,
    },
    // 拼写训练
    spellScope: "smart",
    spellScopes: SPELL_SCOPES,
    spellScopeIndex: 0,
    spellScopeLabel: SPELL_SCOPES[0].label,
    spellScopeHint: SPELL_SCOPES[0].hint,
    spellLoading: true,
    spellError: "",
    spellWords: [],
    spellCurrent: null,
    spellIndex: 0,
    spellPosition: 0,
    spellSessionTotal: 0,
    spellProgressPercent: 0,
    spellDone: false,
    spellPhase: "input",
    spellCorrect: false,
    spellReviewing: false,
    spellFeedbackHint: "",
    spellTyped: "",
    spellInputValue: "",
    spellInputInstances: [{ id: "init" }],
    spellInputMaxlength: 20,
    spellInputFocus: false,
    spellAutoCapitalize: "off",
    spellCells: [],
    spellFilledCount: 0,
    spellSummaryInfo: { learningCount: 0, masteredCount: 0 },
    spellStats: { correct: 0, wrong: 0, easy: 0 },
    firstLetterHint: true,
    confettiEnabled: true,
    confettiShow: false,
    confettiPieces: CONFETTI_PIECES,
  },

  onLoad(options) {
    this.pageActive = true;
    this.initPronunciationPlayer();
    this.retryCounts = {};
    this.spellRetryCounts = {};
    this.spellSkipCounts = {};
    this.audioSessionLoaded = false;
    const storedStudyMode = readStorage(STUDY_MODE_STORAGE_KEY, "spelling");
    const optionStudyMode = String(options.studyMode || "");
    const studyMode = optionStudyMode === "audio" || optionStudyMode === "spelling"
      ? optionStudyMode
      : storedStudyMode === "audio" ? "audio" : "spelling";
    const firstLetterHint = readStorage(SPELL_HINT_STORAGE_KEY, true) !== false;
    const confettiEnabled = readStorage(SPELL_CONFETTI_STORAGE_KEY, true) !== false;
    this.setData({
      studentId: String(options.studentId || ""),
      previewStudentId: String(options.previewStudentId || ""),
      mode: String(options.mode || ""),
      studyMode,
      firstLetterHint,
      confettiEnabled,
      loading: studyMode === "audio",
      spellLoading: studyMode === "spelling",
    });
    if (!this.restoreStudySession(studyMode)) {
      if (studyMode === "spelling") this.loadSpellSession();
      else this.loadSession();
    }
  },

  getStudySessionScope(studyMode) {
    const base = studyMode === "spelling" ? this.data.spellScope : "today";
    return `${base}:${this.data.mode}:${this.data.previewStudentId}`;
  },

  restoreStudySession(studyMode) {
    const scope = this.getStudySessionScope(studyMode);
    const snapshot = vocabularySession.readSession(this.data.studentId, studyMode, scope);
    if (!snapshot) return false;
    if (studyMode === "spelling") {
      const spellWords = snapshot.words.map((item, index) => this.prepareSpellWord(item, this.data.firstLetterHint, index));
      this.spellRetryCounts = Object.assign({}, snapshot.retryCounts || {});
      this.spellSkipCounts = Object.assign({}, snapshot.skipCounts || {});
      this.setData({
        student: snapshot.student || this.data.student,
        readOnly: snapshot.readOnly === true,
        canReview: snapshot.canReview === true,
        spellLoading: false,
        spellError: "",
        spellWords,
        spellCurrent: spellWords[snapshot.index],
        spellIndex: snapshot.index,
        spellDone: false,
        spellPhase: "input",
        spellCorrect: false,
        spellReviewing: false,
        spellFeedbackHint: "",
        spellStats: Object.assign({ correct: 0, wrong: 0, easy: 0 }, snapshot.stats || {}),
        spellSummaryInfo: Object.assign({ learningCount: 0, masteredCount: 0 }, snapshot.summaryInfo || {}),
      }, () => {
        this.syncSpellProgress();
        this.refreshSpellInputState("", false);
        this.prefetchAudioAhead(spellWords, snapshot.index);
      });
    } else {
      const words = snapshot.words.map((item, index) => this.prepareWord(item, index));
      this.retryCounts = Object.assign({}, snapshot.retryCounts || {});
      this.audioSessionLoaded = true;
      this.setData({
        loading: false,
        student: snapshot.student || this.data.student,
        readOnly: snapshot.readOnly === true,
        canReview: snapshot.canReview === true,
        words,
        currentIndex: snapshot.index,
        currentWord: words[snapshot.index],
        answerShown: false,
        sessionDone: false,
        resultCounts: Object.assign({ forgot: 0, hard: 0, known: 0, easy: 0 }, snapshot.stats || {}),
        message: "",
      }, () => {
        this.syncProgress();
        this.prefetchAudioAhead(words, snapshot.index);
      });
    }
    wx.showToast({ title: "已继续上次练习", icon: "none" });
    return true;
  },

  saveStudySession() {
    const studentId = this.data.studentId;
    if (!studentId) return;
    if (this.data.studyMode === "spelling") {
      const scope = this.getStudySessionScope("spelling");
      if (!this.data.spellWords.length) return;
      const index = this.data.spellIndex + (this.data.spellPhase === "result" ? 1 : 0);
      if (this.data.spellDone || index >= this.data.spellWords.length) {
        vocabularySession.clearSession(studentId, "spelling", scope);
        return;
      }
      vocabularySession.writeSession(studentId, "spelling", scope, {
        words: this.data.spellWords,
        index,
        stats: this.data.spellStats,
        summaryInfo: this.data.spellSummaryInfo,
        retryCounts: this.spellRetryCounts,
        skipCounts: this.spellSkipCounts,
        student: this.data.student,
        readOnly: this.data.readOnly,
        canReview: this.data.canReview,
      });
      return;
    }
    if (!this.data.words.length) return;
    if (this.data.sessionDone || this.data.currentIndex >= this.data.words.length) {
      vocabularySession.clearSession(studentId, "audio", this.getStudySessionScope("audio"));
      return;
    }
    vocabularySession.writeSession(studentId, "audio", this.getStudySessionScope("audio"), {
      words: this.data.words,
      index: this.data.currentIndex,
      stats: this.data.resultCounts,
      retryCounts: this.retryCounts,
      student: this.data.student,
      readOnly: this.data.readOnly,
      canReview: this.data.canReview,
    });
  },

  onShow() {
    this.pageActive = true;
    if (this.data.studyMode === "spelling") {
      if (this.data.spellCurrent) {
        this.lastAudioPrefetchKey = "";
        this.prefetchAudioAhead(this.data.spellWords, this.data.spellIndex);
        if (this.data.spellPhase === "input") this.focusSpellInput();
      }
      return;
    }
    if (this.data.currentWord) {
      this.lastAudioPrefetchKey = "";
      this.prefetchAudioAhead(this.data.words, this.data.currentIndex);
    }
  },

  onHide() {
    this.pageActive = false;
    this.saveStudySession();
    this.stopPronunciation();
  },

  onUnload() {
    this.pageActive = false;
    this.saveStudySession();
    this.clearConfettiTimer();
    if (this.pronunciationPlayer) {
      this.pronunciationPlayer.destroy();
      this.pronunciationPlayer = null;
    }
  },

  switchStudyMode(e) {
    const studyMode = String(e.currentTarget.dataset.mode || "");
    if ((studyMode !== "spelling" && studyMode !== "audio") || studyMode === this.data.studyMode) return;
    this.saveStudySession();
    this.stopPronunciation();
    writeStorage(STUDY_MODE_STORAGE_KEY, studyMode);
    this.setData({
      studyMode,
      message: "",
      spellError: "",
      spellInputFocus: false,
    }, () => {
      if (studyMode === "spelling") {
        if (!this.data.spellWords.length || this.data.spellDone) {
          if (!this.restoreStudySession(studyMode)) this.loadSpellSession();
        } else this.focusSpellInput();
        return;
      }
      if (!this.audioSessionLoaded || this.data.sessionDone) {
        if (!this.restoreStudySession(studyMode)) this.loadSession();
      }
    });
  },

  onSpellScopeTap(e) {
    this.applySpellScope(String(e.currentTarget.dataset.scope || ""));
  },

  onSpellScopeChange(e) {
    const index = Number(e.detail.value);
    const option = SPELL_SCOPES[index] || SPELL_SCOPES[0];
    this.applySpellScope(option.key);
  },

  applySpellScope(spellScope) {
    const index = SPELL_SCOPES.findIndex((item) => item.key === spellScope);
    if (index < 0 || this.data.spellLoading) return;
    if (spellScope === this.data.spellScope && this.data.spellWords.length) return;
    const scopeMeta = SPELL_SCOPES[index];
    this.stopPronunciation();
    this.setData({
      spellScope,
      spellScopeIndex: index,
      spellScopeLabel: scopeMeta.label,
      spellScopeHint: scopeMeta.hint,
      spellDone: false,
      spellInputFocus: false,
    }, () => this.loadSpellSession());
  },

  buildSmartSpellQueue(sourceList, maxCount = MAX_SPELL_SESSION_WORDS) {
    const list = Array.isArray(sourceList) ? sourceList : [];
    const reviewGroup = list.filter((item) => Number(item && item.reviewCount) > 0);
    const newGroup = list.filter((item) => Number(item && item.reviewCount) <= 0);
    const queue = [];
    let reviewIndex = 0;
    let newIndex = 0;
    while (queue.length < maxCount && (reviewIndex < reviewGroup.length || newIndex < newGroup.length)) {
      let reviewAdded = 0;
      while (reviewAdded < 3 && reviewIndex < reviewGroup.length && queue.length < maxCount) {
        queue.push(reviewGroup[reviewIndex]);
        reviewIndex += 1;
        reviewAdded += 1;
      }
      if (newIndex < newGroup.length && queue.length < maxCount) {
        queue.push(newGroup[newIndex]);
        newIndex += 1;
      }
    }
    return queue;
  },

  buildPlannedStudyQueue(result, maxCount) {
    const letterWords = result && Array.isArray(result.letterWords) ? result.letterWords : [];
    if (!letterWords.length) return null;
    const letterKeys = new Set(letterWords.map((item) => item && item.key));
    const otherTodayWords = (result.todayWords || []).filter((item) => item && item.key && !letterKeys.has(item.key));
    return letterWords.concat(otherTodayWords).slice(0, maxCount);
  },

  loadSpellSession() {
    if (!this.data.studentId) {
      this.setData({ spellLoading: false, spellError: "缺少学生信息" });
      return;
    }
    const requestId = Number(this.spellRequestId || 0) + 1;
    this.spellRequestId = requestId;
    const scope = this.data.spellScope;
    const data = {
      studentId: this.data.studentId,
      previewStudentId: this.data.previewStudentId,
      mode: this.data.mode,
      browseTab: scope === "smart" ? "today" : "all",
      offset: 0,
      limit: 60,
    };
    if (scope === "due") data.masteryFilter = "due";
    if (scope === "new") data.masteryFilter = "unlearned";
    this.setData({ spellLoading: true, spellError: "", spellInputFocus: false });
    callCloud({ type: "getVocabularyData", data }).then((res) => {
      if (requestId !== this.spellRequestId) return;
      const result = res.result || {};
      if (!result.success) throw new Error(result.message || "暂时无法准备拼写单词");
      const role = String(result.role || "");
      const readOnly = Boolean(result.readOnly || role === "teacher");
      let queueSource = [];
      if (scope === "smart") {
        queueSource = this.buildPlannedStudyQueue(result, MAX_SPELL_SESSION_WORDS)
          || this.buildSmartSpellQueue(result.todayWords || [], MAX_SPELL_SESSION_WORDS);
        if (!queueSource.length && readOnly) {
          queueSource = (result.todayReviewedWords || []).slice(0, MAX_SPELL_SESSION_WORDS);
        }
      } else {
        queueSource = (result.words || []).slice(0, MAX_SPELL_SESSION_WORDS);
      }
      if (!queueSource.length && readOnly) {
        queueSource = (result.todayWords || []).slice(0, MAX_SPELL_SESSION_WORDS);
      }
      const spellWords = queueSource
        .filter((item) => item && (item.spellingLetters || normalizeSpellingLetters(item.spellingAnswer || fallbackSpellingAnswer(item.key))))
        .map((item, index) => this.prepareSpellWord(item, this.data.firstLetterHint, index));
      const summary = result.summary || {};
      this.spellRetryCounts = {};
      this.spellSkipCounts = {};
      this.setData({
        spellLoading: false,
        spellError: "",
        student: result.student || this.data.student,
        readOnly,
        canReview: role === "student" && !readOnly,
        spellWords,
        spellCurrent: spellWords[0] || null,
        spellIndex: 0,
        spellDone: !spellWords.length,
        spellPhase: "input",
        spellCorrect: false,
        spellReviewing: false,
        spellFeedbackHint: "",
        spellStats: { correct: 0, wrong: 0, easy: 0 },
        spellSummaryInfo: {
          learningCount: Math.max(0, Number(summary.learningCount) || 0),
          masteredCount: Math.max(0, Number(summary.masteredCount) || 0),
        },
      }, () => {
        this.syncSpellProgress();
        this.refreshSpellInputState("", true);
        this.prefetchAudioAhead(spellWords, 0);
        this.saveStudySession();
      });
    }).catch((err) => {
      if (requestId !== this.spellRequestId) return;
      console.error(err);
      this.setData({
        spellLoading: false,
        spellInputFocus: false,
        spellError: getFriendlyCloudErrorMessage(err, "暂时无法准备拼写单词，请重试"),
      });
    });
  },

  prepareSpellWord(item, firstLetterHint, index) {
    const source = item || {};
    const key = String(source.key || source.word || index || "");
    const spellingAnswer = String(source.spellingAnswer || fallbackSpellingAnswer(key));
    const spellingLetters = normalizeSpellingLetters(source.spellingLetters || spellingAnswer);
    const letterCount = spellingLetters.length;
    const exampleSentence = String(source.exampleSentence || "");
    const splitIndex = exampleSentence.indexOf("____");
    const hasExample = splitIndex >= 0;
    const rawPos = String(source.partOfSpeech || "").trim();
    const exampleBefore = hasExample ? exampleSentence.slice(0, splitIndex) : "";
    const requiresCapital = hasExample && exampleBefore.trim() === "";
    const baseAnswer = String(source.spellingAnswer || fallbackSpellingAnswer(key));
    const displayAnswer = requiresCapital && baseAnswer
      ? baseAnswer[0].toUpperCase() + baseAnswer.slice(1)
      : baseAnswer;
    const rawCaseLetters = displayAnswer.replace(/[^a-zA-Z]/g, "");
    const baseCaseLetters = rawCaseLetters.length === letterCount ? rawCaseLetters : spellingLetters;
    const expectedCaseLetters = requiresCapital && baseCaseLetters
      ? baseCaseLetters[0].toUpperCase() + baseCaseLetters.slice(1).toLowerCase()
      : baseCaseLetters;
    return {
      key,
      word: cleanWordDisplayLabel(source.word) || key,
      spellingAnswer: displayAnswer,
      spellingLetters,
      expectedCaseLetters,
      requiresCapital,
      letterCount,
      spellHintLetter: firstLetterHint && letterCount >= 2 ? expectedCaseLetters[0] : "",
      meaning: String(source.meaning || "释义待确认"),
      partOfSpeech: rawPos.length > 0 && rawPos.length <= 20 ? rawPos : "",
      levelLabel: String(source.levelLabel || ""),
      unitLabel: String(source.unitLabel || ""),
      unitId: String(source.unitId || ""),
      sourceLabel: String(source.sourceLabel || "基础词库"),
      exampleSentence: hasExample ? exampleSentence : "",
      exampleBefore,
      exampleAfter: hasExample ? exampleSentence.slice(splitIndex + 4) : "",
      exampleTranslation: String(source.exampleTranslation || ""),
      examplePronunciationFileId: String(source.examplePronunciationFileId || ""),
      examplePronunciationUrl: String(source.examplePronunciationUrl || ""),
      examplePronunciationDurationMs: Math.max(0, Number(source.examplePronunciationDurationMs) || 0),
      hasExample,
      pronunciationFileId: String(source.pronunciationFileId || ""),
      pronunciationUrl: String(source.pronunciationUrl || ""),
      pronunciationStartMs: Math.max(0, Number(source.pronunciationStartMs) || 0),
      pronunciationDurationMs: Math.max(0, Number(source.pronunciationDurationMs) || 0),
      pronunciationDirectFileId: String(source.pronunciationDirectFileId || ""),
      pronunciationDirectUrl: String(source.pronunciationDirectUrl || ""),
      pronunciationDirectDurationMs: Math.max(0, Number(source.pronunciationDirectDurationMs) || 0),
      isRetry: source.isRetry === true,
    };
  },

  buildSpellCells(word, fullLetters) {
    if (!word) return [];
    const answer = word.spellingAnswer || word.expectedCaseLetters || "";
    const chars = Array.from(String(answer || ""));
    const letters = normalizeSpellingInput(fullLetters).slice(0, word.letterCount);
    let letterCursor = 0;
    const cells = [];
    chars.forEach((ch, index) => {
      if (/[a-zA-Z]/.test(ch)) {
        const isHint = letterCursor === 0 && Boolean(word.spellHintLetter) && letters[0] === word.spellHintLetter;
        cells.push({
          id: index,
          fixed: false,
          space: false,
          display: letters[letterCursor] || "",
          hint: isHint,
          active: letterCursor === letters.length && this.data.spellPhase === "input",
        });
        letterCursor += 1;
      } else {
        cells.push({
          id: index,
          fixed: true,
          space: ch === " ",
          display: ch === " " ? "" : ch,
          hint: false,
          active: false,
        });
      }
    });
    return cells;
  },

  refreshSpellInputState(typed, focus) {
    const word = this.data.spellCurrent;
    if (!word) return;
    this.spellInputSeq = (this.spellInputSeq || 0) + 1;
    const maxUserLetters = Math.max(0, word.letterCount - (word.spellHintLetter ? 1 : 0));
    const cleanTyped = normalizeSpellingInput(typed).slice(0, maxUserLetters);
    const fullLetters = (word.spellHintLetter || "") + cleanTyped;
    const patch = {
      spellTyped: fullLetters,
      spellFilledCount: fullLetters.length,
      spellInputValue: cleanTyped,
      spellInputInstances: [{ id: `spell_input_${this.spellInputSeq}` }],
      spellInputMaxlength: maxUserLetters,
      spellAutoCapitalize: word.requiresCapital ? (word.letterCount === 1 ? "characters" : "sentences") : "off",
      spellCells: this.buildSpellCells(word, fullLetters),
    };
    if (typeof focus === "boolean") patch.spellInputFocus = focus;
    this.setData(patch);
  },

  focusSpellInput() {
    if (!this.data.spellCurrent || this.data.spellPhase !== "input" || this.data.spellReviewing) return;
    this.setData({
      spellInputFocus: true,
      spellCells: this.buildSpellCells(this.data.spellCurrent, this.data.spellTyped),
    });
  },

  onSpellInputBlur() {
    this.setData({ spellInputFocus: false });
  },

  onSpellInput(e) {
    if (this.data.spellPhase !== "input" || this.data.spellReviewing) return;
    this.applySpellTyping(e && e.detail ? e.detail.value : "");
  },

  onFirstLetterHintChange(e) {
    const firstLetterHint = Boolean(e.detail.value);
    writeStorage(SPELL_HINT_STORAGE_KEY, firstLetterHint);
    const patch = { firstLetterHint };
    if (this.data.spellPhase === "input" && this.data.spellCurrent) {
      const currentWord = this.data.spellCurrent;
      const typedAfterOldHint = currentWord.spellHintLetter
        ? this.data.spellTyped.slice(1)
        : this.data.spellTyped;
      const word = Object.assign({}, currentWord, {
        spellHintLetter: firstLetterHint && currentWord.letterCount >= 2
          ? (currentWord.expectedCaseLetters || currentWord.spellingLetters)[0]
          : "",
      });
      const words = this.data.spellWords.map((item, index) => (
        index === this.data.spellIndex ? word : item
      ));
      const maxUserLetters = Math.max(0, word.letterCount - (word.spellHintLetter ? 1 : 0));
      const cleanTyped = normalizeSpellingInput(typedAfterOldHint).slice(0, maxUserLetters);
      const fullLetters = (word.spellHintLetter || "") + cleanTyped;
      this.spellInputSeq = (this.spellInputSeq || 0) + 1;
      Object.assign(patch, {
        spellWords: words,
        spellCurrent: word,
        spellTyped: fullLetters,
        spellFilledCount: fullLetters.length,
        spellInputValue: cleanTyped,
        spellInputInstances: [{ id: `spell_input_${this.spellInputSeq}` }],
        spellInputMaxlength: maxUserLetters,
        spellCells: this.buildSpellCells(word, fullLetters),
      });
    }
    this.setData(patch);
  },

  applySpellTyping(value) {
    const word = this.data.spellCurrent;
    if (!word) return;
    const maxUserLetters = Math.max(0, word.letterCount - (word.spellHintLetter ? 1 : 0));
    const cleanTyped = normalizeSpellingInput(value).slice(0, maxUserLetters);
    const fullLetters = (word.spellHintLetter || "") + cleanTyped;
    this.setData({
      spellTyped: fullLetters,
      spellFilledCount: fullLetters.length,
      spellCells: this.buildSpellCells(word, fullLetters),
    });
  },

  onConfettiChange(e) {
    const confettiEnabled = Boolean(e.detail.value);
    writeStorage(SPELL_CONFETTI_STORAGE_KEY, confettiEnabled);
    this.setData({ confettiEnabled });
  },

  clearConfettiTimer() {
    if (this.confettiTimer) {
      clearTimeout(this.confettiTimer);
      this.confettiTimer = null;
    }
  },

  triggerSpellConfetti() {
    if (!this.data.confettiEnabled) return;
    this.clearConfettiTimer();
    this.setData({ confettiShow: true });
    this.confettiTimer = setTimeout(() => {
      this.confettiTimer = null;
      this.setData({ confettiShow: false });
    }, 1900);
  },

  syncSpellProgress() {
    const total = this.data.spellWords.length;
    const position = total ? Math.min(this.data.spellIndex + 1, total) : 0;
    const completed = Math.min(this.data.spellIndex, total);
    this.setData({
      spellPosition: position,
      spellSessionTotal: total,
      spellProgressPercent: total ? Math.round(completed / total * 100) : 100,
    });
  },

  presentSpellWord(words, nextIndex, statsPatch) {
    const sessionDone = nextIndex >= words.length;
    const spellCurrent = sessionDone ? null : words[nextIndex];
    const patch = Object.assign({
      spellWords: words,
      spellCurrent,
      spellIndex: nextIndex,
      spellDone: sessionDone,
      spellPhase: "input",
      spellCorrect: false,
      spellReviewing: false,
      spellFeedbackHint: "",
      spellInputFocus: false,
    }, statsPatch || {});
    this.stopPronunciation();
    this.setData(patch, () => {
      this.syncSpellProgress();
      if (!sessionDone) {
        this.refreshSpellInputState("", true);
        this.prefetchAudioAhead(words, nextIndex);
      } else if (typeof wx.vibrateShort === "function") {
        wx.vibrateShort({ type: "light" });
      }
      this.saveStudySession();
    });
  },

  submitSpelling() {
    const word = this.data.spellCurrent;
    if (!word || this.data.spellPhase !== "input" || this.data.spellReviewing) return;
    if (String(this.data.spellTyped || "").length < word.letterCount) {
      wx.showToast({ title: "先补全字母格再提交", icon: "none" });
      return;
    }
    const typedLetters = String(this.data.spellTyped || "");
    const caseMismatch = word.requiresCapital && !/^[A-Z]/.test(typedLetters);
    const correct = typedLetters.toLowerCase() === word.spellingLetters && !caseMismatch;
    if (!this.data.canReview || this.data.readOnly) {
      this.completeSpellSubmit(correct, false, null, caseMismatch);
      return;
    }
    this.setData({ spellReviewing: true, spellInputFocus: false });
    callCloud({
      type: "reviewVocabularyWord",
      data: {
        studentId: this.data.studentId,
        wordKey: word.key,
        mode: "spelling",
        correct,
      },
    }).then((res) => {
      const response = res.result || {};
      if (!response.success) throw new Error(response.message || "暂时无法保存学习结果");
      this.completeSpellSubmit(correct, true, response, caseMismatch);
    }).catch((err) => {
      console.error(err);
      wx.showToast({ title: getFriendlyCloudErrorMessage(err, "保存失败，请重试"), icon: "none" });
    }).finally(() => {
      this.setData({ spellReviewing: false });
    });
  },

  completeSpellSubmit(correct, saved, schedule, caseMismatch = false) {
    const word = this.data.spellCurrent;
    if (!word) return;
    const words = this.data.spellWords.slice();
    if (!correct) {
      const retryCount = Number(this.spellRetryCounts[word.key] || 0);
      if (retryCount < 1) {
        this.spellRetryCounts[word.key] = retryCount + 1;
        words.push(Object.assign({}, word, { isRetry: true }));
      }
    }
    const nextHint = this.formatNextReviewHint(schedule && schedule.nextReviewAtMs);
    const spellStats = {
      correct: Number(this.data.spellStats.correct || 0) + (correct ? 1 : 0),
      wrong: Number(this.data.spellStats.wrong || 0) + (correct ? 0 : 1),
      easy: Number(this.data.spellStats.easy || 0),
    };
    const fullCells = this.buildSpellCells(word, word.expectedCaseLetters || word.spellingLetters);
    this.setData({
      spellWords: words,
      spellCells: fullCells,
      spellPhase: "result",
      spellCorrect: correct,
      spellInputFocus: false,
      spellFeedbackHint: caseMismatch
        ? "句首字母需要大写，请对照正确拼写后再练一次"
        : nextHint || (correct ? "已安排下次复习" : "本轮后面再练一次"),
      spellStats,
    });
    this.saveStudySession();
    if (this.data.readOnly) {
      wx.showToast({ title: "预览作答，进度保持原状态", icon: "none" });
    }
    this.playSpellResultAudio(word);
    if (correct) {
      this.triggerSpellConfetti();
      if (typeof wx.vibrateShort === "function") wx.vibrateShort({ type: "light" });
    }
  },

  revealSpellAnswer() {
    const word = this.data.spellCurrent;
    if (!word || this.data.spellPhase !== "input" || this.data.spellReviewing) return;
    const expectedLetters = word.expectedCaseLetters || word.spellingLetters;
    const fullCells = this.buildSpellCells(word, expectedLetters);
    this.setData({
      spellPhase: "revealed",
      spellTyped: expectedLetters,
      spellFilledCount: word.letterCount,
      spellCells: fullCells,
      spellInputFocus: false,
    });
    this.playSpellResultAudio(word);
  },

  nextSpellWord() {
    if (this.data.spellPhase === "input" || this.data.spellReviewing) return;
    this.presentSpellWord(this.data.spellWords, this.data.spellIndex + 1);
  },

  skipSpellWord() {
    const word = this.data.spellCurrent;
    if (!word || this.data.spellPhase !== "input" || this.data.spellReviewing) return;
    const words = this.data.spellWords.slice();
    const skipCount = Number(this.spellSkipCounts[word.key] || 0);
    if (words.length > 1 && skipCount < 2) {
      this.spellSkipCounts[word.key] = skipCount + 1;
      words.push(Object.assign({}, word, { isRetry: true }));
    }
    this.presentSpellWord(words, this.data.spellIndex + 1);
  },

  masterSpellWord() {
    this.saveSpellSelfRating("easy", "已标记为已掌握");
  },

  rateRevealedSpell(e) {
    if (this.data.spellPhase !== "revealed") return;
    const result = String(e.currentTarget.dataset.result || "");
    if (["forgot", "known", "easy"].indexOf(result) < 0) return;
    const feedback = { forgot: "已记下这次遗忘", known: "已按记住安排复习", easy: "已标记为已掌握" };
    this.saveSpellSelfRating(result, feedback[result]);
  },

  saveSpellSelfRating(result, successTitle) {
    const word = this.data.spellCurrent;
    if (!word || this.data.spellReviewing) return;
    if (this.data.readOnly || !this.data.canReview) {
      wx.showToast({ title: "预览选择，进度保持原状态", icon: "none" });
      this.finishSpellSelfRating(result);
      return;
    }
    this.setData({ spellReviewing: true, spellInputFocus: false });
    callCloud({
      type: "reviewVocabularyWord",
      data: {
        studentId: this.data.studentId,
        wordKey: word.key,
        result,
      },
    }).then((res) => {
      const response = res.result || {};
      if (!response.success) throw new Error(response.message || "暂时无法保存学习结果");
      wx.showToast({ title: successTitle, icon: "none" });
      this.finishSpellSelfRating(result);
    }).catch((err) => {
      console.error(err);
      wx.showToast({ title: getFriendlyCloudErrorMessage(err, "保存失败，请重试"), icon: "none" });
    }).finally(() => {
      this.setData({ spellReviewing: false });
    });
  },

  finishSpellSelfRating(result) {
    const word = this.data.spellCurrent;
    if (!word) return;
    const words = this.data.spellWords.slice();
    if (result === "forgot") {
      const retryCount = Number(this.spellRetryCounts[word.key] || 0);
      if (retryCount < 1) {
        this.spellRetryCounts[word.key] = retryCount + 1;
        words.push(Object.assign({}, word, { isRetry: true }));
      }
    }
    const spellStats = {
      correct: Number(this.data.spellStats.correct || 0),
      wrong: Number(this.data.spellStats.wrong || 0) + (result === "forgot" ? 1 : 0),
      easy: Number(this.data.spellStats.easy || 0) + (result === "easy" ? 1 : 0),
    };
    this.presentSpellWord(words, this.data.spellIndex + 1, { spellStats });
  },

  loadSession() {
    if (!this.data.studentId) {
      this.setData({ loading: false, message: "缺少学生信息" });
      return;
    }
    this.setData({ loading: true, message: "" });
    callCloud({
      type: "getVocabularyData",
      data: {
        studentId: this.data.studentId,
        previewStudentId: this.data.previewStudentId,
        mode: this.data.mode,
        browseTab: "today",
        offset: 0,
        limit: MAX_SESSION_WORDS,
      },
    }).then((res) => {
      const result = res.result || {};
      if (!result.success) throw new Error(result.message || "暂时无法准备今日单词");
      const role = String(result.role || "");
      const readOnly = Boolean(result.readOnly || role === "teacher");
      const sourceWords = this.buildPlannedStudyQueue(result, MAX_SESSION_WORDS) || (result.todayWords || []);
      const plannedWords = sourceWords
        .filter((item) => item && item.word)
        .slice(0, MAX_SESSION_WORDS)
        .map((item, index) => this.prepareWord(item, index));
      const reviewedFallback = !plannedWords.length
        ? (result.todayReviewedWords || []).slice(0, MAX_SESSION_WORDS).map((item, index) => this.prepareWord(item, index))
        : [];
      const words = plannedWords.length ? plannedWords : reviewedFallback;
      this.retryCounts = {};
      this.audioSessionLoaded = true;
      this.setData({
        loading: false,
        student: result.student || null,
        readOnly,
        canReview: role === "student" && !readOnly,
        words,
        currentIndex: 0,
        currentWord: words[0] || null,
        answerShown: false,
        sessionDone: !words.length,
        resultCounts: { forgot: 0, hard: 0, known: 0, easy: 0 },
        message: "",
      }, () => {
        this.syncProgress();
        this.prefetchAudioAhead(words, 0);
        this.saveStudySession();
      });
    }).catch((err) => {
      console.error(err);
      this.setData({
        loading: false,
        message: err.message || "暂时无法准备今日单词",
      });
    });
  },

  prepareWord(item, index) {
    const source = item || {};
    const unitId = String(source.unitId || "");
    let memoryPrompt = "先读英文，在心里说出中文意思。";
    if (unitId === "letters") memoryPrompt = "先听字母名，再大声读两遍。";
    if (unitId.indexOf("numbers") === 0) memoryPrompt = "先看数字，再试着说出英文。";
    return {
      key: String(source.key || source.word || index),
      word: String(source.word || "待确认"),
      meaning: String(source.meaning || "释义待确认"),
      partOfSpeech: String(source.partOfSpeech || ""),
      levelLabel: String(source.levelLabel || ""),
      unitLabel: String(source.unitLabel || ""),
      unitId,
      sourceLabel: String(source.sourceLabel || "基础词库"),
      reviewedToday: source.reviewedToday === true,
      reviewCount: Math.max(0, Number(source.reviewCount) || 0),
      pronunciationFileId: String(source.pronunciationFileId || ""),
      pronunciationUrl: String(source.pronunciationUrl || ""),
      pronunciationStartMs: Math.max(0, Number(source.pronunciationStartMs) || 0),
      pronunciationDurationMs: Math.max(0, Number(source.pronunciationDurationMs) || 0),
      pronunciationDirectFileId: String(source.pronunciationDirectFileId || ""),
      pronunciationDirectUrl: String(source.pronunciationDirectUrl || ""),
      pronunciationDirectDurationMs: Math.max(0, Number(source.pronunciationDirectDurationMs) || 0),
      memoryPrompt,
      isRetry: source.isRetry === true,
    };
  },

  syncProgress() {
    const total = this.data.words.length;
    const position = total ? Math.min(this.data.currentIndex + 1, total) : 0;
    const completed = Math.min(this.data.currentIndex, total);
    this.setData({
      sessionPosition: position,
      sessionTotal: total,
      progressPercent: total ? Math.round(completed / total * 100) : 100,
    });
  },

  prefetchAudioAhead(words, currentIndex) {
    const startIndex = Math.max(0, Number(currentIndex) || 0);
    const candidates = (Array.isArray(words) ? words : [])
      .slice(startIndex, startIndex + AUDIO_PREFETCH_AHEAD);
    const audioCandidates = [];
    candidates.forEach((word) => {
      audioCandidates.push(word);
      if (word.examplePronunciationFileId && word.examplePronunciationDurationMs) {
        audioCandidates.push({
          key: `${word.key}:example`,
          pronunciationDirectFileId: word.examplePronunciationFileId,
          pronunciationDirectUrl: word.examplePronunciationUrl,
          pronunciationDirectDurationMs: word.examplePronunciationDurationMs,
        });
      }
    });
    if (!audioCandidates.length) return Promise.resolve(null);
    const prefetchKey = audioCandidates.map((word) => [
      word.key,
      word.pronunciationDirectFileId || "",
      word.pronunciationFileId || "",
    ].join(":")).join("|");
    if (prefetchKey === this.lastAudioPrefetchKey && this.audioPrefetchPromise) {
      return this.audioPrefetchPromise;
    }
    this.lastAudioPrefetchKey = prefetchKey;
    const generation = Number(this.audioPrefetchGeneration || 0) + 1;
    this.audioPrefetchGeneration = generation;
    if (this.pageActive && this.data.studyMode === "audio") {
      this.setData({
        audioPreloadState: "loading",
        audioPreloadLabel: "正在提前准备当前和后续读音…",
      });
    }
    this.audioPrefetchPromise = prefetchVocabularyAudio(audioCandidates, {
      concurrency: 1,
      includeFallback: true,
      maxFallbackFiles: 1,
    }).then((summary) => {
      if (generation !== this.audioPrefetchGeneration || !this.pageActive) return summary;
      const ready = summary && summary.requested > 0 && summary.failed === 0;
      if (this.data.studyMode === "audio") {
        this.setData({
          audioPreloadState: ready ? "ready" : "partial",
          audioPreloadLabel: ready
            ? "当前读音已提前准备"
            : "部分读音会在播放时继续加载",
        });
      }
      return summary;
    }).catch((error) => {
      console.warn("prefetch study vocabulary audio failed", error);
      if (generation === this.audioPrefetchGeneration && this.pageActive && this.data.studyMode === "audio") {
        this.setData({
          audioPreloadState: "partial",
          audioPreloadLabel: "读音会在播放时继续加载",
        });
      }
      return null;
    });
    return this.audioPrefetchPromise;
  },

  revealAnswer() {
    if (!this.data.currentWord || this.data.reviewing) return;
    this.setData({ answerShown: true });
  },

  rateWord(e) {
    const result = String(e.currentTarget.dataset.result || "");
    const word = this.data.currentWord;
    if (!word || this.data.reviewing || ["forgot", "hard", "known", "easy"].indexOf(result) < 0) return;
    if (!this.data.answerShown) {
      wx.showToast({ title: "请先查看答案", icon: "none" });
      return;
    }
    if (this.data.readOnly) {
      this.finishRating(result, word, false, null);
      return;
    }
    if (!this.data.canReview) return;
    this.setData({ reviewing: true });
    callCloud({
      type: "reviewVocabularyWord",
      data: {
        studentId: this.data.studentId,
        wordKey: word.key,
        mode: "audio",
        result,
      },
    }).then((res) => {
      const response = res.result || {};
      if (!response.success) throw new Error(response.message || "暂时无法保存学习结果");
      this.finishRating(result, word, true, response);
    }).catch((err) => {
      console.error(err);
      wx.showToast({ title: getFriendlyCloudErrorMessage(err, "保存失败，请重试"), icon: "none" });
    }).finally(() => {
      this.setData({ reviewing: false });
    });
  },

  finishRating(result, word, saved, schedule) {
    const resultCounts = Object.assign({}, this.data.resultCounts, {
      [result]: Number(this.data.resultCounts[result] || 0) + 1,
    });
    const words = this.data.words.slice();
    const shouldRetry = (result === "forgot" || result === "hard")
      && Number(this.retryCounts[word.key] || 0) < 1;
    if (shouldRetry) {
      this.retryCounts[word.key] = Number(this.retryCounts[word.key] || 0) + 1;
      words.push(Object.assign({}, word, { isRetry: true }));
    }
    const nextIndex = this.data.currentIndex + 1;
    const sessionDone = nextIndex >= words.length;
    const scheduleHint = this.formatNextReviewHint(schedule && schedule.nextReviewAtMs);
    const feedback = {
      forgot: scheduleHint || "本轮后面再见一次",
      hard: scheduleHint || "已缩短复习间隔",
      known: scheduleHint || "已安排下次复习",
      easy: scheduleHint || "已降低出现频率",
    };
    wx.showToast({
      title: this.data.readOnly ? "预览选择，进度保持原状态" : feedback[result],
      icon: "none",
    });
    this.stopPronunciation();
    this.setData({
      words,
      currentIndex: nextIndex,
      currentWord: sessionDone ? null : words[nextIndex],
      answerShown: false,
      sessionDone,
      resultCounts,
      reviewing: false,
    }, () => {
      this.syncProgress();
      if (!sessionDone) this.prefetchAudioAhead(words, nextIndex);
      this.saveStudySession();
    });
    if (saved && sessionDone && typeof wx.vibrateShort === "function") {
      wx.vibrateShort({ type: "light" });
    }
  },

  formatNextReviewHint(nextReviewAtMs) {
    const target = Number(nextReviewAtMs || 0);
    if (!target) return "";
    const remainingMs = Math.max(0, target - Date.now());
    if (remainingMs < 60 * 60 * 1000) {
      return `${Math.max(1, Math.ceil(remainingMs / 60000))} 分钟后复习`;
    }
    if (remainingMs < 24 * 60 * 60 * 1000) {
      return `${Math.max(1, Math.ceil(remainingMs / 3600000))} 小时后复习`;
    }
    const days = Math.max(1, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));
    return days === 1 ? "明天复习" : `${days} 天后复习`;
  },

  initPronunciationPlayer() {
    if (this.pronunciationPlayer) return;
    this.pronunciationPlayer = createVocabularyAudioPlayer({
      timeoutMs: 8000,
      onStateChange: ({ state, wordKey }) => {
        if (!this.data) return;
        if (state === "loading" || state === "waiting") {
          this.setData({ audioLoadingWordKey: wordKey, playingWordKey: "" });
          return;
        }
        if (state === "playing") {
          this.setData({ audioLoadingWordKey: "", playingWordKey: wordKey });
          return;
        }
        this.setData({ audioLoadingWordKey: "", playingWordKey: "" });
      },
      onError: (error) => {
        console.error("pronunciation playback failed", error);
        wx.showToast({ title: "发音加载失败，请检查网络后重试", icon: "none" });
      },
    });
  },

  stopPronunciation() {
    if (this.pronunciationPlayer) this.pronunciationPlayer.stop();
  },

  playPronunciation() {
    this.playWordAudio(this.data.currentWord, false);
  },

  playSpellPronunciation() {
    this.playWordAudio(this.data.spellCurrent, false);
  },

  playSpellExample() {
    const word = this.data.spellCurrent;
    if (!word) return;
    this.initPronunciationPlayer();
    this.pronunciationPlayer.play({
      wordKey: `${word.key}:example`,
      directUrl: word.examplePronunciationUrl,
      directFileId: word.examplePronunciationFileId,
      directDurationMs: word.examplePronunciationDurationMs,
    });
  },

  playSpellResultAudio(word) {
    if (word && word.examplePronunciationDurationMs && (word.examplePronunciationUrl || word.examplePronunciationFileId)) {
      this.playSpellExample();
      return;
    }
    this.playWordAudio(word, true);
  },

  playWordAudio(word, silent) {
    if (!word) return;
    const hasDirectAudio = word.pronunciationDirectDurationMs
      && (word.pronunciationDirectUrl || word.pronunciationDirectFileId);
    const hasFallbackAudio = word.pronunciationDurationMs
      && (word.pronunciationUrl || word.pronunciationFileId);
    if (!hasDirectAudio && !hasFallbackAudio) {
      if (!silent) wx.showToast({ title: "这个词暂时没有可播放的读音", icon: "none" });
      return;
    }
    this.initPronunciationPlayer();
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

  goAudioStudy() {
    if (this.data.studyMode !== "audio") {
      this.switchStudyMode({ currentTarget: { dataset: { mode: "audio" } } });
    }
  },

  goChallenge() {
    const query = ["scope=smart"];
    if (this.data.studentId) query.push(`studentId=${encodeURIComponent(this.data.studentId)}`);
    if (this.data.previewStudentId) query.push(`previewStudentId=${encodeURIComponent(this.data.previewStudentId)}`);
    if (this.data.mode) query.push(`mode=${encodeURIComponent(this.data.mode)}`);
    wx.redirectTo({
      url: `/pages/vocabulary-challenge/index?${query.join("&")}`,
    });
  },

  goVocabularyHome() {
    const query = [];
    if (this.data.studentId) query.push(`studentId=${encodeURIComponent(this.data.studentId)}`);
    if (this.data.previewStudentId) query.push(`previewStudentId=${encodeURIComponent(this.data.previewStudentId)}`);
    if (this.data.mode) query.push(`mode=${encodeURIComponent(this.data.mode)}`);
    wx.redirectTo({
      url: `/pages/vocabulary/index?${query.join("&")}`,
    });
  },
});
