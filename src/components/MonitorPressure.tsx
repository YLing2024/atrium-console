/**
 * MonitorPressure —— 监控页「压力与负载」卡片：PSI 三条 avg60 压力条 + 卡顿指数
 * + 1/5/15 分钟负载。
 *
 * PSI 值来自系统 SSE 的 `psi`。宽度按 0–100 映射，颜色按阈值（<20 主色、20–50 warning、
 * >50 error）。数值常驻条右侧，颜色不是唯一语义。运行时长 / 僵尸 / 句柄 / 温度 / 阻塞 /
 * 15s 平均等低优信息已移到排障详情的「系统信息」页签。
 */
import { Card, Typography, theme } from 'antd';
import type { PsiInfo, SystemData } from '../api';
import { pressureTone, stallTone } from '../monitor';

export interface MonitorPressureProps {
  /** 系统 SSE 快照的 system 段；缺失时各条显示破折号 */
  data?: SystemData | null;
}

interface PressureRow {
  key: 'cpu' | 'io' | 'memory';
  label: string;
  psi?: PsiInfo;
}

/** avg60 的安全读取：缺失或非法返回 null，而不是 0。 */
function avg60(psi?: PsiInfo): number | null {
  const raw = psi?.some?.avg60;
  if (raw == null) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * 压力与负载卡片。
 * @param props 见 {@link MonitorPressureProps}
 */
export default function MonitorPressure({ data }: MonitorPressureProps) {
  const { token } = theme.useToken();
  const rows: PressureRow[] = [
    { key: 'cpu', label: 'CPU', psi: data?.psi?.cpu },
    { key: 'io', label: 'I/O', psi: data?.psi?.io },
    { key: 'memory', label: '内存', psi: data?.psi?.memory }
  ];
  const load = data?.cpu?.loadavg;
  const loads = Array.isArray(load) ? load.slice(0, 3) : [];
  const loadLabels = ['1m', '5m', '15m'];
  const stallScore =
    data?.stall_score == null || !Number.isFinite(Number(data.stall_score))
      ? null
      : Number(data.stall_score);
  const stallLevel = data?.stall_level || null;
  const stall = stallTone(stallLevel);

  return (
    <Card className="monitor-card" title="压力与负载">
      <Typography.Text type="secondary" className="monitor-card-note">
        some avg60
      </Typography.Text>

      <div className="monitor-psi">
        {rows.map((row) => {
          const value = avg60(row.psi);
          const tone = pressureTone(value);
          const color =
            tone === 'error'
              ? token.colorError
              : tone === 'warning'
                ? token.colorWarning
                : token.colorPrimary;
          const width = value == null ? 0 : Math.max(0, Math.min(100, value));
          return (
            <div className="monitor-psi-row" key={row.key}>
              <Typography.Text className="monitor-psi-label">{row.label}</Typography.Text>
              <div
                className="monitor-psi-track"
                role="progressbar"
                aria-label={`${row.label} PSI some avg60`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={value == null ? undefined : Math.round(width * 100) / 100}
                aria-valuetext={value == null ? '—' : `${value.toFixed(2)}%`}
              >
                <div className="monitor-psi-fill" style={{ width: `${width}%`, background: color }} />
              </div>
              <Typography.Text className="monitor-psi-value monitor-num">
                {value == null ? '—' : value.toFixed(2)}
              </Typography.Text>
            </div>
          );
        })}
      </div>

      <div className="monitor-stall" role="group" aria-label="卡顿指数">
        <Typography.Text type="secondary" className="monitor-card-note">
          卡顿指数
        </Typography.Text>
        <span className="monitor-stall-value monitor-num">
          {stallScore == null ? '—' : stallScore.toFixed(1)}
        </span>
        <span className={`monitor-stall-level monitor-stall-level--${stall}`}>
          {stallLevel || '—'}
        </span>
      </div>

      <div className="monitor-load">
        <Typography.Text type="secondary" className="monitor-card-note">
          负载
        </Typography.Text>
        <div className="monitor-load-grid">
          {loadLabels.map((label, i) => (
            <div className="monitor-load-cell" key={label}>
              <Typography.Text type="secondary" className="monitor-load-label">
                {label}
              </Typography.Text>
              <Typography.Text className="monitor-load-value monitor-num">
                {loads[i] == null || !Number.isFinite(Number(loads[i]))
                  ? '—'
                  : Number(loads[i]).toFixed(2)}
              </Typography.Text>
            </div>
          ))}
        </div>
      </div>

    </Card>
  );
}
