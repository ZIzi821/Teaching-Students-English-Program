const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vocabulary = require("../cloudfunctions/quickstartFunctions/vocabulary");
const { loadManifest, validateEntries } = require("./english-audio-validation");

const root = path.resolve(__dirname, "..");
const data = JSON.parse(fs.readFileSync(path.join(root, "cloudfunctions", "quickstartFunctions", "data", "primary-beginner-words.json"), "utf8"));
const studentDetailSource = fs.readFileSync(path.join(root, "miniprogram", "pages", "student-detail", "index.js"), "utf8");
const level = data.levels.find((item) => item.id === "0A");
assert(level, "Missing 0A beginner level");
assert.strictEqual(level.label, "英语启蒙（零基础）");
assert.strictEqual(level.order, 0);
assert(studentDetailSource.includes('{ id: "0A", label: "英语启蒙（零基础）" }'), "Teacher settings fallback is missing 0A");
assert.strictEqual(data.words.length, 89);
const expectedUnits = {
  letters: 26,
  "numbers-0-10": 11,
  "numbers-11-20": 10,
  classroom: 12,
  greetings: 8,
  colours: 8,
  "first-words": 14,
};
Object.entries(expectedUnits).forEach(([unitId, count]) => {
  assert.strictEqual(data.words.filter((item) => item.unitId === unitId).length, count, `Unexpected count for ${unitId}`);
});
assert.strictEqual(new Set(data.words.map((item) => item.key)).size, data.words.length, "Beginner keys must be unique");
data.words.forEach((item, index) => {
  assert.strictEqual(item.levelId, "0A");
  assert.strictEqual(item.order, index + 1, `Beginner teaching order must be continuous at ${item.key}`);
  assert(item.word && item.meaning && item.unitId && item.unitLabel && item.audioText, `Incomplete beginner item: ${item.key}`);
  assert.strictEqual(vocabulary.normalizeWordKey(item.key), item.key, `Unstable beginner key: ${item.key}`);
  const audio = vocabulary.getVocabularyAudioInfo(item.key);
  assert(audio.directFileId && audio.directDurationMs > 0, `Missing direct audio mapping: ${item.key}`);
  assert(audio.exampleFileId && audio.exampleDurationMs > 0, `Missing example audio mapping: ${item.key}`);
});
const beginnerKeys = new Set(data.words.map((item) => item.key));
const audioItems = (loadManifest().items || []).filter((item) => beginnerKeys.has(item.ownerKey));
assert.strictEqual(audioItems.length, data.words.length * 2, "Every beginner word needs a word clip and an example clip");
assert.deepStrictEqual(validateEntries(audioItems).errors, [], "Beginner audio files are incomplete");

const library = vocabulary.loadVocabularyLibrary();
const regularDefaults = vocabulary.getRecommendedVocabularySettings({ name: "普通学生" }, library);
assert(!regularDefaults.levelIds.includes("0A"), "Existing students must not receive 0A automatically");
console.log("Beginner vocabulary valid: 89 items, 7 units, 89 word clips and 89 example clips, existing defaults unchanged.");
