const { describeStagePosition } = require("../../utils/learningStage");
const { callCloud } = require("../../utils/cloud");

const MAX_CUSTOM_STAGES = 12;

const labelDraftStages = (stages) => {
  let formalIndex = 0;
  return stages.map((stage) => {
    const isPreparatory = stage.isPreparatory === true;
    if (!isPreparatory) formalIndex += 1;
    return Object.assign({}, stage, {
      labelText: isPreparatory ? "阶段 0" : `第 ${formalIndex} 阶段`,
    });
  });
};

const buildPlanView = (radar) => {
  if (!radar || !radar.available) return null;
  const stages = radar.stageOptions || [];
  const currentStageId = radar.currentStage.stageId;
  const position = describeStagePosition(stages, currentStageId);
  return {
    positionText: position.positionText,
    currentStageId,
    hasCustomStages: radar.hasCustomStages === true,
    stageTitle: radar.currentStage.stageTitle,
    stageGoal: radar.currentStage.goal || "",
    steps: position.steps,
    stageOptions: stages.map((stage) => ({
      stageId: stage.stageId,
      stageLabel: stage.stageLabel,
      stageTitle: stage.stageTitle,
      goal: stage.goal || "",
      isPreparatory: stage.isPreparatory === true || stage.stageLabel === "阶段 0",
    })),
  };
};

Component({
  options: {
    styleIsolation: "apply-shared",
  },

  properties: {
    radar: {
      type: Object,
      value: null,
    },
    studentId: {
      type: String,
      value: "",
    },
  },

  data: {
    plan: null,
    saving: false,
    showStageSheet: false,
    sheetMode: "select",
    selectedStageId: "",
    draftStages: [],
    draftCurrentStageId: "",
    draftDirty: false,
    draftFallbackNotice: "",
    showAddSource: false,
  },

  observers: {
    radar(radar) {
      this.setData({ plan: buildPlanView(radar) });
    },
  },

  methods: {
    noop() {},

    openStageSheet() {
      if (this.data.saving || !this.data.plan) return;
      this.setData({
        showStageSheet: true,
        sheetMode: "select",
        selectedStageId: this.data.plan.currentStageId,
        draftStages: [],
        draftDirty: false,
        draftFallbackNotice: "",
        showAddSource: false,
      });
    },

    closeStageSheet() {
      if (this.data.saving) return;
      this.setData({ showStageSheet: false, sheetMode: "select", showAddSource: false });
    },

    selectStageOption(e) {
      const stageId = String(e.currentTarget.dataset.id || "");
      if (stageId) this.setData({ selectedStageId: stageId });
    },

    confirmSelectedStage() {
      const plan = this.data.plan;
      if (this.data.saving || !plan) return;
      const targetId = this.data.selectedStageId;
      if (!targetId || targetId === plan.currentStageId) {
        this.closeStageSheet();
        return;
      }
      this.savePlan({
        currentStageId: targetId,
        teacherPinnedSkillIds: [],
        confirmStageChange: true,
      }, "学习阶段已更新", () => {
        this.closeStageSheet();
      });
    },

    openCustomStageEditor() {
      const plan = this.data.plan;
      if (!plan || this.data.saving) return;
      const draftStages = labelDraftStages(plan.stageOptions.map((stage, index) => ({
        stageId: stage.stageId,
        draftKey: stage.stageId || `draft_${index}`,
        stageTitle: stage.stageTitle,
        goal: stage.goal,
        sourceStageId: stage.stageId,
        isPreparatory: stage.isPreparatory === true || stage.stageLabel === "阶段 0",
      })));
      this.setData({
        sheetMode: "edit",
        draftStages,
        draftCurrentStageId: plan.currentStageId,
        draftDirty: false,
        draftFallbackNotice: "",
        showAddSource: false,
      });
    },

    backToStageSelect() {
      if (this.data.saving) return;
      if (!this.data.draftDirty) {
        this.setData({ sheetMode: "select", draftDirty: false, showAddSource: false });
        return;
      }
      wx.showModal({
        title: "放弃未保存的修改？",
        content: "刚才改动的阶段名称和顺序还没有保存。",
        confirmText: "放弃修改",
        cancelText: "继续编辑",
        success: (res) => {
          if (res.confirm) this.setData({ sheetMode: "select", draftDirty: false, showAddSource: false });
        },
      });
    },

    applyDraftList(list, preferredCurrentId, fallbackNotice) {
      const draftStages = labelDraftStages(list);
      let targetId = preferredCurrentId !== undefined ? preferredCurrentId : this.data.draftCurrentStageId;
      let notice = fallbackNotice !== undefined ? fallbackNotice : this.data.draftFallbackNotice;
      if (!draftStages.some((stage) => stage.stageId && stage.stageId === targetId)) {
        const fallback = draftStages.find((stage) => !stage.isPreparatory) || draftStages[0];
        targetId = fallback ? fallback.stageId : "";
        notice = fallback && fallback.stageId
          ? `原当前阶段已调整，保存时将切换到「${fallback.labelText} · ${fallback.stageTitle}」`
          : "";
      }
      this.setData({
        draftStages,
        draftCurrentStageId: targetId,
        draftFallbackNotice: notice,
        draftDirty: true,
      });
    },

    onDraftTitleInput(e) {
      const index = Number(e.currentTarget.dataset.index);
      if (!this.data.draftStages[index]) return;
      this.setData({
        [`draftStages[${index}].stageTitle`]: e.detail.value,
        draftDirty: true,
      });
    },

    onDraftGoalInput(e) {
      const index = Number(e.currentTarget.dataset.index);
      if (!this.data.draftStages[index]) return;
      this.setData({
        [`draftStages[${index}].goal`]: e.detail.value,
        draftDirty: true,
      });
    },

    moveDraftStage(e) {
      if (this.data.saving) return;
      const index = Number(e.currentTarget.dataset.index);
      const nextIndex = index + (e.currentTarget.dataset.direction === "up" ? -1 : 1);
      const list = this.data.draftStages.slice();
      if (index < 0 || nextIndex < 0 || index >= list.length || nextIndex >= list.length) return;
      const moved = list[index];
      list[index] = list[nextIndex];
      list[nextIndex] = moved;
      this.applyDraftList(list);
    },

    removeDraftStage(e) {
      if (this.data.saving) return;
      const index = Number(e.currentTarget.dataset.index);
      const list = this.data.draftStages.slice();
      if (list.length <= 1) {
        wx.showToast({ title: "至少保留 1 个阶段", icon: "none" });
        return;
      }
      const target = list[index];
      if (!target) return;
      wx.showModal({
        title: `删除「${target.stageTitle}」？`,
        content: "这里只调整阶段列表，已经保存的历史课堂记录会保留。",
        confirmText: "删除阶段",
        confirmColor: "#4b63d3",
        success: (res) => {
          if (!res.confirm) return;
          list.splice(index, 1);
          this.applyDraftList(list, this.data.draftCurrentStageId);
        },
      });
    },

    toggleAddSource() {
      if (this.data.saving) return;
      if (this.data.draftStages.length >= MAX_CUSTOM_STAGES) {
        wx.showToast({ title: `阶段最多 ${MAX_CUSTOM_STAGES} 个`, icon: "none" });
        return;
      }
      this.setData({ showAddSource: !this.data.showAddSource });
    },

    addDraftStage(e) {
      if (this.data.saving) return;
      const sourceIndex = Number(e.currentTarget.dataset.index);
      const source = this.data.draftStages[sourceIndex] || this.data.draftStages[0];
      if (!source) return;
      const sourceStageId = source.sourceStageId || source.stageId;
      const sequence = (this.draftSequence || 0) + 1;
      this.draftSequence = sequence;
      const list = this.data.draftStages.concat([{
        stageId: "",
        draftKey: `draft_new_${sequence}`,
        stageTitle: "自定义阶段",
        goal: source.goal || "",
        sourceStageId,
        isPreparatory: false,
      }]);
      this.applyDraftList(list);
      this.setData({ showAddSource: false });
    },

    saveDraftStages(skipConfirm = false) {
      if (this.data.saving || !this.data.plan) return;
      const draftStages = this.data.draftStages;
      if (!draftStages.length) {
        wx.showToast({ title: "至少保留 1 个阶段", icon: "none" });
        return;
      }
      const emptyIndex = draftStages.findIndex((stage) => !String(stage.stageTitle || "").trim());
      if (emptyIndex >= 0) {
        wx.showToast({ title: `请填写第 ${emptyIndex + 1} 个阶段的名称`, icon: "none" });
        return;
      }
      const target = draftStages.find((stage) => stage.stageId === this.data.draftCurrentStageId)
        || draftStages.find((stage) => !stage.isPreparatory)
        || draftStages[0];
      const runSave = () => {
        const payloadStages = draftStages.map((stage) => ({
          stageId: stage.stageId || "",
          stageTitle: String(stage.stageTitle || "").trim(),
          goal: String(stage.goal || "").trim(),
          sourceStageId: stage.sourceStageId || stage.stageId || "",
        }));
        this.savePlan({
          currentStageId: target.stageId || this.data.plan.currentStageId,
          customStages: payloadStages,
          confirmStageChange: true,
        }, "阶段设置已保存", () => {
          this.setData({ showStageSheet: false, sheetMode: "select", draftStages: [], draftDirty: false });
        });
      };
      if (!skipConfirm && target.stageId && target.stageId !== this.data.plan.currentStageId) {
        wx.showModal({
          title: "保存并切换当前阶段？",
          content: `保存阶段设置后，当前阶段会切换到「${target.labelText} · ${target.stageTitle}」。`,
          confirmText: "确认保存",
          confirmColor: "#4b63d3",
          success: (res) => { if (res.confirm) runSave(); },
        });
        return;
      }
      runSave();
    },

    resetCustomStages() {
      if (this.data.saving || !this.data.plan || !this.data.plan.hasCustomStages) return;
      wx.showModal({
        title: "恢复默认阶段？",
        content: "阶段名称和顺序会恢复为默认列表，历史课堂记录保留。",
        confirmText: "恢复默认",
        confirmColor: "#4b63d3",
        success: (res) => {
          if (!res.confirm) return;
          this.savePlan({
            customStages: [],
            currentStageId: this.data.plan.currentStageId,
            teacherPinnedSkillIds: [],
            confirmStageChange: true,
          }, "已恢复默认阶段", () => {
            this.setData({ showStageSheet: false, sheetMode: "select", draftStages: [], draftDirty: false });
          });
        },
      });
    },

    savePlan(data, successMessage, onSuccess) {
      if (this.data.saving) return;
      this.setData({ saving: true });
      wx.showLoading({ title: "保存中", mask: true });
      callCloud({
        type: "updateStudentLearningPlan",
        data: Object.assign({ studentId: this.data.studentId }, data),
      }).then((res) => {
        const result = res.result || {};
        if (!result.success) throw new Error(result.message || "保存失败，请再试一次");
        if (Array.isArray(data.customStages) && result.hasCustomStages !== (data.customStages.length > 0)) {
          throw new Error("云函数尚未更新，请先上传 quickstartFunctions 后再保存自定义阶段");
        }
        this.setData({ saving: false });
        wx.showToast({ title: successMessage, icon: "none" });
        this.triggerEvent("updated");
        if (typeof onSuccess === "function") onSuccess();
      }).catch((err) => {
        console.error(err);
        wx.showToast({ title: err.message || "保存失败，请再试一次", icon: "none" });
      }).finally(() => {
        wx.hideLoading();
        this.setData({ saving: false });
      });
    },
  },
});
