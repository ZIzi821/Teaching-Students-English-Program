const fs = require("fs");
const path = require("path");
const vocabulary = require("../cloudfunctions/quickstartFunctions/vocabulary");
const wordExamples = require("../cloudfunctions/quickstartFunctions/wordExamples");
const phrases = require("../cloudfunctions/quickstartFunctions/data/vocabulary-phrases.json");
const articles = require("../cloudfunctions/quickstartFunctions/data/vocabulary-articles.json");

const root = path.resolve(__dirname, "..");
const outputRoot = path.join(root, "output", "vocabulary-audio-v2");
const runtimePath = path.join(root, "cloudfunctions", "quickstartFunctions", "data", "vocabulary-audio-v2.json");
const legacyPath = path.join(root, "cloudfunctions", "quickstartFunctions", "data", "vocabulary-audio-sprites.json");
const cloudRoot = "vocabulary-audio/v2";
const voice = "Microsoft en-GB-SoniaNeural (build-time neural TTS)";
const format = "24kHz mono MP3";

const slug = (value) => String(value || "")
  .normalize("NFKC")
  .toLowerCase()
  .replace(/[’']/g, "")
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-+|-+$/g, "")
  .slice(0, 64) || "audio";

const legacy = JSON.parse(fs.readFileSync(legacyPath, "utf8"));
const reference = (legacy.items || []).find((item) => item.directFileId && item.directCloudPath);
if (!reference) throw new Error("Cannot derive the CloudBase File ID prefix");
const cloudPrefix = reference.directFileId.slice(0, -reference.directCloudPath.length);
const makeEntry = ({ audioKey, kind, ownerKey, text, fileName, cloudPath, rate }) => ({
  audioKey,
  kind,
  ownerKey,
  text,
  fileName,
  localPath: path.join(outputRoot, cloudPath.replace(`${cloudRoot}/`, "")),
  cloudPath,
  fileId: `${cloudPrefix}${cloudPath}`,
  rate,
  voice,
  format,
});

const library = vocabulary.loadVocabularyLibrary();
const wordByKey = new Map();
library.words.forEach((word) => {
  if (!wordByKey.has(word.key)) wordByKey.set(word.key, word);
});
const keys = Array.from(wordByKey.keys()).sort((a, b) => a.localeCompare(b, "en"));
const examples = require("../cloudfunctions/quickstartFunctions/data/word-examples.json");
const items = [];
keys.forEach((key, index) => {
  const word = wordByKey.get(key);
  const answer = wordExamples.spellingAnswerForKey(key);
  const sequence = String(index + 1).padStart(4, "0");
  const base = `${sequence}-${slug(answer)}`;
  items.push(makeEntry({
    audioKey: `word:${key}`,
    kind: "word",
    ownerKey: key,
    text: String(word.word || answer),
    fileName: `${base}.mp3`,
    cloudPath: `${cloudRoot}/words/${base}.mp3`,
    rate: "-12%",
  }));
  const example = examples[key];
  if (!example || !example.s) throw new Error(`Missing example for ${key}`);
  items.push(makeEntry({
    audioKey: `example:${key}`,
    kind: "example",
    ownerKey: key,
    text: example.s.replace("____", answer),
    fileName: `${base}.mp3`,
    cloudPath: `${cloudRoot}/examples/${base}.mp3`,
    rate: "-4%",
  }));
});
phrases.forEach((phrase) => {
  items.push(makeEntry({
    audioKey: `phrase-answer:${phrase.id}`,
    kind: "phrase-answer",
    ownerKey: phrase.id,
    text: phrase.answer,
    fileName: `${phrase.id}-answer.mp3`,
    cloudPath: `${cloudRoot}/phrases/${phrase.id}-answer.mp3`,
    rate: "-10%",
  }));
  items.push(makeEntry({
    audioKey: `phrase-sentence:${phrase.id}`,
    kind: "phrase-sentence",
    ownerKey: phrase.id,
    text: phrase.sentence.replace("____", phrase.answer),
    fileName: `${phrase.id}-sentence.mp3`,
    cloudPath: `${cloudRoot}/phrases/${phrase.id}-sentence.mp3`,
    rate: "-4%",
  }));
});
articles.forEach((article) => {
  article.paragraphs.forEach((paragraph, index) => {
    items.push(makeEntry({
      audioKey: `article:${article.id}:p${index + 1}`,
      kind: "article",
      ownerKey: article.id,
      text: paragraph.text,
      fileName: `${article.id}-p${index + 1}.mp3`,
      cloudPath: `${cloudRoot}/articles/${article.id}-p${index + 1}.mp3`,
      rate: "-4%",
    }));
  });
});

const sampleKeys = new Set([
  "word:apple",
  "word:book",
  "example:apple",
  "phrase-sentence:pv-hurry-up",
  "article:beginner-school-day:p1",
]);
const previous = fs.existsSync(runtimePath)
  ? JSON.parse(fs.readFileSync(runtimePath, "utf8"))
  : { items: [] };
const previousByKey = new Map((previous.items || []).map((item) => [item.audioKey, item]));
items.forEach((item) => {
  const old = previousByKey.get(item.audioKey);
  if (!old || old.text !== item.text) return;
  ["bytes", "sha256", "durationMs", "generated"].forEach((field) => {
    if (old[field] !== undefined) item[field] = old[field];
  });
});
const runtime = {
  version: 2,
  voice,
  format,
  cloudRoot,
  total: items.length,
  cloudUploadRequired: true,
  sampleKeys: Array.from(sampleKeys),
  items,
};
fs.mkdirSync(outputRoot, { recursive: true });
fs.writeFileSync(path.join(outputRoot, "audio-plan.json"), `${JSON.stringify(runtime, null, 2)}\n`);
fs.writeFileSync(runtimePath, `${JSON.stringify(runtime, null, 2)}\n`);
console.log(JSON.stringify({ words: keys.length, totalAudioFiles: items.length, sampleFiles: sampleKeys.size, outputRoot }, null, 2));
