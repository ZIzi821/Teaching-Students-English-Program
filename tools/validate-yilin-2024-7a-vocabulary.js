const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {
  EXPECTED_UNIT_COUNTS,
  SOURCE_REF,
  WORDS_BY_UNIT,
} = require("./yilin-2024-7a-photo-wordlist");
const { loadManifest, validateEntries } = require("./english-audio-validation");

const root = path.resolve(__dirname, "..");
const library = JSON.parse(fs.readFileSync(path.join(root, "cloudfunctions", "quickstartFunctions", "data", "yilin-junior-2024-7a-words.json"), "utf8"));
const words = library.words || [];
const keys = new Set(words.map((word) => word.key));

assert.strictEqual(library.levels[0].id, "yilin-2024-7A");
assert.strictEqual(library.levels[0].isbn, "978-7-5753-0036-0");
assert.strictEqual(words.length, 397);
assert.strictEqual(keys.size, 385);
assert.deepStrictEqual(
  Array.from({ length: 8 }, (_, index) => words.filter((word) => word.unitId.endsWith(`-u${index + 1}`)).length),
  EXPECTED_UNIT_COUNTS
);
assert.deepStrictEqual(
  Array.from({ length: 8 }, (_, index) => words
    .filter((word) => word.unitId.endsWith(`-u${index + 1}`))
    .map((word) => word.word)),
  WORDS_BY_UNIT,
  "The committed vocabulary must exactly match the photographed wordlist"
);
assert(words.every((word) => word.sourceRef === SOURCE_REF));

const audioItems = (loadManifest().items || []).filter((item) => keys.has(item.ownerKey));
assert.strictEqual(audioItems.length, keys.size * 2, "Every Yilin word needs a word clip and an example clip");
assert.deepStrictEqual(validateEntries(audioItems).errors, [], "Yilin audio files are incomplete");
console.log(JSON.stringify({
  entries: words.length,
  uniqueWords: keys.size,
  wordAudioFiles: keys.size,
  exampleAudioFiles: keys.size,
  units: 8,
}, null, 2));
