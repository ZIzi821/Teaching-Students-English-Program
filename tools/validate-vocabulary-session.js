const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const session = require(path.join(root, "miniprogram", "utils", "vocabularySession"));

const valid = {
  version: session.SESSION_VERSION,
  studentId: "student-1",
  studyMode: "spelling",
  scope: "smart::",
  words: [{ key: "apple" }, { key: "book" }],
  index: 1,
  savedAtMs: 1000,
};
assert.strictEqual(session.isRestorableSnapshot(valid, "student-1", "spelling", "smart::", 1001), true);
assert.strictEqual(session.isRestorableSnapshot(valid, "student-2", "spelling", "smart::", 1001), false);
assert.strictEqual(session.isRestorableSnapshot(valid, "student-1", "audio", "smart::", 1001), false);
assert.strictEqual(session.isRestorableSnapshot(valid, "student-1", "spelling", "due::", 1001), false);
assert.strictEqual(session.isRestorableSnapshot(valid, "student-1", "spelling", "smart::", 1000 + session.MAX_SESSION_AGE_MS + 1), false);
assert.strictEqual(session.isRestorableSnapshot(Object.assign({}, valid, { index: 2 }), "student-1", "spelling", "smart::", 1001), false);
assert.strictEqual(session.isRestorableSnapshot(Object.assign({}, valid, { words: [] }), "student-1", "spelling", "smart::", 1001), false);

const stored = {};
global.wx = {
  getStorageSync(key) {
    return stored[key] || {};
  },
  setStorageSync(key, value) {
    stored[key] = value;
  },
};
session.writeSession("student-1", "spelling", "smart::", valid);
const restored = session.readSession("student-1", "spelling", "smart::");
assert(restored && restored.savedAtMs > 0, "A current session must be restorable");
session.clearSession("student-1", "spelling", "smart::");
assert.strictEqual(session.readSession("student-1", "spelling", "smart::"), null);

const studySource = fs.readFileSync(path.join(root, "miniprogram", "pages", "vocabulary-study", "index.js"), "utf8");
assert(studySource.includes("restoreStudySession") && studySource.includes("saveStudySession"));
assert(studySource.includes("this.saveStudySession();\n    this.stopPronunciation();"), "Leaving the page must save the session");
assert(studySource.includes('this.data.spellPhase === "result" ? 1 : 0'), "A submitted spelling result must advance on restore");

const cloudSource = fs.readFileSync(path.join(root, "cloudfunctions", "quickstartFunctions", "index.js"), "utf8");
assert(cloudSource.includes("spellingCounts") && cloudSource.includes("selfRatingCounts"));
assert(cloudSource.includes("spellingAccuracy") && cloudSource.includes("selfRatedRetention"));
const vocabularyWxml = fs.readFileSync(path.join(root, "miniprogram", "pages", "vocabulary", "index.wxml"), "utf8");
assert(vocabularyWxml.includes("拼写正确率") && vocabularyWxml.includes("自评记住率"));

console.log("Vocabulary session resume and separated study statistics validation passed");
