const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const examplesPath = path.join(root, "cloudfunctions", "quickstartFunctions", "data", "word-examples.json");
const wordsPath = path.join(root, "cloudfunctions", "quickstartFunctions", "data", "primary-beginner-words.json");
const keysPath = path.join(root, "output", "vocabulary-audio-v2", "regenerate-number-audio-keys.json");
const chinese = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十"];
const keys = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];
const sentences = [
  ["There are ____ apples left on the plate.", "盘子里剩下零个苹果。"],
  ["I have ____ little dog.", "我有一只小狗。"],
  ["I see ____ birds in the tree.", "我看见树上有两只鸟。"],
  ["I have ____ good friends at school.", "我在学校有三个好朋友。"],
  ["There are ____ books on my desk.", "我的书桌上有四本书。"],
  ["I have ____ fingers on one hand.", "我一只手有五根手指。"],
  ["I have ____ coloured pencils.", "我有六支彩色铅笔。"],
  ["There are ____ days in a week.", "一周有七天。"],
  ["There are ____ planets in the solar system.", "太阳系有八大行星。"],
  ["I see ____ stars in the sky.", "我看见天上有九颗星星。"],
  ["I have ____ fingers on my two hands.", "我的两只手一共有十根手指。"],
  ["There are ____ players in a football team.", "一支足球队有十一名队员。"],
  ["There are ____ months in a year.", "一年有十二个月。"],
  ["I have ____ new coloured pens.", "我有十三支新的彩色笔。"],
  ["There are ____ children in our art group.", "我们的美术小组有十四名孩子。"],
  ["My brother has ____ toy cars.", "我哥哥有十五辆玩具汽车。"],
  ["There are ____ chairs in our classroom.", "我们的教室里有十六把椅子。"],
  ["I have ____ stickers on my notebook.", "我的笔记本上有十七张贴纸。"],
  ["This little book has ____ pages.", "这本小书有十八页。"],
  ["My toy robot has ____ buttons.", "我的玩具机器人有十九个按钮。"],
  ["There are ____ children in our class.", "我们班有二十名孩子。"],
];

const examples = JSON.parse(fs.readFileSync(examplesPath, "utf8"));
const words = JSON.parse(fs.readFileSync(wordsPath, "utf8"));
const audioKeys = [];
keys.forEach((key, index) => {
  const [sentence, translation] = sentences[index];
  [`number-${key}`, key].forEach((entryKey) => {
    if (!examples[entryKey]) {
      if (entryKey.startsWith("number-")) throw new Error(`Missing example entry: ${entryKey}`);
      return;
    }
    examples[entryKey] = { s: sentence, t: translation };
    audioKeys.push(`word:${entryKey}`, `example:${entryKey}`);
  });
  const word = words.words.find((item) => item.key === `number-${key}`);
  if (!word) throw new Error(`Missing number word: number-${key}`);
  word.word = key;
  word.meaning = chinese[index];
});
fs.writeFileSync(examplesPath, `${JSON.stringify(examples)}\n`);
fs.writeFileSync(wordsPath, `${JSON.stringify(words, null, 2)}\n`);
fs.writeFileSync(keysPath, `${JSON.stringify(audioKeys, null, 2)}\n`);
console.log(`Updated ${keys.length * 2} example entries and ${keys.length} number meanings; ${audioKeys.length} audio files selected for regeneration`);
