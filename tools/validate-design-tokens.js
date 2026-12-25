const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..", "miniprogram");
const FONT_SIZES = new Set([24, 26, 30, 34, 44, 56]);
const FONT_WEIGHTS = new Set(["400", "500", "600", "700"]);
const RADII = new Set([12, 16, 24, 999]);
const CHART_FILE = path.join("components", "ket-score-trend", "index.wxss");

const walk = (dir, found = []) => {
  fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "images") walk(full, found);
    } else if (entry.name.endsWith(".wxss")) {
      found.push(full);
    }
  });
  return found;
};

walk(root).forEach((file) => {
  const relative = path.relative(root, file);
  const css = fs.readFileSync(file, "utf8");
  assert(!/box-shadow/.test(css), `${relative}: use borders instead of shadows`);
  assert(!/gradient\(/.test(css), `${relative}: use a flat design token instead of a gradient`);
  assert(!/backdrop-filter/.test(css), `${relative}: backdrop-filter makes text blurry and is disabled`);
  assert(!/background:\s*var\(--[a-z0-9-]+\),\s*var\(--[a-z0-9-]+\)/.test(css), `${relative}: invalid comma-separated solid background`);
  for (const match of css.matchAll(/font-weight:\s*(\d+)/g)) {
    assert(FONT_WEIGHTS.has(match[1]), `${relative}: font-weight ${match[1]} is outside 400/500/600/700`);
  }
  for (const match of css.matchAll(/letter-spacing:\s*(\d+)rpx/g)) {
    assert(Number(match[1]) <= 1, `${relative}: letter-spacing ${match[1]}rpx stretches Chinese labels`);
  }
  if (relative === "app.wxss") return;
  if (relative !== CHART_FILE) {
    const hex = css.match(/#[0-9a-fA-F]{3,8}\b/);
    assert(!hex, `${relative}: hard-coded colour ${hex && hex[0]}; add or reuse a token in app.wxss`);
  }
  for (const match of css.matchAll(/font-size:\s*(\d+)rpx/g)) {
    const size = Number(match[1]);
    assert(FONT_SIZES.has(size) || size > 60, `${relative}: font-size ${size}rpx is outside the type scale`);
  }
  for (const match of css.matchAll(/border-radius:\s*([^;}]+)/g)) {
    for (const value of match[1].matchAll(/(\d+)rpx/g)) {
      const radius = Number(value[1]);
      assert(RADII.has(radius) || radius <= 6, `${relative}: border-radius ${radius}rpx is outside the scale`);
    }
  }
});

const appWxss = fs.readFileSync(path.join(root, "app.wxss"), "utf8");
const primaryBtnBlock = (appWxss.match(/\.primary-btn,\s*\n\.ghost-btn\s*\{[^}]*\}/) || [""])[0];
assert(Number((primaryBtnBlock.match(/min-height:\s*(\d+)rpx/) || [])[1]) >= 100, "primary buttons need >=100rpx so 360px screens still get >=48px touch height");

for (const relative of ["pages/vocabulary-study/index.wxss", "pages/vocabulary-challenge/index.wxss"]) {
  const css = fs.readFileSync(path.join(root, relative), "utf8");
  const cellBlocks = css.match(/\.(?:spell-cell|letter-slot)\s*\{[^}]*\}/g) || [];
  for (const block of cellBlocks) {
    assert(!/text-transform:\s*lowercase/.test(block), `${relative}: spelling cells must display typed case`);
  }
}

const wxmlFiles = [];
const walkWxml = (dir) => {
  fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkWxml(full);
    else if (entry.name.endsWith(".wxml")) wxmlFiles.push(full);
  });
};
walkWxml(root);
wxmlFiles.forEach((file) => {
  const wxml = fs.readFileSync(file, "utf8");
  for (const match of wxml.matchAll(/<(?:switch|checkbox)\b[^>]*\bcolor="([^"]+)"/g)) {
    assert.strictEqual(match[1], "#4B63D3", `${path.relative(root, file)}: switch/checkbox color must match brand accent`);
  }
});

fs.readdirSync(path.join(root, "images", "icons", "tab")).forEach((name) => {
  if (!name.endsWith("-active.svg")) return;
  const svg = fs.readFileSync(path.join(root, "images", "icons", "tab", name), "utf8");
  assert(svg.toUpperCase().includes("#4B63D3"), `${name}: active tab icon must use brand accent, not legacy teal`);
});

const dashboardWxml = fs.readFileSync(path.join(root, "vocabulary-lab", "pages", "dashboard", "index.wxml"), "utf8");
assert(/wx:for="\{\{item\.days\}\}"[^>]*wx:for-item="day"/.test(dashboardWxml), "heatmap inner loop must bind wx:for-item=\"day\" so day.activityLevel and click work");

console.log("design token validation passed");
