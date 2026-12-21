// 预生成语境例句库：随云函数代码一起部署，不读写任何数据库集合。
const EXAMPLES_BY_KEY = require("./data/word-examples.json");
const AUDIO_MANIFEST = require("./data/vocabulary-audio-v2.json");
const EXAMPLE_AUDIO_BY_KEY = new Map(
  (AUDIO_MANIFEST.items || [])
    .filter((item) => item.kind === "example")
    .map((item) => [String(item.ownerKey || ""), item])
);

const spellingAnswerForKey = (value) => {
  const key = String(value || "").trim();
  if (key.indexOf("letter-") === 0) return key.slice(7);
  if (key.indexOf("number-") === 0) return key.slice(7);
  return key;
};

const spellingLettersForAnswer = (answer) => String(answer || "").toLowerCase().replace(/[^a-z]/g, "");

const attachExamples = (wordList) => {
  if (!Array.isArray(wordList)) return wordList;
  return wordList.map((word) => {
    if (!word || typeof word !== "object") return word;
    const key = String(word.key || "");
    const entry = EXAMPLES_BY_KEY[key] || null;
    const audio = EXAMPLE_AUDIO_BY_KEY.get(key) || {};
    return Object.assign({}, word, {
      exampleSentence: entry ? entry.s : "",
      exampleTranslation: entry ? entry.t : "",
      spellingAnswer: spellingAnswerForKey(key),
      spellingLetters: spellingLettersForAnswer(spellingAnswerForKey(key)),
      examplePronunciationFileId: String(audio.fileId || ""),
      examplePronunciationCloudPath: String(audio.cloudPath || ""),
      examplePronunciationDurationMs: Math.max(0, Number(audio.durationMs) || 0),
    });
  });
};

module.exports = {
  spellingAnswerForKey,
  spellingLettersForAnswer,
  attachExamples,
};
