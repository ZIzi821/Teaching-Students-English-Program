const { switchTabPage } = require("../../utils/tabNavigation");

const TABS = {
  home: "/pages/index/index",
  todos: "/pages/teacher-todos/index",
  workbench: "/pages/teacher-workbench/index",
  schedule: "/schedule/pages/index/index",
};

Component({
  properties: {
    current: {
      type: String,
      value: "home",
    },
  },

  data: {
    pressedKey: "",
  },

  methods: {
    switchTab(event) {
      const key = String(event.currentTarget.dataset.key || "");
      const url = TABS[key];
      if (!url || key === this.properties.current || this.navigating) return;
      this.navigating = true;
      this.setData({ pressedKey: key });
      switchTabPage({
        url,
        expectedOptions: { mode: "", previewStudentId: "" },
      });
      setTimeout(() => {
        this.navigating = false;
        this.setData({ pressedKey: "" });
      }, 320);
    },
  },
});
