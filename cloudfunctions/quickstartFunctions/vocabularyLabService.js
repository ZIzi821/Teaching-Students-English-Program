const vocabulary = require("./vocabulary");
const vocabularyLab = require("./vocabularyLab");
const englishMemoryScheduler = require("./englishMemoryScheduler");
const PHRASES = require("./data/vocabulary-phrases.json");
const ARTICLES = require("./data/vocabulary-articles.json");
const AUDIO_MANIFEST = require("./data/vocabulary-audio-v2.json");
const AUDIO_BY_KEY = new Map((AUDIO_MANIFEST.items || []).map((item) => [String(item.audioKey || ""), item]));

const createVocabularyLabService = ({
  db,
  cloud,
  attachVocabularyAudioUrls,
  createError,
  createOneCollection,
  ensureStudentAccess,
  getIdentity,
  getOptionalTransactionDocument,
  getVocabularyDailyStatsId,
  getVocabularyLibrary,
  loadAllStudentDocuments,
  runTransaction,
  sanitizeStudent,
}) => {
  const loadAudioUrlMap = async (audioKeys) => {
    const entries = audioKeys.map((key) => AUDIO_BY_KEY.get(key)).filter(Boolean);
    const fileIds = Array.from(new Set(entries.map((item) => String(item.fileId || "")).filter(Boolean)));
    const urlByFileId = new Map();
    for (let offset = 0; offset < fileIds.length; offset += 50) {
      try {
        const res = await cloud.getTempFileURL({ fileList: fileIds.slice(offset, offset + 50) });
        (res.fileList || []).filter((item) => item && item.status === 0 && item.fileID && item.tempFileURL)
          .forEach((item) => urlByFileId.set(String(item.fileID), String(item.tempFileURL)));
      } catch (err) {
        console.error("get vocabulary lab audio urls failed", err);
      }
    }
    return urlByFileId;
  };

  const audioFields = (audioKey, prefix, urlByFileId) => {
    const entry = AUDIO_BY_KEY.get(audioKey) || {};
    return {
      [`${prefix}FileId`]: String(entry.fileId || ""),
      [`${prefix}CloudPath`]: String(entry.cloudPath || ""),
      [`${prefix}DurationMs`]: Math.max(0, Number(entry.durationMs) || 0),
      [`${prefix}Url`]: urlByFileId.get(String(entry.fileId || "")) || "",
    };
  };

  const resolveViewer = async (data = {}) => {
    const identity = await getIdentity();
    if (identity.role === "guest") throw createError("PERMISSION_DENIED", "请先绑定学习账号");
    const studentId = identity.role === "student" && identity.student
      ? String(identity.student._id)
      : String(data.studentId || data.previewStudentId || "").trim();
    if (!studentId) throw createError("INVALID_STUDENT", "学生信息不完整，请返回后重试");
    if (identity.role === "student" && (!identity.student || identity.student._id !== studentId)) {
      throw createError("PERMISSION_DENIED", "请使用当前学生账号学习");
    }
    await ensureStudentAccess(studentId);
    const studentRes = await db.collection("students").doc(studentId).get();
    if (!studentRes.data) throw createError("INVALID_STUDENT", "学生不存在或已删除");
    if (studentRes.data.vocabularyEnabled !== true) {
      throw createError("VOCABULARY_DISABLED", "背单词功能尚未开启");
    }
    return {
      identity,
      student: studentRes.data,
      role: identity.role,
      readOnly: identity.role !== "student" || data.mode === "teacherPreview",
    };
  };

  const getSettings = (student) => vocabulary.normalizeVocabularySettings(
    student.vocabularySettings,
    getVocabularyLibrary(),
    student
  );

  const getPhrasePractice = async (event) => {
    const data = event.data || {};
    const viewer = await resolveViewer(data);
    const progressItems = await loadAllStudentDocuments("vocabularyProgress", viewer.student._id);
    const scope = vocabularyLab.PHRASE_SCOPES.includes(data.scope) ? data.scope : "smart";
    const category = vocabularyLab.PHRASE_CATEGORIES.some((item) => item.value === data.category)
      ? data.category
      : "all";
    const plan = vocabularyLab.buildPhrasePlan({
      phrases: PHRASES,
      progressItems,
      settings: getSettings(viewer.student),
      scope,
      category,
      studentId: viewer.student._id,
      learningDay: vocabulary.getLearningDay(Date.now()),
      nowMs: Date.now(),
      limit: 12,
    });
    const audioKeys = plan.items.flatMap((item) => [`phrase-answer:${item.id}`, `phrase-sentence:${item.id}`]);
    const urlByFileId = await loadAudioUrlMap(audioKeys);
    return {
      success: true,
      role: viewer.role,
      readOnly: viewer.readOnly,
      student: sanitizeStudent(viewer.student, false),
      categories: vocabularyLab.PHRASE_CATEGORIES,
      plan: Object.assign({}, plan, {
        items: plan.items.map((item) => ({
          id: item.id,
          answer: item.answer,
          category: item.category,
          categoryLabel: (vocabularyLab.PHRASE_CATEGORIES.find((entry) => entry.value === item.category) || {}).label || "短语",
          sentence: item.sentence,
          translation: item.translation,
          options: item.options,
          reviewCount: item.reviewCount,
          isDue: item.isDue,
          nextReviewAtMs: item.nextReviewAtMs,
          ...audioFields(`phrase-answer:${item.id}`, "answerAudio", urlByFileId),
          ...audioFields(`phrase-sentence:${item.id}`, "sentenceAudio", urlByFileId),
        })),
      }),
    };
  };

  const reviewPhrase = async (event) => {
    const data = event.data || {};
    const viewer = await resolveViewer(data);
    if (viewer.readOnly) throw createError("PERMISSION_DENIED", "当前为老师预览，练习结果保持原状态");
    const phrase = PHRASES.find((item) => item.id === String(data.phraseId || ""));
    if (!phrase || !phrase.audiences.includes(vocabularyLab.getAudience(getSettings(viewer.student)))) {
      throw createError("INVALID_VOCABULARY_PHRASE", "这道短语题不在当前学习范围内");
    }
    const selected = String(data.selected || "").trim();
    if (!phrase.options.includes(selected)) {
      throw createError("INVALID_VOCABULARY_PHRASE", "请选择一个有效答案");
    }
    const correct = selected === phrase.answer;
    const studentId = viewer.student._id;
    const nowMs = Date.now();
    const learningDay = vocabulary.getLearningDay(nowMs);
    const progressId = vocabularyLab.getPhraseProgressId(studentId, phrase.id);
    const dailyStatsId = getVocabularyDailyStatsId(studentId, learningDay);
    await Promise.all([
      createOneCollection("vocabularyProgress"),
      createOneCollection("vocabularyDailyStats"),
    ]);
    const progress = await runTransaction(async (transaction) => {
      const progressRef = transaction.collection("vocabularyProgress").doc(progressId);
      const statsRef = transaction.collection("vocabularyDailyStats").doc(dailyStatsId);
      const studentRef = transaction.collection("students").doc(studentId);
      const [existing, dailyStats, currentStudentRes] = await Promise.all([
        getOptionalTransactionDocument(progressRef),
        getOptionalTransactionDocument(statsRef),
        studentRef.get(),
      ]);
      const currentStudent = currentStudentRes && currentStudentRes.data;
      if (!currentStudent || currentStudent.vocabularyEnabled !== true) {
        throw createError("VOCABULARY_DISABLED", "背单词功能尚未开启");
      }
      const next = vocabularyLab.buildPhraseProgress(existing, {
        phraseId: phrase.id,
        correct,
        memoryFactor: englishMemoryScheduler.getStudentMemoryFactor(currentStudent),
        targetRetention: englishMemoryScheduler.getStudentTargetRetention(currentStudent),
      }, nowMs);
      const updateData = Object.assign({}, next, {
        studentId,
        wordKey: `phrase:${phrase.id}`,
        entryType: "phrase",
        phraseId: phrase.id,
        lastReviewedAt: db.serverDate(),
        updatedAt: db.serverDate(),
      });
      if (existing) await progressRef.update({ data: updateData });
      else {
        await progressRef.set({
          data: Object.assign({}, updateData, { createdAt: db.serverDate() }),
        });
      }
      const phraseReviewedIds = Array.isArray(dailyStats && dailyStats.phraseReviewedIds)
        ? dailyStats.phraseReviewedIds.slice()
        : [];
      if (!phraseReviewedIds.includes(phrase.id)) phraseReviewedIds.push(phrase.id);
      const statsData = {
        studentId,
        learningDay,
        dailyGoal: getSettings(currentStudent).dailyGoal,
        phraseReviewedIds,
        phraseActionCount: Math.max(0, Number(dailyStats && dailyStats.phraseActionCount) || 0) + 1,
        phraseCorrectCount: Math.max(0, Number(dailyStats && dailyStats.phraseCorrectCount) || 0) + (correct ? 1 : 0),
        phraseWrongCount: Math.max(0, Number(dailyStats && dailyStats.phraseWrongCount) || 0) + (correct ? 0 : 1),
        updatedAt: db.serverDate(),
      };
      if (dailyStats) await statsRef.update({ data: statsData });
      else await statsRef.set({ data: Object.assign({}, statsData, { createdAt: db.serverDate() }) });
      return next;
    });
    const urlByFileId = await loadAudioUrlMap([`phrase-sentence:${phrase.id}`]);
    return {
      success: true,
      phraseId: phrase.id,
      correct,
      correctPhrase: phrase.answer,
      fullSentence: phrase.sentence.replace("____", phrase.answer),
      translation: phrase.translation,
      nextReviewAtMs: progress.nextReviewAtMs,
      ...audioFields(`phrase-sentence:${phrase.id}`, "sentenceAudio", urlByFileId),
    };
  };

  const decorateArticle = async (article, student) => {
    const view = vocabulary.buildVocabularyView({
      library: getVocabularyLibrary(),
      settings: getSettings(student),
      mistakes: [],
      progressItems: [],
      isTeacher: false,
      student,
    });
    const focusKeys = new Set(article.focusWordKeys || []);
    const focusWords = view.words.filter((word) => focusKeys.has(word.key)).map((word) => ({
      key: word.key,
      word: word.word,
      meaning: word.meaning,
      partOfSpeech: word.partOfSpeech,
      pronunciationFileId: word.pronunciationFileId,
      pronunciationStartMs: word.pronunciationStartMs,
      pronunciationDurationMs: word.pronunciationDurationMs,
      pronunciationDirectFileId: word.pronunciationDirectFileId,
      pronunciationDirectDurationMs: word.pronunciationDirectDurationMs,
    }));
    const attached = await attachVocabularyAudioUrls({ words: focusWords });
    const audioKeys = article.paragraphs.map((_, index) => `article:${article.id}:p${index + 1}`);
    const urlByFileId = await loadAudioUrlMap(audioKeys);
    return Object.assign({}, article, {
      wordCount: article.paragraphs.reduce((sum, paragraph) => (
        sum + String(paragraph.text || "").trim().split(/\s+/).filter(Boolean).length
      ), 0),
      paragraphs: article.paragraphs.map((paragraph, index) => Object.assign({}, paragraph,
        audioFields(`article:${article.id}:p${index + 1}`, "audio", urlByFileId)
      )),
      focusWords: attached.words || [],
    });
  };

  const getDailyArticle = async (event) => {
    const data = event.data || {};
    const viewer = await resolveViewer(data);
    const article = vocabularyLab.selectDailyArticle({
      articles: ARTICLES,
      settings: getSettings(viewer.student),
      articleId: String(data.articleId || ""),
      studentId: viewer.student._id,
      learningDay: vocabulary.getLearningDay(Date.now()),
    });
    if (!article) throw createError("VOCABULARY_ARTICLE_EMPTY", "当前词库暂时没有匹配的文章");
    return {
      success: true,
      role: viewer.role,
      readOnly: viewer.readOnly,
      student: sanitizeStudent(viewer.student, false),
      article: await decorateArticle(article, viewer.student),
      alternatives: ARTICLES.filter((item) => (
        item.audience === article.audience && item.id !== article.id
      )).map((item) => ({ id: item.id, title: item.title, topic: item.topic })),
    };
  };

  const completeArticle = async (event) => {
    const data = event.data || {};
    const viewer = await resolveViewer(data);
    if (viewer.readOnly) throw createError("PERMISSION_DENIED", "当前为老师预览，阅读记录保持原状态");
    const article = ARTICLES.find((item) => item.id === String(data.articleId || ""));
    if (!article || article.audience !== vocabularyLab.getAudience(getSettings(viewer.student))) {
      throw createError("INVALID_VOCABULARY_ARTICLE", "这篇文章不在当前学习范围内");
    }
    const studentId = viewer.student._id;
    const nowMs = Date.now();
    const learningDay = vocabulary.getLearningDay(nowMs);
    const dailyStatsId = getVocabularyDailyStatsId(studentId, learningDay);
    await createOneCollection("vocabularyDailyStats");
    const result = await runTransaction(async (transaction) => {
      const statsRef = transaction.collection("vocabularyDailyStats").doc(dailyStatsId);
      const dailyStats = await getOptionalTransactionDocument(statsRef);
      const articleReadIds = Array.isArray(dailyStats && dailyStats.articleReadIds)
        ? dailyStats.articleReadIds.slice()
        : [];
      const alreadyRead = articleReadIds.includes(article.id);
      if (!alreadyRead) articleReadIds.push(article.id);
      const statsData = {
        studentId,
        learningDay,
        dailyGoal: getSettings(viewer.student).dailyGoal,
        articleReadIds,
        articleReadCount: articleReadIds.length,
        articleLastReadAtMs: nowMs,
        updatedAt: db.serverDate(),
      };
      if (dailyStats) await statsRef.update({ data: statsData });
      else await statsRef.set({ data: Object.assign({}, statsData, { createdAt: db.serverDate() }) });
      return { alreadyRead, articleReadCount: articleReadIds.length };
    });
    return Object.assign({ success: true, articleId: article.id }, result);
  };

  const getLearningDashboard = async (event) => {
    const data = event.data || {};
    const viewer = await resolveViewer(data);
    const [dailyStats, quizSessions] = await Promise.all([
      loadAllStudentDocuments("vocabularyDailyStats", viewer.student._id),
      loadAllStudentDocuments("vocabularyQuizSessions", viewer.student._id),
    ]);
    return {
      success: true,
      role: viewer.role,
      readOnly: viewer.readOnly,
      student: sanitizeStudent(viewer.student, false),
      dashboard: vocabularyLab.buildLearningDashboard({ dailyStats, quizSessions, nowMs: Date.now(), weeks: 12 }),
    };
  };

  return {
    completeArticle,
    getDailyArticle,
    getLearningDashboard,
    getPhrasePractice,
    reviewPhrase,
  };
};

module.exports = {
  createVocabularyLabService,
};
