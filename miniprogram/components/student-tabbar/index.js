const { switchTabPage } = require("../../utils/tabNavigation");

const ROUTES = {
  learning: "/pages/index/index",
  achievements: "/engagement/pages/achievements/index",
  schedule: "/schedule/pages/index/index",
};

Component({
  properties: {
    current: {
      type: String,
      value: "learning",
    },
    mode: {
      type: String,
      value: "",
    },
    previewStudentId: {
      type: String,
      value: "",
    },
  },

  data: {
    pressedKey: "",
  },

  methods: {
    switchTab(event) {
      const key = String(event.currentTarget.dataset.key || "");
      if (!ROUTES[key] || key === this.properties.current || this.navigating) return;
      this.navigating = true;
      this.setData({ pressedKey: key });
      const mode = String(this.properties.mode || "");
      const previewStudentId = String(this.properties.previewStudentId || "");
      const params = [];
      if (mode === "teacherPreview" && previewStudentId) {
        params.push("mode=teacherPreview");
        params.push(`previewStudentId=${encodeURIComponent(previewStudentId)}`);
      }
      const url = ROUTES[key] + (params.length ? `?${params.join("&")}` : "");
      switchTabPage({
        url,
        expectedOptions: {
          mode: mode === "teacherPreview" && previewStudentId ? "teacherPreview" : "",
          previewStudentId: mode === "teacherPreview" ? previewStudentId : "",
        },
      });
      setTimeout(() => {
        this.navigating = false;
        this.setData({ pressedKey: "" });
      }, 320);
    },
  },
});
