/**
 * REST API 封装：身份由同源会话 cookie 证明（请求自带 cookie），不读写 localStorage token。
 * 认证模式由后端 `GET /api/admin/auth-mode` 探测并缓存：
 *   builtin（默认）—— 自带账号：本地登录页 + 会话 cookie；401 回登录页
 *   sso           —— 关掉自带口令：身份来自前置认证层；401 整页跳 /_auth/login
 * 探测失败（网络错误 / 非 JSON / 404 旧后端）一律按 sso 处理，绝不回退 builtin。
 */

const MODE_BUILTIN = 'builtin';

/** 认证模式：builtin 自带账号 / sso 前置认证层 */
export type AuthMode = 'builtin' | 'sso';

/** 后端错误响应附加字段（与 Error 实例同体抛出） */
export interface ApiError extends Error {
  code?: string;
  status?: number;
  retryAfter?: number;
}

/** 接口错误响应体（含业务错误码 / 429 剩余秒数） */
interface ApiEnvelope {
  error?: string;
  code?: string;
  retryAfter?: number;
  [key: string]: unknown;
}

let redirecting = false;
let authModeCache: AuthMode | null = null; // 'builtin' | 'sso' | null（未探测）
let authModePromise: Promise<AuthMode> | null = null;
let unauthorizedHandler: (() => void) | null = null; // builtin 模式会话失效时由 App 注册（切回登录页）

/** fetch 因网络不可达而 reject（区别于服务器返回的 HTTP 4xx/5xx 响应）。 */
export function isNetworkError(err: unknown): boolean {
  return err instanceof TypeError;
}

// 探测认证模式：成功按响应取值；任何失败一律 sso（保持现状行为）
export function getAuthMode(): Promise<AuthMode> {
  if (authModeCache) return Promise.resolve(authModeCache);
  if (!authModePromise) {
    authModePromise = fetch('/api/admin/auth-mode', { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<{ authMode?: string }>;
      })
      .then((data) => (data && data.authMode === MODE_BUILTIN ? MODE_BUILTIN : 'sso'))
      .catch(() => 'sso' as const)
      .then((mode) => {
        authModeCache = mode;
        return mode;
      });
  }
  return authModePromise;
}

// 已探测到的模式（未探测为 null）。请求路径一律先 await getAuthMode()
export function currentAuthMode(): AuthMode | null {
  return authModeCache;
}

// 注册 builtin 模式会话失效回调（App 用来切回本地登录页）；传 null 注销
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  unauthorizedHandler = fn || null;
}

// 会话失效（401）统一出口：builtin → 回本地登录页；sso → 整页跳网关登录页
function handleUnauthorized(): void {
  if (authModeCache === MODE_BUILTIN) {
    if (unauthorizedHandler) unauthorizedHandler();
    return;
  }
  redirectToLogin();
}

// 401 → 整页跳网关登录页，next 带回当前地址（pathname + search）；仅 sso 模式使用
export function redirectToLogin(): void {
  // 已经在认证层的页面上就不再跳（否则 next 会被逐层嵌套，形成无限跳转）
  if (location.pathname.startsWith('/_auth/')) return;
  if (redirecting) return;
  redirecting = true;
  const next = encodeURIComponent(location.pathname + location.search);
  location.href = `/_auth/login?next=${next}`;
}

// 退出登录：builtin → 调本地登出接口后回登录页；sso → 跳网关登出
export async function logout(): Promise<void> {
  const mode = await getAuthMode();
  if (mode !== MODE_BUILTIN) {
    location.href = '/_auth/logout';
    return;
  }
  try {
    await fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin' });
  } catch (e) {
    // 网络失败也照常回到登录页
  }
  if (unauthorizedHandler) unauthorizedHandler();
}

/** 当前身份（builtin 的 /me 或网关 /_auth/me 响应） */
export interface MeInfo {
  sub?: string;
  name?: string;
  app?: string;
  [key: string]: unknown;
}

// 启动时问「当前是谁」：
//   builtin → GET /api/admin/me；401 返回 null（不跳转，由 UI 显示本地登录页）
//   sso     → GET /_auth/me；401 整页跳网关登录页
export async function getMe(): Promise<MeInfo | null> {
  const mode = await getAuthMode();
  const res = await fetch(mode === MODE_BUILTIN ? '/api/admin/me' : '/_auth/me', {
    credentials: 'same-origin'
  });
  if (res.status === 401) {
    if (mode === MODE_BUILTIN) return null;
    redirectToLogin();
    return null;
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  // 必须是「带身份字段的 JSON」才算登录成功：网关 /_auth/me 返回 {sub,name,app}。
  // 若 /_auth/ 没被正确转给认证层（例如漏配 location、被静态文件兜底成 index.html），
  // 响应会是 200 + HTML —— 那种情况绝不能当作已登录，否则会在未鉴权的情况下渲染管理界面。
  const data: unknown = await res.json().catch(() => null);
  const me = data as MeInfo | null;
  if (!me || typeof me !== 'object' || !String(me.sub || me.name || '').trim()) {
    throw new Error('身份响应无效');
  }
  return me;
}

// 本地登录（仅 builtin）：POST {code}（TOTP 动态码）；成功后后端下发 HttpOnly 会话 cookie。
// 失败错误附 code（totp_setup_required / rate_limited）与 retryAfter（秒），供登录页分支处理。
export async function login(code: string): Promise<Record<string, unknown>> {
  const res = await fetch('/api/admin/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code })
  });
  const data = (await res.json().catch(() => ({}))) as ApiEnvelope;
  if (!res.ok) {
    const err: ApiError = new Error(data.error || `HTTP ${res.status}`);
    err.code = data.code;
    err.status = res.status;
    err.retryAfter = data.retryAfter;
    throw err;
  }
  return data;
}

interface RequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  /** 供调用方（如系统 Tab 切走）立即中止请求 */
  signal?: AbortSignal;
  /**
   * 401 是否可能是业务失败而非会话失效。Bitwarden 解锁用 401 表示密码错误，
   * 打开此开关后只有非「密码错误」的 401 才触发全局重新登录。
   */
  unauthorizedAsBusinessError?: boolean;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  await getAuthMode();
  const headers: Record<string, string> = { ...(options.headers || {}) };

  let body = options.body;
  // 非 FormData 的 body 统一 JSON 序列化
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const opts: RequestInit = {
    method: options.method,
    headers,
    credentials: 'same-origin',
    signal: options.signal,
    body: body as BodyInit | undefined
  };

  const res = await fetch(path, opts);
  const data = (await res.json().catch(() => ({}))) as ApiEnvelope;
  // 任意接口 401：凭证失效 → 按模式处理（不做重试循环）。
  // 解锁接口的 401 是业务失败（密码错误），此时交给调用方展示，不能把用户踢回登录页。
  if (res.status === 401) {
    const isPasswordError = options.unauthorizedAsBusinessError === true && data.error === '密码错误';
    if (!isPasswordError) handleUnauthorized();
    throw new Error(isPasswordError ? '密码错误' : '未登录或登录已过期');
  }
  if (!res.ok) {
    const err: ApiError = new Error(data.error || `HTTP ${res.status}`);
    err.code = data.code; // 附带给业务用的错误码（如 totp_setup_required / rate_limited）
    err.status = res.status;
    err.retryAfter = data.retryAfter; // 429 限速剩余秒数
    throw err;
  }
  return data as unknown as T;
}

/* ============ 类型（请求体 / 响应体真实形状） ============ */

/** TOTP 设置/重置返回：密钥与 otpauth URI */
export interface TotpSetupResult {
  secret: string;
  otpauthUri: string;
  expiresIn?: number;
}

/** 单核占用 */
export interface CoreUsage {
  id?: number | string;
  usage_percent?: number | string;
}

/** 磁盘占用与按盘 I/O */
export interface DiskInfo {
  mount?: string;
  filesystem?: string;
  /** 基础设备名（与 /proc/diskstats 对齐，如 vda / nvme0n1） */
  device?: string;
  used?: number;
  total?: number;
  free?: number;
  percent?: number;
  /** inode 使用率（%），statfs 读不到时省略 */
  inode_percent?: number;
  /** inode 总数（个） */
  inode_total?: number;
  /** 该设备读速率（字节/秒） */
  read_rate?: number;
  /** 该设备写速率（字节/秒） */
  write_rate?: number;
  /** 该设备每秒读完成次数（1 秒采样窗口） */
  read_iops?: number;
  /** 该设备每秒写完成次数（1 秒采样窗口） */
  write_iops?: number;
  /** 该设备平均 await（毫秒） */
  await_ms?: number;
  /** 该设备累计读字节 */
  read_bytes?: number;
  /** 该设备累计写字节 */
  write_bytes?: number;
}

/** PSI 单档（some / full）的 avg10 等 */
export interface PsiEntry {
  avg10?: number | string;
  avg60?: number | string;
  avg300?: number | string;
  total?: number | string;
}

export interface PsiInfo {
  some?: PsiEntry;
  full?: PsiEntry;
}

/** 最近 15 秒 CPU 增量归因项（exited 表示窗口内已退出） */
export interface CpuMover {
  pid?: number;
  name?: string;
  /** 该进程在 15 秒窗口内消耗的 CPU 占整机可用时间百分比 */
  delta_percent?: number;
  /** 最近一个 tick 的进程占用（已退出为 0） */
  current_percent?: number;
  exited?: boolean;
}

/** 服务单元 cgroup 占用（system.slice 下的 *.service） */
export interface ServiceCpu {
  unit?: string;
  cpu_percent?: number;
  /** cgroup 内存真值（MB，含页缓存）；读不到为 null */
  mem_mb?: number | null;
}

export interface CpuInfo {
  usage_percent?: number;
  /** 15 秒窗口 CPU 占用均值（%） */
  usage_15s?: number;
  /** 60 秒窗口 CPU 占用均值（%） */
  usage_60s?: number;
  run_queue?: number;
  blocked?: number;
  top_movers?: CpuMover[];
  per_core?: CoreUsage[];
  model?: string;
  cores?: number;
  loadavg?: number[] | string | null;
}

export interface MemoryInfo {
  percent?: number;
  /** 物理内存已用（total − available，包含 zram 物理占用），字节 */
  used?: number;
  available?: number;
  buffCache?: number;
  free?: number;
  total?: number;
  /** 普通 swap（非 zram，通常是 swapfile）容量 / 已用 / 剩余，字节 */
  swapTotal?: number;
  swapUsed?: number;
  swapFree?: number;
  swapPercent?: number;
  /** zram 压缩数据实际占用的物理内存（字节）；无 zram 为 0 */
  zramUsed?: number;
  /** 物理内存已用中剔除 zram 后的普通内存（字节） */
  usedWithoutZram?: number;
  /** 首选 zram 设备明细；无 zram 为 null */
  zram?: {
    /** 逻辑容量（disksize），字节 */
    total?: number;
    /** 实际占用的物理内存（mm_stat mem_used_total），字节 */
    used?: number;
    /** 压缩前数据量，字节 */
    origSize?: number;
    /** 压缩后数据量，字节 */
    comprSize?: number;
    algorithm?: string | null;
    /** zram 作为 swap 的逻辑容量（/proc/swaps），字节；不计入 memory.swap* */
    swapTotal?: number;
    /** zram 作为 swap 的已用（/proc/swaps），字节；不计入 memory.swap* */
    swapUsed?: number;
  } | null;
}

export interface NetworkInfo {
  rx_rate?: number;
  tx_rate?: number;
  rx_bytes?: number;
  tx_bytes?: number;
  /** 累计 RX 丢包（/proc/net/dev 第 4 列，全部接口之和） */
  rx_drops?: number;
  /** 累计 RX 错误（第 5 列） */
  rx_errors?: number;
  /** 累计 TX 丢包（第 11 列） */
  tx_drops?: number;
  /** 累计 TX 错误（第 12 列） */
  tx_errors?: number;
  /** TCP 状态分布（tcp + tcp6） */
  tcp?: TcpStateInfo | null;
}

/** /proc/net/tcp{,6} 按状态码聚合的连接数。 */
export interface TcpStateInfo {
  established?: number;
  time_wait?: number;
  close_wait?: number;
  listen?: number;
  /** 全部状态之和（含未单列的 SYN_SENT / FIN_WAIT 等） */
  total?: number;
}

/** /proc/sys/fs/file-nr 换算出的文件句柄占用。 */
export interface FileHandleInfo {
  used?: number;
  max?: number;
  /** 已用 / 上限（%），一位小数 */
  percent?: number;
}

/** 监控补全的系统级指标块。字段缺失表示对应来源不可读。 */
export interface SystemStats {
  /** 运行时长（秒，一位小数） */
  uptime_sec?: number;
  file_handles?: FileHandleInfo | null;
}

export interface DiskIoInfo {
  read_rate?: number;
  write_rate?: number;
  read_bytes?: number;
  write_bytes?: number;
}

/** 进程数量摘要（running / total / zombie） */
export interface ProcessCount {
  running?: number;
  total?: number;
  /** 僵尸进程数（state=Z，复用采样器的进程遍历） */
  zombie?: number;
}

/** /api/admin/system 快照（SSE snapshot 的 system 段同构） */
/** 一个容器的运行指标（后端 docker 采集，5 秒缓存） */
export interface ContainerStat {
  name: string;
  image?: string;
  /** running / exited / paused */
  state?: string;
  status?: string;
  cpu_percent?: number;
  mem_mb?: number;
  mem_limit_mb?: number;
  mem_percent?: number;
  net_rx_mb?: number;
  net_tx_mb?: number;
  block_read_mb?: number;
  block_write_mb?: number;
  pids?: number;
}

export interface SystemData {
  cpu?: CpuInfo;
  memory?: MemoryInfo;
  disk?: DiskInfo | null;
  disks?: DiskInfo[];
  network?: NetworkInfo | null;
  disk_io?: DiskIoInfo | null;
  processes?: ProcessCount | null;
  psi?: { memory?: PsiInfo; cpu?: PsiInfo; io?: PsiInfo };
  /** system.slice 下各服务单元的 cgroup CPU / 内存，最多 10 条 */
  top_services?: ServiceCpu[];
  /** 0–100 卡顿指数（后端计算，前端只展示） */
  stall_score?: number;
  /** 档位文案：顺畅 / 有压力 / 明显卡顿 */
  stall_level?: string;
  uptime?: number | string;
  /** 监控补全块：运行时长 / 文件句柄；缺失表示本轮采集失败 */
  system?: SystemStats | null;
  os?: string;
  hostname?: string;
  /** docker 容器指标（未安装 docker 时为空数组） */
  containers?: ContainerStat[];
}

/** 历史采样点（各图表按 key 取列，故保留数字索引签名） */
export interface HistoryPoint {
  ts: number;
  [key: string]: number | undefined;
}

/** 服务状态项（进程排行左侧状态点按 pid 关联） */
export interface ServiceInfo {
  pid?: number;
  name?: string;
  status?: string;
}

/** 进程树单行（`GET /api/admin/services` 的 processes 项；subtree_* 为该节点含全部后代的和） */
export interface ProcessInfo {
  name: string;
  pid: number;
  ppid?: number;
  mem_mb?: number;
  cpu?: number;
  subtree_mem_mb?: number;
  subtree_cpu?: number;
  /** 含自身的后代进程数（服务端算好，前端不再自己数） */
  subtree_count?: number;
  /** 该行是 systemd 单位主进程时该单位 cgroup 真值（MB，含页缓存）；否则 null */
  cgroup_mem_mb?: number | null;
  /** 该进程线程数（读 /proc/<pid>/task）；进程已退出/读不到为 null */
  thread_count?: number | null;
  /** 5 秒窗口内的平均网速（字节/秒，按 TCP 套接字求和；首帧无基线时为 0） */
  net_rx_bps?: number;
  net_tx_bps?: number;
  /** 5 秒窗口内的平均磁盘速率（字节/秒，/proc/<pid>/io 的块设备字节） */
  disk_read_bps?: number;
  disk_write_bps?: number;
}

/** 服务状态 + 全量进程树（`GET /api/admin/services`） */
export interface ServicesResponse {
  services?: ServiceInfo[];
  processes?: ProcessInfo[];
  /** 解析到的进程总数（截断前） */
  count?: number;
  truncated?: boolean;
  /** 全部进程 RSS 之和（MB）；含共享内存重复计算，字段名如实表达 */
  total_mem_mb?: number;
  /** 系统总占用（不是列表之和） */
  total_cpu?: number;
  /** ps 输出成功解析的行数 */
  parsed_count?: number;
  /** 解析失败被丢弃的行数（>0 时界面需提示） */
  skipped_count?: number;
  /** system.slice 的 cgroup 真值（MB，含页缓存）；取不到为 null */
  total_cgroup_mb?: number | null;
  /** 全部进程线程数之和（截断前口径）；与 count 为两个口径，不得混算 */
  total_threads?: number;
}

/** 粒度聚合历史（趋势图分钟/小时/天档） */
export interface SystemMetricsResponse {
  step?: string;
  range?: string;
  points?: HistoryPoint[];
  meta?: { recordedSeconds?: number; [key: string]: unknown };
}

/** 系统概况里的磁盘项（真实块设备挂载点，容量单位字节） */
export interface SystemDiskInfo {
  mount?: string;
  filesystem?: string;
  fstype?: string;
  total?: number;
  used?: number;
  free?: number;
  /** 容量使用率（%） */
  percent?: number;
  /** inode 总数（个） */
  inode_total?: number;
  /** 已用 inode 数（个） */
  inode_used?: number;
  /** inode 使用率（%） */
  inode_percent?: number;
}

/** 监听端口项（默认全量；`?ports=15` 时只返回前 15 条） */
export interface SystemPortInfo {
  port?: number;
  /** tcp / udp */
  protocol?: string;
  /** LISTEN（TCP）/ UNCONN（UDP） */
  state?: string;
  process?: string;
  pid?: number | null;
  address?: string;
}

/** 运行中 systemd 单元（`GET /api/admin/system/services`） */
export interface SystemServiceInfo {
  unit?: string;
  /** active / inactive 等（running 状态通常为 active） */
  active?: string;
  /** 该单元 cgroup CPU 占整机可用时间百分比 */
  cpu_percent?: number;
  /** 该单元 cgroup 内存（MB）；读不到为 null */
  mem_mb?: number | null;
  /** 本次启动时间，epoch 秒；读不到为 0 */
  since?: number;
}

/** systemd 失败单元 */
export interface FailedUnitInfo {
  name?: string;
  description?: string;
}

/** 最近登录项（time 为 last 原始文本） */
export interface SystemLoginInfo {
  user?: string;
  ip?: string;
  time?: string;
}

/** 一条公网 IPv4（`role` 来自服务端 ADMIN_IP_ROLES 标注，未配置时缺省） */
export interface HostAddress {
  iface?: string;
  ip: string;
  prefix?: number;
  /** 默认路由的源地址（出站走这条） */
  default?: boolean;
  role?: string;
}

/** 热区读数 */
export interface SystemTemperature {
  zone?: string;
  type?: string;
  celsius?: number;
}

/** `GET /api/admin/system/info`（静态概况缓存 60s；各区块失败只带自己的 error） */
export interface SystemInfoResponse {
  os?: string;
  kernel?: string;
  arch?: string;
  hostname?: string;
  /** epoch 毫秒 */
  bootTime?: number;
  uptimeSeconds?: number;
  load?: number[];
  cpuModel?: string;
  cpuCores?: number;
  memory?: {
    total?: number;
    available?: number;
    /** 已用内存（含 zram 物理占用），字节 */
    used?: number;
    cached?: number;
    /** zram 实际占用物理内存（字节）；无 zram 为 0 */
    zramUsed?: number;
    /** 已用内存剔除 zram 后的普通内存（字节） */
    usedWithoutZram?: number;
    /** 首选 zram 压缩前数据量（字节）；无 zram 为 0 */
    zramOrigSize?: number;
  };
  /** 普通 swap（非 zram，通常是 swapfile）：字节 total / used */
  swap?: { total?: number; used?: number };
  disks?: SystemDiskInfo[];
  /** 本机公网 IPv4，默认出口在前；无公网地址时为空数组 */
  addresses?: HostAddress[];
  ports?: { total?: number; items?: SystemPortInfo[]; error?: string };
  systemd?: { failed?: FailedUnitInfo[]; error?: string };
  logins?: { items?: SystemLoginInfo[]; error?: string };
  temperatures?: SystemTemperature[];
}

/** Top 进程行（CPU 为整机占比） */
export interface TopProcessInfo {
  pid: number;
  name: string;
  cpuPercent?: number;
  memMB?: number;
  command?: string;
}

/** `GET /api/admin/system/processes`（实时；失败时 processes 为空并带 error） */
export interface SystemProcessesResponse {
  processes?: TopProcessInfo[];
  error?: string;
}

/** 博客文章（后台列表 / 详情） */
export interface BlogPost {
  id: number;
  title: string;
  subtitle?: string;
  slug: string;
  public_id?: string;
  tags?: string[];
  excerpt?: string;
  content?: string;
  published?: boolean;
  collection?: { id: number; name: string } | null;
  collection_id?: number | null;
  created_at?: string;
  updated_at?: string;
}

/** 新建 / 更新文章请求体 */
export interface BlogPostInput {
  title: string;
  subtitle: string;
  slug: string;
  tags: string[];
  excerpt: string;
  content: string;
  published: boolean;
  /** 合集 id：表单下拉给字符串，直接透传后端 */
  collection_id: number | string | null;
}

/** 博客合集 */
export interface BlogCollection {
  id: number;
  name: string;
  slug: string;
  public_id?: string;
  description?: string;
  post_count?: number;
}

export interface BlogCollectionInput {
  name: string;
  slug: string;
  description: string;
}

/** 已登录设备会话 */
export interface SessionInfo {
  id: string;
  deviceName?: string;
  isCurrent?: boolean;
  userAgent?: string;
  ip?: string;
  isLocal?: boolean;
  location?: string;
  createdAt?: number;
  lastSeenAt?: number;
  expiresAt: number;
}

/** 接口令牌（绝不含明文） */
export interface ApiToken {
  id: string;
  name: string;
  note?: string;
  canWrite?: boolean;
  createdAt?: number;
  expiresAt: number;
  lastUsedAt?: number;
}

export interface CreateApiTokenInput {
  name: string;
  note: string;
  expiresInDays: number;
  canWrite: boolean;
}

export interface UpdateApiTokenInput {
  name?: string;
  note?: string;
  expiresInDays?: number;
  canWrite?: boolean;
}

/** SSH 公钥白名单项（不含公钥原文） */
export interface SshKey {
  id: string;
  title: string;
  /** GitHub 风格：SHA256: + 无填充 base64 */
  fingerprint: string;
  keyType: string;
  comment: string;
  enabled: boolean;
  /** epoch 毫秒 */
  createdAt: number;
  /** epoch 毫秒；从未使用为 null */
  lastUsedAt: number | null;
}

export interface CreateSshKeyInput {
  title: string;
  public_key: string;
}

export interface UpdateSshKeyInput {
  title?: string;
  enabled?: boolean;
}

/* ============ 系统 ============ */

// TOTP 首次设置（仅未配置时可用），返回 { secret, otpauthUri }
export function totpSetup(): Promise<TotpSetupResult> {
  return request<TotpSetupResult>('/api/admin/totp/setup', { method: 'POST' });
}

// TOTP 重置第一阶段（需已登录）：生成 pending secret，返回 { secret, otpauthUri, expiresIn }
export function totpReset(): Promise<TotpSetupResult> {
  return request<TotpSetupResult>('/api/admin/totp/reset', { method: 'POST' });
}

// TOTP 重置第二阶段（需已登录）：用 pending secret 生成的新验证码确认转正
export function totpResetConfirm(code: string): Promise<unknown> {
  return request('/api/admin/totp/confirm', { method: 'POST', body: { code } });
}

// 系统信息
export function getSystem(): Promise<SystemData> {
  return request<SystemData>('/api/admin/system');
}

// 系统概况（静态字段 60s 缓存；端口 / 失败单元 / 登录各自可降级）
export function getSystemInfo(opts: { signal?: AbortSignal } = {}): Promise<SystemInfoResponse> {
  return request<SystemInfoResponse>('/api/admin/system/info', { signal: opts.signal });
}

// Top 进程（实时，后端采样 500ms；按 CPU 与内存各 10 条去重合并）
export function getTopProcesses(opts: { signal?: AbortSignal } = {}): Promise<SystemProcessesResponse> {
  return request<SystemProcessesResponse>('/api/admin/system/processes', { signal: opts.signal });
}

// 历史采样（趋势图数据）
export function getSystemHistory(): Promise<HistoryPoint[]> {
  return request<HistoryPoint[]>('/api/admin/system/history');
}

// 粒度聚合历史（趋势图切换分钟/小时/天档位时使用）
// 返回 { step, range, points: [{ ts, cpu, mem_percent, ... }] }（points 与 /history 同构）
export function getSystemMetrics(range: string, step: string): Promise<SystemMetricsResponse> {
  return request<SystemMetricsResponse>(
    `/api/admin/system/metrics?range=${encodeURIComponent(range)}&step=${encodeURIComponent(step)}`
  );
}

// 服务状态 + 全量进程树（含子树合计）。signal 供系统 Tab 切走时立即中止请求。
// 返回 { services, processes, count, truncated, total_mem_mb, total_cpu }。
export function getServices(opts: { signal?: AbortSignal } = {}): Promise<ServicesResponse> {
  return request<ServicesResponse>('/api/admin/services', { signal: opts.signal });
}

// 全部 running 的 systemd .service 单元（含 cgroup CPU / 内存 / 启动时间）。
export function getSystemServices(opts: { signal?: AbortSignal } = {}): Promise<SystemServiceInfo[]> {
  return request<SystemServiceInfo[]>('/api/admin/system/services', { signal: opts.signal });
}

// 修改密码
export function changePassword(old_password: string, new_password: string): Promise<unknown> {
  return request('/api/admin/password', {
    method: 'POST',
    body: { old_password, new_password }
  });
}

// 上传博客图片，返回 { url }
export function uploadBlogImage(file: File): Promise<{ url: string }> {
  const fd = new FormData();
  fd.append('image', file);
  return request('/api/blog/admin/upload', { method: 'POST', body: fd });
}

// ============ 博客接口 ============
// 管理接口带 Admin token（blog-server 双通道认证：blog JWT 或 Admin Redis 会话）

// 公开文章列表（仅已发布，返回 { list, total, totalPages, ... }）
export function getBlogPosts(): Promise<{ list?: BlogPost[]; total?: number; totalPages?: number }> {
  return request('/api/blog/posts');
}

// 公开文章详情
export function getBlogPost(slug: string): Promise<BlogPost> {
  return request<BlogPost>(`/api/blog/posts/${slug}`);
}

// 全部文章（含草稿与正文，需鉴权）
export function getBlogAdminPosts(): Promise<{ list?: BlogPost[] }> {
  return request('/api/blog/admin/posts');
}

// 新建文章（需鉴权），data: { title, slug, tags, excerpt, content, published }
export function createBlogPost(data: BlogPostInput): Promise<unknown> {
  return request('/api/blog/admin/posts', { method: 'POST', body: data });
}

// 更新文章（需鉴权）
export function updateBlogPost(id: number, data: BlogPostInput): Promise<unknown> {
  return request(`/api/blog/admin/posts/${id}`, { method: 'PUT', body: data });
}

// 删除文章（需鉴权）
export function deleteBlogPost(id: number): Promise<unknown> {
  return request(`/api/blog/admin/posts/${id}`, { method: 'DELETE' });
}

// 取「打开文章页」地址（需鉴权）：已发布回公开地址，草稿附短时效预览令牌
export function getBlogPostPreviewLink(id: number): Promise<{ url: string }> {
  return request<{ url: string }>(`/api/blog/admin/posts/${id}/preview-link`);
}

// ---------- 合集接口 ----------

// 公开合集列表（仅已发布文章数，返回 { list }）
export function getBlogCollections(): Promise<{ list?: BlogCollection[] }> {
  return request('/api/blog/collections');
}

// 公开合集详情（按 slug）
export function getBlogCollection(slug: string): Promise<BlogCollection> {
  return request<BlogCollection>(`/api/blog/collections/${encodeURIComponent(slug)}`);
}

// 全部合集（含草稿文章数，需鉴权）
export function getBlogAdminCollections(): Promise<{ list?: BlogCollection[] }> {
  return request('/api/blog/admin/collections');
}

// 新建合集（需鉴权），data: { name, slug, description }
export function createBlogCollection(data: BlogCollectionInput): Promise<unknown> {
  return request('/api/blog/admin/collections', { method: 'POST', body: data });
}

// 更新合集（需鉴权）
export function updateBlogCollection(id: number, data: BlogCollectionInput): Promise<unknown> {
  return request(`/api/blog/admin/collections/${id}`, { method: 'PUT', body: data });
}

// 删除合集（需鉴权，文章 collection_id 置 NULL）
export function deleteBlogCollection(id: number): Promise<unknown> {
  return request(`/api/blog/admin/collections/${id}`, { method: 'DELETE' });
}

// ============ 设备会话管理 ============

// 已登录设备列表（需鉴权），返回 { sessions: [...] }
export function getSessions(): Promise<{ sessions?: SessionInfo[] }> {
  return request('/api/admin/sessions');
}

// 重命名设备，id 为会话 token
export function renameSession(id: string, deviceName: string): Promise<unknown> {
  return request(`/api/admin/sessions/${id}/name`, { method: 'PUT', body: { deviceName } });
}

// 删除设备会话（撤销其登录凭证，该设备必须重新认证）
export function deleteSession(id: string): Promise<unknown> {
  return request(`/api/admin/sessions/${id}`, { method: 'DELETE' });
}

// ============ 接口令牌管理（与登录设备完全隔离） ============

// 接口令牌列表，返回 { tokens: [...] }（绝不含 token 明文）
export function getApiTokens(): Promise<{ tokens?: ApiToken[] }> {
  return request('/api/admin/api-tokens');
}

// 生成接口令牌，data: { name, note, expiresInDays }，返回 { id, token, meta }（明文仅此一次）
export function createApiToken(
  data: CreateApiTokenInput
): Promise<{ id?: string; token: string; meta?: ApiToken }> {
  return request('/api/admin/api-tokens', { method: 'POST', body: data });
}

// 更新接口令牌，patch 可选 { name, note, expiresInDays }
export function updateApiToken(id: string, patch: UpdateApiTokenInput): Promise<unknown> {
  return request(`/api/admin/api-tokens/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch });
}

// 吊销接口令牌（立即失效）
export function deleteApiToken(id: string): Promise<unknown> {
  return request(`/api/admin/api-tokens/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ============ SSH 公钥白名单 ============

// 公钥列表（按 id 倒序，不含公钥原文）
export function getSshKeys(): Promise<{ keys?: SshKey[] }> {
  return request('/api/admin/ssh-keys');
}

// 新增公钥：public_key 为整行 `type base64 [comment]`，服务端会再次校验
export function createSshKey(data: CreateSshKeyInput): Promise<SshKey> {
  return request('/api/admin/ssh-keys', { method: 'POST', body: data });
}

// 修改标题或启用状态
export function updateSshKey(id: string, patch: UpdateSshKeyInput): Promise<SshKey> {
  return request(`/api/admin/ssh-keys/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch });
}

// 删除公钥（下一次登录立即失效）
export function deleteSshKey(id: string): Promise<unknown> {
  return request(`/api/admin/ssh-keys/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ============ 工具面板（服务端驱动；token 绝不返回前端） ============

/** 工具清单项。expiresAt 为 epoch 毫秒；非 JWT / 未解锁时为 null。 */
export interface ToolItem {
  id: string;
  name: string;
  configured: boolean;
  unlocked: boolean;
  expiresAt: number | null;
  /** 非空表示外链工具：点击直接在新窗口打开，没有服务端表单 */
  url?: string;
}

/** Bitwarden 会话状态；expiresInSeconds 为 null 表示读不出有效期（非 JWT）。 */
export interface BitwardenStatus {
  configured: boolean;
  unlocked: boolean;
  updatedAt: number | null;
  expiresInSeconds: number | null;
}

/** 工具清单（数组形状，后续工具直接追加） */
export function getTools(): Promise<ToolItem[]> {
  return request<ToolItem[]>('/api/admin/tools');
}

/** Bitwarden 解锁状态（只有布尔与剩余时间，没有 token） */
export function getBitwardenStatus(): Promise<BitwardenStatus> {
  return request<BitwardenStatus>('/api/admin/tools/bitwarden/status');
}

/** 用主密码换 session。密码只交给本次请求，不写入任何前端存储。 */
export function unlockBitwarden(password: string): Promise<{ ok: boolean; expiresInSeconds: number | null }> {
  return request('/api/admin/tools/bitwarden/unlock', {
    method: 'POST',
    body: { password },
    unauthorizedAsBusinessError: true
  });
}

/** 删除服务端会话文件（即刻失效） */
export function lockBitwarden(): Promise<{ ok: boolean }> {
  return request('/api/admin/tools/bitwarden/lock', { method: 'POST' });
}

/** 单一推送通道的配置状态（仅布尔，不暴露任何服务端配置值）。 */
export interface PushChannelStatus {
  configured: boolean;
}

/** 推送工具三通道配置状态（`GET /api/admin/tools/push/status`）。 */
export interface PushStatus {
  email: PushChannelStatus;
  feishu: PushChannelStatus;
  ntfy: PushChannelStatus;
}

/** 邮箱推送请求体：to/cc 支持逗号或分号分隔多个地址，cc 可为空串；content 为正文原文。 */
export interface PushEmailInput {
  to: string;
  cc?: string;
  subject: string;
  body: string;
}

/** 飞书推送请求体：text 为消息正文，服务端去首尾空白后校验 1–4000 字符。 */
export interface PushFeishuInput {
  text: string;
}

/**
 * NTFY 推送请求体：priority 缺省 3（1–5），tags 为逗号分隔字符串（可选），
 * markdown 缺省 true；字段语义与后端 `/api/admin/tools/push/ntfy/send` 一致。
 */
export interface PushNtfyInput {
  title: string;
  message: string;
  priority?: number;
  tags?: string;
  markdown?: boolean;
}

/** 推送工具三通道配置状态；未配置的通道仍返回 false，不视为请求错误。 */
export function getPushStatus(): Promise<PushStatus> {
  return request<PushStatus>('/api/admin/tools/push/status');
}

/** 邮箱推送：用服务端已配置的邮箱发出；正文只随本次请求提交，不写入前端存储。 */
export function sendPushEmail(data: PushEmailInput): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>('/api/admin/tools/push/email/send', { method: 'POST', body: data });
}

/** 飞书推送：发送到服务端已配置的飞书会话；消息只随本次请求提交，不写入前端存储。 */
export function sendPushFeishu(data: PushFeishuInput): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>('/api/admin/tools/push/feishu/send', { method: 'POST', body: data });
}

/** NTFY 推送：发送到服务端已配置的 topic；内容只随本次请求提交，不写入前端存储。 */
export function sendPushNtfy(data: PushNtfyInput): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>('/api/admin/tools/push/ntfy/send', { method: 'POST', body: data });
}

// ============ 历史会话浏览（只读） ============

// 历史会话列表，返回 { sessions: [{ id, title, time, message_count }] }
export function getHistorySessions(): Promise<{
  sessions?: {
    id: string;
    title?: string;
    time?: number | string;
    message_count?: number;
  }[];
}> {
  return request('/api/admin/history');
}

// 单个历史会话消息，返回 { session: { id, title }, messages: [{ role, content, ts }] }
export function getHistoryMessages(id: string): Promise<{
  session?: { id: string; title?: string };
  messages?: { role?: string; content?: string; ts?: number | string }[];
}> {
  return request('/api/admin/history/' + encodeURIComponent(id));
}
