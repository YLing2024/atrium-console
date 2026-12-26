/**
 * MonitorCores —— 系统页「每核」独立卡片。
 *
 * 独立于 KPI 卡展示 2 列紧凑小格（约 2×4），每核一行信息：
 * 核号 + 百分比 + 细圆角水平进度条；按核号升序，最忙核文字加粗并高亮；
 * 核多时限制高度并内部滚动。没有有效 per_core 数据时不渲染，保持卡片干净。
 */
import { useMemo } from 'react';
import { Card } from 'antd';
import type { CoreUsage } from '../api';
import { formatCorePercent, summarizeCores } from '../monitorCores';

/** MonitorCores 组件 props：后端 `cpu.per_core` 列表。 */
export interface MonitorCoresProps {
  /** 后端提供的每核使用率；缺失 / 空数组时不渲染任何内容 */
  cores?: ReadonlyArray<CoreUsage | null | undefined> | null;
}

/**
 * 每核占用网格。
 * 可访问性：每根进度条是 `role="progressbar"` 并带核号与百分比文本；
 * 阈值颜色只是辅助，核号与百分比始终可读，最忙核额外加粗标注。
 * @param props 见 {@link MonitorCoresProps}
 */
export default function MonitorCores({ cores }: MonitorCoresProps) {
  const summary = useMemo(() => summarizeCores(cores), [cores]);
  if (!summary) return null;

  return (
    <Card className="monitor-card monitor-cores-card monitor-bento-col-4">
      <div className="monitor-cores" aria-label="每核使用率">
      <div className="monitor-cores-head">
        <span className="monitor-cores-title">每核</span>
        <span className="monitor-cores-sub monitor-num">
          {summary.count} 核
          {summary.busiest ? ` · 最忙 ${formatCorePercent(summary.busiest.percent)}` : ''}
        </span>
      </div>
      <div className="monitor-cores-grid">
        {summary.items.map((item) => {
          const percent = item.percent;
          const width = percent == null ? 0 : percent;
          return (
            <div
              key={item.key}
              className={
                item.busiest
                  ? 'monitor-core-item monitor-core-item--busiest'
                  : 'monitor-core-item'
              }
            >
              <div className="monitor-core-item-head">
                <span className="monitor-core-label">{item.label}</span>
                <span className="monitor-core-percent monitor-num">
                  {formatCorePercent(percent)}
                </span>
              </div>
              <span
                className="monitor-core-track"
                role="progressbar"
                aria-label={`${item.label} 使用率`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent == null ? undefined : Math.round(percent * 10) / 10}
                aria-valuetext={percent == null ? '—' : `${percent.toFixed(1)}%`}
              >
                <i
                  className={`monitor-core-fill monitor-core-fill--${item.tone}`}
                  style={{ width: `${width}%` }}
                />
              </span>
            </div>
          );
        })}
      </div>
      </div>
    </Card>
  );
}
