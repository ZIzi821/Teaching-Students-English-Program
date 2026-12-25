#!/usr/bin/env node
/**
 * Render real mini-program WXML + WXSS (including custom components) into standalone HTML
 * previews for visual audit. Output: tmp/ui-preview/*.html (gitignored).
 *
 * Usage:
 *   node tools/render-ui-preview.js              # generate HTML files
 *   node tools/render-ui-preview.js --serve=8765 # generate and serve on 127.0.0.1:8765
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const http = require("http");

const ROOT = path.resolve(__dirname, "..");
const MINI = path.join(ROOT, "miniprogram");
const OUT = path.join(ROOT, "tmp", "ui-preview");

const appJson = JSON.parse(fs.readFileSync(path.join(MINI, "app.json"), "utf8"));
const globalComponents = appJson.usingComponents || {};

const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const escapeHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (s) => escapeHtml(s).replace(/"/g, "&quot;");

function parseWxml(source) {
  const clean = source.replace(/<!--[\s\S]*?-->/g, "");
  const root = { type: "element", tag: "root", attrs: {}, children: [] };
  const stack = [root];
  let i = 0;
  while (i < clean.length) {
    if (clean[i] !== "<") {
      const next = clean.indexOf("<", i);
      const end = next === -1 ? clean.length : next;
      const text = clean.slice(i, end);
      if (text.trim()) stack[stack.length - 1].children.push({ type: "text", text });
      i = end;
      continue;
    }
    let j = i + 1;
    let quote = null;
    while (j < clean.length) {
      const c = clean[j];
      if (quote) {
        if (c === quote) quote = null;
      } else if (c === '"' || c === "'") quote = c;
      else if (c === ">") break;
      j++;
    }
    const rawTag = clean.slice(i + 1, j).trim();
    i = j + 1;
    if (rawTag.startsWith("/")) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const selfClose = rawTag.endsWith("/");
    const tagBody = selfClose ? rawTag.slice(0, -1).trim() : rawTag;
    const m = tagBody.match(/^([A-Za-z0-9_-]+)/);
    if (!m) continue;
    const tag = m[1];
    const attrText = tagBody.slice(tag.length);
    const attrs = {};
    const re = /([a-zA-Z0-9:_-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
    let am;
    while ((am = re.exec(attrText))) {
      attrs[am[1]] = am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : "");
    }
    const node = { type: "element", tag, attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!selfClose && !["input", "br", "hr", "img"].includes(tag)) stack.push(node);
  }
  return root;
}

function evalExpr(expr, ctx) {
  try {
    return vm.runInNewContext(expr, Object.assign({}, ctx), { timeout: 1000 });
  } catch (err) {
    return undefined;
  }
}

function interp(str, ctx) {
  return String(str).replace(/\{\{([\s\S]*?)\}\}/g, (_, expr) => {
    const val = evalExpr(expr.trim(), ctx);
    return val === undefined || val === null ? "" : String(val);
  });
}

function convertRpxInline(str) {
  return str.replace(/(-?\d+(?:\.\d+)?)rpx/g, (_, n) => `${+(Number(n) / 7.5).toFixed(4)}vw`);
}

function findMatchingBrace(css, openIdx) {
  let depth = 1;
  for (let i = openIdx + 1; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return css.length - 1;
}

function wxssToCss(wxss, scopeAttr) {
  const clean = wxss.replace(/\/\*[\s\S]*?\*\//g, "");
  const prefixSel = (sel) => {
    return sel.split(",").map((part) => {
      let s = part.trim();
      if (!s) return s;
      s = s.replace(/(^|[\s>+~])page($|[\s>+~])/g, "$1body$2");
      if (s === "page") s = "body";
      s = s.replace(/\bimage\b/g, "img").replace(/\bswitch\b/g, ".switch-mock");
      if (!scopeAttr) return s;
      if (s.includes(":host")) {
        const replaced = s.replace(/:host(\s*)?/, `[data-wc="${scopeAttr}"]$1`);
        return replaced;
      }
      return `[data-wc="${scopeAttr}"] ${s}`;
    }).filter(Boolean).join(", ");
  };

  let out = "";
  let i = 0;
  while (i < clean.length) {
    const open = clean.indexOf("{", i);
    if (open === -1) break;
    const selector = clean.slice(i, open).trim();
    const close = findMatchingBrace(clean, open);
    const body = clean.slice(open + 1, close);
    if (selector.startsWith("@media")) {
      out += selector + "{" + wxssToCss(body, scopeAttr) + "}";
    } else if (selector.startsWith("@keyframes")) {
      out += selector + "{" + body + "}";
    } else {
      out += prefixSel(selector) + "{" + convertRpxInline(body) + "}";
    }
    i = close + 1;
  }
  return out;
}

function loadJsDefinition(file, kind) {
  let def = null;
  const sandbox = {
    Component(d) { if (kind === "component") def = d; },
    Page(d) { if (kind === "page") def = d; },
    App() {},
    getApp: () => ({ globalData: {} }),
    wx: new Proxy({}, { get: () => () => {} }),
    console: { log() {}, warn() {}, error() {} },
    require(req) {
      try {
        if (req.startsWith(".") || req.startsWith("/")) {
          const resolved = path.resolve(path.dirname(file), req);
          return require(resolved);
        }
        return require(req);
      } catch (e) {
        return {};
      }
    },
    setTimeout, clearTimeout, setInterval, clearInterval,
  };
  try {
    vm.runInNewContext(fs.readFileSync(file, "utf8"), sandbox, { filename: file, timeout: 3000 });
  } catch (e) {
    // fall back to partial data
  }
  return def;
}

function deepClone(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

const compCache = new Map();
function getComponent(compAbsBase) {
  if (compCache.has(compAbsBase)) return compCache.get(compAbsBase);
  const wxml = fs.readFileSync(compAbsBase + ".wxml", "utf8");
  const wxss = fs.existsSync(compAbsBase + ".wxss") ? fs.readFileSync(compAbsBase + ".wxss", "utf8") : "";
  const json = fs.existsSync(compAbsBase + ".json") ? JSON.parse(fs.readFileSync(compAbsBase + ".json", "utf8")) : {};
  const def = loadJsDefinition(compAbsBase + ".js", "component") || {};
  const entry = { wxml, wxss, json, def, tree: parseWxml(wxml) };
  compCache.set(compAbsBase, entry);
  return entry;
}

const stylesSeen = new Map();
let currentExtraCss = [];

function renderComponent(tag, attrs, ctx, components) {
  const compBase = components[tag];
  if (!compBase) {
    return `<div class="ui-row"><div class="ui-row-main"><div class="ui-row-note">${escapeHtml(tag)}</div></div></div>`;
  }
  const absBase = compBase.startsWith("/")
    ? path.join(MINI, compBase.slice(1))
    : compBase;
  const comp = getComponent(absBase);
  const compKey = path.relative(MINI, absBase).replace(/[\\/]/g, "-").replace(/\.json$/, "");

  const props = {};
  Object.entries(comp.def.properties || {}).forEach(([name, spec]) => {
    props[name] = spec && typeof spec === "object" && "value" in spec ? deepClone(spec.value) : undefined;
  });
  Object.entries(attrs).forEach(([rawKey, rawVal]) => {
    const propName = camel(rawKey);
    if (rawKey.startsWith("wx:") || rawKey.startsWith("bind") || rawKey.startsWith("catch") || rawKey === "class") return;
    const exact = rawVal.match(/^\{\{([\s\S]*)\}\}$/);
    props[propName] = exact ? evalExpr(exact[1].trim(), ctx) : interp(rawVal, ctx);
  });

  const inst = {
    properties: props,
    data: deepClone(comp.def.data || {}),
    setData(patch) { Object.assign(this.data, patch); },
  };
  Object.entries(comp.def.methods || {}).forEach(([k, fn]) => { inst[k] = fn.bind(inst); });
  Object.entries(comp.def).forEach(([k, v]) => {
    if (typeof v === "function" && !(k in inst)) inst[k] = v.bind(inst);
  });
  try { if (comp.def.lifetimes && comp.def.lifetimes.attached) comp.def.lifetimes.attached.call(inst); } catch (e) {}
  Object.values(comp.def.observers || {}).forEach((fn) => {
    if (typeof fn === "function") { try { fn.call(inst); } catch (e) {} }
  });

  const childJsonComponents = comp.json.usingComponents || {};
  const childComponents = {};
  Object.entries({ ...globalComponents, ...childJsonComponents }).forEach(([name, p]) => {
    if (p.startsWith("/")) childComponents[name] = path.join(MINI, p.slice(1));
    else childComponents[name] = path.resolve(path.dirname(absBase), p);
  });

  if (!stylesSeen.has(compKey)) {
    stylesSeen.set(compKey, true);
    currentExtraCss.push(wxssToCss(comp.wxss, compKey));
  }

  const renderCtx = { ...inst.data, ...props };
  return `<div data-wc="${compKey}" style="display:contents">${renderChildren(comp.tree.children, renderCtx, childComponents)}</div>`;
}

function renderChildren(nodes, ctx, components) {
  let out = "";
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.type === "text") {
      out += escapeHtml(interp(n.text, ctx));
      continue;
    }
    if ("wx:if" in n.attrs) {
      let j = i + 1;
      while (j < nodes.length && nodes[j].type !== "text" && ("wx:elif" in nodes[j].attrs || "wx:else" in nodes[j].attrs)) {
        j++;
      }
      const group = nodes.slice(i, j);
      i = j - 1;
      for (const branch of group) {
        const isElse = "wx:else" in branch.attrs;
        const cond = "wx:elif" in branch.attrs ? branch.attrs["wx:elif"] : branch.attrs["wx:if"];
        if (isElse || evalExpr(cond, ctx)) {
          out += renderElement(branch, ctx, components);
          break;
        }
      }
      continue;
    }
    if ("wx:elif" in n.attrs || "wx:else" in n.attrs) continue;
    out += renderElement(n, ctx, components);
  }
  return out;
}

const TAG_MAP = {
  view: "div",
  text: "span",
  "scroll-view": "div",
  picker: "div",
  swiper: "div",
  "swiper-item": "div",
  "movable-area": "div",
  "movable-view": "div",
  image: "img",
};

function resolveImageSrc(src) {
  if (!src || src.startsWith("http") || src.startsWith("data:")) return src;
  const file = src.startsWith("/") ? path.join(MINI, src.slice(1)) : path.join(MINI, src);
  if (!fs.existsSync(file)) return src;
  const ext = path.extname(file).toLowerCase();
  const mime = ext === ".svg" ? "image/svg+xml" : ext === ".png" ? "image/png" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "application/octet-stream";
  return `data:${mime};base64,${fs.readFileSync(file).toString("base64")}`;
}

function renderElement(node, ctx, components) {
  if (node.attrs["wx:for"] !== undefined) {
    let list = evalExpr(node.attrs["wx:for"], ctx);
    if (!Array.isArray(list)) list = [];
    const itemName = node.attrs["wx:for-item"] || "item";
    const indexName = node.attrs["wx:for-index"] || "index";
    const shallow = { ...node, attrs: { ...node.attrs } };
    delete shallow.attrs["wx:for"];
    delete shallow.attrs["wx:for-item"];
    delete shallow.attrs["wx:for-index"];
    delete shallow.attrs["wx:key"];
    return list.map((item, idx) => renderSingle(shallow, { ...ctx, [itemName]: item, [indexName]: idx, item: itemName === "item" ? item : ctx.item, index: indexName === "index" ? idx : ctx.index }, components)).join("");
  }
  return renderSingle(node, ctx, components);
}

function renderSingle(node, ctx, components) {
  if (node.tag === "block") return renderChildren(node.children, ctx, components);

  if (components[node.tag]) return renderComponent(node.tag, node.attrs, ctx, components);

  const attrs = node.attrs;
  const htmlAttrs = [];
  let extraStyle = "";
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("wx:") || k.startsWith("bind") || k.startsWith("catch") || k === "hover-class" || k === "focus") continue;
    if (k === "style") { extraStyle += convertRpxInline(interp(v, ctx)); continue; }
    if (k === "class") { htmlAttrs.push(`class="${escapeAttr(interp(v, ctx))}"`); continue; }
    if (k === "value" || k === "placeholder" || k === "type" || k === "maxlength") { htmlAttrs.push(`${k}="${escapeAttr(interp(v, ctx))}"`); continue; }
    if (k === "mode" || k === "src" || k === "checked" || k === "color" || k === "disabled") continue;
    htmlAttrs.push(`${k}="${escapeAttr(interp(v, ctx))}"`);
  }
  if (attrs["scroll-x"] !== undefined || (attrs.class && String(attrs.class).includes("scroll"))) {
    extraStyle += "overflow-x:auto;";
  }

  if (node.tag === "switch") {
    const on = evalExpr(attrs.checked || "false", ctx) === true;
    const color = attrs.color || "#4B63D3";
    const cls = `${interp(attrs.class || "", ctx)} switch-mock${on ? " on" : ""}`.trim();
    return `<span ${htmlAttrs.filter((a) => !a.startsWith("class=")).join(" ")} class="${escapeAttr(cls)}" style="--sw-color:${escapeAttr(color)};${extraStyle}"><span class="switch-thumb"></span></span>`;
  }

  if (node.tag === "input") {
    return `<input ${htmlAttrs.join(" ")} style="${extraStyle}" readonly />`;
  }
  if (node.tag === "textarea") {
    const val = attrs.value ? interp(attrs.value, ctx) : "";
    return `<textarea ${htmlAttrs.join(" ")} style="${extraStyle}">${escapeHtml(val)}</textarea>`;
  }
  if (node.tag === "image") {
    const src = resolveImageSrc(interp(attrs.src || "", ctx));
    return `<img ${htmlAttrs.join(" ")} src="${escapeAttr(src)}" style="${extraStyle}" />`;
  }

  const tag = TAG_MAP[node.tag] || node.tag;
  const inner = renderChildren(node.children, ctx, components);
  return `<${tag} ${htmlAttrs.join(" ")} style="${extraStyle}">${inner}</${tag}>`;
}

const SHELL_CSS = `
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #F4F6FA; -webkit-font-smoothing: antialiased; }
body { width: 100%; overflow-x: hidden; }
img { display: block; object-fit: contain; }
button { margin: 0; font-family: inherit; cursor: pointer; }
button::after { border: none; }
input { font-family: inherit; }
.switch-mock { position: relative; width: 50px; height: 30px; border-radius: 999px; background: #CBD5E1; display: inline-block; vertical-align: middle; flex-shrink: 0; }
.switch-mock .switch-thumb { position: absolute; top: 2px; left: 2px; width: 26px; height: 26px; border-radius: 50%; background: #FFFFFF; }
.switch-mock.on { background: var(--sw-color, #4B63D3); }
.switch-mock.on .switch-thumb { left: 22px; }
`;

function buildPreviewHtml(name, route, scenarioData) {
  const pageBase = path.join(MINI, route);
  const pageWxml = fs.readFileSync(pageBase + ".wxml", "utf8");
  const pageJson = JSON.parse(fs.readFileSync(pageBase + ".json", "utf8"));
  const pageWxss = fs.readFileSync(pageBase + ".wxss", "utf8");
  const appWxss = fs.readFileSync(path.join(MINI, "app.wxss"), "utf8");

  const pageDataDef = loadJsDefinition(pageBase + ".js", "page") || {};
  const baseData = deepClone(pageDataDef.data || {}) || {};

  const components = {};
  Object.entries({ ...globalComponents, ...(pageJson.usingComponents || {}) }).forEach(([tag, p]) => {
    components[tag] = p.startsWith("/") ? path.join(MINI, p.slice(1)) : path.resolve(path.dirname(pageBase), p);
  });

  const extraCss = currentExtraCss = [];
  const tree = parseWxml(pageWxml);
  const ctx = { ...baseData, ...scenarioData };
  const bodyHtml = renderChildren(tree.children, ctx, components);

  const css = wxssToCss(appWxss) + "\n" + wxssToCss(pageWxss) + "\n" + extraCss.join("\n") + "\n" + SHELL_CSS;
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
<title>${escapeHtml(name)}</title>
<style>${css}</style>
</head>
<body>${bodyHtml}<script>
if (location.search.indexOf("audit=1") !== -1) {
  window.addEventListener("load", function () {
    var vw = window.innerWidth;
    var overflowX = document.documentElement.scrollWidth - vw;
    var clipped = [];
    var truncated = [];
    var smallTargets = [];
    var all = document.querySelectorAll("body *");
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      var cs = getComputedStyle(el);
      if (cs.position === "fixed" || cs.visibility === "hidden") continue;
      var inScroller = false;
      var p = el.parentElement;
      while (p && p !== document.body) {
        var pcs = getComputedStyle(p);
        if (/auto|scroll/.test(pcs.overflowX)) { inScroller = true; break; }
        p = p.parentElement;
      }
      if (!inScroller && r.right > vw + 1.5) {
        clipped.push((el.className || el.tagName) + " right=" + Math.round(r.right));
      }
      if (cs.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 2 && el.textContent.trim()) {
        truncated.push(el.textContent.trim().slice(0, 24));
      }
      var cls = String(el.className || "");
      if (/(?:^|\\s)(?:primary-btn|ghost-btn|spell-submit-btn|next-action|flow-primary|completion-primary)(?:\\s|$)/.test(cls) && r.height < 47) {
        smallTargets.push(cls + " h=" + Math.round(r.height));
      }
    }
    var pre = document.createElement("pre");
    pre.id = "audit-json";
    pre.textContent = JSON.stringify({ width: vw, overflowX: overflowX, clipped: clipped.slice(0, 12), truncated: truncated.slice(0, 12), smallTargets: smallTargets });
    document.body.appendChild(pre);
  });
}
</script></body>
</html>`;
}

const studentMock = {
  _id: "stu1", name: "冯嘉文", initial: "冯", grade: "三年级", subject: "英语", teacherName: "朱老师",
  vocabularyEnabled: true, englishCourseEnabled: true, mistakeLearningEnabled: true, frenchLearningEnabled: true,
  progressLabel: "12 / 36 课", progressPercent: 33, progressTone: "normal", progressUnit: "lesson",
};

const flowProps = {
  student: studentMock,
  studentId: "stu1",
  vocabularyPulse: { enabled: true, goal: 10, reviewedCount: 0, completed: false },
  vocabularyQuizPulse: { enabled: true, completed: false, count: 0 },
  pendingHomework: null,
  homeworkSummary: { total: 3, completed: 3, pending: 0 },
  englishCourseEnabled: true,
  mistakeLearningEnabled: true,
};

const heatmapWeeks = Array.from({ length: 12 }, (_, w) => ({
  id: `w${w}`,
  days: [0, 1, 2, 3, 4].map((d) => ({
    learningDay: 20700 + w * 7 + d,
    dateKey: `12-${String(w + 1).padStart(2, "0")}`,
    activityLevel: (w + d) % 5 === 0 ? 0 : ((w * 3 + d) % 4) + 1,
    activityCount: 3, reviewedWordCount: 10, spellingActionCount: 8, quizSessionCount: 1, phraseActionCount: 4, articleReadCount: 1,
  })),
}));

const SCENARIOS = [
  {
    name: "student-home", title: "学生首页 · 今日学习流程", route: "pages/index/index",
    data: {
      isStudent: true, isTeacher: false, isGuest: false, isTeacherPreview: false,
      currentStudent: studentMock, homeTitle: "朱老师英语课堂", studentPrimaryAction: { label: "下一步" },
      ...flowProps, studentLearningActivities: [
        { _id: "a1", activityType: "teacherReminder", title: "费用调整", activityText: "家长您好，本节课后请提醒我一下", activityLabel: "12月23日" },
        { _id: "a2", title: "单词小测已完成", activityText: "答对 9/10 题，1 个词可以再练", activityLabel: "12月22日" },
      ],
      stats: { progress: { progressText: "12 / 36 课", progressPercent: 33, progressTone: "normal" }, mistakeCount: 4 },
      recentLessons: [{ _id: "l1", title: "一般现在时与日常表达", lessonDate: "12月21日", summary: "掌握 be 动词和频率副词位置。", homeworkTask: true, homeworkCompleted: true }],
    },
  },
  {
    name: "teacher-home", title: "教师首页", route: "pages/index/index",
    data: {
      isTeacher: true, isStudent: false, isGuest: false, isTeacherPreview: false, teacherName: "朱老师",
      todoSummary: { totalCount: 5, recordingCount: 2, homeworkCount: 1, vocabularyCount: 1, inactivityCount: 1 },
      studentsProgress: [
        { _id: "s1", name: "冯嘉文", initial: "冯", grade: "三年级", progressLabel: "12 / 36 课", hasPlannedLessonCount: true, progressPercent: 33, progressTone: "normal", vocabularyPulse: { enabled: true, reviewedCount: 8, goal: 10 } },
        { _id: "s2", name: "李晓明", initial: "李", grade: "五年级", progressLabel: "20 / 40 课", hasPlannedLessonCount: true, progressPercent: 50, progressTone: "normal", vocabularyPulse: { enabled: true, reviewedCount: 10, goal: 10, completed: true } },
      ],
      stats: { studentCount: 2 },
      recentLessons: [{ _id: "l1", title: "期末复习：现在进行时", lessonDate: "12月24日", studentName: "冯嘉文", subject: "英语", summary: "区分动作发生时间和状态变化。", homeworkTask: true, homeworkCompleted: false, recordingTaskEnabled: true }],
    },
  },
  {
    name: "teacher-todos", title: "教师待办", route: "pages/teacher-todos/index",
    data: {
      isTeacher: true, loading: false, noPermission: false,
      summary: { totalCount: 5, studentCount: 2, recordingCount: 2, homeworkCount: 1, vocabularyCount: 1, inactivityCount: 1 },
      filters: [{ key: "all", label: "全部", count: 5 }, { key: "recording", label: "录音", count: 2 }, { key: "homework", label: "作业", count: 1 }, { key: "vocabulary", label: "单词", count: 1 }], activeFilter: "all",
      visibleTodos: [
        { _id: "t1", priority: "attention", studentName: "冯嘉文", category: "recording", categoryLabel: "待查录音", title: "英语朗读打卡录音", detail: "提交了 2 段课文朗读音频，请听评并给出反馈。", meta: "12月24日", timeLabel: "18:30", actionLabel: "去点评" },
        { _id: "t2", priority: "normal", studentName: "李晓明", category: "homework", categoryLabel: "课后任务", title: "Unit 4 句型仿写", detail: "已完成提交，等待老师检查。", meta: "12月23日", actionLabel: "查看作业" },
      ],
    },
  },
  {
    name: "teacher-workbench", title: "教师管理", route: "pages/teacher-workbench/index",
    data: {
      isTeacher: true, loading: false, noPermission: false, activeCount: 3, hiddenCount: 0,
      calibrationRows: [
        { studentId: "s1", name: "冯嘉文", note: "拼写与回忆间隔稳定，建议维持当前难度", tone: "stable", statusLabel: "节奏稳定" },
        { studentId: "s2", name: "李晓明", note: "连续 3 天有词到期未复习，建议跟进", tone: "attention", statusLabel: "需要关注" },
      ],
      hiddenStudents: [],
    },
  },
  {
    name: "student-detail", title: "学生详情 · 概览", route: "pages/student-detail/index",
    data: {
      isTeacher: true, isTeacherPreview: false, student: studentMock, showEnglishLearning: true,
      cycleStatus: { label: "第 12 课进行中", isReviewPhase: false }, showProgressEditor: false,
      sectionTabs: [{ label: "概览", value: "overview" }, { label: "计划", value: "plan" }, { label: "课程", value: "lessons" }, { label: "设置", value: "settings" }], activeSection: "overview",
      planSummary: { positionText: "第 2 / 5 阶段", stageTitle: "基础词汇与句型" },
      vocabularyOverview: { vocabularyPulse: flowProps.vocabularyPulse, vocabularyQuizPulse: flowProps.vocabularyQuizPulse, pendingHomework: null, homeworkSummary: flowProps.homeworkSummary },
      analytics: { pendingCount: 6, totalMistakeCount: 20, masteredCount: 14, topQuestionTypes: [{ label: "单项选择", percent: 60, count: 12 }, { label: "完形填空", percent: 40, count: 8 }] },
      mistakeLearningForm: { enabled: true }, courseLearningForm: { enabled: true }, frenchLearningForm: { enabled: false },
    },
  },
  {
    name: "study-spelling-word", title: "拼写训练 · 句首大写", route: "pages/vocabulary-study/index",
    data: {
      studyMode: "spelling", studentId: "stu1", student: studentMock, readOnly: true, spellLoading: false, spellError: "",
      spellDone: false, spellSessionTotal: 30, spellPosition: 9, spellProgressPercent: 30,
      spellSummaryInfo: { learningCount: 89, masteredCount: 50 }, spellScopes: [{ label: "智能" }], spellScopeLabel: "智能", spellScopeHint: "复习与新词约 3:1",
      spellCurrent: { key: "apple", word: "apple", meaning: "苹果", partOfSpeech: "n.", unitId: "food", levelLabel: "英语启蒙", hasExample: true, exampleBefore: "", exampleAfter: " are sweet and red.", letterCount: 5, isRetry: false },
      spellCells: [{ id: "c1", display: "A" }, { id: "c2", display: "", active: true }, { id: "c3", display: "" }, { id: "c4", display: "" }, { id: "c5", display: "" }],
      spellPhase: "input", firstLetterHint: true, confettiEnabled: true, spellInputInstances: [{ id: "init" }], spellInputValue: "",
    },
  },
  {
    name: "study-spelling-letter-i", title: "拼写训练 · 字母 I", route: "pages/vocabulary-study/index",
    data: {
      studyMode: "spelling", studentId: "stu1", student: studentMock, readOnly: true, spellLoading: false, spellError: "",
      spellDone: false, spellSessionTotal: 30, spellPosition: 9, spellProgressPercent: 30,
      spellSummaryInfo: { learningCount: 89, masteredCount: 50 }, spellScopes: [{ label: "智能" }], spellScopeLabel: "智能", spellScopeHint: "复习与新词约 3:1",
      spellCurrent: { key: "letter-i", word: "I i", meaning: "字母 I", partOfSpeech: "字母", unitId: "letters", levelLabel: "英语启蒙（零基础）", hasExample: true, exampleBefore: "", exampleAfter: " is between H and J in the alphabet.", letterCount: 1, isRetry: false },
      spellCells: [{ id: "c1", display: "", active: true }],
      spellPhase: "input", firstLetterHint: true, confettiEnabled: true, spellInputInstances: [{ id: "init" }], spellInputValue: "",
    },
  },
  {
    name: "vocabulary-challenge", title: "单词小测 · 数字词", route: "pages/vocabulary-challenge/index",
    data: {
      student: studentMock, message: "", loading: false, readOnly: true, completed: false, totalQuestions: 10, questionIndex: 0, progressPercent: 10,
      currentQuestion: {
        typeLabel: "单词释义 · 选择题", promptHint: "选择最合适的中文释义", prompt: "seven", direction: "wordToMeaning", partOfSpeech: "数词（num.）", answerMode: "choice",
        options: [{ id: "o1", label: "十" }, { id: "o2", label: "字母 U" }, { id: "o3", label: "字母 G" }, { id: "o4", label: "七" }],
      },
    },
  },
  {
    name: "student-vocabulary", title: "单词学习记录", route: "pages/vocabulary/index",
    data: {
      message: "", loading: false, catalogMode: false, student: studentMock, enabled: true, isTeacherManager: false, readOnly: false,
      dailyPlan: { dailyGoal: 10 }, summary: { todayReviewedCount: 6, todayRemainingCount: 4 },
      settings: { includeMistakeWords: false }, detailSection: "words", browsePanelOpen: false,
      libraries: [], stats: { total: 202, mastered: 50, learning: 89 },
    },
  },
  {
    name: "phrases", title: "短语训练", route: "vocabulary-lab/pages/phrases/index",
    data: {
      student: studentMock, loading: false, message: "", readOnly: false, completed: false, currentIndex: 0,
      scopes: [{ value: "today", label: "今日重点" }, { value: "all", label: "全部短语" }], scope: "today",
      categories: [{ value: "all", label: "全部场景" }, { value: "school", label: "校园" }, { value: "daily", label: "日常" }], category: "all",
      items: Array.from({ length: 10 }, (_, i) => ({ id: i })),
      current: { categoryLabel: "校园问候", sentence: "How are you ____ today?", translation: "你今天感觉怎么样？", options: [{ label: "doing" }, { label: "do" }, { label: "did" }, { label: "does" }] },
    },
  },
  {
    name: "article", title: "今日文章", route: "vocabulary-lab/pages/article/index",
    data: {
      student: studentMock, loading: false, message: "", readOnly: false,
      article: {
        id: "art1", title: "A Busy Morning at School", levelLabel: "A1", topic: "校园生活", wordCount: 86, summary: "通过早晨到校的对话学习时间与课程表达。",
        focusWords: [{ key: "w1", word: "schedule", meaning: "日程安排" }, { key: "w2", word: "breakfast", meaning: "早餐" }, { key: "w3", word: "subject", meaning: "科目" }],
        paragraphs: [{ id: "p1", text: "Mia gets up at seven every morning. After a quick breakfast, she walks to school with her brother.", showTranslation: false }],
        questions: [{ id: "q1", question: "What time does Mia get up?", showAnswer: false }],
      }, alternatives: [{ id: "a2", topic: "周末计划" }, { id: "a3", topic: "我的家人" }], completed: false,
    },
  },
  {
    name: "dashboard", title: "学习看板", route: "vocabulary-lab/pages/dashboard/index",
    data: {
      student: studentMock, loading: false, message: "", readOnly: false,
      summaryCards: [
        { value: "42", label: "累计学习天数", note: "从开始学习起" },
        { value: "1,286", label: "复习词次", note: "全部历史累计" },
        { value: "6 天", label: "当前连续", note: "保持得很好" },
        { value: "18 天", label: "历史最长连续", note: "个人最好纪录" },
      ],
      heatmapWeeks, selectedDay: heatmapWeeks[11].days[3],
      recentRows: [{ label: "单词复习", recent: 120, previous: 98, unit: "词" }, { label: "小测", recent: 6, previous: 4, unit: "轮" }],
      dashboard: { recent7: { spellingAccuracy: 88, quizAccuracy: 92, phraseAccuracy: 85 } },
    },
  },
  {
    name: "french-learning", title: "法语首页", route: "pages/french-learning/index",
    data: {
      welcomeTitle: "Bonjour，冯嘉文", enabled: true, loading: false, message: "", isTeacherPreview: false,
      overview: { wordSummary: { reviewedCount: 12 }, sentenceSummary: { completedCount: 5 } },
      dashboard: {
        streakDays: 3, today: { dueCount: 4, newRemainingCount: 6, activityCount: 5, goal: 15, goalPercent: 33 },
        dailyPath: { title: "10 分钟今日路线", completed: false, completedStepCount: 1, totalStepCount: 3, progressPercent: 33, estimatedMinutes: 7, steps: [
          { key: "v", order: 1, title: "词汇热身", caption: "复习 4 个到期词", progressText: "4/4", state: "done", completed: true },
          { key: "s", order: 2, title: "听力跟读", caption: "听一句日常问候", progressText: "0/1", state: "current", completed: false },
          { key: "r", order: 3, title: "短文理解", caption: "读懂校园对话", progressText: "0/1", state: "upcoming", completed: false },
        ] },
        memoryOverview: { reviewedWordCount: 0 },
        levelProgress: [{ cefrLevel: "A1", status: "基础积累中", overallPercent: 36 }],
      },
      dailySpotlight: { cefrLevel: "A1", text: "Bonjour, comment ça va ?", translationCN: "你好，最近怎么样？", noteCN: "熟人见面最自然的问候方式。" },
    },
  },
  {
    name: "achievements", title: "学习成就", route: "engagement/pages/achievements/index",
    data: {
      loading: false, message: "", student: studentMock,
      dashboard: {
        level: { number: 3, title: "坚持之星", progressPercent: 64, pointsToNext: 45, nextTitle: "自律达人" },
        totalPoints: 486, weeklyPoints: 68, streakDays: 6, unlockedAchievementCount: 4, weekLabel: "12月21日 - 12月27日",
        achievements: [
          { id: "1", mark: "词", title: "词汇小达人", description: "累计掌握 50 个单词", unlocked: true, progressPercent: 100, progressText: "已达成" },
          { id: "2", mark: "持", title: "连续打卡", description: "连续学习满 7 天", unlocked: false, progressPercent: 85, progressText: "6 / 7 天" },
          { id: "3", mark: "句", title: "跟读练习家", description: "完成 20 次朗读练习", unlocked: true, progressPercent: 100, progressText: "已达成" },
          { id: "4", mark: "进", title: "稳步前进", description: "累计完成 10 次小测", unlocked: false, progressPercent: 60, progressText: "6 / 10 次" },
        ],
        weeklyRank: 2, pkMessage: "本周表现不错，继续保持节奏！",
        weeklyRanking: [
          { rowKey: "r1", rank: 1, rankMark: "冠", displayName: "李晓明", isCurrent: false, pkScore: 82, participantLabel: "真实同学" },
          { rowKey: "r2", rank: 2, rankMark: "亚", displayName: "冯嘉文", isCurrent: true, pkScore: 68, participantLabel: "本人" },
        ],
      },
    },
  },
];

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const only = process.argv.find((a) => a.startsWith("--only="));
  const filter = only ? only.split("=")[1] : null;
  const manifest = [];
  for (const s of SCENARIOS) {
    if (filter && s.name !== filter) continue;
    stylesSeen.clear();
    const html = buildPreviewHtml(s.name, s.route, s.data);
    const fileName = `${s.name}.html`;
    fs.writeFileSync(path.join(OUT, fileName), html, "utf8");
    manifest.push({ name: s.name, title: s.title, route: s.route, file: fileName });
  }
  fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
  fs.writeFileSync(path.join(OUT, "index.html"), `<!doctype html><meta charset="utf-8"><title>UI Preview</title><body style="font-family:sans-serif;padding:24px">${manifest.map((m) => `<div><a href="${m.file}">${m.title} (${m.file})</a></div>`).join("")}</body>`, "utf8");
  console.log(`Rendered ${manifest.length} UI preview pages into ${path.relative(ROOT, OUT)}`);

  const serveArg = process.argv.find((a) => a.startsWith("--serve"));
  if (serveArg) {
    const port = Number(serveArg.split("=")[1]) || 8765;
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      const safe = path.normalize(urlPath).replace(/^(\.\.(\/|\\|$))+/, "");
      const file = path.join(OUT, safe === "/" ? "index.html" : safe);
      if (!file.startsWith(OUT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end("not found"); return;
      }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(fs.readFileSync(file));
    });
    server.listen(port, "127.0.0.1", () => {
      console.log(`Serving UI previews at http://127.0.0.1:${port}/`);
    });
  }
}

if (require.main === module) main();

module.exports = { buildPreviewHtml, SCENARIOS, OUT, MINI, ROOT };
