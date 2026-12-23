const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const miniRoot = path.join(root, "miniprogram");
const read = (...parts) => fs.readFileSync(path.join(miniRoot, ...parts), "utf8");

const appConfig = JSON.parse(read("app.json"));
const allPages = (appConfig.pages || []).concat(
  (appConfig.subpackages || []).flatMap((subpackage) => (
    subpackage.pages.map((page) => `${subpackage.root}/${page}`)
  ))
);
allPages.forEach((pagePath) => {
  const wxml = read(pagePath + ".wxml").replace(/<!--[^]*?-->/g, "").trim();
  const rootTag = wxml.match(/^<view\b[^>]*>/);
  assert(rootTag, `${pagePath}: root must be a view`);
  const className = (rootTag[0].match(/class="([^"]+)"/) || [])[1] || "";
  assert(className.split(/\s+/).includes("page"), `${pagePath}: root is missing .page`);
});

const appWxss = read("app.wxss");
assert(!appWxss.includes("backdrop-filter"), "backdrop-filter must stay disabled");
assert(!appWxss.includes("pageCurtainReveal") && !appWxss.includes(".page::after"), "curtain wipe must stay removed");
assert(!appWxss.includes("pageEnter") && !appWxss.includes("cardEnter"), "old text entry fades remain");
const plainPageBlocks = appWxss.match(/(?:^|\})\s*\.page\s*\{[^}]*\}/g) || [];
plainPageBlocks.forEach((block) => {
  assert(!/animation\s*:/.test(block), `.page container must not animate: ${block}`);
});
assert(/\.ui-pressed\s*\{[^}]*transform:\s*scale\(/.test(appWxss), "ui-pressed needs press feedback");
assert(appWxss.includes("button.button-hover") && appWxss.includes("transition-duration: 0.08s"), "native buttons need press feedback");

const nav = require(path.join(miniRoot, "utils/tabNavigation"));
let pages = [];
let navCalls = [];
global.getCurrentPages = () => pages;
global.wx = {
  navigateTo(options) { navCalls.push(["push", options.url]); },
  navigateBack(options) { navCalls.push(["back", options.delta]); },
  redirectTo(options) { navCalls.push(["redirect", options.url]); },
  reLaunch(options) { navCalls.push(["relaunch", options.url]); },
};

pages = [{ route: "pages/index/index", options: {} }];
assert.strictEqual(nav.switchTabPage({ url: "/pages/teacher-todos/index" }), "push");
assert.deepStrictEqual(navCalls, [["push", "/pages/teacher-todos/index"]]);

navCalls = [];
pages = [
  { route: "pages/index/index", options: {} },
  { route: "pages/teacher-todos/index", options: {} },
  { route: "pages/teacher-workbench/index", options: {} },
];
assert.strictEqual(nav.switchTabPage({ url: "/pages/teacher-todos/index" }), "back");
assert.deepStrictEqual(navCalls, [["back", 1]]);

navCalls = [];
pages = [
  { route: "pages/index/index", options: {} },
  { route: "pages/index/index", options: { mode: "teacherPreview", previewStudentId: "s1" } },
];
assert.strictEqual(nav.switchTabPage({
  url: "/pages/index/index",
  expectedOptions: { mode: "", previewStudentId: "" },
}), "back");
assert.deepStrictEqual(navCalls, [["back", 1]], "normal home must not reuse a preview home instance");

navCalls = [];
pages = Array.from({ length: 9 }, (_, index) => ({ route: `pages/p${index}/index`, options: {} }));
assert.strictEqual(nav.switchTabPage({ url: "/pages/teacher-todos/index" }), "replace");
assert.deepStrictEqual(navCalls, [["redirect", "/pages/teacher-todos/index"]]);
delete global.getCurrentPages;
delete global.wx;

function loadComponent(relativePath, extraSandbox = {}) {
  const source = read(...relativePath.split("/"));
  let definition;
  const timers = [];
  const sandbox = {
    Component(config) { definition = config; },
    Page(config) { definition = config; },
    getApp: () => ({ globalData: {} }),
    setTimeout(callback) { timers.push(callback); return timers.length; },
    require() { return {}; },
    console: Object.assign(Object.create(console), { warn() {} }),
    ...extraSandbox,
  };
  vm.runInNewContext(source, sandbox, { filename: relativePath });
  const instance = {
    properties: {},
    data: JSON.parse(JSON.stringify(definition.data || {})),
    setData(patch) { Object.assign(this.data, patch); },
  };
  Object.keys(definition).forEach((name) => {
    if (typeof definition[name] === "function") instance[name] = definition[name].bind(instance);
  });
  Object.keys(definition.methods || {}).forEach((name) => {
    instance[name] = definition.methods[name].bind(instance);
  });
  return {
    instance,
    definition,
    flush() {
      let guard = 0;
      while (timers.length && guard < 20) {
        timers.shift()();
        guard += 1;
      }
    },
  };
}

const teacherNavOptions = [];
const teacher = loadComponent("components/teacher-tabbar/index.js", {
  require: (request) => request.includes("tabNavigation")
    ? { switchTabPage: (options) => { teacherNavOptions.push(options); return "push"; } }
    : {},
});
teacher.instance.properties.current = "home";
teacher.instance.switchTab({ currentTarget: { dataset: { key: "home" } } });
assert.strictEqual(teacherNavOptions.length, 0, "current tab must not navigate");
teacher.instance.switchTab({ currentTarget: { dataset: { key: "todos" } } });
teacher.instance.switchTab({ currentTarget: { dataset: { key: "workbench" } } });
assert.strictEqual(teacherNavOptions.length, 1, "rapid taps must only navigate once");
assert.strictEqual(teacherNavOptions[0].url, "/pages/teacher-todos/index");
assert.strictEqual(teacher.instance.data.pressedKey, "todos");
teacher.flush();
assert.strictEqual(teacher.instance.data.pressedKey, "");

const studentNavOptions = [];
const student = loadComponent("components/student-tabbar/index.js", {
  require: (request) => request.includes("tabNavigation")
    ? { switchTabPage: (options) => { studentNavOptions.push(options); return "push"; } }
    : {},
});
student.instance.properties.current = "learning";
student.instance.properties.mode = "teacherPreview";
student.instance.properties.previewStudentId = "student 1";
student.instance.switchTab({ currentTarget: { dataset: { key: "achievements" } } });
assert.strictEqual(studentNavOptions.length, 1);
assert(studentNavOptions[0].url.includes("mode=teacherPreview") && studentNavOptions[0].url.includes("previewStudentId=student%201"));
assert.strictEqual(studentNavOptions[0].expectedOptions.previewStudentId, "student 1");

(async () => {
  let resolveSilent;
  let callCount = 0;
  const callCloud = () => {
    callCount += 1;
    if (callCount === 1) {
      return Promise.resolve({ result: { success: true, items: [{ _id: "t1", category: "recording" }], summary: { totalCount: 1 } } });
    }
    return new Promise((resolve, reject) => { resolveSilent = { resolve, reject }; });
  };
  const todos = loadComponent("pages/teacher-todos/index.js", {
    require: (request) => request.includes("utils/cloud") ? { callCloud } : {},
  });
  todos.instance.onLoad();
  todos.instance.onShow();
  assert.strictEqual(todos.instance.data.loading, true, "initial load may show progress");
  await new Promise((resolve) => setImmediate(resolve));
  assert.strictEqual(todos.instance.data.loading, false);
  assert.strictEqual(todos.instance.data.isTeacher, true);
  assert.strictEqual(todos.instance.data.visibleTodos.length, 1);

  todos.instance.onShow();
  assert.strictEqual(todos.instance.data.loading, false, "revisiting todos must not clear content into loading state");
  assert.strictEqual(todos.instance.data.visibleTodos.length, 1);
  resolveSilent.reject(new Error("offline"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.strictEqual(todos.instance.data.visibleTodos.length, 1, "failed silent refresh must keep existing content");
  assert.strictEqual(todos.instance.data.isTeacher, true);

  ["teacher-todos", "teacher-workbench"].forEach((page) => {
    const wxml = read("pages", page, "index.wxml");
    assert(wxml.includes('<teacher-tabbar wx:if="{{isTeacher}}"'), `${page} teacher tabbar guard changed`);
  });
  ["teacher-tabbar", "student-tabbar"].forEach((name) => {
    const wxss = read("components", name, "index.wxss");
    assert(wxss.includes(".tab-pressing .tab-icon") && wxss.includes("transition: transform"), `${name} is missing icon motion`);
    const labelBlock = (wxss.match(/\.tab-label\s*\{[^}]*\}/) || [""])[0];
    assert(!/transform|animation|opacity/.test(labelBlock), `${name} tab label must stay sharp`);
  });

  console.log(`ui motion validation passed (${allPages.length} pages)`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
