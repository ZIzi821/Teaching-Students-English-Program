const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const words = JSON.parse(fs.readFileSync(path.join(root, "cloudfunctions", "quickstartFunctions", "data", "primary-beginner-words.json"), "utf8"));
const examples = JSON.parse(fs.readFileSync(path.join(root, "cloudfunctions", "quickstartFunctions", "data", "word-examples.json"), "utf8"));
const manifest = JSON.parse(fs.readFileSync(path.join(root, "cloudfunctions", "quickstartFunctions", "data", "vocabulary-audio-v2.json"), "utf8"));
const numberKeys = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];

numberKeys.forEach((key) => {
  const item = words.words.find((word) => word.key === `number-${key}`);
  assert(item, `Missing number word: ${key}`);
  assert.strictEqual(item.word, key, `Number display word must be pure English without numeral prefix: ${key}`);
  assert(!/[0-9·]/.test(item.word), `Number word label still mixes digit and letters: ${item.word}`);
  assert(!/数字|\d/.test(item.meaning), `Number meaning leaks the answer: ${key}`);
  const example = examples[`number-${key}`];
  const plainExample = examples[key];
  [example, plainExample].filter(Boolean).forEach((entry) => {
    assert(!/\bplus\b|\bminus\b|\btimes\b/i.test(entry.s), `Arithmetic example must not be used: ${key}`);
    assert(entry.s.includes("____"), `Example must contain one blank: ${key}`);
    assert(!/\d/.test(entry.s), `Example must not display Arabic numerals: ${key}`);
  });
  const wordAudio = manifest.items.find((item) => item.audioKey === `word:number-${key}`);
  assert(wordAudio && wordAudio.text === key, `Number audio must only speak the English word: ${key}`);
  const exampleAudio = manifest.items.find((item) => item.audioKey === `example:number-${key}`);
  assert(exampleAudio && !/\bplus\b|\bminus\b|\btimes\b/i.test(exampleAudio.text), `Number example audio must not contain arithmetic: ${key}`);
});
const twelveAudio = manifest.items.find((item) => item.audioKey === "word:number-twelve");
assert.strictEqual(twelveAudio.text, "twelve", "Twelve audio must not contain a digit or punctuation");

const vocabulary = require(path.join(root, "cloudfunctions", "quickstartFunctions", "vocabulary"));
const challenge = require(path.join(root, "miniprogram", "utils", "vocabularyChallenge"));
const library = vocabulary.loadVocabularyLibrary();
const settings = vocabulary.normalizeVocabularySettings(
  { levelIds: ["0A"], dailyGoal: 10, disabledUnitIds: [] },
  library,
  {}
);
const beginnerView = vocabulary.buildVocabularyView({
  library,
  settings,
  mistakes: [],
  progressItems: [],
  isTeacher: true,
  student: { _id: "audit", vocabularyEnabled: true },
});
const lettersInView = beginnerView.words.filter((item) => item.unitId === "letters");
assert.strictEqual(lettersInView.length, 26, "All 26 letters must exist in 0A view");
const letterI = lettersInView.find((item) => item.key === "letter-i");
assert(letterI && letterI.word === "I i" && letterI.meaning === "字母 I", "Letter I i must exist as a normal letter item");
assert(library.words.filter((item) => item.unitId === "letters").length === 26, "Library must contain 26 letter definitions");

const dirtyItems = [
  { key: "number-zero", word: "0 · zero", meaning: "零" },
  { key: "number-one", word: "1 · one", meaning: "一" },
  { key: "number-seven", word: "7 · seven", meaning: "七" },
  { key: "number-two", word: "2 · two", meaning: "二" },
];
const questions = challenge.buildChallengeQuestions(dirtyItems, dirtyItems, () => 0.4);
assert.strictEqual(questions.length, 4);
questions.forEach((question) => {
  assert(!/\d/.test(question.prompt), `Quiz prompt leaks numeral: ${question.prompt}`);
  assert(!/\d/.test(question.feedbackAnswer), `Feedback leaks numeral: ${question.feedbackAnswer}`);
  assert(!question.letterSlots.some((slot) => /[0-9·]/.test(slot.character)), "Letter-gap slots must not contain digits or separators from legacy labels");
});
const deduped = challenge.uniqueWords([
  { key: "number-seven", word: "7 · seven", meaning: "七" },
  { key: "seven", word: "seven", meaning: "七" },
]);
assert.strictEqual(deduped.length, 1, "Quiz pool must not include both number-seven and seven as duplicate prompts");
const { cleanWordDisplayLabel } = require(path.join(root, "miniprogram", "utils", "wordLabel"));
assert.strictEqual(cleanWordDisplayLabel(" 17 · seventeen "), "seventeen");

console.log("Number vocabulary pure-English labels, all 26 letters, quiz prompts and audio validation passed");
