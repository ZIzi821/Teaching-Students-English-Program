const assert = require("assert");
const { loadManifest, validateEntries } = require("./english-audio-validation");
const vocabulary = require("../cloudfunctions/quickstartFunctions/vocabulary");
const phrases = require("../cloudfunctions/quickstartFunctions/data/vocabulary-phrases.json");
const articles = require("../cloudfunctions/quickstartFunctions/data/vocabulary-articles.json");

const manifest = loadManifest();
const items = manifest.items || [];
const expectedWordKeys = new Set(vocabulary.loadVocabularyLibrary().words.map((word) => word.key));
const expectedAudioKeys = new Set();
expectedWordKeys.forEach((key) => {
  expectedAudioKeys.add(`word:${key}`);
  expectedAudioKeys.add(`example:${key}`);
});
phrases.forEach((phrase) => {
  expectedAudioKeys.add(`phrase-answer:${phrase.id}`);
  expectedAudioKeys.add(`phrase-sentence:${phrase.id}`);
});
articles.forEach((article) => {
  article.paragraphs.forEach((_, index) => expectedAudioKeys.add(`article:${article.id}:p${index + 1}`));
});
assert.strictEqual(expectedWordKeys.size, 784, "Current vocabulary key count changed unexpectedly");
assert.strictEqual(expectedAudioKeys.size, 1656, "Audio plan must contain 1656 entries");
assert.strictEqual(items.length, expectedAudioKeys.size, "Runtime audio plan is incomplete");
const actualAudioKeys = new Set(items.map((item) => item.audioKey));
expectedAudioKeys.forEach((key) => assert(actualAudioKeys.has(key), `Missing audio plan entry: ${key}`));
actualAudioKeys.forEach((key) => assert(expectedAudioKeys.has(key), `Unexpected audio plan entry: ${key}`));
assert.strictEqual(manifest.voice, "Microsoft en-GB-SoniaNeural (build-time neural TTS)");
assert.strictEqual(manifest.format, "24kHz mono MP3");
assert.strictEqual(manifest.version, 2);
assert.strictEqual(manifest.total, items.length);

const result = validateEntries(items);
console.log(JSON.stringify({
  vocabularyWords: expectedWordKeys.size,
  expectedAudioFiles: expectedAudioKeys.size,
  totalBytes: result.totalBytes,
  errors: result.errors.length,
}, null, 2));
assert.deepStrictEqual(result.errors.slice(0, 30), [], "English audio v2 validation failed");
console.log("English audio v2 validation passed: every word, example, phrase and article paragraph has a complete MP3");
