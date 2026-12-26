/**
 * 监控页纯函数：时间范围映射、PSI 分级、迷你趋势几何、颜色透明度与磁盘选根。
 *
 * 抽到组件外是为了让阈值与几何逻辑可单测——页面本身只负责取数与排版。
 * 所有函数无 DOM、无请求、无副作用。
 */

/** 主趋势的时间范围标识（也是 Segmented 的取值） */
export type MonitorRange = '1h' | '6h' | '24h' | '7d';

/** 单个时间范围对应的接口参数与刷新节奏 */
export interface MonitorRangeSpec {
  id: MonitorRange;
  label: string;
  /** `/api/admin/system/metrics?range=` 的取值 */
  range: string;
  /** `/api/admin/system/metrics?step=` 的取值 */
  step: string;
  /** 自动刷新间隔（毫秒） */
  refreshMs: number;
}

/** 四个时间范围；步长在保证点位密度的同时避免 7 天拉回上万点。 */
export const MONITOR_RANGES: readonly MonitorRangeSpec[] = [
  { id: '1h', label: '1h', range: '1h', step: '1m', refreshMs: 30_000 },
  { id: '6h', label: '6h', range: '6h', step: '5m', refreshMs: 60_000 },
  { id: '24h', label: '24h', range: '1d', step: '1m', refreshMs: 60_000 },
  { id: '7d', label: '7d', range: '7d', step: '1h', refreshMs: 300_000 }
];

/** 按 id 取范围配置；未知值回退 24h（与默认选中一致）。 */
export function monitorRangeSpec(id: MonitorRange): MonitorRangeSpec {
  return MONITOR_RANGES.find((item) => item.id === id) ?? MONITOR_RANGES[2];
}

/** 语义档位：常态 / 预警 / 危险，颜色由调用方翻译成 antd token。 */
export type ValueTone = 'normal' | 'warning' | 'error';

/** 趋势图可切换的指标标识 */
export type TrendMetric = 'cpu' | 'mem' | 'disk' | 'network' | 'diskio';

/** 一个趋势指标的取列规则：单系列为百分比，双系列为字节/秒。 */
export interface TrendMetricSpec {
  id: TrendMetric;
  label: string;
  /** 历史点里的列名（一或两个） */
  keys: readonly string[];
  /** 图例名称，与 keys 一一对应 */
  series: readonly string[];
  unit: 'percent' | 'rate';
}

/** 趋势指标顺序即 Segmented 顺序；磁盘用后端新增的 disk_percent 列，不伪造历史。 */
export const MONITOR_METRICS: readonly TrendMetricSpec[] = [
  { id: 'cpu', label: 'CPU', keys: ['cpu'], series: ['CPU'], unit: 'percent' },
  { id: 'mem', label: '内存', keys: ['mem_percent'], series: ['内存'], unit: 'percent' },
  { id: 'disk', label: '磁盘', keys: ['disk_percent'], series: ['根分区'], unit: 'percent' },
  { id: 'network', label: '网络', keys: ['net_rx_rate', 'net_tx_rate'], series: ['接收', '发送'], unit: 'rate' },
  {
    id: 'diskio',
    label: '磁盘IO',
    keys: ['disk_io_read', 'disk_io_write'],
    series: ['读', '写'],
    unit: 'rate'
  }
];

/** 按 id 取趋势指标；未知值回退 CPU。 */
export function trendMetricSpec(id: TrendMetric): TrendMetricSpec {
  return MONITOR_METRICS.find((item) => item.id === id) ?? MONITOR_METRICS[0];
}

/** 内存拆分的输入：SSE `memory` 与 `system/info` 的 `memory` 都满足该结构。 */
export interface MemoryLike {
  used?: number | null;
  total?: number | null;
  zramUsed?: number | null;
  usedWithoutZram?: number | null;
  zramOrigSize?: number | null;
  zram?: {
    used?: number | null;
    origSize?: number | null;
  } | null;
}

/** 内存拆分结果；`zramUsed` 为 0 时 `hasZram=false`，UI 不显示多余 zram 项。 */
export interface MemoryBreakdown {
  used: number | null;
  total: number | null;
  zramUsed: number;
  usedWithoutZram: number | null;
  zramOrigSize: number;
  hasZram: boolean;
}

function finiteOrNull(value: number | null | undefined): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function nonNegative(value: number | null | undefined): number {
  const n = finiteOrNull(value);
  return n == null || n < 0 ? 0 : n;
}

/**
 * 把内存已用拆成普通内存与 zram 物理占用。
 * 新后端直接给 `zramUsed` / `usedWithoutZram`；旧后端只有 `zram.used` 时回退推导，
 * `usedWithoutZram` 始终夹在 0 以上。
 * @param memory SSE `memory` 或 `system/info` 的 `memory`
 */
export function memoryBreakdown(memory: MemoryLike | null | undefined): MemoryBreakdown {
  const used = finiteOrNull(memory?.used);
  const total = finiteOrNull(memory?.total);
  const zramUsed = nonNegative(memory?.zramUsed ?? memory?.zram?.used);
  let usedWithoutZram = finiteOrNull(memory?.usedWithoutZram);
  if (usedWithoutZram == null && used != null) {
    usedWithoutZram = Math.max(0, used - zramUsed);
  } else if (usedWithoutZram != null) {
    usedWithoutZram = Math.max(0, usedWithoutZram);
  }
  const zramOrigSize = nonNegative(memory?.zramOrigSize ?? memory?.zram?.origSize);
  return {
    used,
    total,
    zramUsed,
    usedWithoutZram,
    zramOrigSize,
    hasZram: zramUsed > 0
  };
}

/** Swap 展示所需字段；只读普通 swap（不含 zram）。 */
export interface SwapLike {
  swapTotal?: number | null;
  swapUsed?: number | null;
  swapPercent?: number | null;
}

/** Swap KPI 摘要：`known=false` 表示字段缺失，`enabled=false` 表示没有普通 swap。 */
export interface SwapSummary {
  known: boolean;
  enabled: boolean;
  total: number | null;
  used: number | null;
  percent: number | null;
}

/**
 * 计算普通 swap 摘要：只消费 `memory.swap*`，绝不回退到 `zram.swap*`。
 * `total=0`（例如只有 zram）时 `enabled=false`、`percent=null`，由 UI 显示「未启用」。
 * @param memory SSE `memory`
 */
export function swapSummary(memory: SwapLike | null | undefined): SwapSummary {
  const total = finiteOrNull(memory?.swapTotal);
  if (total == null || total < 0) {
    return { known: false, enabled: false, total: null, used: null, percent: null };
  }
  if (total === 0) {
    return { known: true, enabled: false, total: 0, used: 0, percent: null };
  }
  const usedRaw = finiteOrNull(memory?.swapUsed);
  const used = Math.max(0, Math.min(total, usedRaw ?? 0));
  const percentRaw = finiteOrNull(memory?.swapPercent);
  const percent =
    percentRaw == null
      ? Math.round((used / total) * 1000) / 10
      : Math.max(0, Math.min(100, percentRaw));
  return { known: true, enabled: true, total, used, percent };
}

/**
 * 阈值分级：只有越过预警线才变色，避免常态页面出现状态色。
 * @param value 当前值
 * @param warn 预警阈值（含）
 * @param danger 危险阈值（含）
 */
export function thresholdTone(
  value: number | null | undefined,
  warn: number,
  danger: number
): ValueTone {
  const n = Number(value);
  if (!Number.isFinite(n)) return 'normal';
  if (n >= danger) return 'error';
  if (n >= warn) return 'warning';
  return 'normal';
}

/**
 * PSI 压力分级：<20 主色、20–50 预警、>50 危险（需求书第四节的硬阈值）。
 * @param value `some.avg60`，单位 %
 */
export function pressureTone(value: number | null | undefined): ValueTone {
  const n = Number(value);
  if (!Number.isFinite(n)) return 'normal';
  if (n > 50) return 'error';
  if (n >= 20) return 'warning';
  return 'normal';
}

/** 卡顿指数档位：PSI 等待时间越长，档位越高；与后端 `stall_level` 文案同义。 */
export function stallTone(level: string | null | undefined): ValueTone {
  if (level === '明显卡顿') return 'error';
  if (level === '有压力') return 'warning';
  return 'normal';
}

/** 迷你趋势的几何结果；无有效点时为 null。 */
export interface SparkGeometry {
  /** `<polyline points>` 用的坐标串 */
  line: string;
  /** 折线下方闭合区域的 `<path d>` */
  area: string;
  /** 仅一个有效点时画圆点用 */
  point: { x: number; y: number } | null;
}

/**
 * 把数值序列映射到固定 40×28 的坐标空间。
 *
 * - 不画坐标轴、留 2px 上下边距，尖峰会顶到上边距而不是被裁掉；
 * - 空值被跳过（不同指标采样时刻可能缺列），至少两个点才连线；
 * - 全部值相同时落在垂直中线，不因除零产生 NaN。
 * @param values 原始采样值（可含 null / undefined）
 * @param width 画布宽（默认 40）
 * @param height 画布高（默认 28）
 * @param pad 上下左右留白（默认 2）
 */
export function buildSparkGeometry(
  values: ReadonlyArray<number | null | undefined>,
  width = 40,
  height = 28,
  pad = 2
): SparkGeometry | null {
  const points: Array<{ x: number; y: number }> = [];
  const nums: number[] = [];
  for (const raw of values) {
    if (raw == null) continue;
    const n = Number(raw);
    if (Number.isFinite(n)) {
      nums.push(n);
      points.push({ x: 0, y: 0 });
    }
  }
  if (nums.length === 0) return null;

  const innerW = Math.max(1, width - pad * 2);
  const innerH = Math.max(1, height - pad * 2);
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  if (max - min < 1e-9) {
    // 完全没波动时（如磁盘占用），画一条平线看起来像一条多余的分隔线；
    // 退回单点，视觉上明确「保持不变」。
    return { point: { x: pad + innerW, y: pad + innerH / 2 }, line: '', area: '' };
  }

  points.forEach((point, i) => {
    point.x = pad + (nums.length === 1 ? innerW / 2 : (i / (nums.length - 1)) * innerW);
    point.y = pad + (1 - (nums[i] - min) / (max - min)) * innerH;
  });

  if (points.length === 1) {
    return { line: '', area: '', point: points[0] };
  }

  const line = points.map((p) => `${round(p.x)},${round(p.y)}`).join(' ');
  const bottom = height - pad;
  const area =
    `M ${round(points[0].x)},${bottom} ` +
    points.map((p) => `L ${round(p.x)},${round(p.y)}`).join(' ') +
    ` L ${round(points[points.length - 1].x)},${bottom} Z`;
  return { line, area, point: null };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * 给 antd token 颜色加透明度：ECharts 的面积渐变需要 rgba，
 * 而 token 可能是 #rgb / #rrggbb / rgb(...) 中的任一形式。
 * @param color antd token 色值
 * @param alpha 0–1
 */
export function withAlpha(color: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color);
  if (hex) {
    const raw = hex[1].length === 3
      ? hex[1].split('').map((c) => c + c).join('')
      : hex[1];
    const r = parseInt(raw.slice(0, 2), 16);
    const g = parseInt(raw.slice(2, 4), 16);
    const b = parseInt(raw.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(color);
  if (rgb) return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${a})`;
  return color;
}

/** 磁盘展示所需的最小字段集合（`DiskInfo` 与 `SystemDiskInfo` 都满足）。 */
export interface DiskLike {
  mount?: string;
  filesystem?: string;
  percent?: number;
  used?: number;
  total?: number;
  free?: number;
}

/**
 * 选「根分区」用于 KPI：优先 `/`，其次第一个挂载点；都没有时回退旧单盘字段。
 * @param disks `/api/admin/system` 的 disks 数组
 * @param fallback 旧后端的单盘 `disk`
 */
export function pickRootDisk(
  disks: ReadonlyArray<DiskLike | null | undefined> | null | undefined,
  fallback?: DiskLike | null
): DiskLike | null {
  const list = Array.isArray(disks) ? disks.filter((d): d is DiskLike => d != null) : [];
  if (list.length) return list.find((d) => d.mount === '/') ?? list[0];
  return fallback ?? null;
}

/**
 * 选使用率最高的挂载点用于磁盘 KPI。使用率缺失的挂载点排在有值之后；
 * 全部缺失时回退到根分区，避免卡片突然空掉。
 * @param disks `/api/admin/system` 的 disks 数组
 * @param fallback 旧后端的单盘 `disk`
 */
export function pickBusiestDisk(
  disks: ReadonlyArray<DiskLike | null | undefined> | null | undefined,
  fallback?: DiskLike | null
): DiskLike | null {
  const list = Array.isArray(disks) ? disks.filter((d): d is DiskLike => d != null) : [];
  if (!list.length) return fallback ?? null;
  let best: DiskLike | null = null;
  for (const disk of list) {
    const value = Number(disk.percent);
    if (!Number.isFinite(value)) continue;
    if (best == null || value > Number(best.percent)) best = disk;
  }
  return best ?? pickRootDisk(list, fallback);
}

/** 磁盘 KPI 下方的一行挂载点摘要。 */
export interface DiskMountSummary {
  mount: string;
  percent: number | null;
}

/**
 * KPI 下方的全部挂载点摘要：`/` 排最前，其余按挂载点字典序。
 * 使用率缺失时 percent 为 null，由渲染层显示破折号而不是 0。
 * @param disks `/api/admin/system` 的 disks 数组
 */
export function diskMountSummaries(
  disks: ReadonlyArray<DiskLike | null | undefined> | null | undefined
): DiskMountSummary[] {
  const list = Array.isArray(disks) ? disks.filter((d): d is DiskLike => d != null) : [];
  return list
    .map((disk) => {
      const n = Number(disk.percent);
      return {
        mount: disk.mount || '—',
        percent: Number.isFinite(n) ? n : null
      };
    })
    .sort((a, b) => {
      if (a.mount === '/') return -1;
      if (b.mount === '/') return 1;
      return a.mount.localeCompare(b.mount);
    });
}

/**
 * 每核迷你条的档位：<70 常态、70–85 预警、≥85 危险。
 * 与磁盘档位分开，避免一个阈值套所有指标。
 * @param value 单核使用率（%）
 */
export function coreTone(value: number | null | undefined): ValueTone {
  const n = Number(value);
  if (!Number.isFinite(n)) return 'normal';
  if (n >= 85) return 'error';
  if (n >= 70) return 'warning';
  return 'normal';
}

/**
 * 负载值展示：兼容数组与后端偶发的字符串。
 * @param loadavg `cpu.loadavg`
 */
export function loadavgText(loadavg: number[] | string | null | undefined): string {
  if (Array.isArray(loadavg)) {
    return loadavg
      .slice(0, 3)
      .map((v) => (Number.isFinite(Number(v)) ? Number(v).toFixed(2) : '—'))
      .join(' / ');
  }
  return loadavg == null || String(loadavg).trim() === '' ? '—' : String(loadavg);
}

/**
 * 主趋势横轴时间：7 天档带日期，其余只到分钟；避免 4–6 个刻度互相挤占。
 * @param ts epoch 毫秒
 * @param range 当前时间范围
 */
export function formatTrendTick(ts: number, range: MonitorRange): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n: number) => String(n).padStart(2, '0');
  if (range === '7d') return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:00`;
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * 把采样点里某一列取成数字序列：缺列与非法值保留为 null，
 * 让折线断开而不是把缺失当成 0。
 * @param points 趋势点
 * @param key 列名
 */
export function columnValues(
  points: ReadonlyArray<Record<string, number | undefined>>,
  key: string
): Array<number | null> {
  return points.map((point) => {
    const raw = point[key];
    if (raw == null) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  });
}

/** 悬浮提示用的完整时间：YYYY-MM-DD HH:mm（坐标轴只放得下 HH:mm）。 */
export function formatTrendTooltip(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 健康摘要里的一个注意项；level 对应阈值/卡顿的 warning / error 档位。 */
export interface HealthIssue {
  key: 'cpu' | 'memory' | 'disk' | 'swap' | 'stall' | 'failedUnits' | 'containers';
  level: 'warning' | 'error';
  /** 可直接展示的短文本，例如「CPU 78.0% 偏高」/「2 个失败服务」 */
  text: string;
}

/** 顶部健康摘要输入：全部来自现有 SSE / system info 字段，缺字段时视为未知、不误报。 */
export interface SystemHealthInput {
  cpuPercent?: number | null;
  memPercent?: number | null;
  diskMount?: string | null;
  diskPercent?: number | null;
  swapPercent?: number | null;
  stallLevel?: string | null;
  stallScore?: number | null;
  failedUnits?: number | null;
  containers?: ReadonlyArray<{ state?: string; status?: string } | null | undefined> | null;
}

/** 顶部健康摘要结果；issues 为空时 level 为 normal。 */
export interface SystemHealthSummary {
  level: 'normal' | 'warning' | 'error';
  issues: HealthIssue[];
}

/**
 * 把现有监控字段汇总成紧凑健康摘要（不改后端、不新造指标）。
 * - CPU 70/85、内存 80/90、磁盘 75/85、Swap 80/90 与 KPI 阈值同口径；
 * - failed 服务取 `/api/admin/system/info` 的 `systemd.failed` 数量；
 * - 容器非 running 或 status 含 unhealthy 视为异常；
 * - 卡顿沿用后端 `stall_level` 文案（有压力 / 明显卡顿）。
 * @param input 现有监控数据快照（字段可缺，null/非法值不产生误报）
 */
export function buildHealthSummary(input: SystemHealthInput): SystemHealthSummary {
  const issues: HealthIssue[] = [];
  const addMetric = (
    key: HealthIssue['key'],
    name: string,
    value: number | null | undefined,
    warn: number,
    danger: number
  ) => {
    const n = Number(value);
    if (value == null || !Number.isFinite(n)) return;
    const tone = thresholdTone(n, warn, danger);
    if (tone === 'normal') return;
    issues.push({
      key,
      level: tone,
      text: `${name} ${n.toFixed(1)}% ${tone === 'error' ? '过高' : '偏高'}`
    });
  };

  addMetric('cpu', 'CPU', input.cpuPercent, 70, 85);
  addMetric('memory', '内存', input.memPercent, 80, 90);
  const diskName = input.diskMount ? `磁盘 ${input.diskMount}` : '磁盘';
  addMetric('disk', diskName, input.diskPercent, 75, 85);
  addMetric('swap', 'Swap', input.swapPercent, 80, 90);

  const stall = stallTone(input.stallLevel);
  if (stall !== 'normal') {
    const score =
      input.stallScore == null || !Number.isFinite(Number(input.stallScore))
        ? ''
        : `（${Number(input.stallScore).toFixed(1)}）`;
    issues.push({
      key: 'stall',
      level: stall,
      text: `卡顿 ${input.stallLevel || ''}${score}`.trim()
    });
  }

  const failed = Number(input.failedUnits);
  if (Number.isFinite(failed) && failed > 0) {
    issues.push({ key: 'failedUnits', level: 'warning', text: `${failed} 个失败服务` });
  }

  const containers = Array.isArray(input.containers) ? input.containers : [];
  const unhealthy = containers.filter((item) => {
    if (!item) return false;
    const state = String(item.state || '').toLowerCase();
    const status = String(item.status || '').toLowerCase();
    return (state !== '' && state !== 'running') || status.includes('unhealthy');
  }).length;
  if (unhealthy > 0) {
    issues.push({ key: 'containers', level: 'warning', text: `${unhealthy} 个容器未运行` });
  }

  return {
    level: issues.some((issue) => issue.level === 'error')
      ? 'error'
      : issues.length > 0
        ? 'warning'
        : 'normal',
    issues
  };
}
