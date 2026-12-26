/**
 * CPU 每核展示的纯逻辑：核号、百分比格式化、按核号排序、最忙核标记与阈值档位。
 *
 * 与 DOM / React / 请求无关，便于单测守住「核号顺序 / 百分比 / 最忙核」语义；
 * 组件层只负责把结果渲染成 2 列紧凑小格，不自己重算排序或比较大小。
 */
/** 与 monitor.ts 的 ValueTone 同义的档位（本模块保持零相对依赖，便于 Node 单测直接导入）。 */
export type CoreTone = 'normal' | 'warning' | 'error';

function coreTone(percent: number | null): CoreTone {
  if (percent == null || !Number.isFinite(percent)) return 'normal';
  if (percent >= 85) return 'error';
  if (percent >= 70) return 'warning';
  return 'normal';
}

/** 后端 `cpu.per_core` 的结构（与 `src/api.ts` 的 CoreUsage 同形）。 */
export interface CoreUsageLike {
  id?: number | string;
  usage_percent?: number | string | null;
}

/** 归一化后的单核展示行。 */
export interface CoreSummaryItem {
  /** 唯一 key（重复 id 时追加原始下标） */
  key: string;
  /** 归一化后的核号（缺 id 时退回原始下标） */
  id: string;
  /** 展示标签，统一为 `Core <id>` */
  label: string;
  /** 0–100 的有限使用率；非法/缺失为 null（不伪造 0） */
  percent: number | null;
  /** 与 coreTone 同口径：<70 normal、70–85 warning、≥85 error */
  tone: CoreTone;
  /** 是否为最忙核（并列时取核号靠前者） */
  busiest: boolean;
}

/** 每核汇总结果；`busiest` 为 null 表示列表没有任何有效百分比。 */
export interface CoreSummary {
  items: CoreSummaryItem[];
  count: number;
  busiest: CoreSummaryItem | null;
}

function rawIdOf(id: number | string | undefined, index: number): string {
  if (id == null) return String(index);
  const raw = String(id).trim();
  return raw === '' ? String(index) : raw;
}

function numericOrder(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function finitePercent(value: number | string | null | undefined): number | null {
  if (value == null) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, n));
}

/**
 * 核号展示标签：统一 `Core <id>`，缺 id 时使用原始下标；非数字 id 原样保留。
 * @param id 后端核号
 * @param index 原始数组下标（缺 id 时兜底）
 */
export function coreLabel(id: number | string | undefined, index: number): string {
  return `Core ${rawIdOf(id, index)}`;
}

/**
 * 紧凑百分比文本：四舍五入到整数百分比；缺失 / 非有限值显示破折号。
 * @param value 原始百分比（可为字符串）
 */
export function formatCorePercent(value: number | string | null | undefined): string {
  const n = finitePercent(value);
  return n == null ? '—' : `${Math.round(n)}%`;
}

/**
 * 把 `per_core` 归一化、按核号升序排列并标记最忙核。
 *
 * - 无数组或过滤掉 null 后为空时返回 null（调用方据此不渲染每核区）；
 * - 缺 id 的项用原始下标占位；数字核号按数值排序，非数字按自然序；
 * - 百分比夹进 0–100，非法值保留为 null 但不生成最忙核。
 * @param cores 后端 `cpu.per_core`
 */
export function summarizeCores(
  cores: ReadonlyArray<CoreUsageLike | null | undefined> | null | undefined
): CoreSummary | null {
  if (!Array.isArray(cores)) return null;
  const entries = cores
    .map((core, index) => ({ core, index }))
    .filter((entry): entry is { core: CoreUsageLike; index: number } => entry.core != null)
    .map(({ core, index }) => {
      const id = rawIdOf(core.id, index);
      const percent = finitePercent(core.usage_percent);
      return {
        key: `${id}:${index}`,
        id,
        label: `Core ${id}`,
        percent,
        numeric: numericOrder(id),
        index
      };
    });
  if (entries.length === 0) return null;

  entries.sort((a, b) => {
    if (a.numeric != null && b.numeric != null && a.numeric !== b.numeric) {
      return a.numeric - b.numeric;
    }
    if (a.numeric != null && b.numeric == null) return -1;
    if (a.numeric == null && b.numeric != null) return 1;
    const cmp = a.id.localeCompare(b.id, undefined, { numeric: true });
    return cmp !== 0 ? cmp : a.index - b.index;
  });

  let busiestIndex = -1;
  let busiestPercent = -Infinity;
  entries.forEach((entry, index) => {
    if (entry.percent != null && entry.percent > busiestPercent) {
      busiestPercent = entry.percent;
      busiestIndex = index;
    }
  });

  const items: CoreSummaryItem[] = entries.map((entry, index) => ({
    key: entry.key,
    id: entry.id,
    label: entry.label,
    percent: entry.percent,
    tone: coreTone(entry.percent),
    busiest: index === busiestIndex
  }));
  return {
    items,
    count: items.length,
    busiest: busiestIndex >= 0 ? items[busiestIndex] : null
  };
}
