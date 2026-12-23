const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");
const app = JSON.parse(read("miniprogram", "app.json"));
const labPackage = (app.subpackages || []).find((item) => item.root === "vocabulary-lab");
assert(labPackage, "vocabulary-lab subpackage is missing");
["pages/phrases/index", "pages/article/index", "pages/dashboard/index"].forEach((page) => {
  assert(labPackage.pages.includes(page), `vocabulary-lab route is missing: ${page}`);
  ["js", "json", "wxml", "wxss"].forEach((extension) => {
    assert(fs.existsSync(path.join(root, "miniprogram", "vocabulary-lab", `${page}.${extension}`)), `missing page file: ${page}.${extension}`);
  });
});

const backend = read("cloudfunctions", "quickstartFunctions", "index.js");
[
  "getVocabularyPhrasePractice",
  "reviewVocabularyPhrase",
  "getVocabularyDailyArticle",
  "completeVocabularyArticle",
  "getVocabularyLearningDashboard",
].forEach((action) => assert(backend.includes(`case "${action}"`), `missing cloud action: ${action}`));
const service = read("cloudfunctions", "quickstartFunctions", "vocabularyLabService.js");
assert(service.includes('collection("vocabularyProgress")'), "phrase progress must reuse vocabularyProgress");
assert(service.includes('collection("vocabularyDailyStats")'), "lab daily stats must reuse vocabularyDailyStats");
assert(!service.includes("vocabularyPhrases") && !service.includes("vocabularyArticles"), "new database collections are not allowed");
assert(service.includes("viewer.readOnly"), "teacher preview write protection is missing");
assert(service.includes("phraseReviewedIds") && service.includes("articleReadIds"));
assert(service.includes("answerAudio") && service.includes("sentenceAudio"), "Phrase audio mappings are missing");
assert(service.includes('audioFields(`article:${article.id}:p${index + 1}`'), "Article paragraph audio mappings are missing");
assert(!service.includes("reviewedWordKeys.push"), "lab activities must not inflate the word daily goal");

const phraseWxml = read("miniprogram", "vocabulary-lab", "pages", "phrases", "index.wxml");
const phraseWxss = read("miniprogram", "vocabulary-lab", "pages", "phrases", "index.wxss");
assert(phraseWxml.includes("current.options") && phraseWxml.includes("response.fullSentence"));
assert(/grid-template-columns:\s*1fr 1fr/.test(phraseWxss), "phrase options must use a 2x2 layout");
const articleWxml = read("miniprogram", "vocabulary-lab", "pages", "article", "index.wxml");
assert(articleWxml.includes("article.focusWords") && articleWxml.includes("toggleParagraph") && articleWxml.includes("completeReading"));
const dashboardWxml = read("miniprogram", "vocabulary-lab", "pages", "dashboard", "index.wxml");
assert(dashboardWxml.includes("heatmapWeeks") && dashboardWxml.includes("selectedDay") && dashboardWxml.includes("本周与上周"));
const dashboardJs = read("miniprogram", "vocabulary-lab", "pages", "dashboard", "index.js");
assert(dashboardJs.includes("rangeWeeks: 12") && dashboardJs.includes("allTime.longestStreakDays"));
const dashboardCss = read("miniprogram", "vocabulary-lab", "pages", "dashboard", "index.wxss");
assert(dashboardCss.includes("visibility: hidden"), "Empty heatmap days must stay invisible");
assert(dashboardCss.includes("background: transparent"), "Heatmap must use a clean white background");
const studyWxml = read("miniprogram", "pages", "vocabulary-study", "index.wxml");
const homeWxml = read("miniprogram", "pages", "index", "index.wxml");
assert(!studyWxml.includes("study-feature-links"), "Study page must stay focused on required training");
assert(homeWxml.includes("短语训练") && homeWxml.includes("今日文章") && homeWxml.includes("学习看板"), "Optional lab tools stay accessible on student home");
const studySource = read("miniprogram", "pages", "vocabulary-study", "index.js");
assert(studySource.includes("playSpellExample") && studySource.includes("examplePronunciationFileId"), "Example audio playback is missing");
const wordExamplesSource = read("cloudfunctions", "quickstartFunctions", "wordExamples.js");
assert(wordExamplesSource.includes("vocabulary-audio-v2.json") && wordExamplesSource.includes("examplePronunciationFileId"));

console.log("Vocabulary lab validation passed: static phrases and articles, existing collections, read-only preview, 2x2 choices, heatmap and routes");
