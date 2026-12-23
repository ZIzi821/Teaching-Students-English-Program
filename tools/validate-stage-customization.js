const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");
const { combineContentAndMastery, mergeContentMasteryFormValue } = require(path.join(root, "miniprogram/utils/lessonContent"));
const { describeStagePosition } = require(path.join(root, "miniprogram/utils/learningStage"));

assert.strictEqual(combineContentAndMastery(" 字母 Bb ", " 能独立指认 "), "字母 Bb\n能独立指认");
assert.strictEqual(combineContentAndMastery("字母 Bb", "字母 Bb"), "字母 Bb");
assert.strictEqual(combineContentAndMastery("", "独立完成"), "独立完成");

const planWxml = read("miniprogram/components/learning-plan/index.wxml");
assert(!planWxml.includes("<picker"), "Stage adjustment must use the custom bottom sheet, not native picker overlay");
["选择学习阶段", "自定义学习阶段", "阶段名称", "阶段说明", "上移", "下移", "新增阶段", "保存阶段设置"].forEach((text) => {
  assert(planWxml.includes(text), `learning-plan markup missing ${text}`);
});
["本阶段目标", "下节课建议", "进入下一阶段"].forEach((text) => {
  assert(!planWxml.includes(text), `learning-plan must not render removed block: ${text}`);
});
assert(!read("miniprogram/pages/add-lesson/index.wxml").includes("learning-plan-card"), "Add-lesson auto stage suggestion card is removed");
assert(!read("miniprogram/pages/lesson-detail/index.wxml").includes("learning-plan-lesson-box"), "Edit-lesson focus suggestion card is removed");
assert(!read("miniprogram/pages/add-lesson/index.js").includes("loadLearningPlanSuggestion"), "New lessons must not auto-fill suggested focus or skill targets");
assert(planWxml.includes("{{item.stageTitle}}"), "Stage titles must render as full text");
const planWxss = read("miniprogram/components/learning-plan/index.wxss");
assert(!/text-overflow:\s*ellipsis/.test(planWxss), "Stage titles must not be truncated with ellipsis");

function loadScriptDefinition(relativePath, { cloudImpl, modalConfirm = true } = {}) {
  const source = read(relativePath);
  let definition;
  const timers = [];
  const cloudCalls = [];
  const events = [];
  const wxMock = {
    showLoading() {},
    hideLoading() {},
    showToast() {},
    showModal(options) {
      if (options.success) options.success({ confirm: modalConfirm, cancel: !modalConfirm });
    },
  };
  const sandbox = {
    Component(config) { definition = config; },
    wx: wxMock,
    console: { error() {}, warn() {}, log() {} },
    setTimeout(callback) { timers.push(callback); return timers.length; },
    require(request) {
      if (request.includes("utils/cloud")) {
        return {
          callCloud(options) {
            cloudCalls.push(options);
            return Promise.resolve(cloudImpl(options)).then((result) => ({ result }));
          },
        };
      }
      if (request.includes("utils/learningStage")) return { describeStagePosition };
      throw new Error(`Unexpected require: ${request}`);
    },
  };
  vm.runInNewContext(source, sandbox, { filename: relativePath });
  const instance = {
    properties: {},
    data: JSON.parse(JSON.stringify(definition.data || {})),
    setData(patch) {
      Object.keys(patch).forEach((key) => {
        const match = key.match(/^([^[]+)\[(\d+)\]\.(.+)$/);
        if (match) {
          const list = this.data[match[1]];
          list[Number(match[2])][match[3]] = patch[key];
        } else {
          this.data[key] = patch[key];
        }
      });
    },
    triggerEvent(name, detail) { events.push({ name, detail }); },
  };
  Object.keys(definition.methods || {}).forEach((name) => {
    instance[name] = definition.methods[name].bind(instance);
  });
  return { definition, instance, cloudCalls, events };
}

(async () => {
  const cloudResponses = [];
  const loadPlan = loadScriptDefinition("miniprogram/components/learning-plan/index.js", {
    cloudImpl(options) {
      const next = cloudResponses.shift() || {
        success: true,
        hasCustomStages: Array.isArray(options.data.customStages) && options.data.customStages.length > 0,
      };
      return next instanceof Error ? Promise.reject(next) : next;
    },
  });
  const { instance } = loadPlan;
  const baseStages = [
    { stageId: "feng_stage_0", stageLabel: "阶段 0", stageTitle: "复课诊断", goal: "目标0", isPreparatory: true },
    { stageId: "feng_stage_1", stageLabel: "第 1 阶段", stageTitle: "字母数字", goal: "目标1" },
    { stageId: "feng_stage_2", stageLabel: "第 2 阶段", stageTitle: "主题单词与听辨基础", goal: "目标2" },
    { stageId: "feng_stage_3", stageLabel: "第 3 阶段", stageTitle: "自然拼读启蒙与单词认读", goal: "目标3" },
  ];
  instance.radar = null;
  const radar = {
    available: true,
    hasCustomStages: false,
    currentStage: baseStages[2],
    stageOptions: baseStages,
    skills: [],
    hasCustomStages: false,
    lessonDurationMinutes: 40,
    stageReadiness: { criteria: [] },
    prepSuggestion: {},
  };
  loadPlan.definition.observers.radar.call(instance, radar);
  assert.strictEqual(instance.data.plan.positionText, "第 2 / 3 阶段");
  assert.strictEqual(instance.data.plan.steps.length, 3);

  instance.openStageSheet();
  assert.strictEqual(instance.data.showStageSheet, true);
  assert.strictEqual(instance.data.sheetMode, "select");
  instance.selectStageOption({ currentTarget: { dataset: { id: "feng_stage_3" } } });
  instance.confirmSelectedStage();
  await new Promise((resolve) => setImmediate(resolve));
  assert.strictEqual(loadPlan.cloudCalls[0].data.currentStageId, "feng_stage_3");
  assert.strictEqual(loadPlan.cloudCalls[0].data.confirmStageChange, true);
  assert.strictEqual(instance.data.showStageSheet, false);

  instance.openStageSheet();
  instance.openCustomStageEditor();
  assert.strictEqual(instance.data.sheetMode, "edit");
  assert.strictEqual(instance.data.draftStages.length, 4);
  assert.strictEqual(instance.data.draftStages[0].labelText, "阶段 0");
  instance.onDraftTitleInput({ currentTarget: { dataset: { index: 2 } }, detail: { value: "单词主题突破" } });
  instance.onDraftGoalInput({ currentTarget: { dataset: { index: 2 } }, detail: { value: "听懂并说出主题词" } });
  instance.moveDraftStage({ currentTarget: { dataset: { index: 2, direction: "up" } } });
  assert.strictEqual(instance.data.draftStages[1].stageTitle, "单词主题突破");
  assert.strictEqual(instance.data.draftStages[0].labelText, "阶段 0");
  assert.strictEqual(instance.data.draftStages[1].labelText, "第 1 阶段");
  assert.strictEqual(instance.data.draftStages[2].labelText, "第 2 阶段");

  instance.toggleAddSource();
  instance.addDraftStage({ currentTarget: { dataset: { index: 1 } } });
  assert.strictEqual(instance.data.draftStages.length, 5);
  assert.strictEqual(instance.data.draftStages[4].stageId, "");
  assert.strictEqual(instance.data.draftStages[4].sourceStageId, "feng_stage_2");

  instance.saveDraftStages(true);
  await new Promise((resolve) => setImmediate(resolve));
  const customSaveCall = loadPlan.cloudCalls[loadPlan.cloudCalls.length - 1];
  assert(Array.isArray(customSaveCall.data.customStages) && customSaveCall.data.customStages.length === 5);
  assert.strictEqual(customSaveCall.data.customStages[1].stageTitle, "单词主题突破");
  assert.strictEqual(customSaveCall.data.customStages[4].sourceStageId, "feng_stage_2");
  assert.strictEqual(customSaveCall.data.teacherPinnedSkillIds, undefined, "Custom-stage edits must not wipe teacher pins");
  assert.strictEqual(instance.data.showStageSheet, false);

  cloudResponses.push(new Error("网络波动"));
  instance.openStageSheet();
  instance.openCustomStageEditor();
  instance.onDraftTitleInput({ currentTarget: { dataset: { index: 1 } }, detail: { value: "改名未保存成功" } });
  instance.saveDraftStages(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.strictEqual(instance.data.showStageSheet, true, "Failed custom-stage save must keep the sheet open with edits");
  assert.strictEqual(instance.data.draftStages[1].stageTitle, "改名未保存成功");

  instance.closeStageSheet();
  assert.strictEqual(instance.data.showStageSheet, false);

  const legacyBackend = loadScriptDefinition("miniprogram/components/learning-plan/index.js", {
    cloudImpl: () => ({ success: true }),
  });
  loadPlan.definition.observers.radar.call(legacyBackend.instance, radar);
  legacyBackend.instance.openStageSheet();
  legacyBackend.instance.openCustomStageEditor();
  legacyBackend.instance.saveDraftStages(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.strictEqual(legacyBackend.instance.data.showStageSheet, true, "Old backend response must not pretend custom stages saved");

  const taskFieldsSource = read("miniprogram/components/lesson-task-fields/index.js");
  const taskFieldsWxml = read("miniprogram/components/lesson-task-fields/index.wxml");
  assert(taskFieldsWxml.includes("新内容与掌握情况"));
  assert(!taskFieldsWxml.includes("今日新内容（少量）"));
  assert(taskFieldsWxml.includes("今天学了什么"), "General template label must stay unchanged");

  const fieldEvents = [];
  let fieldDef;
  const fieldSandbox = {
    Component(config) { fieldDef = config; },
    require(request) {
      if (request.includes("lessonTaskOptions")) return {
        FOLLOW_READING_GAP_OPTIONS: [], FOLLOW_READING_MODE_OPTIONS: [], FOLLOW_READING_RESPONSE_OPTIONS: [],
        HOMEWORK_DUE_OPTIONS: [{ value: 7 }], PROMPT_READING_MAX_ITEMS: 20, PROMPT_READING_RESPONSE_OPTIONS: [],
        PROMPT_READING_TEXT_MODE_OPTIONS: [], RECORDING_PREPARATION_OPTIONS: [], RECORDING_REPEAT_OPTIONS: [],
        createPromptReadingItem() { return {}; }, getRecordingTaskTypeOptions() { return [{ value: "manual" }]; },
        parsePromptReadingLines() { return []; },
      };
      if (request.includes("lessonContent")) return { combineContentAndMastery, mergeContentMasteryFormValue };
      return {};
    },
    wx: {},
  };
  vm.runInNewContext(taskFieldsSource, fieldSandbox);
  const fieldInstance = {
    data: JSON.parse(JSON.stringify(fieldDef.data)),
    setData(patch) { Object.assign(this.data, patch); },
    triggerEvent(name, detail) { fieldEvents.push({ name, detail }); },
  };
  Object.keys(fieldDef.methods).forEach((name) => { fieldInstance[name] = fieldDef.methods[name].bind(fieldInstance); });
  fieldDef.observers.form.call(fieldInstance, { lessonTemplateKey: "feng_beginner", taughtContent: "Bb", masterySummary: "能独立读" });
  assert.strictEqual(fieldInstance.data.combinedContentMastery, "Bb\n能独立读");
  fieldInstance.onCombinedContentInput({ detail: { value: "Bb 与 Cc，能独立读 Bb" } });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(fieldEvents[0].detail.updates)), { taughtContent: "Bb 与 Cc，能独立读 Bb", masterySummary: "" });
  assert.strictEqual(mergeContentMasteryFormValue("顶 ", ""), "顶 ", "Form merge helper must preserve trailing space during typing");
  fieldInstance.lastEmittedTaught = undefined;
  fieldInstance.lastEmittedMastery = undefined;
  fieldDef.observers.form.call(fieldInstance, { lessonTemplateKey: "feng_beginner", taughtContent: "顶", masterySummary: "" });
  let combinedWritesDuringTyping = 0;
  const originalFieldSetData = fieldInstance.setData;
  fieldInstance.setData = function (patch) {
    if (Object.prototype.hasOwnProperty.call(patch, "combinedContentMastery")) combinedWritesDuringTyping += 1;
    return originalFieldSetData.call(this, patch);
  };
  ["顶 ", "顶 掌握", "顶 掌握 ", "顶 掌握 第二句"].forEach((value) => {
    fieldInstance.onCombinedContentInput({ detail: { value } });
    fieldDef.observers.form.call(fieldInstance, { lessonTemplateKey: "feng_beginner", taughtContent: value, masterySummary: "" });
  });
  assert.strictEqual(combinedWritesDuringTyping, 0, "Typing and parent echo must never overwrite textarea value or eat spaces");
  fieldInstance.setData({ combinedContentMastery: "external-check" });
  fieldInstance.setData = originalFieldSetData;
  fieldInstance.onCombinedContentInput({ detail: { value: "新课 第一行 " } });
  assert.strictEqual(fieldInstance.lastEmittedTaught, "新课 第一行 ", "Trailing space must survive input handler");

  const detailWxml = read("miniprogram/pages/lesson-detail/index.wxml");
  assert(detailWxml.includes("{{lesson.contentMasteryText}}"), "Lesson detail must render merged content for beginner template");
  const backendIndex = read("cloudfunctions/quickstartFunctions/index.js");
  assert(backendIndex.includes("learningPlan: nextLearningPlan") && backendIndex.includes("customStages"), "Custom stages must persist in students.learningPlan");
  assert(!backendIndex.includes('collection("customStages")'), "Do not create a separate custom stages collection");

  console.log("validate-stage-customization.js: passed");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
