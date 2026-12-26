# admin-web 设计语言（FlClash 风格）

> 本仓库管理后台的视觉规范。唯一色值来源是 `src/styles/tokens.css`（CSS 变量以 `--admin-` 为前缀），
> antd 主题桥接在 `src/antdTheme.ts`；组件与其它 CSS 一律引用 `var(--admin-*)` 或 antd 映射后的
> `--ant-*`，不再引入新的颜色 / 圆角 / 字号字面值。

## 1. 设计原则

- **柔和的大圆角卡片**：卡片 22px 圆角、无硬边框、轻投影，卡片间距 16px、大区块间距 24px。
- **通透背景**：浅色为灰白底 + 左上薄荷绿 / 右上淡紫 / 左下蜜桃色静态光斑；深色为深灰底 + 低透明度蓝绿 / 靛紫 / 暖橙光晕。光斑只做静态层，不做动画。
- **图标导航**：侧栏 228px 透明融合，6 个入口保留原顺序与路由 id（`/ssh`、`/sshkeys` 归一为 `manage`）；激活项用强调色淡底胶囊，不再整条蓝底。
- **胶囊控件**：分段选择器、开关、标签、分页、搜索框圆角全；按钮与输入框 12px 圆角；登录 / 离线 / 工具子页 / 终端标签条与返回按钮用胶囊。
- **页面骨架**：各页面统一 `.system-head` + `h1.page-title`（30px / 650）+ `.page-subtitle`（13px 次级）+ 右侧操作；内容用 `.monitor-card` 圆角卡片（22px）分组，列表 / 表格窄屏只在容器内部横滑。
- **大标题 + 大数字**：页面标题 30px / 650，KPI 数字 32px / 700、紧字距，数字统一 `tabular-nums`。
- **主题色**：浅色强调色为暖橙 `#F26B1D`，深色强调色为亮蓝 `#4C8DFF`；语义色为淡底 + 深字。
- **轻动效**：hover 上浮 1–2px / 阴影变大，150–180ms `ease`；`prefers-reduced-motion` 下全局关闭过渡与动画。
- **窄屏不隐藏导航**：<900px 顶栏保留「目录」按钮，导航进入右侧 24px 圆角抽屉；表格容器内部横滑。
- **固定 12 列网格仪表盘**：每行卡片等宽等高对齐、行间 16px、无 masonry 空洞——第 1 行 4 张 KPI 各 3 列（约 170px）；第 2 行每核 / CPU 趋势 / 内存趋势各 4 列（约 236px）；第 3 行磁盘 / 网络 / 压力各 4 列（约 231px）；实时三小图展开后为第 4 行 4+4+4。≤1200px 两列、≤767px 单列，顺序固定 CPU → 内存 → 磁盘 → 网速 → 每核 → CPU 图 → 内存图 → 磁盘图 → 网络图 → 压力。
- **系统监控信息架构**：顶部 4 张等宽等高 KPI（CPU / 内存含紧凑 Swap 小字 / 磁盘挂载点进度条 / 网速）+ 紧凑健康摘要；「每核」独立卡片（2 列×4 行，核号 + 百分比 + 细圆角进度条，最忙核高亮）与 CPU / 内存趋势同排；第二趋势排为磁盘 / 网络 / 压力（压力卡只留 PSI / 卡顿 / 负载，其他低优信息进系统信息）；趋势四卡独立共享缩放联动，工具条放范围切换与「实时」折叠（实时三卡展开为 4+4+4 等高行）；下方排障详情默认收起，展开后胶囊分段一次只看一个表，进程 / 服务按需懒加载，系统信息页签保留全部低优实时字段。

## 2. 主题机制

- 三态偏好：`auto`（跟随系统 `prefers-color-scheme`）/ `light` / `dark`，存 `localStorage.admin_theme`，逻辑在 `src/theme.ts`。
- 首屏由 `index.html` 内联脚本先落定 `<html data-theme>`，避免闪白；`theme.ts` 启动后同步 `color-scheme` 与订阅通知。
- CSS 令牌：`:root` 为浅色默认；`html[data-theme='dark']` 覆盖深色；`@media (prefers-color-scheme: dark)` 下
  `html:not([data-theme='light'])` 覆盖「系统暗色且未手动设亮色」。
- antd：`ConfigProvider` 传入 `buildAntdTheme(mode)`，开启 `cssVar: true`，使用 default / dark 算法，
  并把调色板映射到 `colorPrimary`、`colorBgContainer`、`colorText`、`colorBorder`、语义色、圆角（12 / 22 / 10）、
  `controlHeight: 38`、阴影等 token。
- 全局组件样式在 `src/styles/themes.css`（卡片 / 分段 / 输入框 / 按钮 / 表格 / Tabs / 浮层 / Tag / Alert / 开关 / 滑块 / 进度）。
- ECharts 画在 canvas 上不能解析 `var()`：第二条线色 `--admin-chart-2` 由 `src/designTokens.ts` 的
  `readAdminToken` 在运行时读取；antd 提供的 token 颜色在主题切换时随组件重渲染传入。
- 旧调色板仍由 `scripts/check-tokens.mjs` 拦截；仅 `tokens.css` 与 `antdTheme.ts` 允许新调色板字面值，
  其中与旧色重合的三处语义色只在这两个文件内精确豁免。

## 3. 令牌表

### 3.1 颜色

| 变量 | 浅色 | 深色 | 用途 |
|---|---|---|---|
| `--admin-bg` | `#F3F5F9` | `#14161A` | 页面底色 |
| `--admin-blob-mint` | `rgba(208, 240, 230, 0.9)` | `rgba(40, 120, 110, 0.22)` | 背景光斑 1 |
| `--admin-blob-lav` | `rgba(228, 219, 252, 0.8)` | `rgba(86, 70, 160, 0.26)` | 背景光斑 2 |
| `--admin-blob-peach` | `rgba(252, 228, 208, 0.8)` | `rgba(140, 80, 40, 0.20)` | 背景光斑 3 |
| `--admin-surface` | `#FFFFFF` | `#22242A` | 卡片 / 主表面 |
| `--admin-surface-2` | `#F1F3F8` | `#2B2E36` | 内嵌小块 / 轨道 / 输入底 |
| `--admin-surface-3` | `#E8EBF2` | `#353945` | hover 底 |
| `--admin-text` | `#1B1F26` | `#F2F4F8` | 主文字 |
| `--admin-text-2` | `#6A7381` | `#A7AEBC` | 次级文字 |
| `--admin-text-3` | `#9AA2AE` | `#7A8290` | 三级文字 / 占位 |
| `--admin-line` | `#E8ECF2` | `rgba(255, 255, 255, 0.08)` | 分隔线 |
| `--admin-accent` | `#F26B1D` | `#4C8DFF` | 强调色 |
| `--admin-accent-hover` | `#E45F13` | `#6A9EFF` | 强调色 hover |
| `--admin-accent-active` | `#C2410C` | `#79A7FF` | 强调色 active |
| `--admin-accent-strong` | `#C2410C` | `#79A7FF` | 白/深底上的强调文字 |
| `--admin-accent-soft` | `#FFF0E4` | `rgba(76, 141, 255, 0.16)` | 强调色淡底 |
| `--admin-on-accent` | `#2A1404` | `#FFFFFF` | 强调底上的文字 |
| `--admin-success` / `--admin-success-soft` | `#16A34A` / `#E6F6EC` | `#34D399` / `rgba(52, 211, 153, 0.14)` | 成功 |
| `--admin-warning` / `--admin-warning-soft` | `#C2740B` / `#FEF3D8` | `#FBBF24` / `rgba(251, 191, 36, 0.14)` | 警告 |
| `--admin-error` / `--admin-error-soft` | `#DC2626` / `#FDECEC` | `#F87171` / `rgba(248, 113, 113, 0.14)` | 错误 |
| `--admin-chart-2` | `#2BB6A8` | `#37C2B4` | 图表第二条线 |
| `--admin-mask` | `rgba(20, 30, 46, 0.28)` | `rgba(0, 0, 0, 0.5)` | 浮层遮罩 |
| `--admin-shadow` | `0 10px 30px ... , 0 1px 2px ...` | `0 14px 36px rgba(0, 0, 0, 0.35)` | 卡片阴影 |
| `--admin-shadow-lg` | `0 18px 46px rgba(20, 30, 46, 0.12)` | `0 22px 60px rgba(0, 0, 0, 0.55)` | 浮层阴影 |

### 3.2 形状 / 间距 / 字体 / 动效

| 变量 | 值 | 说明 |
|---|---|---|
| `--admin-radius-card` / `--admin-radius-tile` / `--admin-radius-control` / `--admin-radius-pill` | `22px` / `16px` / `12px` / `999px` | 卡片 / 内嵌 tile / 输入按钮 / 胶囊 |
| `--admin-gap-card` / `--admin-gap-section` | `16px` / `24px` | 卡片间距 / 大区块间距 |
| `--admin-content-padding` | `24px 30px 32px`（窄屏 `16px`） | 内容区桌面内边距 |
| `--admin-card-padding` | `20px` | 卡片内边距 |
| `--admin-font-body` | Inter + 系统字体栈 | 正文 |
| `--admin-font-display` | Inter Tight + Inter + 系统字体栈 | 标题 / 大数字 |
| `--admin-font-mono` | JetBrains Mono + 等宽字体栈 | 日志 / 代码 |
| `--admin-dur-fast` / `--admin-dur` / `--admin-ease` | `150ms` / `180ms` / `ease` | 过渡节奏 |

页面标题 30px / 650 / `letter-spacing: -0.02em`；卡片标题 15px / 600；小标签 12px / 500 次级色。
当前仓库未包含自托管字体文件（此前已移除）；字体栈优先声明 Inter / Inter Tight / JetBrains Mono，缺失时回退系统字体。

## 4. 样式分区与加载顺序

`src/styles.css` 只做 `@import`，顺序即层叠顺序：

1. `tokens.css`（设计令牌唯一真源）
2. `base.css`（原生基础 / 滚动条 / 焦点圈）
3. `layout.css`（布局 glue）
4. `shell.css`（侧栏图标导航 / 顶栏 / 右侧抽屉 / 背景光斑）
5. `components.css`（通用小组件、终端卡片 / 胶囊标签条、命令面板）
6. `themes.css`（antd 组件全局基调）
7. `login.css`（登录 / 离线：背景光斑 + 28px 圆角卡片 + 胶囊控件）、`browse.css`
8. `monitoring.css`（监控页头 / KPI / 锚点）→ `monitor-trend.css`（趋势 / 压力）→ `monitor-tables.css`（表格卡 / 系统信息）
9. `logs.css` / `blog.css` / `admin.css` / `tools.css` 页面细节与 `responsive.css`（最后加载收口移动端）

## 5. 可访问性与测试

- 正文 / 次级文字 / 强调底文字按 WCAG AA 选色：橙底用 `--admin-on-accent` 深色，不用白字。
- 可点击 KPI 卡补 `role="button"`、`tabIndex=0`、`Enter` / `Space` 触发与焦点圈；进度条保留 `role="progressbar"` 与 `aria-valuetext`。
- 状态色从不作为唯一语义：每处颜色变化旁都有文字或数字（如卡顿等级、挂载点百分比）。
- 设计令牌与 antd 主题桥接由 `test/designTokens.test.ts` 断言；改坏令牌或映射会变红。
