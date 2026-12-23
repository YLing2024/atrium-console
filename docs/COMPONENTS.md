# admin-web 组件文档

> 本仓库为 **B 端管理后台**，设计语言一律走 **antd 默认 token**（颜色 / 圆角 / 字体用 antd 自带，
> 不映射自建调色板；纯 CSS 用 cssVar 模式的 `--ant-*` 变量）。
>
> 规则（见 `/root/proj/ENGINEERING_BASELINE.md` §11）：每个可复用组件在文件头写 TSDoc（用途 / props 与
> 事件含义 + 类型 + 默认值 / 使用要点 / 注意事项），并在本表登记一行；**新增组件必须同一笔登记**。
> 不引入 Storybook。
>
> 下表覆盖本仓库的全部组件（含监控页拆出的 KPI / 趋势 / 压力 / 全量表格 / 审计 / 系统信息组件）。
> 文件内子组件不跨文件复用，但同样按组件对待（有 TSDoc、无可访问性副作用）。

| 组件 | 用途 | 关键 props / 事件 | 最小示例 | 注意事项 |
|---|---|---|---|---|
| `System` | 「系统」Tab 面板：监控页九大分区（页头 / 6 张 KPI / 趋势 / 压力 / 磁盘 / 进程 / 服务 / 端口 / 审计 + 系统信息） | `active: boolean`（必填，无默认）——该 Tab 是否激活；无对外事件 | `<System active={tab === 'system'} />` | 面板在 `Main` 里常驻挂载（仅切换显隐），取数由 `active` 控制。SSE 提供实时指标 / PSI / 卡顿指数 / TCP / 磁盘 IOPS；`/api/admin/services` 每 5s 提供全量进程；`/api/admin/system/services` 每 5s 提供全部运行中单元；`/api/admin/system/info` 每 60s 提供概况 / 全部挂载点 / 全量端口 / 失败单元 / 登录；趋势按 `1h/6h/24h/7d` 请求 metrics。磁盘明细紧跟趋势区（第二个分区），KPI 显示使用率最高的挂载点并列出全部挂载点；`/boot`、`/boot/efi` 不进入监控表。「自动 5s / 关」关闭后停止 REST 轮询并忽略 SSE 新帧，手动刷新强制应用一次。**Swap KPI 只展示普通 swap（非 zram，通常是 swapfile）的百分比 / used/total / 迷你趋势**；无普通 swap（包括只有 zram）时显示「未启用」，zram 不计入 Swap。**内存 KPI** 主数字仍是 `total − available` 的内存使用率；detail 在有 zram 占用时显示 `普通 usedWithoutZram + zram zramUsed / total`，无 zram 时退回 `used / total`；副行显示可用 / 缓存，有 zram 压缩前数据时补 `zram 压缩前 origSize`（不再在副行重复 Swap）。 |
| `KpiCard`（`MonitorKpi.tsx`） | KPI 卡：标签 + 28px 数字 + 可选进度条 + 副行 + 40×28 迷你趋势 + 可选补充内容 | `label: string`；`value: string`；`detail: ReactNode`；`progress?: number \| null`（默认不渲染）；`children?: ReactNode`；`spark: (number \| null \| undefined)[]`；`tone?: 'normal' \| 'warning' \| 'error'`（默认 `normal`） | `<KpiCard label="磁盘" value="53.0%" detail="/ 51% · /data 53%" progress={53} spark={sparkDisk} />` | 卡片必须放在 `.monitor-kpis` 网格里才能等高；`value` 的展示文本由调用方格式化，无数据传 `—`，不要传 `0`。超过阈值时只换 sparkline / 进度条颜色，不改变数字语义；`progress` 同时输出 `role="progressbar"` 与 `aria-valuetext`。 |
| `CoreBars`（`MonitorKpi.tsx`） | CPU 卡里的每核迷你条：最多 8 条竖条，按 70/85 分档变色 | `cores?: CoreUsage[] \| null`（默认空，渲染占位） | `<CoreBars cores={data?.cpu?.per_core} />` | 高度按使用率映射，悬停 Tooltip 与 `aria-label` 同时给出核心编号和百分比；颜色不是唯一语义。后端已把 `per_core` 截断到 8 条。 |
| `Sparkline`（`MonitorKpi.tsx`） | 40×28 极简 SVG 折线：无轴 / 无网格 / 8% 渐变填充 | `values: (number \| null \| undefined)[]`；`color: string`；`width?: number`（默认 40）；`height?: number`（默认 28） | `<Sparkline values={[12, 15, 90]} color={token.colorPrimary} />` | 空值跳过；单点画圆点；无有效点保留空白。图形 `aria-hidden`，语义由 KPI 正文承担。 |
| `MonitorTrend`（`MonitorTrend.tsx`） | 主趋势卡：指标切换（CPU / 内存 / 磁盘 / 网络 / 磁盘IO）+ 1h/6h/24h/7d 切换、面积渐变、inside dataZoom | `range: MonitorRange`；`onRangeChange: (r: MonitorRange) => void`；`points: HistoryPoint[]`；`loading: boolean` | `<MonitorTrend range={range} onRangeChange={setRange} points={trendPoints} loading={trendLoading} />` | 指标配置在 `MONITOR_METRICS`；磁盘取后端 `disk_percent` 列，网络 / 磁盘 IO 为 B/s 双系列，缺列断线不补 0。`Chart` 仍为动态 import，暗色由 `Chart` 订阅 `subscribeTheme` 重建。刻度固定约 5 个。 |
| `MonitorTrendGrid`（`MonitorTrendGrid.tsx`） | 趋势区：四张历史小图（CPU / 内存 / 磁盘 / 网络）共享缩放，外加两张实时小图（网络连接 / 磁盘 IO） | `range: MonitorRange`；`onRangeChange: (r) => void`；`points: HistoryPoint[]`；`loading?: boolean`；`live?: LiveTrendSample[]`（近 60 帧，默认空） | `<MonitorTrendGrid range={range} onRangeChange={setRange} points={points} live={liveTrend} />` | 历史四图通过 `echarts.connect` 同步缩放 / 悬停；后端趋势桶取桶内均值（与 KPI 同口径），卡片说明标注「历史趋势为桶内均值（1m / 5m / 1h）」。实时两图使用独立组，横轴到秒、保留最近 60 帧。磁盘 IO 按挂载点生成「读 / 写」两条线，图例可滚动；缺帧断线，不补 0。 |
| `MonitorPressure`（`MonitorPressure.tsx`） | 右侧 PSI 三条压力条（some avg60）+ 1m/5m/15m 负载 + 运行队列 / 阻塞进程 + 运行时长 / 僵尸 / 句柄 + CPU 温度 | `data?: SystemData \| null`；`temperatures?: SystemTemperature[]` | `<MonitorPressure data={data} temperatures={info?.temperatures} />` | 阈值固定：<20 主色、20–50 warning、>50 error；数值保留 2 位小数并常驻条右侧。缺 PSI 时条宽 0、数值 `—`；三个小指标均有 Tooltip，句柄 Tooltip 带已用 / 上限；无热区时不渲染温度行。 |
| `MonitorProcessTable`（`MonitorProcessTable.tsx`） | 进程全量表：285+ 行不截断，搜索名称/PID、全列排序、20/50/100 分页、列可见性 | `processes: ProcessInfo[]`；`total?: number`；`loading?: boolean` | `<MonitorProcessTable processes={processes} total={count} />` | 默认 CPU 降序；名称列不可隐藏，避免空表。分页 `showTotal` 输出「共 N 条」，卡片右上角同时显示服务端 `count`（截断前口径）。 |
| `MonitorServiceTable`（`MonitorServiceTable.tsx`） | 服务全量表：全部 running `.service`，按 CPU/内存/名称/启动时间排序 | `services: SystemServiceInfo[]`；`loading?: boolean` | `<MonitorServiceTable services={services} />` | 默认 CPU 降序；单元名搜索；CPU/内存读不到显示 `—`，`since=0` 显示 `—`。 |
| `MonitorPortTable`（`MonitorPortTable.tsx`） | 端口全量表：全部 TCP/UDP 监听项，全部/TCP/UDP/仅监听过滤 | `ports: SystemPortInfo[]`；`error?: string`；`loading?: boolean` | `<MonitorPortTable ports={info?.ports?.items ?? []} />` | 端口列默认升序；搜索端口/进程/地址；采集失败显示灰色说明，不渲染空表。 |
| `MonitorDiskTable`（`MonitorDiskTable.tsx`） | 磁盘全量表：每个挂载点的使用率 / 已用 / 总量 / inode / 读写速率 / IOPS / await | `disks: SystemDiskInfo[]`；`live?: DiskInfo[]`；`loading?: boolean` | `<MonitorDiskTable disks={info?.disks ?? []} live={data?.disks} />` | 以 info 的挂载点为主，按 mount/filesystem 合并 SSE 的速率、IOPS 与 await；使用率列是进度条 + 数字（75/85 分档），inode 为 0（如 vfat）时显示 `—`。表格不限制行数、不折叠，窄屏靠容器横向滚动。 |
| `MonitorSystemInfo`（`MonitorSystemInfo.tsx`） | 系统信息只读概况：系统 / 内核 / 架构 / 主机名 / 启动时间 / 运行时长 / CPU / 内存 / Swap | `info: SystemInfoResponse \| null`；`loading?: boolean` | `<MonitorSystemInfo info={info} />` | 只放静态与低频字段，实时指标留给 KPI 带；响应式列数 1/2/3。内存项有 zram 占用时显示 `普通 usedWithoutZram + zram zramUsed / total`（有压缩前数据附注）；Swap 项只展示普通 swap（`system/info` 的 `swap` = `/proc/swaps` 非 zram 条目），无普通 swap 时显示「未启用」，zram 已计入内存。 |
| `MonitorAudit`（`MonitorAudit.tsx`） | 底部审计两块：失败单元 / 最近登录 | `info: SystemInfoResponse \| null`；`error?: string` | `<MonitorAudit info={info} error={infoError} />` | 端口已独立成全量表，这里不重复。失败单元为 0 不显示红色；登录采集失败降级为灰色说明；窄屏纵向堆叠，桌面等宽。 |
| `Sites`（`src/pages/Sites.tsx`） | 「站点」Tab 页（`/sites`）：nginx server 块 / Let's Encrypt 证书 / 备份目录三张只读卡 | `active: boolean`（必填，无默认）——该 Tab 是否激活；无对外事件 | `<Sites active={tab === 'sites'} />` | 面板在 `Main` 里常驻挂载，首次激活才并发请求三个接口（后端各缓存 60s）；「刷新」强制重取。三张表统一 `size="small"`、`pagination={false}`、`scroll={{ y: 360 }}`，空态 `—`。证书剩余天数分级：`>21` 绿、`7–21` 橙、`<7` 红；单张证书解析失败只在域名悬停显示 `error`。站点表按域名搜索；证书路径按 `.../live/<域名>/fullchain.pem` 映射到证书列表。390px 下表格靠既有 `.ant-table-body` 横滑，页面本身不横向溢出。只读，不提供任何修改动作。 |
| `Logs`（`src/pages/Logs.tsx`） | 「日志」Tab 页（`/logs`）：按来源 / 时间范围 / 关键字检索日志，表格内部触底自动加载，点击行打开详情抽屉 | `active: boolean`（默认 `true`）——该 Tab 是否激活；无对外事件 | `<Logs active={tab === 'logs'} />` | 页面高度铺满内容区，表格滚动区由 `ResizeObserver` 量出可用高度（最小 360px）；页面自身不出纵向滚动条。滚动到底自动请求下一页（并发保护、失败只给一次「加载失败，点击重试」、`hasMore=false` 停止），筛选变化重置 `offset=0`。抽屉展示来源 / 级别 / 毫秒时间、有值才显示的 `Descriptions` 字段表、等宽完整内容（内部滚动、保留换行），底部复制全文 / 复制 JSON。行可键盘 `Enter` / `Space` 打开，关闭后焦点回到原行。 |
| `Database` | 「数据库」Tab 面板：iframe 同源内嵌 DBGate（`/db/`），打开即用、无二次登录 | `active: boolean`（必填，无默认值）——该 Tab 是否激活；无对外事件 | `<Database active={tab === 'db'} />` | 面板在 `Main` 里常驻挂载（仅切显隐），故等 `active` 首次为 `true` 才渲染 iframe 并保持挂载（切走不卸载，避免丢失正在浏览的表 / 查询状态）；`src` 用同源相对路径 `/db/`，与终端 `/term/` 同一套接线，鉴权由前置网关负责，组件不碰凭据 / token。 |
| `SshKeys` | 「SSH 公钥」Tab 面板：公钥白名单的列表 / 新增 / 改标题 / 停用 / 删除 | 无 props；无对外事件——所有操作直接调用 `src/api.ts` 并重新拉取列表 | `<SshKeys />` | 面板在 `Main` 里常驻挂载（仅切显隐）。公钥只接受 `type base64 [comment]` 单行纯公钥，前端校验只是体验，服务端会再次解析并拒绝 `command=` 等前置选项；停用与删除的确认文案必须保留「已建立的连接不受影响」的区分。指纹用 antd `Typography.Text code` + `copyable`，移动端靠表格横向滚动与 `responsive` 列保留全部信息。 |
| `Tools` | 「工具」导航页：按 `GET /api/admin/tools` 列出工具入口（含 Bitwarden、私密信箱、推送），整行点击进入 `/tools/<id>` 或打开外链 | `active: boolean`（必填，无默认）——该 Tab 是否激活；无对外事件，`active` 首次为 `true` 时拉取清单 | `<Tools active={tab === 'tools'} />` | **只做入口，不渲染任何输入框**；表单只在独立工具页出现。未登记到 `TOOL_ENTRIES` 的工具不展示。推送工具只显示「可用（绿）/ 未配置（灰）」，不显示解锁文案。面板在 `Main` 里常驻挂载，但隐藏时不发请求；返回列表会重新拉取以刷新状态。列表行原生可键盘聚焦（`Enter` / `Space` 进入）。 |
| `ToolBitwarden`（`src/pages/ToolBitwarden.tsx`） | `/tools/bitwarden` 独立解锁页：主密码换 session、显示剩余有效期、清除会话 | 无 props；路由固定为 `/tools/bitwarden`，页面内「‹ 工具」返回 `/tools` | `<ToolBitwarden />`（由 `Main` 在 `route.tool === 'bitwarden'` 时挂载） | 可直接打开 / 刷新 / 收藏，不依赖先经过导航页；离开页面即卸载，输入状态随之丢弃。密码只放组件 state，提交后立即清空，不写 localStorage / sessionStorage / URL；失败时同样清空输入。服务端 401 是「密码错误」而非会话失效，由 `src/api.ts` 的 `unauthorizedAsBusinessError` 区分。未配置时禁用表单并提示「未配置 BITWARDEN_*」；`autoComplete="off"`。 |
| `ToolPush`（`src/pages/ToolPush.tsx`） | `/tools/push` 独立推送页：一个入口三个 Tab（邮箱推送 / 飞书推送 / NTFY 推送），按通道配置状态分别提交 | 无 props；路由固定为 `/tools/push`，页面内「‹ 工具」返回 `/tools` | `<ToolPush />`（由 `Main` 在 `route.tool === 'push'` 时挂载） | 可直接打开 / 刷新 / 收藏。挂载时请求 `GET /api/admin/tools/push/status`：读取中显示骨架，失败显示错误；任一通道 `configured=false` 只在该 Tab 内显示 warning Alert 并禁用表单与提交，其它通道不受影响。邮箱 Tab：收件人（必填，提示多个地址用逗号分隔）、抄送（可选）、主题（必填，`maxLength=200`）、正文 TextArea（rows=10，必填，上限 20000），提交 `POST /api/admin/tools/push/email/send`（`sendPushEmail`）。飞书 Tab：消息内容 TextArea（rows=8，必填，上限 4000，提示发送到已配置的飞书会话），提交 `POST /api/admin/tools/push/feishu/send`（`sendPushFeishu`）。NTFY Tab：标题（必填，`maxLength=200`）、正文 TextArea（rows=6，必填，上限 4000）、优先级 Select（1–5，默认 3）、标签 Input（可选，逗号分隔，校验每项非空且最多 10 个，提交时规整）、`Markdown 渲染` Switch（默认开），提交 `POST /api/admin/tools/push/ntfy/send`（`sendPushNtfy`）。提交同页互斥并带 loading；成功清空当前 Tab 表单并 `message.success` 提示「已推送」，失败保留输入并在该 Tab 内展示后端 `error`。输入内容只随请求提交，不写本地存储。 |
| `Terminal` | 「终端」Tab 面板：多标签 ttyd + tmux 终端；站点登录之外的口令门换 12h 票据，票据随 iframe 传给服务端 wrapper 校验 | `active: boolean`（必填，无默认值）——该 Tab 是否激活；无对外事件 | `<Terminal active={tab === 'term'} />` | 面板在 `Main` 里常驻挂载（仅切显隐）。进入流程前探测 `GET /api/admin/term/mode`：`unlockRequired === false`（后端 `ADMIN_TERM_UNLOCK=off`）时跳过口令表单直接取票，另外两条路径（口令表单 / 探测失败）均按需要口令兜底，判定见 `src/termGate.ts`。票据存 `sessionStorage`、多标签、6s 存活点轮询、`pagehide` sendBeacon 关窗断连一律保持既有行为。 |

## 可访问性要点

- `System` 的“刷新”是普通 antd `Button`，可键盘聚焦；更新时间用 `toLocaleTimeString('zh-CN')` 常驻显示。
- `KpiCard` / `Sparkline` 的图形 `aria-hidden`，标签、数字与副行都是可读文本；卡顿指数的圆点旁永远有
  「顺畅 / 有压力 / 明显卡顿」文字，颜色不是唯一语义。无数据时显示 `—`，不把空态误读成 0。
- `KpiCard` 的进度条是 `role="progressbar"`（带 `aria-valuenow` / `aria-valuetext`）；
  `CoreBars` 每条竖条有「核心 N：xx%」的 `aria-label`，可键盘聚焦并弹出 Tooltip。
- `MonitorPressure` 的三个补充小指标都有 Tooltip 说明；数值常驻文本，键盘 / 触屏用户不依赖悬停也能读到。
- `MonitorTrend` 为 canvas 图表，`aria` 支持有限：工具栏保留 CPU / 内存色块与名称，卡片底部常驻
  峰值、均值、当前值文本作为等价摘要；空点集显示 `—` 而不是空白画布。
- `MonitorPressure` 的每条压力条是 `role="progressbar"`，带 `aria-valuemin` / `aria-valuemax` /
  `aria-valuenow` / `aria-valuetext`；键盘用户不需要悬停也能读到数值，颜色仅作辅助。
- `MonitorAudit` 的两块全部是文本：失败单元为 0 时只显示中性数字「0」+「无失败单元」；
  采集失败用灰色说明文字，不用告警色常驻；登录列表在窄屏纵向堆叠。
- 四个全量表格使用 antd `Table`：表头可点击排序（`aria-sort` 由 antd 生成）、搜索框有显式
  `aria-label`，分页显示「共 N 条」；窄屏时表格容器横向滚动，页面本身不出现横向滚动条。
  进程表的「列」按钮用 `Popover` + `Checkbox`，键盘可逐项切换，名称列禁用取消以保留行语义。
- Bitwarden 的状态同时用 `Tag` 与「状态：…」文字表达（导航列表为「已锁定 / 已解锁」+ 剩余时间）；密码框
  有 `aria-label="主密码"`，可用键盘 `Tab` 聚焦、`Enter` 提交表单，未配置或请求进行中时表单控件禁用。
- 推送页每个字段都有显式 `Form.Item` 标签，必填错误以文本提示（不只依赖颜色）；三个 Tab 可用键盘切换，
  成功 / 失败结果均用可读文本反馈，未配置或提交进行中时对应表单与提交按钮禁用。

## 相关纯函数模块（非组件）

| 模块 | 用途 | 说明 |
|---|---|---|
| `src/procTree.ts` | 进程树组树 / 排序 / 收集展开键 | 纯函数：`buildProcTree`（防环）、`sortProcTree`（排序键 `name`/`mem` 含子进程合计/`own` 自身/`cpu`）、`collectProcPids`（一次性展开键）、`procSortCompare`。子树字段沿用后端返回值，前端不自己数。 |
| `src/format.ts` | 数值 / 时间 / 体积格式化 | `fmtMB` / `fmtBytes` / `fmtRate` / `fmtDuration` / `toneFor` 等，纯函数。 |
| `src/monitor.ts` | 监控页阈值、时间范围、趋势指标、迷你趋势几何与内存 / Swap 拆分 | `monitorRangeSpec`（1h/6h/24h/7d → range/step/refreshMs）、`MONITOR_METRICS` / `trendMetricSpec`（CPU/内存/磁盘/网络/磁盘IO 的取列与单位）、`pressureTone`、`thresholdTone`、`buildSparkGeometry`、`withAlpha`、`pickRootDisk`、`loadavgText`、`formatTrendTick`、`columnValues`、`memoryBreakdown`（普通内存 / zram 物理占用拆分，旧后端回退推导）、`swapSummary`（只读普通 swap，`total=0` 视为未启用）；均有单测。 |
| `src/monitorTable.ts` | 监控页表格纯过滤 / 合并 | `filterProcesses`（名称/PID）、`filterServices`（单元名）、`filterPorts`（TCP/UDP/仅监听 + 关键词）、`mergeDiskRows`（info inode + SSE 速率）、`filterDisks`；均有单测。 |
| `src/dbTab.ts` | 数据库 Tab 的首次激活粘滞标记 | `latchActivated(activated, active)`：一旦为 `true` 便保持 `true`，纯函数。 |
| `src/termGate.ts` | 终端口令门模式判定 | `unlockRequiredOf(data)`：仅显式 `unlockRequired === false` 返回 `false`，缺字段 / 非布尔 / 非对象（探测失败）一律 `true`，纯函数。 |
| `src/router.ts` | 极简前端路由 | 原生 History API，零依赖：`parseRoute(pathname)` / `routePath(section, tool?)` 为纯函数，`readRoute` / `navigate` / `subscribe` 操作地址栏与 `popstate`；`/` 与未知路径用 `replaceState` 归一到 `/system`。 |
| `src/logs.ts` | 日志页纯函数 | `formatLogTime`（本地时间含毫秒）、`buildLogDetailFields`（空值过滤）、`shouldAutoLoad`（加载中 / 失败 / 无下一页均拦住）、`nextLogOffset`、`logJson`、`sourceLabel`、`formatLogDuration`、`copyLogText`；决策逻辑均有单测。 |
| `src/toolStatus.ts` | Bitwarden 剩余有效期计算 | `remainingFromExpiresAt(expiresAt, now?)` 由 epoch 毫秒推剩余秒数（过去钳制为 0），纯函数；状态文案 `bitwardenStatusText` 在 `src/format.ts`。 |
