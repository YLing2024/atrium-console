/**
 * 系统监控 Bento 栅格的纯布局常量：12 列栅格下不同权重卡片占用的列数。
 *
 * 独立成模块便于单测核对「CPU+内存+压力=12」「磁盘+网络+压力=12」等拼排规则，
 * 避免组件与 CSS 改错后只剩人工目检；本模块无 DOM / React 依赖。
 */
export type TrendCardKey = 'cpu' | 'mem' | 'disk' | 'net';

/** 第 1 行 4 张 KPI 各占 3 列。 */
export const KPI_BENTO_SPAN = 3;

/** 历史趋势四卡各占 4 列：第一行 CPU + 内存 + 压力（4+4+4），第二行磁盘 + 网络（4+4，压力跨两行）。 */
export const TREND_BENTO_SPAN: Record<TrendCardKey, 4> = {
  cpu: 4,
  mem: 4,
  disk: 4,
  net: 4
};

/** 实时三张小卡各占 4 列，展开后与压力卡同样按 4 列拼排。 */
export const LIVE_BENTO_SPAN = 4;

/** 压力与负载卡默认占 4 列。 */
export const PRESSURE_BENTO_SPAN = 4;

/**
 * 历史趋势卡对应的 Bento CSS 类名；未知 key 回退 4 列，避免新增指标时撑破栅格。
 * @param key 趋势面板 key（cpu / mem / disk / net）
 */
export function trendCardGridClass(key: string): string {
  const span = TREND_BENTO_SPAN[key as TrendCardKey] ?? 4;
  return `monitor-bento-span-${span}`;
}
