# DESIGN.md — 朱老师英语课堂设计规范

本文件是本小程序全部界面（43 个页面、7 个分包、共享组件）的唯一设计基准。
以后新建或修改任何 WXML / WXSS / 组件样式前，必须先阅读本文件与项目级 Skill `.agents/skills/wechat-ui-design/SKILL.md`。

## 1. 参考规范与选型理由

参考的六套官方设计体系：

1. Apple Human Interface Guidelines — https://developer.apple.com/design/human-interface-guidelines/ （细读 Layout、Typography）
2. Google Material Design 3 — https://m3.material.io/
3. Microsoft Fluent 2 — https://fluent2.microsoft.design/
4. IBM Carbon — https://carbondesignsystem.com/
5. Atlassian Design System — https://atlassian.design/
6. Ant Design — https://ant.design/

本项目是**微信小程序（WXML + WXSS）**，目标用户是 6–15 岁学生与英语教师。不同页面只归属一个场景：

- 学生首页、学习流程、教师工作台/待办/学生管理：**Operate（操作型界面）**。结构可预期、密度稳定、控件位置固定，不玩花哨布局。
- 单词拼写、听音回忆、单词小测、短语四选一：**Focus（专注答题，按 Operate 处理）**。一屏一个核心任务，减少周边按钮竞争。
- 今日文章、课程详情：**Read（阅读型界面）**。线性阅读路径、足够行高（1.6–1.85）、正文行长控制在约 65–75 个西文字符（容器最大 920rpx）。

选型结果（不混搭多套视觉语言）：

- **主体系：Apple HIG + Material Design 3**
  - Apple HIG 提供：16px（32rpx）页边距、成组列表（Inset Grouped List）用分隔线代替层层套卡片、视觉层级靠字重与墨色深浅而非大色块、最小 44pt（88rpx）触控目标。
  - Material 3 提供：48dp 主按钮触控高度（用 min-height:100rpx 保证 360px 窄屏仍达 48px）、12dp（24rpx）卡片圆角、状态反馈（按下态、选中态、禁用态）。
- **辅助原则：Fluent 2 + Ant Design（仅用于教师端表单与数据列表）**
  - 只取“标签对齐、字段间距一致、操作区固定位置、表单控件高度一致”，**不引入 Ant 的蓝色或 Fluent 的圆角/阴影风格**。
- **不作为主视觉：IBM Carbon（偏冷硬企业网格、0–4px 直角与深灰层叠）、Atlassian（偏复杂协作工作台，多层边框面板较多）**。在儿童学习场景中会显得过于严肃或面板过多，故只保留其对齐原则。

## 2. 品牌与平台覆盖（Override）

CloudBase `ui-design` 技能默认禁用“靛蓝色”和“系统字体”。本项目明确覆盖这两项，理由如下：

1. **保留靛蓝强调色 `#4B63D3`**：用户指定的现有品牌色，且白底对比度约 5.4:1 满足 WCAG AA。覆盖仅限 `--accent` 家族，不扩展到紫色渐变或大面积色块。
2. **使用原生系统字体栈**：小程序内嵌自定义中文字体体积大、首屏易闪烁发虚。`PingFang SC`（iOS）/ `HarmonyOS Sans SC`（鸿蒙）/ `Microsoft YaHei`（开发者工具与 Windows）渲染最锐利。不引入 Inter/Roboto 网络字体。

## 3. Aesthetic Direction：清爽纸面学习桌（Crisp Paper Study Desk）

像一张干净的纸质学习桌：冷调浅纸灰桌面、白色实色纸卡、深蓝灰墨水文字，只在“当前该做什么”上用靛蓝标记。

- 禁止：阴影（`box-shadow`）、渐变（`gradient(`）、毛玻璃（`backdrop-filter`）、装饰光斑圆、大面积实心蓝/黄色 Hero 横幅、紫色系。
- 禁止：卡片里再套一圈带边框的卡片（“盒中盒”）。组内条目用 1rpx 分隔线或浅灰底区块组织。
- 禁止：给正文、标题、大数字使用蓝色。蓝色（`--accent`）主要用于：主按钮底色、当前选中/进行中的标记、文字链接、进度条。
- 强调色面积控制：单屏内实心 `--accent` 色块通常只有 1 个主按钮（或底部导航选中态），其余用白底/浅底 `--accent-soft` + `--accent` 文字。

## 4. Color Tokens（全部定义在 `miniprogram/app.wxss`）

| Token | 值 | 用途 |
| --- | --- | --- |
| `--bg` | `#F4F6FA` | 页面底色（冷调纸灰） |
| `--surface` | `#FFFFFF` | 卡片、底部导航、输入框底色（纯白） |
| `--surface-2` | `#F0F3F8` | 分段控件轨道、例句内嵌底、弱填充 |
| `--line` | `#E2E8F0` | 常规 1rpx 分隔线与卡片描边 |
| `--line-strong` | `#BEC9D8` | 需要强调的输入框/箭头/边框 |
| `--ink` | `#111827` | 主标题、正文、核心数字（对比度 >15:1） |
| `--ink-2` | `#334155` | 次级正文、说明文字（对比度约 10:1） |
| `--ink-3` | `#5B6B82` | 辅助说明、时间戳、占位说明（白底约 5.4:1） |
| `--on-fill` | `#FFFFFF` | 实心主按钮上的文字 |
| `--accent` | `#4B63D3` | 品牌靛蓝：主按钮、当前态、链接 |
| `--accent-soft` | `#EEF2FD` | 轻强调底色（图标底、标签底） |
| `--accent-line` | `#C7D3F5` | 轻强调描边 |
| `--warn` / `--warn-soft` / `--warn-line` | `#92580A` / `#FFF6E5` / `#F0DCB4` | 仅用于真正需要注意的提醒徽标 |
| `--danger` / `--danger-soft` / `--danger-line` | `#B42318` / `#FDF0EE` / `#F3C7C2` | 错误、打回、逾期 |
| `--info` / `--info-soft` / `--info-line` | `#4263A8` / `#EAF0FB` / `#C7D4EF` | 中性信息提示（图表辅助色） |
| `--heat-1` … `--heat-4` | 浅靛蓝递进 | 看板活动热力色阶 |

约束：除 `app.wxss`（图表专用色除外）外，任何 `.wxss` 不得写死 hex 颜色，一律 `var(--...)`；透明度叠加可用 `rgba(...)`，但正文文字不得靠白色半透明压在彩色底上。

## 5. Typography Tokens

字体栈：`"PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", "Helvetica Neue", sans-serif`。

| Token | 数值 | 角色 | 建议字重 / 行高 |
| --- | --- | --- | --- |
| `--text-xs` | `24rpx`（12px） | 标签、徽标、辅助注释 | 500–600 / 1.4 |
| `--text-sm` | `26rpx`（13px） | 副标题、列表说明、次级按钮 | 400–600 / 1.45 |
| `--text-md` | `30rpx`（15px） | 正文、列表主标题、按钮 | 500–600 / 1.4–1.5 |
| `--text-lg` | `34rpx`（17px） | 卡片标题、答题句 | 600–700 / 1.35 |
| `--text-xl` | `44rpx`（22px） | 页面主标题、单词大字、核心数字 | 700 / 1.25–1.3 |
| `--text-xxl` | `56rpx`（28px） | 学习页核心展示词 | 700 / 1.2 |

规则：
- 字重只允许 `400 / 500 / 600 / 700`，禁止 650/750/780 等系统字体不支持的中间档（会导致部分机器回退发虚或渲染不一致）。
- 中文标签、眉标（eyebrow）**不加宽字距**（`letter-spacing: 0`），禁止 `2rpx` 硬拉中文字距。
- 正文不得低于 `24rpx`；主要阅读正文用 `30rpx` 或 `34rpx`。英文长句 `line-height` ≥ 1.5，中文文章段落 1.75–1.85。
- 文本容器一律允许换行或完整显示，重要阶段名/单词意思禁止 `text-overflow: ellipsis` 截断。

## 6. Spacing、Radius 与 Grid Tokens

间距基数为 4px（8rpx），禁止随意写 17rpx、25rpx、33rpx 等一次性数值（历史值逐步收敛，新增样式必须用 Token）：

| Token | 值 | 典型用途 |
| --- | --- | --- |
| `--sp-0` | `4rpx` | 极微补偿（图标与文字 4–8rpx） |
| `--sp-1` | `8rpx` | 同组紧凑元素间距、标签间距 |
| `--sp-2` | `16rpx` | 卡片内块间距、列表内元素间距、网格 gap |
| `--sp-3` | `24rpx` | 卡片间距、行内垂直内边距 |
| `--sp-4` | `32rpx` | 页边距、卡片内边距、大区块内间距 |
| `--sp-5` | `40rpx` | 区块标题上方留白 |
| `--sp-6` | `48rpx` | 大段落分隔 |
| `--sp-8` | `64rpx` | 页面底部留白 |

圆角（Material 3 卡片 12dp = 24rpx）：
- `--radius-xs: 12rpx`：小格子、字母块、小徽标
- `--radius-sm: 16rpx`：输入框、次按钮、内嵌浅底框
- `--radius-md: 24rpx`：卡片、主按钮、底部弹层顶部圆角
- `--radius-pill: 999rpx`：**仅限**胶囊标签（chip）、状态徽标、细进度条轨道；普通按钮和分段控件不用大胶囊，避免儿童玩具感与满屏圆泡。

布局栅格与断点（最多三档，复用同一套）：
- 标准手机（360–599 CSS px）：单列主内容流，页左右内边距 `32rpx`；卡片网格间距 `16rpx`；统计数字条用 2 或 4 等分（同列数必须通约）。
- 紧凑手机（<360 CSS px）：页左右内边距收紧到 `24rpx`，多列网格 gap 收至 `12rpx`（≤6px 圆角规则之外的值用 `calc` 或 var），字号**不降档**，改靠换行和减少列数（如三列快捷入口降为两列）。
- 宽屏 / 平板（≥600 CSS px）：`.page` 最大宽 `920rpx` 居中，左右内边距 `40rpx`；表单与卡片网格可双列，正文阅读行宽仍受 920rpx 限制。

## 7. 核心组件规范

### 页面与卡片
- `.page`：`max-width: 920rpx; margin: 0 auto; padding: 24rpx 32rpx 64rpx;`。**不给 `.page` 加 `animation` 或文字淡入位移**，切换页面直接清晰呈现。
- `.card`：白底、`1rpx solid var(--line)`、`border-radius: var(--radius-md)`、`padding: var(--sp-4)`、卡片间距 `margin-bottom: var(--sp-3)`。
- 页头（Page Header）：不用彩色 Hero 背景。直接用浅灰眉标（`24rpx --ink-3`）+ 深墨色大标题（`44rpx --ink` 700）+ 一行说明（`26rpx --ink-2`），下方 `24rpx` 间距。统计概览单独放进白卡。
- 底部导航页统一加 `.has-teacher-tabbar` / `.has-student-tabbar`，底部留白 `calc(164rpx + env(safe-area-inset-bottom))`。

### 按钮
- `.primary-btn`：`min-height: 100rpx`（48px 触控目标）、`border-radius: var(--radius-md)`、实色 `--accent`、白字 `30rpx` 600。
- `.ghost-btn`：同高或 `88rpx`，白底、`1rpx solid var(--line)`、`--accent` 文字，避免一排实心按钮互相抢视线。
- 次级三按钮并排（如“查看答案 / 换一个 / 已掌握”）：等宽、边框用中性 `--line`、文字用 `--ink-2` 或 `--accent`，主按钮在上独占一行。
- 危险动作（删除、清空）使用 `--danger` 文字或 `--danger-soft` 浅底，不与主按钮并排成同样式。
- 禁用态：`.rating-disabled` / `.action-disabled` 统一 `opacity: 0.5`，不再叠加位移。

### 分段控件（Tabs）与筛选 Chip
- `.ui-tabs` 与 `.study-mode-tabs`：采用 iOS 分段控件——轨道 `background: var(--surface-2)`、`border-radius: 16rpx`、`padding: 6rpx`；选中项为**白底 + 靛蓝字 + 细描边/无描边**（`--surface` + `--accent` 字），不再用整块实心蓝胶囊。sticky 吸顶时保留白底或纸灰底，不叠半透明模糊。
- 横向滚动筛选 chip（如待办分类、短语范围）：未选中白底 `--line` 描边 `--ink-2` 字；选中可用 `--accent-soft` 底 + `--accent` 字 + `--accent-line` 描边，实心蓝仅留给最主要的模式开关。

### 成组列表（Apple Inset Grouped List）
- 相邻的 `.ui-group` 内 `.ui-row` 合并为**一张圆角白卡容器**，行间用 `1rpx` `--line` 分隔线，行间距 0，不再每行一张悬浮卡。
- 行最小高度 `104rpx`，垂直 padding `24rpx`，右侧用 `.ui-chevron` 细箭头或 `.ui-row-value` 数值，右侧元素不换行挤压主标题（`.ui-row-main { min-width: 0; flex: 1; }`）。
- 列表行按下反馈：背景变为 `--surface-2`，**不 scale 缩放文字**（缩放文字在逐帧渲染时会短暂发虚）。

### 表单与开关
- `.input` / `.textarea` / picker 值框：高 ≥88rpx，圆角 `16rpx`，白底，边框 `--line`（聚焦/激活改 `--accent-line` 或 `--accent`），字号 `30rpx`。教师表单标签统一 `26rpx` `--ink-2`、与输入框间距 `8rpx`。
- 所有 `<switch>`、`<checkbox>` 的品牌色统一为 `color="#4B63D3"`，禁止绿色 `#14645A`、棕色 `#B5780F` 混入。开关不在外层再套一层带边框的胶囊，避免“盒中盒”。
- 打字过程中的 `<input>` / `<textarea>` **禁止每次 `setData` 回写 `value`**（会 trim 空格、吞大小写锁定、跳光标）。大小写敏感的拼写格子禁止 CSS `text-transform: lowercase`。

### 底部导航（Custom Tabbar）
- 贴边全宽白底（`left/right/bottom: 0`），顶部 `1rpx solid var(--line)`，`padding-bottom: env(safe-area-inset-bottom)`，内部最大宽 `920rpx` 居中。
- 选中项：`--accent` 图标 + `--accent` 标签 + 图标背后浅靛蓝小圆角衬底（可选）或直接 `--accent-soft` 圆角块；未选中：`--ink-3` 图标与文字。
- 标签文字绝不做 transform / opacity / animation（保持锐利）；图标按下缩放动效保留。

### 提醒与反馈条
- 首页“我的新动态 / 待查看动态”不再用整块黄色背景：改为**白底卡片 + 顶部小标题（带 `--warn` 小圆点或 `--warn-soft` 胶囊）**，条目间用 `--line` 分隔线，右侧操作做成轻量文字链接或 `--accent-soft` 小按钮，避免一排实心蓝胶囊。

## 8. Motion 与清晰度规则

用户在意“不生硬”，但更在意“不发糊、不干涩、不空白闪烁”。规则：

- 保留**按钮/卡片按压缩放**：`transform: scale(0.98); opacity: 0.9`，时长 `120–180ms`，曲线 `cubic-bezier(0.2, 0.8, 0.2, 1)`。原生 `<button>` 保留 `button-hover` 反馈。
- 底部 Tab 切换复用已存在页面栈（`utils/tabNavigation.js`），切回旧页不清空列表、不回到 loading 白屏（`onShow` 静默刷新）。
- 列表行、Tab 文字只过渡 `background-color` / `border-color` / `color`，文字标签本身不做 `opacity` 淡入或位移动画。
- 进度条宽度变化用 `transition: width 0.24s ease`。
- 答对彩带等庆祝反馈保留开关控制，失败与错误状态用静态浅底反馈卡，不做抖动长动画。

## 9. 视觉检查流程（每次改前端必做）

1. 阅读本文件与 `.agents/skills/wechat-ui-design/SKILL.md`。
2. 修改样式后运行设计验证器（已扩展）：
   ```bash
   node tools/validate-design-tokens.js
   ```
3. 跑相关单元/结构测试与 `quickstartFunctions` 测试；若改动 WXSS，使用微信开发者工具自带 `wcsc.exe` 编译检查语法。
4. 渲染真实 WXML + WXSS 截图并自动检查（不要只看代码猜效果）：
   ```bash
   node tools/render-ui-preview.js   # 生成 tmp/ui-preview/*.html（含组件 JS 计算后的真实状态）
   node tools/capture-ui-audit.js    # 自动起本地服务 + Chrome CDP，按 360/375/390 三档手机宽度出 PNG
   ```
   `capture-ui-audit.js` 会输出 `tmp/ui-preview/shots/*.png` 和 `audit-report.json`，自动检测横向溢出、超出右边界元素、省略号截断、主按钮高度不足 48px 等。随后必须用 `ReadMediaFile`（或浏览器）逐张打开 PNG 肉眼检查。
5. 对照 `.agents/skills/wechat-ui-design/references/checklist.md` 逐项检查：左右边距是否对齐（32rpx = 16px 基线）、标题与正文层级是否一眼可分、是否有大色块/盒中盒、按钮是否有挤压换行、底部内容是否被 Tabbar 遮挡、360px/375px 窄屏下是否有横向溢出或文字截断。发现问题立即修正并重新截图。
6. 如开发者工具服务端口已开启，可优先用 `miniprogram-automator` 直接截模拟器真图；端口关闭时不得伪造“模拟器已实测”，需在汇报中如实说明截图来源（本项目默认截图来源：真实 WXML/WXSS 经 `render-ui-preview.js` 渲染后在 Chrome 手机视口出图）。
