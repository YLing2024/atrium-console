/**
 * MonitorSystemInfo —— 监控页「系统信息」只读概况。
 *
 * 数据来自 `/api/admin/system/info`（60s 缓存）。只展示静态 / 低频字段；实时 CPU、内存、
 * PSI 等已在 KPI 带与压力卡中呈现，这里不重复堆指标。
 * 公网 IP 逐条列出（默认出口在前），role 来自服务端 ADMIN_IP_ROLES 的线路标注。
 * 视觉上用 --admin-surface-2 的圆角 tile 分组（dl / dt / dd 语义），窄屏自动降列。
 */
import type { ReactNode } from 'react';
import { Card, Typography } from 'antd';
import type { SystemData, SystemInfoResponse } from '../api';
import { fmtBytes, fmtDateTime, fmtDuration } from '../format';
import { memoryBreakdown, swapSummary } from '../monitor';

/** MonitorSystemInfoProps 组件 props。 */
export interface MonitorSystemInfoProps {
  info: SystemInfoResponse | null;
  /** 系统 SSE 快照（可选）：补充僵尸进程 / 句柄 / 阻塞 / 15s 平均等实时字段 */
  data?: SystemData | null;
  loading?: boolean;
}

/** 缺值统一破折号；0 在容量 / 时间字段里是有效值，不做真假判断。 */
function orDash(value: string | number | null | undefined): string {
  if (value == null || value === '') return '—';
  return String(value);
}

interface InfoTile {
  key: string;
  label: string;
  value: ReactNode;
}

/**
 * 系统信息卡片。
 * @param props 见 {@link MonitorSystemInfoProps}
 */
export default function MonitorSystemInfo({ info, data, loading }: MonitorSystemInfoProps) {
  const addresses = Array.isArray(info?.addresses) ? info.addresses : [];
  const memSplit = memoryBreakdown(info?.memory);
  const swap = info?.swap
    ? swapSummary({ swapTotal: info.swap.total, swapUsed: info.swap.used })
    : swapSummary(null);
  const memText =
    info?.memory?.used == null || info.memory.total == null
      ? '—'
      : memSplit.hasZram
        ? `普通 ${fmtBytes(memSplit.usedWithoutZram)} + zram ${fmtBytes(memSplit.zramUsed)} / ${fmtBytes(memSplit.total)}` +
          (memSplit.zramOrigSize > 0 ? `（压缩前 ${fmtBytes(memSplit.zramOrigSize)}）` : '')
        : `${fmtBytes(info.memory.used)} / ${fmtBytes(info.memory.total)}`;
  const swapText = !swap.known
    ? '—'
    : !swap.enabled
      ? memSplit.zramUsed > 0
        ? '未启用（zram 已计入内存）'
        : '未启用'
      : `${fmtBytes(swap.used)} / ${fmtBytes(swap.total)}`;
  const zombie = data?.processes?.zombie;
  const handles = data?.system?.file_handles;
  const handlesPercent =
    handles?.percent == null || !Number.isFinite(Number(handles.percent))
      ? null
      : Number(handles.percent);
  const handlesText =
    handles == null
      ? '—'
      : handlesPercent == null
        ? '—'
        : handlesPercent < 0.1 && handles.used
          ? Number(handles.used).toLocaleString('zh-CN')
          : handlesPercent.toFixed(1) + '%';
  const blocked = data?.cpu?.blocked;
  const usage15s = data?.cpu?.usage_15s;
  const temperatures = Array.isArray(info?.temperatures) ? info.temperatures : [];
  const temperatureText =
    temperatures.length > 0
      ? temperatures
          .map((item) => {
            const label = item.type || item.zone || '—';
            const value =
              item.celsius == null || !Number.isFinite(Number(item.celsius))
                ? '—'
                : Number(item.celsius).toFixed(1) + ' °C';
            return `${label} ${value}`;
          })
          .join(' · ')
      : '—';
  const uptimeSeconds = info?.uptimeSeconds ?? (data?.uptime == null ? null : Number(data.uptime));
  const items: InfoTile[] = [
    { key: 'os', label: '系统', value: orDash(info?.os) },
    { key: 'kernel', label: '内核', value: orDash(info?.kernel) },
    { key: 'arch', label: '架构', value: orDash(info?.arch) },
    { key: 'host', label: '主机名', value: orDash(info?.hostname) },
    {
      key: 'ips',
      label: '公网 IP',
      value: addresses.length ? (
        <span className="monitor-ip-list">
          {addresses.map((addr) => (
            <span className="monitor-ip" key={addr.ip} title={addr.iface ? `网卡 ${addr.iface}` : undefined}>
              <span className="monitor-ip-addr monitor-num">{addr.ip}</span>
              {addr.role && <span className="monitor-ip-role">{addr.role}</span>}
              {addr.default && (
                <span className="monitor-ip-role monitor-ip-role--default">默认出口</span>
              )}
            </span>
          ))}
        </span>
      ) : (
        '—'
      )
    },
    { key: 'boot', label: '启动时间', value: info?.bootTime ? fmtDateTime(info.bootTime) : '—' },
    { key: 'uptime', label: '已运行', value: uptimeSeconds == null || !Number.isFinite(uptimeSeconds) ? '—' : fmtDuration(uptimeSeconds) },
    { key: 'cpu', label: '处理器', value: orDash(info?.cpuModel) },
    { key: 'cores', label: '逻辑核', value: info?.cpuCores == null ? '—' : String(info.cpuCores) },
    {
      key: 'load',
      label: '负载 1/5/15',
      value: Array.isArray(info?.load) && info.load.length
        ? info.load.map((v) => Number(v).toFixed(2)).join(' / ')
        : '—'
    },
    { key: 'mem', label: '内存已用 / 总量', value: memText },
    { key: 'swap', label: 'Swap 已用 / 总量', value: swapText },
    { key: 'zombie', label: '僵尸进程', value: zombie == null || !Number.isFinite(Number(zombie)) ? '—' : String(Number(zombie)) },
    { key: 'handles', label: '句柄使用率', value: handlesText },
    { key: 'blocked', label: '阻塞进程', value: blocked == null ? '—' : String(blocked) },
    { key: 'usage15s', label: '15s 平均', value: usage15s == null || !Number.isFinite(Number(usage15s)) ? '—' : Number(usage15s).toFixed(1) + '%' },
    { key: 'temps', label: 'CPU 温度', value: temperatureText }
  ];

  return (
    <Card className="monitor-card monitor-system-info" title="系统信息" loading={loading}>
      {info ? (
        <dl className="monitor-info-grid">
          {items.map((item) => (
            <div className="monitor-info-tile" key={item.key}>
              <dt className="monitor-info-label">{item.label}</dt>
              <dd className="monitor-info-value">{item.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <Typography.Text type="secondary">—</Typography.Text>
      )}
    </Card>
  );
}
