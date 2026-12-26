/**
 * MonitorTrendGrid —— 多图共享时间轴的趋势区。
 *
 * 借鉴 Netdata 的做法：不把多个指标塞进一张双轴图，而是每个指标一张小图，
 * 通过 `echarts.connect(group)` 让「缩放 / 拖选 / 悬停十字线」在全组同步。
 *
 * 历史四图来自父级的 `/api/admin/system/metrics`，默认 2×2 展示；「实时网速」「网络连接」
 * 「磁盘 IO」三图使用父级从 SSE 累积的最近 60 帧，默认收在「实时」折叠里不展开，
 * 展开后单独分组，避免和历史图因点位数量不同而错位。
 */
import { useEffect, useMemo, useState } from 'react';
import { Button, Card, Segmented, Typography, theme } from 'antd';
import { navigate } from '../router';
import Chart, { type EChartsOption } from './Chart';
import type { HistoryPoint } from '../api';
import { readAdminToken } from '../designTokens';
import { MONITOR_RANGES, formatTrendTooltip, withAlpha, type MonitorRange } from '../monitor';
import { fmtRate } from '../format';
import { request } from '../api';

interface Props {
  range: MonitorRange;
  onRangeChange: (r: MonitorRange) => void;
  points: HistoryPoint[];
  loading?: boolean;
  /** 近 60 秒的实时样本：默认收在「实时」折叠里，展开后显示实时网速 / 连接 / 磁盘 IO */
  live?: LiveTrendSample[];
}

/** 一个挂载点在某一帧的读写速率（字节/秒）。 */
export interface LiveDiskRate {
  mount: string;
  read: number | null;
  write: number | null;
}

/** 趋势区实时小图的一帧；来自系统 SSE，最多保留 60 帧（约 60 秒）。 */
export interface LiveTrendSample {
  /** epoch 毫秒 */
  ts: number;
  /** TCP ESTABLISHED 连接数 */
  established: number | null;
  /** TCP TIME_WAIT 连接数 */
  timeWait: number | null;
  /** 本帧总接收速率（byte/s） */
  rx?: number | null;
  /** 本帧总发送速率（byte/s） */
  tx?: number | null;
  /** 当前帧各挂载点的读写速率 */
  disks: LiveDiskRate[];
}

const GROUP = 'monitor-trend';

/** 趋势面板 → anomaly_events.metric 的对应关系。 */
const ANOMALY_KEY: Record<string, string> = {
  cpu: 'cpu_percent',
  mem: 'mem_percent',
  disk: 'disk_percent',
  net: 'net_rx_rate'
};

interface AnomalyEvent {
  ts: string;
  metric: string;
  value: number;
}

type PaletteKey = 'accent' | 'secondary' | 'success' | 'warning' | 'error';

interface Panel {
  key: string;
  title: string;
  unit: string;
  colors: PaletteKey[];
  fields: string[];
}

/** 四张小图：CPU / 内存 / 磁盘 / 网络。字段名与 /metrics 返回一致。 */
const PANELS: Panel[] = [
  { key: 'cpu', title: 'CPU', unit: '%', colors: ['accent'], fields: ['cpu'] },
  { key: 'mem', title: '内存', unit: '%', colors: ['secondary'], fields: ['mem_percent'] },
  { key: 'disk', title: '磁盘', unit: '%', colors: ['warning'], fields: ['disk_percent'] },
  {
    key: 'net',
    title: '网络',
    unit: 'B/s',
    colors: ['accent', 'secondary'],
    fields: ['net_rx_rate', 'net_tx_rate']
  }
];

/**
 * 历史点的取值守卫：百分比类一律夹进 0–100，速率类不取负。
 * 库里的脏样本（例如按字节算出的百万级 disk_percent）只要出现一个点，Y 轴就会被整条拉爆，
 * 图看着就成了「5000000%」。宁可丢点，也不让一个坏点毁掉整张图。
 */
function chartValue(raw: number | undefined, unit: string): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  if (unit === '%') {
    if (raw > 100.5) return null;
    return Math.max(0, raw);
  }
  return Math.max(0, raw);
}

/** 时间刻度：按范围决定只显示时分还是月日。 */
function tickLabel(ts: number, range: MonitorRange): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (range === '1h' || range === '6h') return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 实时小图的横轴：到秒，60 帧内不挤占。 */
function liveTickLabel(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * 多图趋势网格；历史四图与实时三图共享若干时间点，缺帧断线不补 0。
 * @param props 见 {@link Props}
 */
export default function MonitorTrendGrid({ range, onRangeChange, points, loading, live = [] }: Props) {
  const { token } = theme.useToken();
  const [liveOpen, setLiveOpen] = useState(false);

  const [anomalies, setAnomalies] = useState<AnomalyEvent[]>([]);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await request<{ items: AnomalyEvent[] }>('/api/admin/anomalies?limit=200');
        if (alive) setAnomalies(res.items ?? []);
      } catch {
        /* 异常接口失败不影响趋势图 */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const shortLabels = useMemo(() => points.map((p) => tickLabel(p.ts, range)), [points, range]);
  // 轴数据放完整时间，显示用 shortLabels 缩短
  const labels = useMemo(() => points.map((p) => formatTrendTooltip(p.ts)), [points]);

  const palette = useMemo(
    () => ({
      accent: token.colorPrimary,
      // 第二条线取 tokens.css 的青绿令牌；canvas 不解析 var()，运行时读实际色值。
      secondary: readAdminToken('chart-2', token.colorPrimary),
      success: token.colorSuccess,
      warning: token.colorWarning,
      error: token.colorError
    }),
    [token]
  );

  const tooltipBase = {
    trigger: 'axis' as const,
    backgroundColor: token.colorBgElevated,
    borderColor: token.colorBorderSecondary,
    textStyle: { color: token.colorText, fontSize: 12 },
    extraCssText: `border-radius: 12px; box-shadow: ${token.boxShadowSecondary};`
  };

  // 面积渐变 22% → 0，与主趋势图一致。
  const areaFill = (color: string) => ({
    color: {
      type: 'linear' as const,
      x: 0,
      y: 0,
      x2: 0,
      y2: 1,
      colorStops: [
        { offset: 0, color: withAlpha(color, 0.22) },
        { offset: 1, color: withAlpha(color, 0) }
      ]
    }
  });

  const buildOption = (panel: Panel): EChartsOption => {
    const series = panel.fields.map((field, i) => {
      const color = palette[panel.colors[i] ?? 'accent'];
      return {
        name: field,
        type: 'line' as const,
        smooth: 0.25,
        symbol: 'none',
        lineStyle: { width: 2, color },
        areaStyle: areaFill(color),
        itemStyle: { color },
        data: points.map((p) => chartValue(p[field], panel.unit)),
        // 该指标的基线异常点：找到时间最接近的横轴位置打点
        markPoint: (() => {
          const key = ANOMALY_KEY[panel.key];
          const marks: Array<{ name: string; coord: [number, number]; value: string }> = [];
          for (const a of anomalies) {
            if (a.metric !== key) continue;
            const t = new Date(a.ts).getTime();
            let best = -1;
            let bestDiff = Infinity;
            points.forEach((p, idx) => {
              const d = Math.abs(p.ts - t);
              if (d < bestDiff) {
                bestDiff = d;
                best = idx;
              }
            });
            if (best >= 0) marks.push({ name: '异常', coord: [best, a.value], value: '!' });
          }
          if (marks.length === 0) return undefined;
          return {
            symbol: 'pin',
            symbolSize: 22,
            itemStyle: { color: token.colorError },
            label: { fontSize: 10, color: token.colorTextLightSolid },
            data: marks
          };
        })()
      };
    });

    return {
      animation: false,
      grid: { left: 8, right: 8, top: 16, bottom: 20, containLabel: true },
      tooltip: {
        ...tooltipBase,
        axisPointer: { type: 'line', lineStyle: { color: token.colorTextSecondary } },
        valueFormatter: (v) =>
          panel.unit === 'B/s' ? fmtRate(Number(v)) : `${Number(v).toFixed(1)}${panel.unit}`
      },
      xAxis: {
        type: 'category',
        data: labels,
        boundaryGap: false,
        axisLine: { lineStyle: { color: token.colorTextSecondary } },
        axisTick: { show: false },
        axisLabel: {
          color: token.colorTextSecondary,
          fontSize: 11,
          interval: Math.max(0, Math.floor(labels.length / 5) - 1),
          formatter: (_v: string, i: number) => shortLabels[i] ?? ''
        }
      },
      yAxis: {
        type: 'value',
        axisLabel: {
          color: token.colorTextSecondary,
          fontSize: 11,
          formatter: (v: number) => (panel.unit === 'B/s' ? fmtRate(v) : `${v}%`)
        },
        splitLine: { lineStyle: { color: token.colorBorderSecondary } }
      },
      dataZoom: [
        {
          type: 'inside',
          xAxisIndex: 0,
          start: 0,
          end: 100,
          zoomOnMouseWheel: true,
          moveOnMouseMove: true
        }
      ],
      series
    };
  };

  const liveLabels = live.map((sample) => liveTickLabel(sample.ts));
  const liveTick = { color: token.colorTextSecondary, fontSize: 11 };
  const liveAxisLabel = { ...liveTick, interval: Math.max(0, Math.floor(live.length / 4) - 1) };
  const liveGrid = { left: 8, right: 8, top: 12, bottom: 28, containLabel: true };

  const buildLiveNetOption = (): EChartsOption => ({
    animation: false,
    grid: liveGrid,
    tooltip: {
      ...tooltipBase,
      axisPointer: { type: 'line', lineStyle: { color: token.colorTextSecondary } },
      valueFormatter: (v) => `${Number(v)} 个`
    },
    legend: {
      show: true,
      bottom: 0,
      itemWidth: 8,
      itemHeight: 8,
      textStyle: { fontSize: 11, color: token.colorTextSecondary }
    },
    xAxis: {
      type: 'category',
      data: liveLabels,
      boundaryGap: false,
      axisLine: { lineStyle: { color: token.colorTextSecondary } },
      axisTick: { show: false },
      axisLabel: liveAxisLabel
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      axisLabel: liveTick,
      splitLine: { lineStyle: { color: token.colorBorderSecondary } }
    },
    series: [
      {
        name: 'established',
        type: 'line',
        smooth: 0.2,
        symbol: 'none',
        lineStyle: { width: 2 },
        areaStyle: areaFill(palette.accent),
        itemStyle: { color: palette.accent },
        data: live.map((sample) => sample.established)
      },
      {
        name: 'time_wait',
        type: 'line',
        smooth: 0.2,
        symbol: 'none',
        lineStyle: { width: 2 },
        areaStyle: areaFill(palette.secondary),
        itemStyle: { color: palette.secondary },
        data: live.map((sample) => sample.timeWait)
      }
    ]
  });

  /** 实时网速：↓ 接收 / ↑ 发送，字节/秒；只用最近 60 帧。 */
  const buildLiveRateOption = (): EChartsOption => ({
    animation: false,
    grid: liveGrid,
    tooltip: {
      ...tooltipBase,
      axisPointer: { type: 'line', lineStyle: { color: token.colorTextSecondary } },
      valueFormatter: (v) => fmtRate(Number(v))
    },
    legend: {
      show: true,
      bottom: 0,
      itemWidth: 8,
      itemHeight: 8,
      textStyle: { fontSize: 11, color: token.colorTextSecondary }
    },
    xAxis: {
      type: 'category',
      data: liveLabels,
      boundaryGap: false,
      axisLine: { lineStyle: { color: token.colorTextSecondary } },
      axisTick: { show: false },
      axisLabel: liveAxisLabel
    },
    yAxis: {
      type: 'value',
      axisLabel: { ...liveTick, formatter: (v: number) => fmtRate(v) },
      splitLine: { lineStyle: { color: token.colorBorderSecondary } }
    },
    series: [
      {
        name: '↓ 接收',
        type: 'line',
        smooth: 0.2,
        symbol: 'none',
        lineStyle: { width: 2 },
        areaStyle: areaFill(palette.accent),
        itemStyle: { color: palette.accent },
        data: live.map((sample) => sample.rx ?? null)
      },
      {
        name: '↑ 发送',
        type: 'line',
        smooth: 0.2,
        symbol: 'none',
        lineStyle: { width: 2 },
        areaStyle: areaFill(palette.secondary),
        itemStyle: { color: palette.secondary },
        data: live.map((sample) => sample.tx ?? null)
      }
    ]
  });

  const buildLiveDiskOption = (): EChartsOption => {
    const mounts = Array.from(new Set(live.flatMap((sample) => sample.disks.map((d) => d.mount))));
    const colors = [palette.accent, palette.secondary, palette.warning, palette.error];
    const series = mounts.flatMap((mount, index) => {
      const readColor = colors[(index * 2) % colors.length];
      const writeColor = colors[(index * 2 + 1) % colors.length];
      return [
        {
          name: `${mount} 读`,
          type: 'line' as const,
          smooth: 0.2,
          symbol: 'none',
          lineStyle: { width: 2 },
          areaStyle: areaFill(readColor),
          itemStyle: { color: readColor },
          data: live.map((sample) => sample.disks.find((d) => d.mount === mount)?.read ?? null)
        },
        {
          name: `${mount} 写`,
          type: 'line' as const,
          smooth: 0.2,
          symbol: 'none',
          lineStyle: { width: 2, type: 'dashed' as const },
          itemStyle: { color: writeColor },
          data: live.map((sample) => sample.disks.find((d) => d.mount === mount)?.write ?? null)
        }
      ];
    });
    return {
      animation: false,
      grid: liveGrid,
      tooltip: {
        ...tooltipBase,
        axisPointer: { type: 'line', lineStyle: { color: token.colorTextSecondary } },
        valueFormatter: (v) => fmtRate(Number(v))
      },
      legend: {
        show: true,
        bottom: 0,
        itemWidth: 8,
        itemHeight: 8,
        textStyle: { fontSize: 11, color: token.colorTextSecondary }
      },
      xAxis: {
        type: 'category',
        data: liveLabels,
        boundaryGap: false,
        axisLine: { lineStyle: { color: token.colorTextSecondary } },
        axisTick: { show: false },
        axisLabel: liveAxisLabel
      },
      yAxis: {
        type: 'value',
        axisLabel: { ...liveTick, formatter: (v: number) => fmtRate(v) },
        splitLine: { lineStyle: { color: token.colorBorderSecondary } }
      },
      series
    };
  };

  return (
    <Card
      className="monitor-card monitor-trend-card"
      title="趋势"
      extra={
        <div className="monitor-trend-actions">
          <Button
            size="small"
            shape="round"
            className="monitor-live-toggle"
            type={liveOpen ? 'primary' : 'default'}
            aria-expanded={liveOpen}
            aria-controls="monitor-live-panel"
            onClick={() => setLiveOpen((open) => !open)}
          >
            实时
          </Button>
          <Segmented
            size="small"
            value={range}
            onChange={(v) => onRangeChange(v as MonitorRange)}
            options={MONITOR_RANGES.map((r) => ({ label: r.label, value: r.id }))}
          />
        </div>
      }
      loading={loading}
    >
      <Typography.Text type="secondary" className="monitor-card-note monitor-trend-note">
        历史趋势为桶内均值（1m / 5m / 1h）；拖选或滚轮缩放，历史图同步；实时小图默认收起，点击右上角「实时」展开
      </Typography.Text>
      <div className="monitor-trend-grid">
        {PANELS.map((panel) => (
          <div className="monitor-trend-cell" key={panel.key}>
            <div className="monitor-trend-cell-head">
              <Button
                type="link"
                size="small"
                style={{ padding: 0, height: 'auto', fontSize: 12 }}
                onClick={() => navigate(`/metrics/${panel.key}`)}
              >
                {panel.title} ›
              </Button>
              <span className="monitor-trend-cell-unit">{panel.unit === 'B/s' ? '↓/↑' : '%'}</span>
            </div>
            <Chart group={GROUP} height={132} option={buildOption(panel)} />
          </div>
        ))}
      </div>
      {liveOpen && (
        <div id="monitor-live-panel" className="monitor-live-panel">
          <div className="monitor-trend-grid monitor-live-grid">
            <div className="monitor-trend-cell monitor-trend-cell--wide" key="live-rate">
              <div className="monitor-trend-cell-head">
                <span>实时网速</span>
                <span className="monitor-trend-cell-unit">
                  {`↓ ${fmtRate(live[live.length - 1]?.rx ?? null)} · ↑ ${fmtRate(live[live.length - 1]?.tx ?? null)} · 实时 60s`}
                </span>
              </div>
              <Chart group="monitor-live" height={168} option={buildLiveRateOption()} />
            </div>
            <div className="monitor-trend-cell" key="live-net">
              <div className="monitor-trend-cell-head">
                <span>网络连接</span>
                <span className="monitor-trend-cell-unit">实时 60s · 个</span>
              </div>
              <Chart group="monitor-live" height={168} option={buildLiveNetOption()} />
            </div>
            <div className="monitor-trend-cell" key="live-disk">
              <div className="monitor-trend-cell-head">
                <span>磁盘 IO</span>
                <span className="monitor-trend-cell-unit">实时 60s · B/s</span>
              </div>
              <Chart group="monitor-live" height={168} option={buildLiveDiskOption()} />
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
