const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vocabulary = require("../cloudfunctions/quickstartFunctions/vocabulary");

const root = path.resolve(__dirname, "..");
const backend = fs.readFileSync(path.join(root, "cloudfunctions", "quickstartFunctions", "index.js"), "utf8");
assert(backend.includes("const resetVocabularyMastery = async"), "Missing batch mastery reset handler");
assert(backend.includes('case "resetVocabularyMastery"'), "Batch mastery reset is not registered");
assert(backend.includes('vocabulary.buildReviewProgress(item, "hard"'), "Batch reset must reuse existing scheduling");
const progress = vocabulary.buildReviewProgress({ stage: 5, isEasy: true }, "hard", Date.now(), 1, { targetRetention: 0.9 });
assert.strictEqual(progress.isEasy, false);
assert.strictEqual(progress.stage, 2);

const pageJs = fs.readFileSync(path.join(root, "miniprogram", "pages", "vocabulary", "index.js"), "utf8");
assert(pageJs.includes('detailSection: "stats"'), "Progress must be the default vocabulary detail section");
assert(pageJs.includes("const PAGE_SIZE = 12"), "Vocabulary list must be limited to 12 items per page");
assert(pageJs.includes("resetMasteredWords") && pageJs.includes("goBack"));
const pageWxml = fs.readFileSync(path.join(root, "miniprogram", "pages", "vocabulary", "index.wxml"), "utf8");
assert(pageWxml.includes("批量打回已掌握") && pageWxml.includes("‹ 返回"));
assert(!pageWxml.includes("item.isEasy"), "All mastered words must allow individual reset");

console.log("Vocabulary detail defaults, individual and batch reset validation passed");
