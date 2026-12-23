const {
  FOLLOW_READING_GAP_OPTIONS,
  FOLLOW_READING_MODE_OPTIONS,
  FOLLOW_READING_RESPONSE_OPTIONS,
  HOMEWORK_DUE_OPTIONS,
  PROMPT_READING_MAX_ITEMS,
  PROMPT_READING_RESPONSE_OPTIONS,
  PROMPT_READING_TEXT_MODE_OPTIONS,
  RECORDING_PREPARATION_OPTIONS,
  RECORDING_REPEAT_OPTIONS,
  createPromptReadingItem,
  getRecordingTaskTypeOptions,
  parsePromptReadingLines,
} = require("../../utils/lessonTaskOptions");
const { uploadPromptReadingImage } = require("../../utils/promptReadingImage");
const { mergeContentMasteryFormValue } = require("../../utils/lessonContent");

const indexOrZero = (index) => Math.max(0, index);

// 新建课程与编辑课程共用的“课后整理 + 课后任务 + 录音设置”表单。
// 组件只根据 form 推导选择器下标，所有修改通过 change 事件交给页面写回自己的表单。
Component({
  properties: {
    form: {
      type: Object,
      value: {},
    },
    mode: {
      type: String,
      value: "create",
    },
    recordingPlaceholder: {
      type: String,
      value: "",
    },
  },

  data: {
    homeworkDueOptions: HOMEWORK_DUE_OPTIONS,
    followReadingModeOptions: FOLLOW_READING_MODE_OPTIONS,
    followReadingGapOptions: FOLLOW_READING_GAP_OPTIONS,
    followReadingResponseOptions: FOLLOW_READING_RESPONSE_OPTIONS,
    recordingRepeatOptions: RECORDING_REPEAT_OPTIONS,
    recordingPreparationOptions: RECORDING_PREPARATION_OPTIONS,
    recordingTaskTypeOptions: getRecordingTaskTypeOptions(""),
    recordingTaskTypeIndex: 0,
    homeworkDueIndex: 0,
    followReadingModeIndex: 0,
    followReadingGapIndex: 0,
    followReadingResponseIndex: 0,
    recordingRepeatIndex: 0,
    recordingPreparationIndex: 0,
    promptTextModeOptions: PROMPT_READING_TEXT_MODE_OPTIONS,
    promptResponseOptions: PROMPT_READING_RESPONSE_OPTIONS,
    promptMaxItems: PROMPT_READING_MAX_ITEMS,
    promptTextModeIndex: 0,
    promptResponseIndex: 2,
    showPromptBulkPaste: false,
    promptBulkText: "",
    uploadingPromptKey: "",
    combinedContentMastery: "",
  },

  observers: {
    form(form) {
      const source = form || {};
      const recordingTaskTypeOptions = getRecordingTaskTypeOptions(source.lessonTemplateKey);
      const taught = String(source.taughtContent || "");
      const mastery = String(source.masterySummary || "");
      const patch = {
        recordingTaskTypeOptions,
        recordingTaskTypeIndex: indexOrZero(recordingTaskTypeOptions.findIndex((item) => item.value === source.recordingTaskType)),
        homeworkDueIndex: indexOrZero(HOMEWORK_DUE_OPTIONS.findIndex((item) => item.value === Number(source.homeworkDueDays))),
        followReadingModeIndex: indexOrZero(FOLLOW_READING_MODE_OPTIONS.findIndex((item) => item.value === source.followReadingMode)),
        followReadingGapIndex: indexOrZero(FOLLOW_READING_GAP_OPTIONS.indexOf(Number(source.followReadingGapSeconds))),
        followReadingResponseIndex: indexOrZero(FOLLOW_READING_RESPONSE_OPTIONS.indexOf(Number(source.followReadingResponseSeconds))),
        recordingRepeatIndex: indexOrZero(RECORDING_REPEAT_OPTIONS.indexOf(Number(source.recordingRepeatCount))),
        recordingPreparationIndex: indexOrZero(RECORDING_PREPARATION_OPTIONS.indexOf(Number(source.recordingPreparationSeconds))),
        promptTextModeIndex: indexOrZero(PROMPT_READING_TEXT_MODE_OPTIONS.findIndex((item) => item.value === source.promptReadingTextMode)),
        promptResponseIndex: Math.max(0, PROMPT_READING_RESPONSE_OPTIONS.indexOf(Number(source.promptReadingResponseSeconds))),
      };
      if (taught !== this.lastEmittedTaught || mastery !== this.lastEmittedMastery) {
        patch.combinedContentMastery = mergeContentMasteryFormValue(source.taughtContent, source.masterySummary);
        this.lastEmittedTaught = taught;
        this.lastEmittedMastery = mastery;
      }
      this.setData(patch);
    },
  },

  methods: {
    emit(updates) {
      this.triggerEvent("change", { updates });
    },

    onInput(e) {
      this.emit({ [e.currentTarget.dataset.field]: e.detail.value });
    },

    onCombinedContentInput(e) {
      const value = e && e.detail ? String(e.detail.value || "") : "";
      this.lastEmittedTaught = value;
      this.lastEmittedMastery = "";
      this.emit({ taughtContent: value, masterySummary: "" });
    },

    onRecordingTaskChange(e) {
      const enabled = Boolean(e.detail.value);
      const updates = { recordingTaskEnabled: enabled };
      if (enabled && Number(this.data.form.homeworkDueDays) < 0) updates.homeworkDueDays = 7;
      this.emit(updates);
    },

    onHomeworkDueChange(e) {
      const option = HOMEWORK_DUE_OPTIONS[Number(e.detail.value)] || HOMEWORK_DUE_OPTIONS[0];
      this.emit({ homeworkDueDays: option.value });
    },

    onRecordingTaskTypeChange(e) {
      const options = this.data.recordingTaskTypeOptions;
      const option = options[Number(e.detail.value)] || options[0];
      const updates = { recordingTaskType: option.value };
      // 第一次切到看提示朗读时给一张空白句子卡，老师可以直接填写。
      if (option.value === "prompt_reading" && !this.getPromptItems().length) {
        updates.promptReadingItems = [createPromptReadingItem()];
      }
      this.emit(updates);
    },

    onRecordingRepeatChange(e) {
      this.emit({ recordingRepeatCount: RECORDING_REPEAT_OPTIONS[Number(e.detail.value)] });
    },

    onRecordingPreparationChange(e) {
      this.emit({ recordingPreparationSeconds: RECORDING_PREPARATION_OPTIONS[Number(e.detail.value)] });
    },

    onFollowReadingModeChange(e) {
      const option = FOLLOW_READING_MODE_OPTIONS[Number(e.detail.value)] || FOLLOW_READING_MODE_OPTIONS[0];
      this.emit({ followReadingMode: option.value });
    },

    onFollowReadingGapChange(e) {
      this.emit({ followReadingGapSeconds: FOLLOW_READING_GAP_OPTIONS[Number(e.detail.value)] });
    },

    onFollowReadingResponseChange(e) {
      this.emit({ followReadingResponseSeconds: FOLLOW_READING_RESPONSE_OPTIONS[Number(e.detail.value)] });
    },

    getPromptItems() {
      const items = this.data.form && this.data.form.promptReadingItems;
      return Array.isArray(items) ? items : [];
    },

    onPromptTextModeChange(e) {
      const option = PROMPT_READING_TEXT_MODE_OPTIONS[Number(e.detail.value)] || PROMPT_READING_TEXT_MODE_OPTIONS[0];
      this.emit({ promptReadingTextMode: option.value });
    },

    onPromptResponseChange(e) {
      this.emit({ promptReadingResponseSeconds: PROMPT_READING_RESPONSE_OPTIONS[Number(e.detail.value)] });
    },

    onPromptItemInput(e) {
      const index = Number(e.currentTarget.dataset.index);
      const field = e.currentTarget.dataset.field === "hint" ? "hint" : "text";
      if (!this.getPromptItems()[index]) return;
      this.emit({ [`promptReadingItems[${index}].${field}`]: e.detail.value });
    },

    addPromptItem() {
      const items = this.getPromptItems();
      if (items.length >= PROMPT_READING_MAX_ITEMS) {
        wx.showToast({ title: `最多 ${PROMPT_READING_MAX_ITEMS} 句`, icon: "none" });
        return;
      }
      this.emit({ promptReadingItems: items.concat(createPromptReadingItem()) });
    },

    removePromptItem(e) {
      const index = Number(e.currentTarget.dataset.index);
      const items = this.getPromptItems().slice();
      if (!items[index]) return;
      items.splice(index, 1);
      this.emit({ promptReadingItems: items });
    },

    movePromptItem(e) {
      const index = Number(e.currentTarget.dataset.index);
      const target = index + (e.currentTarget.dataset.direction === "up" ? -1 : 1);
      const items = this.getPromptItems().slice();
      if (!items[index] || !items[target]) return;
      const moved = items[index];
      items[index] = items[target];
      items[target] = moved;
      this.emit({ promptReadingItems: items });
    },

    togglePromptBulkPaste() {
      this.setData({ showPromptBulkPaste: !this.data.showPromptBulkPaste });
    },

    onPromptBulkInput(e) {
      this.setData({ promptBulkText: e.detail.value });
    },

    applyPromptBulkPaste() {
      const parsed = parsePromptReadingLines(this.data.promptBulkText);
      if (!parsed.length) {
        wx.showToast({ title: "每行写一句，提示放在 | 后面", icon: "none" });
        return;
      }
      // 只有空白卡片时直接替换，否则接在已有句子后面。
      const existing = this.getPromptItems().filter((item) => String(item.text || "").trim() || item.imageFileId);
      const room = PROMPT_READING_MAX_ITEMS - existing.length;
      if (room <= 0) {
        wx.showToast({ title: `已经有 ${PROMPT_READING_MAX_ITEMS} 句`, icon: "none" });
        return;
      }
      const added = parsed.slice(0, room).map((item) => createPromptReadingItem(item));
      this.emit({ promptReadingItems: existing.concat(added) });
      this.setData({ showPromptBulkPaste: false, promptBulkText: "" });
      wx.showToast({
        title: parsed.length > room ? `已加入 ${added.length} 句，超出部分未加入` : `已加入 ${added.length} 句`,
        icon: "none",
      });
    },

    choosePromptImage(e) {
      const index = Number(e.currentTarget.dataset.index);
      const item = this.getPromptItems()[index];
      if (!item || this.data.uploadingPromptKey) return;
      this.setData({ uploadingPromptKey: item.key || String(index) });
      uploadPromptReadingImage().then((image) => {
        if (!image) return;
        const current = this.getPromptItems();
        const currentIndex = current.findIndex((candidate) => candidate === item || (item.key && candidate.key === item.key));
        if (currentIndex < 0) return;
        this.emit({
          [`promptReadingItems[${currentIndex}].imageFileId`]: image.fileID,
          [`promptReadingItems[${currentIndex}].imageCloudPath`]: image.cloudPath,
          [`promptReadingItems[${currentIndex}].imageUrl`]: image.localPath,
        });
      }).catch((error) => {
        console.error(error);
        wx.showToast({ title: "图片上传失败，请重试", icon: "none" });
      }).finally(() => {
        this.setData({ uploadingPromptKey: "" });
      });
    },

    removePromptImage(e) {
      const index = Number(e.currentTarget.dataset.index);
      if (!this.getPromptItems()[index]) return;
      this.emit({
        [`promptReadingItems[${index}].imageFileId`]: "",
        [`promptReadingItems[${index}].imageCloudPath`]: "",
        [`promptReadingItems[${index}].imageUrl`]: "",
      });
    },

    previewPromptImage(e) {
      const url = String(e.currentTarget.dataset.url || "");
      if (url) wx.previewImage({ urls: [url], current: url });
    },
  },
});
