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
  assert(!/数字|\d/.test(item.meaning), `Number meaning leaks the answer: ${key}`);
  const example = examples[`number-${key}`];
  const plainExample = examples[key];
  [example, plainExample].filter(Boolean).forEach((entry) => {
    assert(!/\bplus\b|\bminus\b|\btimes\b/i.test(entry.s), `Arithmetic example must not be used: ${key}`);
    assert(entry.s.includes("____"), `Example must contain one blank: ${key}`);
  });
  const wordAudio = manifest.items.find((item) => item.audioKey === `word:number-${key}`);
  assert(wordAudio && wordAudio.text === key, `Number audio must only speak the English word: ${key}`);
  const exampleAudio = manifest.items.find((item) => item.audioKey === `example:number-${key}`);
  assert(exampleAudio && !/\bplus\b|\bminus\b|\btimes\b/i.test(exampleAudio.text), `Number example audio must not contain arithmetic: ${key}`);
});
const twelveAudio = manifest.items.find((item) => item.audioKey === "word:number-twelve");
assert.strictEqual(twelveAudio.text, "twelve", "Twelve audio must not contain a digit or punctuation");

console.log("Number vocabulary meanings, examples and spoken text validation passed");
