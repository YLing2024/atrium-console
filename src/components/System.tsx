/**
 * System —— 「系统」Tab 面板：监控页九大分区。
 *
 * 数据来源：
 * - 实时指标 / PSI / 卡顿指数走 SSE `/api/admin/system/stream`（仅 Tab 激活时建连）；
 * - 进程全量走 REST `/api/admin/services`，每 5s 取样（SSE 不携带进程明细）；
 * - 运行中服务走 REST `/api/admin/system/services`，每 5s 取样；
 * - 概况（操作系统 / 公网 IP / 磁盘 inode / 端口）走 `/api/admin/system/info`，每 60s；
 * - 趋势走 `/api/admin/system/metrics`，按 1h / 6h / 24h / 7d 切换。
 *
 * 「自动刷新 5s / 关」只控制轮询与 SSE 帧的应用：关闭后已有画面保留，手动刷新会强制
 * 应用下一帧 / 重新拉取一次。KPI 迷你趋势用页面内的滚动缓冲（最多 60 个快照），首帧用
 * SSE 自带的 history 补齐 CPU / 内存；没有历史列的指标等页面积累后自然成形。
 * 磁盘 KPI 主数字取最满的挂载点，卡内逐盘列出用量条；网速 KPI 直接给实时 ↓/↑。
 * Swap KPI 只展示普通 swap（不含 zram）；内存 KPI 把已用拆成普通内存 + zram 物理占用。
 * 失败单元 / 最近登录 / 告警规则不在本页展示：告警由外部看门狗负责。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Segmented, Spin, Typography, theme } from 'antd';
import {
  ClockCircleOutlined,
  CloudDownloadOutlined,
  DatabaseOutlined,
  HddOutlined,
  ReloadOutlined,
  SwapOutlined,
  ThunderboltOutlined
} from '@ant-design/icons';
import { getServices, getSystemInfo, getSystemMetrics, getSystemServices } from '../api';
import type {
  HistoryPoint,
  ProcessInfo,
  SystemData,
  SystemInfoResponse,
  SystemServiceInfo
} from '../api';
import { fmtBytes, fmtDuration, fmtRate } from '../format';
import {
  memoryBreakdown,
  monitorRangeSpec,
  pickBusiestDisk,
  stallTone,
  swapSummary,
  thresholdTone,
  type MonitorRange
} from '../monitor';
import { CoreBars, KpiCard } from './MonitorKpi';
import MonitorTrendGrid from './MonitorTrendGrid';
import type { LiveTrendSample } from './MonitorTrendGrid';
import MonitorPressure from './MonitorPressure';
import MonitorProcessTable from './MonitorProcessTable';
import MonitorServiceTable from './MonitorServiceTable';
import MonitorPortTable from './MonitorPortTable';
import MonitorDiskTable from './MonitorDiskTable';
import MonitorContainers from './MonitorContainers';
import MonitorSystemInfo from './MonitorSystemInfo';

/** SSE snapshot 帧结构 */
interface SystemSnapshot {
  system?: SystemData;
  history?: HistoryPoint[];
}

/** KPI 迷你趋势的一帧；缺列保留 null，不当成 0。 */
interface SparkSample {
  cpu: number | null;
  mem: number | null;
  disk: number | null;
  swap: number | null;
  stall: number | null;
  /** 网速（接收，byte/s） */
  netRx: number | null;
}

function numOrNull(value: unknown): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** 从一份系统快照里取出六条迷你趋势各自的当前值。 */
function sparkSampleOf(data: SystemData | null | undefined): SparkSample {
  const disk = pickBusiestDisk(data?.disks, data?.disk);
  const swap = swapSummary(data?.memory);
  return {
    cpu: numOrNull(data?.cpu?.usage_percent),
    mem: numOrNull(data?.memory?.percent),
    disk: numOrNull(disk?.percent),
    swap: swap.enabled ? swap.percent : null,
    stall: numOrNull(data?.stall_score),
    netRx: numOrNull(data?.network?.rx_rate)
  };
}

/** 百分比文本：非法值统一破折号，避免出现 `NaN%` / `—%`。 */
function pct1(value: unknown): string {
  if (value == null) return '—';
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(1) + '%' : '—';
}

/** 带档位圆点的 KPI 副行；颜色不是唯一语义，文字始终存在。 */
function StallDetail({ level, psi }: { level?: string | null; psi?: number | null }) {
  const tone = stallTone(level);
  const color =
    tone === 'error'
      ? 'var(--ant-color-error)'
      : tone === 'warning'
        ? 'var(--ant-color-warning)'
        : 'var(--ant-color-success)';
  return (
    <span className="monitor-kpi-level">
      <i className="monitor-kpi-dot" style={{ background: color }} />
      {level || '—'}
      {psi == null ? '' : ` · ${(Number(psi) || 0).toFixed(1)}% 时间在等 CPU`}
    </span>
  );
}

const ANCHORS = [
  ['monitor-disks', '磁盘'],
  ['monitor-processes', '进程'],
  ['monitor-services', '服务'],
  ['monitor-ports', '端口']
] as const;

/**
 * 「系统」Tab 面板；`active` 为 false 时暂停 SSE 与定时拉取，画面保留。
 * @param props.active 当前 Tab 是否激活（必填，无默认值）
 */
export default function System({ active }: { active: boolean }) {
  const { token } = theme.useToken();
  const [data, setData] = useState<SystemData | null>(null);
  const [processes, setProcesses] = useState<ProcessInfo[]>([]);
  const [processCount, setProcessCount] = useState<number | undefined>(undefined);
  const [processLoading, setProcessLoading] = useState(true);
  const [services, setServices] = useState<SystemServiceInfo[]>([]);
  const [serviceLoading, setServiceLoading] = useState(true);
  const [info, setInfo] = useState<SystemInfoResponse | null>(null);
  // KPI 卡片联动：点 CPU / 内存卡，进程表按对应列降序
  const [processSort, setProcessSort] = useState<'cpu' | 'mem_mb' | undefined>(undefined);
  const [infoLoading, setInfoLoading] = useState(true);
  const [infoError, setInfoError] = useState('');
  const [error, setError] = useState('');
  const [updated, setUpdated] = useState<Date | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [auto, setAuto] = useState(true);
  const [range, setRange] = useState<MonitorRange>('24h');
  const [trendPoints, setTrendPoints] = useState<HistoryPoint[]>([]);
  const [trendLoading, setTrendLoading] = useState(true);
  const [spark, setSpark] = useState<SparkSample[]>([]);
  const [liveTrend, setLiveTrend] = useState<LiveTrendSample[]>([]);

  const sparkRef = useRef<SparkSample[]>([]);
  const liveTrendRef = useRef<LiveTrendSample[]>([]);
  const sparkSeededRef = useRef(false);
  const trendCacheRef = useRef<Partial<Record<MonitorRange, HistoryPoint[]>>>({});
  const autoRef = useRef(auto);
  const forceFrameRef = useRef(false);
  autoRef.current = auto;

  // 手动刷新：即使自动刷新关闭，也要强制应用下一帧 / 触发一次 REST 拉取。
  const refresh = useCallback(() => {
    forceFrameRef.current = true;
    setRefreshTick((tick) => tick + 1);
  }, []);

  // 系统 SSE：Tab 激活时才建连；自动刷新关闭后连接仍保留，但不再把帧写进页面。
  useEffect(() => {
    if (!active) return;

    let disposed = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let ctrl: AbortController | null = null;

    function parseFrame(frame: string) {
      let event: string | null = null;
      let payload: string | null = null;
      for (const line of frame.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) payload = line.slice(5).trim();
      }
      if (event !== 'snapshot' || payload == null) return;
      if (!autoRef.current && !forceFrameRef.current) return;
      forceFrameRef.current = false;
      let snapshot: SystemSnapshot;
      try {
        snapshot = JSON.parse(payload) as SystemSnapshot;
      } catch {
        return;
      }
      if (!snapshot || snapshot.system == null) return;

      setData(snapshot.system);
      const current = sparkSampleOf(snapshot.system);
      if (!sparkSeededRef.current) {
        // 首帧：CPU / 内存用 SSE 历史的真实序列补齐；其余指标没有历史列，只放当前点。
        const history = Array.isArray(snapshot.history) ? snapshot.history.slice(-60) : [];
        const seed = history.map<SparkSample>((point) => ({
          cpu: numOrNull(point.cpu),
          mem: numOrNull(point.mem_percent),
          disk: null,
          swap: null,
          stall: null,
          netRx: null
        }));
        sparkRef.current = [...seed, current].slice(-60);
        sparkSeededRef.current = true;
      } else {
        sparkRef.current = [...sparkRef.current, current].slice(-60);
      }
      setSpark(sparkRef.current);

      // 趋势区两张实时小图：只保留最近 60 帧（1 秒一帧，约 60 秒）。
      const tcp = snapshot.system.network?.tcp;
      const liveSample: LiveTrendSample = {
        ts: Date.now(),
        established: numOrNull(tcp?.established),
        timeWait: numOrNull(tcp?.time_wait),
        rx: numOrNull(snapshot.system.network?.rx_rate),
        tx: numOrNull(snapshot.system.network?.tx_rate),
        disks: (snapshot.system.disks ?? []).map((disk) => ({
          mount: disk.mount || '—',
          read: numOrNull(disk.read_rate),
          write: numOrNull(disk.write_rate)
        }))
      };
      liveTrendRef.current = [...liveTrendRef.current, liveSample].slice(-60);
      setLiveTrend(liveTrendRef.current);

      setUpdated(new Date());
      setError('');
    }

    async function connect() {
      if (disposed) return;
      ctrl = new AbortController();
      try {
        const resp = await fetch('/api/admin/system/stream', { signal: ctrl.signal });
        if (!resp.ok || !resp.body) throw new Error('SSE HTTP ' + resp.status);
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (!disposed && !ctrl.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let index = buffer.indexOf('\n\n');
          while (index !== -1) {
            const frame = buffer.slice(0, index);
            buffer = buffer.slice(index + 2);
            if (frame) parseFrame(frame);
            index = buffer.indexOf('\n\n');
          }
        }
      } catch {
        if (disposed || ctrl?.signal.aborted) return;
      }
      if (disposed || ctrl?.signal.aborted) return;
      setError('连接已断开，正在重连…');
      retryTimer = setTimeout(connect, 5000);
    }

    connect();
    return () => {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      ctrl?.abort();
    };
  }, [active, refreshTick]);

  // 进程全量：每 5s 一次；自动刷新关闭后只保留手动触发的一次拉取。
  useEffect(() => {
    if (!active) return;
    let disposed = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    let ctrl: AbortController | null = null;

    async function load() {
      ctrl?.abort();
      ctrl = new AbortController();
      try {
        const result = await getServices({ signal: ctrl.signal });
        if (disposed) return;
        setProcesses(Array.isArray(result.processes) ? result.processes : []);
        setProcessCount(typeof result.count === 'number' ? result.count : undefined);
      } catch {
        // 失败保留上一帧，等待下个周期重试
      } finally {
        if (!disposed) setProcessLoading(false);
      }
    }
    const start = () => {
      if (timer !== null) return;
      load();
      if (auto) timer = setInterval(load, 5000);
    };
    const stop = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
      ctrl?.abort();
      ctrl = null;
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };

    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
    };
  }, [active, refreshTick, auto]);

  // 服务全量：每 5s 一次；失败保留上一帧。
  useEffect(() => {
    if (!active) return;
    let disposed = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    let ctrl: AbortController | null = null;

    async function load() {
      ctrl?.abort();
      ctrl = new AbortController();
      try {
        const result = await getSystemServices({ signal: ctrl.signal });
        if (disposed) return;
        setServices(Array.isArray(result) ? result : []);
      } catch {
        // 失败保留上一帧，等待下个周期重试
      } finally {
        if (!disposed) setServiceLoading(false);
      }
    }
    const start = () => {
      if (timer !== null) return;
      load();
      if (auto) timer = setInterval(load, 5000);
    };
    const stop = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
      ctrl?.abort();
      ctrl = null;
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };

    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
    };
  }, [active, refreshTick, auto]);

  // 概况（操作系统 / 磁盘 inode / 端口 / 失败单元 / 登录）：60s 一次。
  useEffect(() => {
    if (!active) return;
    let disposed = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    let ctrl: AbortController | null = null;

    async function load() {
      ctrl?.abort();
      ctrl = new AbortController();
      try {
        const result = await getSystemInfo({ signal: ctrl?.signal });
        if (disposed) return;
        setInfo(result);
        setInfoError('');
      } catch {
        if (disposed || ctrl?.signal.aborted) return;
        setInfoError('系统概况加载失败');
      } finally {
        if (!disposed) setInfoLoading(false);
      }
    }
    const start = () => {
      if (timer !== null) return;
      load();
      if (auto) timer = setInterval(load, 60000);
    };
    const stop = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
      ctrl?.abort();
      ctrl = null;
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };

    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
    };
  }, [active, refreshTick, auto]);

  // 主趋势：切换范围立即拉一次，之后按该范围的节奏刷新；缓存上次结果避免切回时闪空。
  useEffect(() => {
    if (!active) return;
    const spec = monitorRangeSpec(range);
    const cached = trendCacheRef.current[range];
    if (cached) setTrendPoints(cached);
    else setTrendPoints([]);
    setTrendLoading(!cached);

    let disposed = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    async function load() {
      try {
        const result = await getSystemMetrics(spec.range, spec.step);
        if (disposed) return;
        const points = Array.isArray(result.points) ? result.points : [];
        trendCacheRef.current[range] = points;
        setTrendPoints(points);
      } catch {
        // 失败保留上一帧，等待下次刷新重试
      } finally {
        if (!disposed) setTrendLoading(false);
      }
    }

    load();
    if (auto) timer = setInterval(load, spec.refreshMs);
    return () => {
      disposed = true;
      if (timer) clearInterval(timer);
    };
  }, [active, range, refreshTick, auto]);

  const busyDisk = useMemo(() => pickBusiestDisk(data?.disks, data?.disk), [data?.disks, data?.disk]);
  // 磁盘卡与明细表统一用 SSE 的实时口径（5s），只有 SSE 还没到首帧时才退回 info 的 60s 快照——
  // 两个来源的 percent 算得不完全一样（一个含保留块、一个不含），混用会让「主数字 59% / 卡内 56%」打架。
  // /boot 与 /boot/efi 属于引导分区，两个来源都过滤掉。
  const diskRows = useMemo(() => {
    const isBoot = (mount?: string) => mount === '/boot' || mount === '/boot/efi';
    const rows = data?.disks?.length ? data.disks : info?.disks ?? [];
    return rows.filter((disk) => !isBoot(disk.mount));
  }, [data?.disks, info?.disks]);

  const cpu = data?.cpu;
  const memory = data?.memory;
  const stallScore = numOrNull(data?.stall_score);
  const net = data?.network;
  const netRx = numOrNull(net?.rx_rate);
  const netTx = numOrNull(net?.tx_rate);
  const cpuPsi60 = numOrNull(data?.psi?.cpu?.some?.avg60);
  const cpuTone = thresholdTone(cpu?.usage_percent, 70, 85);
  const memTone = thresholdTone(memory?.percent, 80, 90);
  const diskTone = thresholdTone(busyDisk?.percent, 75, 85);
  const memSplit = memoryBreakdown(memory);
  const swap = swapSummary(memory);
  const swapTone = thresholdTone(swap.percent, 50, 80);
  const zramSwapConfigured = numOrNull(memory?.zram?.swapTotal) ?? 0;
  const memDetail = memSplit.hasZram
    ? `普通 ${fmtBytes(memSplit.usedWithoutZram)} + zram ${fmtBytes(memSplit.zramUsed)} / ${fmtBytes(memSplit.total)}`
    : `${fmtBytes(memSplit.used)} / ${fmtBytes(memSplit.total)}`;
  const swapValue = !swap.known ? '—' : !swap.enabled ? '未启用' : pct1(swap.percent);
  const swapDetail = !swap.known
    ? '—'
    : !swap.enabled
      ? zramSwapConfigured > 0
        ? '仅 zram，已计入内存'
        : '无普通 swap'
      : `${fmtBytes(swap.used)} / ${fmtBytes(swap.total)}`;

  const sparkCpu = spark.map((sample) => sample.cpu);
  const sparkMem = spark.map((sample) => sample.mem);
  const sparkDisk = spark.map((sample) => sample.disk);
  const sparkSwap = spark.map((sample) => sample.swap);
  const sparkStall = spark.map((sample) => sample.stall);
  const sparkNet = spark.map((sample) => sample.netRx);

  const host = info?.hostname || data?.hostname;
  const osName = info?.os || data?.os;
  const uptime = info?.uptimeSeconds ?? data?.uptime;

  /** 挂载点小字的颜色：沿用 KPI 的 75/85 阈值，文字本身始终带百分比。 */
  const mountColor = (percent: number | null): string => {
    const tone = thresholdTone(percent, 75, 85);
    return tone === 'error'
      ? token.colorError
      : tone === 'warning'
        ? token.colorWarning
        : token.colorTextSecondary;
  };

  return (
    <div className="system monitor-page">
      <div className="system-head monitor-head">
        <div className="monitor-head-title">
          <h1 className="monitor-title">系统监控</h1>
          <Typography.Text type="secondary" className="monitor-head-sub">
            {host || '—'} · {info?.kernel || osName || '—'} · 运行 {fmtDuration(uptime)}
          </Typography.Text>
        </div>
        <div className="monitor-head-actions">
          <Typography.Text type="secondary" className="monitor-num monitor-updated">
            更新于 {updated ? updated.toLocaleTimeString('zh-CN') : '—'}
          </Typography.Text>
          <Segmented
            size="small"
            value={auto ? 'on' : 'off'}
            onChange={(value) => setAuto(value === 'on')}
            options={[
              { label: '自动 5s', value: 'on' },
              { label: '关', value: 'off' }
            ]}
          />
          <Button type="primary" shape="round" icon={<ReloadOutlined />} onClick={refresh}>
            刷新
          </Button>
        </div>
      </div>

      <nav className="monitor-anchors" aria-label="监控分区">
        {ANCHORS.map(([id, label]) => (
          <a key={id} href={`#${id}`}>
            {label}
          </a>
        ))}
      </nav>

      {error && <Alert type="error" showIcon message={error} />}

      {!data && !error && (
        <div className="monitor-boot" role="status">
          <Spin size="small" />
          <Typography.Text type="secondary">正在读取系统指标</Typography.Text>
        </div>
      )}

      <div className="monitor-kpis">
        <KpiCard
          label="CPU"
          icon={<ThunderboltOutlined />}
          onClick={() => {
            setProcessSort('cpu');
            document.getElementById('monitor-processes')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          value={cpu?.usage_percent == null ? '—' : pct1(cpu.usage_percent)}
          detail={`15s ${pct1(cpu?.usage_15s)} · 60s ${pct1(cpu?.usage_60s)}`}
          spark={sparkCpu}
          tone={cpuTone}
        >
          <CoreBars cores={cpu?.per_core} />
        </KpiCard>
        <KpiCard
          label="内存"
          icon={<DatabaseOutlined />}
          onClick={() => {
            setProcessSort('mem_mb');
            document.getElementById('monitor-processes')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          value={memory?.percent == null ? '—' : pct1(memory.percent)}
          detail={memDetail}
          spark={sparkMem}
          tone={memTone}
        >
          <div className="monitor-memory-extra">
            <span>可用 {fmtBytes(memory?.available)}</span>
            <span>缓存 {fmtBytes(memory?.buffCache)}</span>
            {memSplit.hasZram && memSplit.zramOrigSize > 0 && (
              <span>zram 压缩前 {fmtBytes(memSplit.zramOrigSize)}</span>
            )}
          </div>
        </KpiCard>
        <KpiCard
          label={`磁盘${busyDisk?.mount ? ' ' + busyDisk.mount : ''}`}
          icon={<HddOutlined />}
          value={busyDisk?.percent == null ? '—' : pct1(busyDisk.percent)}
          detail={busyDisk?.mount ? `最满的一块，剩余 ${fmtBytes(busyDisk.free)}` : '—'}
          spark={sparkDisk}
          tone={diskTone}
        >
          <div className="monitor-disk-bars">
            {diskRows.length === 0 && <span className="monitor-disk-bar-empty">—</span>}
            {diskRows.map((disk) => {
              const percent = Number(disk.percent);
              const hasPercent = Number.isFinite(percent);
              const barColor = mountColor(hasPercent ? percent : null);
              return (
                <div className="monitor-disk-bar" key={disk.mount || 'disk'}>
                  <div
                    className="monitor-disk-bar-head"
                    title={`${disk.mount || '—'}：${fmtBytes(disk.used)} / ${fmtBytes(disk.total)}（${hasPercent ? percent.toFixed(1) + '%' : '—'}）`}
                  >
                    <span className="monitor-disk-bar-mount">{disk.mount || '—'}</span>
                    <span className="monitor-disk-bar-num monitor-num">
                      {hasPercent ? `${percent.toFixed(0)}%` : '—'}
                    </span>
                  </div>
                  <span
                    className="monitor-disk-bar-track"
                    role="progressbar"
                    aria-label={`${disk.mount || '磁盘'}使用率`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={hasPercent ? Math.round(percent * 10) / 10 : undefined}
                    aria-valuetext={hasPercent ? `${percent.toFixed(1)}%` : '—'}
                  >
                    <i
                      className="monitor-disk-bar-fill"
                      style={{
                        width: `${hasPercent ? Math.max(0, Math.min(100, percent)) : 0}%`,
                        background: barColor
                      }}
                    />
                  </span>
                </div>
              );
            })}
          </div>
        </KpiCard>
        <KpiCard
          label="Swap"
          icon={<SwapOutlined />}
          value={swapValue}
          detail={swapDetail}
          spark={sparkSwap}
          tone={swapTone}
        />
        <KpiCard
          label="卡顿指数"
          icon={<ClockCircleOutlined />}
          value={stallScore == null ? '—' : stallScore.toFixed(1)}
          detail={<StallDetail level={data?.stall_level} psi={cpuPsi60} />}
          spark={sparkStall}
          tone={stallTone(data?.stall_level)}
        />
        <KpiCard
          label="网速"
          icon={<CloudDownloadOutlined />}
          value={`↓ ${fmtRate(netRx)}`}
          detail={`累计 ↓${fmtBytes(net?.rx_bytes)} · ↑${fmtBytes(net?.tx_bytes)}`}
          spark={sparkNet}
          compactValue
          valueSecondary={`↑ ${fmtRate(netTx)}`}
        />
      </div>

      <div className="monitor-main">
        <div className="monitor-span-8">
          <MonitorTrendGrid
            range={range}
            onRangeChange={setRange}
            points={trendPoints}
            loading={trendLoading}
            live={liveTrend}
          />
        </div>
        <div className="monitor-span-4">
          <MonitorPressure data={data} temperatures={info?.temperatures} />
        </div>
      </div>

      <section id="monitor-disks" className="monitor-section">
        <MonitorDiskTable disks={diskRows} live={data?.disks} loading={infoLoading && info == null} />
      </section>

      <section id="monitor-processes" className="monitor-section">
        <MonitorProcessTable sortBy={processSort}
          processes={processes}
          total={processCount}
          loading={processLoading && processes.length === 0}
        />
      </section>

      <section id="monitor-services" className="monitor-section">
        <MonitorServiceTable services={services} loading={serviceLoading && services.length === 0} />
      </section>

      <section id="monitor-ports" className="monitor-section">
        <MonitorContainers containers={data?.containers ?? []} />

        <MonitorPortTable
          ports={info?.ports?.items ?? []}
          error={infoError || info?.ports?.error}
          loading={infoLoading && info == null}
        />
      </section>

      <MonitorSystemInfo info={info} loading={infoLoading && info == null} />
    </div>
  );
}
