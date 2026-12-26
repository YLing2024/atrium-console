/**
 * MonitorTrendCard —— 趋势区的一张独立历史/实时小卡。
 *
 * FlClash Bento 风格：卡片本身自带标题行（指标名 + 单位/摘要）、圆角阴影，
 * 不再把四张历史图塞进同一张大卡；跨列由外层 grid class 控制（见 monitor-trend.css）。
 * 点击标题（历史指标）沿用既有下钻 `/metrics/<key>` 语义。
 */
import type { ReactNode } from 'react';
import { Button, Card } from 'antd';
import Chart, { type EChartsOption } from './Chart';

/** MonitorTrendCard 组件 props：单张趋势小卡的标题、单位、图表配置与联动分组。 */
export interface MonitorTrendCardProps {
  /** 卡片标题（CPU / 内存 / 磁盘 / 网络 / 实时网速等） */
  title: string;
  /** 右上角单位（如 `%` / `↓/↑`）；与 headExtra 二选一 */
  unit?: string;
  /** 右上角自定义摘要（如实时网速的当前 ↓/↑ 值），优先于 unit */
  headExtra?: ReactNode;
  /** ECharts 配置（颜色由调用方从 --admin-* / antd token 注入） */
  option: EChartsOption;
  /** 共享缩放/悬停的 echarts group；不传则不联动 */
  group?: string;
  /** 图表高度（px），默认 140 */
  height?: number;
  /** 外层 Card 额外类名（Bento 栅格跨列等） */
  className?: string;
  /** 标题可点击下钻时的动作；不传则标题为静态文本 */
  onTitleClick?: () => void;
  /** 首次取数 / 范围切换加载中时显示 Chart 加载态 */
  loading?: boolean;
}

/**
 * 单张趋势小卡；仅负责标题行与 Chart 容器，不重复取数。
 * @param props 见 {@link MonitorTrendCardProps}
 */
export default function MonitorTrendCard({
  title,
  unit,
  headExtra,
  option,
  group,
  height = 140,
  className,
  onTitleClick,
  loading
}: MonitorTrendCardProps) {
  return (
    <Card className={['monitor-card', 'monitor-trend-card', className].filter(Boolean).join(' ')}>
      <div className="monitor-trend-card-head">
        {onTitleClick ? (
          <Button
            type="link"
            size="small"
            className="monitor-trend-card-title"
            onClick={onTitleClick}
          >
            {title} ›
          </Button>
        ) : (
          <span className="monitor-trend-card-title">{title}</span>
        )}
        {headExtra != null ? (
          <span className="monitor-trend-card-unit">{headExtra}</span>
        ) : (
          <span className="monitor-trend-card-unit">{unit}</span>
        )}
      </div>
      <Chart option={option} height={height} group={group} loading={loading} />
    </Card>
  );
}
