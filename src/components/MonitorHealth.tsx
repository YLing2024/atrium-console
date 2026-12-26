/**
 * MonitorHealth —— 监控页顶部紧凑健康摘要。
 *
 * 只负责展示 `buildHealthSummary` 的结果：正常时弱化为一个小绿点 +「运行正常」一行；
 * 有注意项时显示「N 项需注意」并用淡底胶囊逐条列出（颜色不是唯一语义，文本完整可读）。
 * 无 props 以外的副作用，不发起请求。
 */
import type { SystemHealthSummary } from '../monitor';

/** MonitorHealth 组件 props：来自 buildHealthSummary 的健康摘要。 */
export interface MonitorHealthProps {
  /** 健康摘要；issues 为空表示运行正常 */
  summary: SystemHealthSummary;
}

/**
 * 健康摘要行。
 * @param props 见 {@link MonitorHealthProps}
 */
export default function MonitorHealth({ summary }: MonitorHealthProps) {
  if (summary.level === 'normal') {
    return (
      <div className="monitor-health monitor-health--normal" role="status" aria-live="polite">
        <span className="monitor-health-dot" aria-hidden="true" />
        <span className="monitor-health-text">运行正常</span>
      </div>
    );
  }
  return (
    <div className={`monitor-health monitor-health--${summary.level}`} role="status" aria-live="polite">
      <span className="monitor-health-dot" aria-hidden="true" />
      <strong className="monitor-health-title">{summary.issues.length} 项需注意</strong>
      <span className="monitor-health-list">
        {summary.issues.map((issue) => (
          <span
            key={issue.key}
            className={`monitor-health-chip monitor-health-chip--${issue.level}`}
          >
            {issue.text}
          </span>
        ))}
      </span>
    </div>
  );
}
