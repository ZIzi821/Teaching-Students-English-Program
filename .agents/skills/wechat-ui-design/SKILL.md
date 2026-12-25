---
name: wechat-ui-design
description: 朱老师英语课堂微信小程序的界面设计与视觉审查规范。新建、修改或审查任何 WXML、WXSS、页面布局、颜色、字号、间距、按钮、Tab、卡片或组件样式时必须使用。
type: prompt
whenToUse: 当用户要求新建、修改、美化、统一或审查小程序界面、页面布局、组件样式、Design Tokens、交互动效或视觉截图检查时自动触发。
---

# WeChat Mini Program UI Design Skill（朱老师英语课堂）

本 Skill 与仓库根目录的 `DESIGN.md` 绑定。任何前端视觉改动都必须先读 `${KIMI_SKILL_DIR}/../../../DESIGN.md`，并严格执行其中的 Design Tokens 和组件规范。

## 设计基调

- 场景判断：教师端和流程页 = Operate（稳定、可预期）；背词/小测 = Focus；文章/课程详情 = Read（行高与行长优先）。不要给 Operate/Read 页面做营销式居中海报或不对称破格布局。
- 风格方向：Crisp Paper Study Desk（清爽纸面学习桌）。纸灰底 `#F4F6FA`、实色白卡 `#FFFFFF`、深墨字 `#111827`、品牌靛蓝 `#4B63D3`。
- 品牌覆盖（已在 DESIGN.md 声明）：允许品牌靛蓝 `--accent` 与原生系统字体栈（PingFang SC / HarmonyOS Sans SC / Microsoft YaHei）；除这两项外，不要引入紫罗兰、紫色渐变、网络英文字体或外部 UI 库。

## 硬约束（违反即返工）

1. 禁止 `box-shadow`、`gradient(`、`backdrop-filter`、页面文字淡入位移、`page::after` 幕布动画。
2. 除 `app.wxss` 外禁止写死 hex 颜色；颜色必须引用 `var(--...)`。
3. 字号只用 `24 / 26 / 30 / 34 / 44 / 56` rpx（特殊展示大字 >60 需说明理由）；圆角只用 `12 / 16 / 24 / 999` rpx 或 ≤6rpx；字重只用 `400 / 500 / 600 / 700`。
4. 所有间距优先用 `var(--sp-1)` … `var(--sp-8)`（8/16/24/32/40/48/64rpx），卡片圆角 `var(--radius-md)`（24rpx），按钮圆角不用 `999rpx` 大胶囊（chip/徽标除外）。
5. 不做大面积实心蓝/黄 Hero 横幅，不做盒中盒（卡片里再套带边框卡片）。分组列表用白卡容器 + 1rpx 分隔线。
6. 触控目标：主按钮 ≥100rpx 高，次按钮/输入框 ≥88rpx 高。列表行按下改背景色，不缩放文字；tab 标签文字不做 transform/opacity/animation。
7. `<switch>` / `<checkbox>` 颜色统一 `color="#4B63D3"`；不用 emoji 充当图标（`▶` 播放提示和 `✓` 完成勾按项目既有文案约定保留）。
8. 打字输入框不要在 `bindinput` 中 `setData` 回写自身 `value`；大小写敏感内容禁止 `text-transform: lowercase`。
9. 保持教师预览 `readOnly` 不写学生进度、不新增数据库集合、不删除法语/课程资料/录音/错题照片等功能；不修改 `.workbuddy/` 与 `docs/teacher-led-learning-skill-proposal.md`。
10. 代码改动完成并通过测试后，按用户规则提交并推送 GitHub（`gh api` 上传后必须核对远端 `tree.sha` 与本地 `HEAD^{tree}` 一致）。不要擅自上传 `quickstartFunctions` 云函数。

## 执行流程

1. 读 `DESIGN.md` 和目标页面的 `.wxml`、`.wxss`、`.js`（以及相关 `tools/validate-*.js` 中的断言，避免改样式误伤现有校验）。
2. 先复用全局类（`.page`、`.card`、`.primary-btn`、`.ghost-btn`、`.ui-section`、`.ui-group`、`.ui-row`、`.ui-chip`、`.ui-tabs`），页面局部样式只写差异化部分。
3. 完成后依次运行：
   ```bash
   node tools/validate-design-tokens.js
   node tools/validate-ui-motion.js
   node tools/validate-miniprogram-structure.js
   # 以及本次功能相关的 validate-*.js 与 cloudfunctions/quickstartFunctions 的 npm test
   node tools/render-ui-preview.js
   node tools/capture-ui-audit.js
   ```
4. 若改动了 WXSS，用 `wcsc.exe -lc` 或项目脚本验证编译无报错。
5. 用 ReadMediaFile 打开 `tmp/ui-preview/shots/` 下 360、375、390 三档截图，结合 `audit-report.json` 逐项对照 `${KIMI_SKILL_DIR}/references/checklist.md` 检查对齐、留白、层级、换行、溢出和 Tabbar 遮挡，发现问题改到通过为止。
6. 汇报时如实说明验证方式（模拟器实测 or WXML/WXSS Chromium 渲染），不夸大未验证的部分。
