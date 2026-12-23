const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { loadSandboxCloud } = require("./sandbox-cloud");

const root = path.resolve(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");

const examplesData = require(path.join(root, "cloudfunctions", "quickstartFunctions", "data", "word-examples.json"));
const wordExamples = require(path.join(root, "cloudfunctions", "quickstartFunctions", "wordExamples"));
const vocabulary = require(path.join(root, "cloudfunctions", "quickstartFunctions", "vocabulary"));
const scheduler = require(path.join(root, "cloudfunctions", "quickstartFunctions", "englishMemoryScheduler"));

// 1. 词库唯一 key 例句全覆盖 + 挖空/泄露/格式检查
const library = vocabulary.loadVocabularyLibrary();
const uniqueKeys = Array.from(new Set(library.words.map((item) => item.key)));
assert(uniqueKeys.length > 0, "当前词库不能为空");
assert.strictEqual(Object.keys(examplesData).length, uniqueKeys.length, "例句库存在多余或重复 key");
uniqueKeys.forEach((key) => {
  const entry = examplesData[key];
  assert(entry && entry.s && entry.t, `缺少例句: ${key}`);
  assert.strictEqual((entry.s.match(/____/g) || []).length, 1, `例句挖空数量不为 1: ${key}`);
  assert(!/[()—]/.test(entry.s), `例句含括号或备注破折号: ${key}`);
  assert(entry.s.length <= 180, `例句过长: ${key}`);
  const letters = wordExamples.spellingLettersForAnswer(wordExamples.spellingAnswerForKey(key));
  assert(letters.length > 0, `拼写目标为空: ${key}`);
  const rest = entry.s.replace(/____/g, " ");
  wordExamples.spellingAnswerForKey(key).split(/[\s-]+/).filter(Boolean).forEach((token) => {
    const re = new RegExp(`(^|[^a-zA-Z])${token.replace(/'/g, "'")}([^a-zA-Z]|$)`, "i");
    assert(!re.test(rest), `例句泄露答案 ${token} (${key})`);
  });
});

// 2. 云函数源码接入点与事务封装数量约束
const backend = read("cloudfunctions", "quickstartFunctions", "index.js");
assert(backend.includes("wordExamples.attachExamples"), "getVocabularyData 未下发例句字段");
assert(backend.includes('data.mode === "spelling"'), "reviewVocabularyWord 缺少拼写判分模式");
assert(backend.includes("englishTargetRetention") && backend.includes("getStudentTargetRetention"));
assert.strictEqual(
  (backend.match(/runVocabularyReviewTransaction\(async \(transaction\)/g) || []).length,
  2,
  "复习事务封装调用数量应保持为 2"
);

// 3. 保留率对复习间隔的方向性：85% > 90% > 95%，默认 0.9 与显式 0.9 完全一致
assert.strictEqual(scheduler.getRetentionIntervalFactor(0.9), 1);
const first = scheduler.scheduleReview(null, "known", 1700000000000);
const secondAt = 1700000000000 + 2 * scheduler.DAY_MS;
const atDefault = scheduler.scheduleReview(first, "known", secondAt, {});
const atNinety = scheduler.scheduleReview(first, "known", secondAt, { targetRetention: 0.9 });
assert.strictEqual(atDefault.nextReviewAtMs, atNinety.nextReviewAtMs);
const at85 = scheduler.scheduleReview(first, "known", secondAt, { targetRetention: 0.85 });
const at95 = scheduler.scheduleReview(first, "known", secondAt, { targetRetention: 0.95 });
assert(at85.nextReviewAtMs > atNinety.nextReviewAtMs && atNinety.nextReviewAtMs > at95.nextReviewAtMs);

const flush = () => new Promise((resolve) => setImmediate(resolve));

const studyPageSource = read("miniprogram", "pages", "vocabulary-study", "index.js");
const studyPageWxml = read("miniprogram", "pages", "vocabulary-study", "index.wxml");
const studentDetailWxml = read("miniprogram", "pages", "student-detail", "index.wxml");
const studentDetailJs = read("miniprogram", "pages", "student-detail", "index.js");

assert(studyPageWxml.includes("拼写训练") && studyPageWxml.includes("听音回忆"));
assert(studyPageWxml.includes("查看答案") && studyPageWxml.includes("换一个") && studyPageWxml.includes("已掌握"));
assert(studentDetailWxml.includes("目标记忆保留率") && studentDetailWxml.includes("onTargetRetentionSelect"));
assert(studentDetailJs.includes("normalizeTargetRetention(form.targetRetention)"));

// 页面逻辑测试词项（模拟服务端下发后的结构：spellingAnswer 已按规则算好）
const serverWord = (key, spellingAnswer, meaning, reviewCount, sentence, translation) => ({
  key,
  word: key,
  spellingAnswer,
  spellingLetters: spellingAnswer.replace(/[^a-zA-Z]/g, "").toLowerCase(),
  meaning,
  reviewCount,
  exampleSentence: sentence,
  exampleTranslation: translation,
  partOfSpeech: "n.",
  levelLabel: "一年级上",
  pronunciationDurationMs: 0,
  pronunciationDirectDurationMs: 0,
});

const run = async () => {
  const smartItems = [
    serverWord("cat", "cat", "猫", 2, "A little kitten is a young ____. It likes warm milk.", "小猫喜欢温牛奶。"),
    serverWord("dog", "dog", "狗", 3, "The friendly ____ wags its tail at the gate.", "狗在门口摇尾巴。"),
    serverWord("bird", "bird", "鸟", 4, "A blue ____ sings in the tree every morning.", "鸟每天清晨在树上唱歌。"),
    serverWord("fish", "fish", "鱼", 1, "A gold ____ swims in a round glass bowl.", "金鱼在圆玻璃缸里游。"),
    serverWord("sun", "sun", "太阳", 2, "The bright ____ shines over the green hills.", "太阳照在青山上。"),
    serverWord("tree", "tree", "树", 1, "A tall green ____ stands beside our gate.", "大树立在门旁。"),
    serverWord("book", "book", "书", 0, "Open your story ____ to page ten.", "把故事书翻到第十页。"),
    serverWord("hot dog", "hot dog", "热狗", 0, "He bought a warm ____ with mustard.", "他买了一个抹芥末的热狗。"),
  ];

  const cloudCalls = [];
  const getDataResponses = [];
  const wxMock = {
    showToast() {},
    vibrateShort() {},
    getStorageSync: () => "",
    setStorageSync() {},
    cloud: {
      async callFunction(request) {
        const payload = request.data || {};
        if (payload.type === "getVocabularyData") return { result: getDataResponses.shift() };
        if (payload.type === "reviewVocabularyWord") {
          cloudCalls.push(payload.data);
          return { result: { success: true, nextReviewAtMs: Date.now() + 24 * 60 * 60 * 1000 } };
        }
        throw new Error(`Unexpected callCloud type: ${payload.type}`);
      },
    },
  };

  let definition = null;
  vm.runInNewContext(studyPageSource, {
    Page: (value) => { definition = value; },
    require: (modulePath) => {
      if (modulePath === "../../utils/vocabularyAudio") {
        return require(path.join(root, "miniprogram", "utils", "vocabularyAudio"));
      }
      if (modulePath === "../../utils/cloudError") {
        return require(path.join(root, "miniprogram", "utils", "cloudError"));
      }
      if (modulePath === "../../utils/cloud") return loadSandboxCloud(wxMock);
      if (modulePath === "../../utils/vocabularySession") {
        return require(path.join(root, "miniprogram", "utils", "vocabularySession"));
      }
      if (modulePath === "../../utils/wordLabel") {
        return require(path.join(root, "miniprogram", "utils", "wordLabel"));
      }
      throw new Error(`Unexpected page dependency: ${modulePath}`);
    },
    wx: wxMock,
    console: { log() {}, warn() {}, error() {} },
    setTimeout,
    clearTimeout,
  });
  assert(definition, "study page registered");

  const createInstance = (extraData) => Object.assign({}, definition, {
    data: Object.assign({}, JSON.parse(JSON.stringify(definition.data)), extraData || {}),
    setData(update, callback) {
      this.data = Object.assign({}, this.data, update);
      if (callback) callback();
    },
  });

  // 4.1 智能模式：3 复习 : 1 新词穿插，并读取 summary 统计
  const smartPage = createInstance({ studentId: "s-1", studyMode: "spelling", spellScope: "smart" });
  smartPage.pageActive = true;
  getDataResponses.push({
    success: true,
    role: "student",
    readOnly: false,
    student: { _id: "s-1", name: "测试学生" },
    todayWords: smartItems,
    summary: { learningCount: 6, masteredCount: 3 },
  });
  smartPage.loadSpellSession();
  await flush();
  await flush();
  assert.strictEqual(smartPage.data.spellLoading, false);
  assert.strictEqual(smartPage.data.canReview, true);
  assert.strictEqual(smartPage.data.spellWords.length, 8);
  assert.strictEqual(
    JSON.stringify(smartPage.data.spellWords.slice(0, 5).map((w) => w.key)),
    JSON.stringify(["cat", "dog", "bird", "book", "fish"])
  );
  assert.strictEqual(smartPage.data.spellSummaryInfo.learningCount, 6);

  // 4.2 首字母提示与字母格输入（hot dog -> 6 个字母格 + 1 个空格分隔符）
  const hotDogWord = smartPage.prepareSpellWord(smartItems[7], true, 7);
  assert.strictEqual(hotDogWord.spellingLetters, "hotdog");
  assert.strictEqual(hotDogWord.spellHintLetter, "h");
  smartPage.setData({ spellCurrent: hotDogWord, spellIndex: 0, spellPhase: "input", spellInputFocus: true });
  smartPage.refreshSpellInputState("");
  assert.strictEqual(smartPage.data.spellTyped, "h");
  assert.strictEqual(smartPage.data.spellInputMaxlength, 5);
  assert.strictEqual(smartPage.data.spellCells.filter((c) => !c.fixed).length, 6);
  assert.strictEqual(smartPage.data.spellCells.filter((c) => c.fixed).length, 1);
  smartPage.onSpellInput({ detail: { value: "otdog" } });
  assert.strictEqual(smartPage.data.spellTyped, "hotdog");
  assert.strictEqual(smartPage.data.spellInputValue, "", "Typing must not overwrite native input value and reset caps-lock state");
  assert.strictEqual(smartPage.data.spellInputFocus, true, "打字过程中保持键盘焦点不丢");

  // 4.3 提交正确 -> 写 mode=spelling correct=true，进入 result 并触发彩带
  smartPage.submitSpelling();
  await flush();
  await flush();
  assert.strictEqual(cloudCalls.length, 1);
  assert.strictEqual(cloudCalls[0].mode, "spelling");
  assert.strictEqual(cloudCalls[0].correct, true);
  assert.strictEqual(smartPage.data.spellPhase, "result");
  assert.strictEqual(smartPage.data.spellCorrect, true);
  assert.strictEqual(smartPage.data.confettiShow, true);
  smartPage.clearConfettiTimer();

  // 4.4 下一个 -> 拼错重练排末尾，每个词只重练一次
  smartPage.nextSpellWord();
  assert.strictEqual(smartPage.data.spellPhase, "input");
  assert.strictEqual(smartPage.data.spellIndex, 1);
  const wrongWord = smartPage.data.spellCurrent; // dog, 3 个字母
  const wordsBeforeWrong = smartPage.data.spellWords.length;
  smartPage.setData({ spellCurrent: wrongWord, spellTyped: "xxx", spellInputValue: "xxx", spellPhase: "input", spellReviewing: false });
  smartPage.submitSpelling();
  await flush();
  await flush();
  assert.strictEqual(cloudCalls[1].correct, false);
  assert.strictEqual(smartPage.data.spellWords.length, wordsBeforeWrong + 1, "拼错词追加到本轮末尾");
  assert.strictEqual(smartPage.data.spellWords[smartPage.data.spellWords.length - 1].isRetry, true);

  // 4.5 查看答案 -> 自评走原 result 参数（不带 mode=spelling）
  smartPage.nextSpellWord();
  assert.strictEqual(smartPage.data.spellPhase, "input");
  smartPage.revealSpellAnswer();
  assert.strictEqual(smartPage.data.spellPhase, "revealed");
  smartPage.rateRevealedSpell({ currentTarget: { dataset: { result: "known" } } });
  await flush();
  await flush();
  const lastCall = cloudCalls[cloudCalls.length - 1];
  assert.strictEqual(lastCall.result, "known");
  assert.strictEqual(lastCall.mode, undefined, "自评保持原接口参数");

  // 4.6 换一个不写学习记录
  const callsBeforeSkip = cloudCalls.length;
  smartPage.skipSpellWord();
  assert.strictEqual(cloudCalls.length, callsBeforeSkip, "换一个不调用写接口");

  // 4.7 老师预览只本地反馈，不调用写接口
  const previewWord = smartPage.prepareSpellWord(smartItems[0], false, 0);
  const previewPage = createInstance({
    studentId: "s-1",
    studyMode: "spelling",
    readOnly: true,
    canReview: false,
    spellCurrent: previewWord,
    spellWords: [previewWord],
    spellIndex: 0,
    spellPhase: "input",
  });
  previewPage.setData({ spellTyped: "cat", spellPhase: "input" });
  previewPage.submitSpelling();
  await flush();
  assert.strictEqual(previewPage.data.spellPhase, "result", "教师预览本地展示作答结果");
  assert.strictEqual(cloudCalls.length, callsBeforeSkip, "教师预览不调用写接口");

  // 4.8 句首大写强校验：字母 A 与句首单词小写判错，首字母大写判对，输入不被强制转小写
  const letterItem = Object.assign(
    serverWord("letter-a", "A", "字母 A", 1, "____ is the first letter of the English alphabet.", ""),
    { unitId: "letters", partOfSpeech: "字母" }
  );
  const letterPage = createInstance({
    studentId: "s-1",
    studyMode: "spelling",
    readOnly: true,
    canReview: false,
    spellPhase: "input",
  });
  letterPage.spellRetryCounts = {};
  const letterWord = letterPage.prepareSpellWord(letterItem, false, 0);
  assert.strictEqual(letterWord.requiresCapital, true);
  assert.strictEqual(letterWord.expectedCaseLetters, "A");
  letterPage.setData({ spellCurrent: letterWord, spellWords: [letterWord], spellIndex: 0 });
  letterPage.refreshSpellInputState("a");
  assert.strictEqual(letterPage.data.spellTyped, "a", "Lowercase input must stay lowercase in cells");
  assert.strictEqual(letterPage.data.spellCells[0].display, "a");
  letterPage.submitSpelling();
  assert.strictEqual(letterPage.data.spellCorrect, false, "Lowercase a must not pass a sentence-initial capital answer");
  assert(letterPage.data.spellFeedbackHint.includes("大写"), "Lowercase feedback must explain capital requirement");
  letterPage.setData({ spellPhase: "input" });
  letterPage.refreshSpellInputState("A");
  assert.strictEqual(letterPage.data.spellCells[0].display, "A", "Capital-lock uppercase A must stay uppercase");
  letterPage.submitSpelling();
  assert.strictEqual(letterPage.data.spellCorrect, true, "Uppercase A passes sentence-initial spelling");

  const appleWord = letterPage.prepareSpellWord(
    serverWord("apple", "apple", "苹果", 0, "____ is red.", ""),
    false,
    0
  );
  assert.strictEqual(appleWord.expectedCaseLetters, "Apple");
  letterPage.setData({ spellCurrent: appleWord, spellWords: [appleWord], spellPhase: "input" });
  letterPage.refreshSpellInputState("apple");
  letterPage.submitSpelling();
  assert.strictEqual(letterPage.data.spellCorrect, false, "Lowercase sentence-initial word must fail");
  letterPage.setData({ spellPhase: "input" });
  letterPage.refreshSpellInputState("Apple");
  letterPage.submitSpelling();
  assert.strictEqual(letterPage.data.spellCorrect, true, "Sentence-initial Apple passes");

  assert(studyPageWxml.includes('auto-capitalize="{{spellAutoCapitalize}}"'));
  letterPage.setData({ spellPhase: "input", spellReviewing: false, spellInputValue: "" });
  const typingPatches = [];
  const originalSetData = letterPage.setData;
  letterPage.setData = function (patch, cb) { typingPatches.push(patch); return originalSetData.call(this, patch, cb); };
  letterPage.onSpellInput({ detail: { value: "A" } });
  assert.strictEqual(letterPage.data.spellTyped, "A");
  assert.strictEqual(letterPage.data.spellCells[0].display, "A", "Uppercase A event must render uppercase cell");
  assert(!typingPatches.some((patch) => Object.prototype.hasOwnProperty.call(patch, "spellInputValue")), "onSpellInput must never setData spellInputValue back onto input");
  letterPage.setData = originalSetData;
  assert(!studyPageWxml.includes("study-feature-links") && !studyPageWxml.includes("spell-scope-chip"), "Study top feature buttons and scope chips must be simplified");
  const alphabetItems = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((ch, i) =>
    serverWord("letter-" + ch.toLowerCase(), ch, "字母 " + ch, 2, "Example " + ch + " sentence ____. ", "")
  );
  const combinedQueue = letterPage.buildPlannedStudyQueue({ letterWords: alphabetItems, todayWords: [smartItems[0]] }, 30);
  const expectedLetterKeys = "abcdefghijklmnopqrstuvwxyz".split("").map((c) => "letter-" + c);
  assert.deepStrictEqual(
    combinedQueue.slice(0, 26).map((item) => item.key),
    expectedLetterKeys,
    "Smart queue must place all 26 letters in strict A-to-Z order with none missing"
  );
  assert.strictEqual(combinedQueue[7].key, "letter-h");
  assert.strictEqual(combinedQueue[8].key, "letter-i");
  assert.strictEqual(combinedQueue[9].key, "letter-j");
  assert.strictEqual(combinedQueue[26].key, "cat", "General daily words follow the complete alphabet block");

  // 5. student-detail 目标保留率表单初始化、选择与保存传参
  let detailDefinition = null;
  const detailWx = {
    cloud: { async callFunction(req) { cloudCalls.push(req.data); return { result: { success: true } }; } },
    showLoading() {},
    hideLoading() {},
    showToast() {},
  };
  vm.runInNewContext(studentDetailJs, {
    Page: (value) => { detailDefinition = value; },
    require: (request) => {
      if (request === "../../utils/lessonTemplates") return require(path.join(root, "miniprogram", "utils", "lessonTemplates"));
      if (request === "../../utils/cloud") return loadSandboxCloud(detailWx);
      if (request === "../../utils/learningStage") return require(path.join(root, "miniprogram", "utils", "learningStage"));
      throw new Error(`Unexpected detail dependency: ${request}`);
    },
    wx: detailWx,
    console: { log() {}, warn() {}, error() {} },
    setTimeout,
    clearTimeout,
  });
  assert.strictEqual(detailDefinition.prepareVocabularyState({}, [], []).form.targetRetention, 0.9);
  assert.strictEqual(detailDefinition.prepareVocabularyState({ englishTargetRetention: 0.85 }, [], []).form.targetRetention, 0.85);
  const detailInstance = Object.assign({}, detailDefinition, {
    data: Object.assign({}, JSON.parse(JSON.stringify(detailDefinition.data)), {
      isTeacher: true,
      student: { _id: "s-1" },
      vocabularyForm: Object.assign({}, detailDefinition.prepareVocabularyState({ englishTargetRetention: 0.85 }, [], []).form, {
        enabled: true,
        levelIds: ["1A"],
      }),
    }),
    setData(update, callback) {
      Object.keys(update).forEach((key) => {
        const parts = key.split(".");
        let cursor = this.data;
        parts.slice(0, -1).forEach((part) => {
          if (!cursor[part]) cursor[part] = {};
          cursor = cursor[part];
        });
        cursor[parts[parts.length - 1]] = update[key];
      });
      if (callback) callback();
    },
    loadStudent() {},
  });
  detailInstance.onTargetRetentionSelect({ currentTarget: { dataset: { value: 0.95 } } });
  assert.strictEqual(detailInstance.data.vocabularyForm.targetRetention, 0.95);
  const beforeDetailSave = cloudCalls.length;
  detailInstance.saveVocabularySettings({});
  await flush();
  await flush();
  assert.strictEqual(cloudCalls.length, beforeDetailSave + 1);
  const savedPayload = cloudCalls[cloudCalls.length - 1];
  assert.strictEqual(savedPayload.type, "updateVocabularySettings");
  assert.strictEqual(savedPayload.data.targetRetention, 0.95);

  console.log("word spelling and target retention validation passed");
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
