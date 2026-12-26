import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MONITOR_METRICS,
  buildHealthSummary,
  buildSparkGeometry,
  columnValues,
  coreTone,
  diskMountSummaries,
  formatTrendTick,
  loadavgText,
  memoryBreakdown,
  monitorRangeSpec,
  pickBusiestDisk,
  pickRootDisk,
  pressureTone,
  stallTone,
  swapSummary,
  thresholdTone,
  trendMetricSpec,
  withAlpha
} from '../src/monitor.ts';

test('buildSparkGeometry：尖峰会顶到上边距，且最后一个点靠右', () => {
  const geo = buildSparkGeometry([1, 1, 100, 1]);
  assert.ok(geo);
  const points = geo.line.split(' ').map((p) => p.split(',').map(Number));
  assert.equal(points.length, 4);
  const spike = points[2];
  assert.equal(spike[0], 26); // pad 2 + 2/3 * 36
  assert.equal(spike[1], 2); // 最大值贴住上边距
  assert.equal(points[3][0], 38);
  assert.equal(points[3][1], 26); // 最小值贴住下边距
});

test('buildSparkGeometry：恒定值画单点，不产生 NaN', () => {
  const geo = buildSparkGeometry([5, 5, 5]);
  assert.ok(geo);
  assert.equal(geo.line, '');
  assert.deepEqual(geo.point, { x: 38, y: 14 });
});

test('buildSparkGeometry：单点 / 空值 / 全非法值', () => {
  const one = buildSparkGeometry([42]);
  assert.ok(one);
  assert.equal(one.line, '');
  assert.deepEqual(one.point, { x: 38, y: 14 });

  assert.equal(buildSparkGeometry([]), null);
  assert.equal(buildSparkGeometry([null, undefined]), null);

  const gap = buildSparkGeometry([1, null, 3]);
  assert.ok(gap);
  assert.equal(gap.line.split(' ').length, 2);
});

test('pressureTone：<20 常态、20–50 预警、>50 危险', () => {
  assert.equal(pressureTone(0), 'normal');
  assert.equal(pressureTone(19.99), 'normal');
  assert.equal(pressureTone(20), 'warning');
  assert.equal(pressureTone(50), 'warning');
  assert.equal(pressureTone(50.01), 'error');
  assert.equal(pressureTone(null), 'normal');
});

test('thresholdTone：越过阈值才变色，非法值保持常态', () => {
  assert.equal(thresholdTone(69.9, 70, 85), 'normal');
  assert.equal(thresholdTone(70, 70, 85), 'warning');
  assert.equal(thresholdTone(85, 70, 85), 'error');
  assert.equal(thresholdTone(Number.NaN, 70, 85), 'normal');
});

test('withAlpha：支持 hex / rgb / 未知格式', () => {
  assert.equal(withAlpha('#1677ff', 0.08), 'rgba(22, 119, 255, 0.08)');
  assert.equal(withAlpha('#abc', 0.5), 'rgba(170, 187, 204, 0.5)');
  assert.equal(withAlpha('rgb(1, 2, 3)', 0.2), 'rgba(1, 2, 3, 0.2)');
  assert.equal(withAlpha('currentColor', 0.2), 'currentColor');
});

test('pickRootDisk：优先根分区，其次首盘，最后旧单盘字段', () => {
  const data = [
    { mount: '/data', percent: 70 },
    { mount: '/', percent: 40 }
  ];
  assert.equal(pickRootDisk(data)?.percent, 40);
  assert.equal(pickRootDisk([{ mount: '/data', percent: 70 }])?.percent, 70);
  assert.equal(pickRootDisk([], { mount: '/', percent: 12 })?.percent, 12);
  assert.equal(pickRootDisk(null), null);
});

test('pickBusiestDisk：取使用率最高者，缺失值不参与比较', () => {
  const data = [
    { mount: '/', percent: 51 },
    { mount: '/data', percent: 78 },
    { mount: '/cache', percent: undefined }
  ];
  assert.equal(pickBusiestDisk(data)?.mount, '/data');
  assert.equal(pickBusiestDisk([{ mount: '/', percent: undefined }])?.mount, '/');
  assert.equal(pickBusiestDisk([], { mount: '/', percent: 12 })?.percent, 12);
  assert.equal(pickBusiestDisk(null), null);
});

test('diskMountSummaries：根分区排最前，缺失百分比保留 null', () => {
  const rows = diskMountSummaries([
    { mount: '/data', percent: 53 },
    { mount: '/', percent: 51 },
    { mount: '/var', percent: undefined }
  ]);
  assert.deepEqual(rows, [
    { mount: '/', percent: 51 },
    { mount: '/data', percent: 53 },
    { mount: '/var', percent: null }
  ]);
});

test('coreTone：70/85 两档，非法值保持常态', () => {
  assert.equal(coreTone(69.9), 'normal');
  assert.equal(coreTone(70), 'warning');
  assert.equal(coreTone(85), 'error');
  assert.equal(coreTone(null), 'normal');
});

test('monitorRangeSpec：四档参数与默认回退', () => {
  assert.deepEqual(monitorRangeSpec('1h'), {
    id: '1h',
    label: '1h',
    range: '1h',
    step: '1m',
    refreshMs: 30000
  });
  assert.equal(monitorRangeSpec('7d').step, '1h');
  // @ts-expect-error 运行时防御：未知值回退 24h
  assert.equal(monitorRangeSpec('nope').id, '24h');
});

test('loadavgText：数组取三位小数，字符串原样，缺失破折号', () => {
  assert.equal(loadavgText([2.531, 2.55, 3]), '2.53 / 2.55 / 3.00');
  assert.equal(loadavgText('1.2 1.3 1.4'), '1.2 1.3 1.4');
  assert.equal(loadavgText(null), '—');
});

test('formatTrendTick：7 天档带日期，其余只到分钟', () => {
  const ts = new Date(2026, 9, 20, 9, 5).getTime();
  assert.equal(formatTrendTick(ts, '1h'), '09:05');
  assert.equal(formatTrendTick(ts, '7d'), '10-20 09:00');
  assert.equal(formatTrendTick(Number.NaN, '1h'), '—');
});

test('stallTone：档位文案映射语义色', () => {
  assert.equal(stallTone('顺畅'), 'normal');
  assert.equal(stallTone('有压力'), 'warning');
  assert.equal(stallTone('明显卡顿'), 'error');
  assert.equal(stallTone(undefined), 'normal');
});

test('columnValues：缺列保留 null，不把缺失当 0', () => {
  assert.deepEqual(columnValues([{ cpu: 1 }, {}, { cpu: 3 }], 'cpu'), [1, null, 3]);
});

test('trendMetricSpec：五个指标取列与单位正确，未知值回退 CPU', () => {
  assert.deepEqual(
    MONITOR_METRICS.map((item) => item.id),
    ['cpu', 'mem', 'disk', 'network', 'diskio']
  );
  assert.deepEqual(trendMetricSpec('disk').keys, ['disk_percent']);
  assert.deepEqual(trendMetricSpec('network').keys, ['net_rx_rate', 'net_tx_rate']);
  assert.equal(trendMetricSpec('diskio').unit, 'rate');
  // @ts-expect-error 运行时防御：未知值回退 CPU
  assert.equal(trendMetricSpec('nope').id, 'cpu');
});


test('memoryBreakdown：有 zram 时拆分普通内存与 zram 物理占用', () => {
  const G = 1024 ** 3;
  const split = memoryBreakdown({
    used: 5.5 * G,
    total: 16 * G,
    zramUsed: 0.5 * G,
    usedWithoutZram: 5 * G,
    zram: { used: 0.5 * G, origSize: 1.5 * G }
  });
  assert.equal(split.hasZram, true);
  assert.equal(split.used, 5.5 * G);
  assert.equal(split.total, 16 * G);
  assert.equal(split.zramUsed, 0.5 * G);
  assert.equal(split.usedWithoutZram, 5 * G);
  assert.equal(split.zramOrigSize, 1.5 * G);
});

test('memoryBreakdown：无 zram 时 hasZram=false，普通内存等于已用', () => {
  const split = memoryBreakdown({
    used: 8 * 1024 ** 3,
    total: 16 * 1024 ** 3,
    zramUsed: 0,
    usedWithoutZram: 8 * 1024 ** 3,
    zram: null
  });
  assert.equal(split.hasZram, false);
  assert.equal(split.zramUsed, 0);
  assert.equal(split.usedWithoutZram, 8 * 1024 ** 3);
  assert.equal(split.zramOrigSize, 0);
});

test('memoryBreakdown：旧后端缺 zramUsed/usedWithoutZram 时由 zram.used 推导并夹住下限', () => {
  const G = 1024 ** 3;
  const fallback = memoryBreakdown({
    used: 5.5 * G,
    total: 16 * G,
    zram: { used: 0.5 * G, origSize: 1.5 * G }
  });
  assert.equal(fallback.zramUsed, 0.5 * G);
  assert.equal(fallback.usedWithoutZram, 5 * G);
  assert.equal(fallback.hasZram, true);
  assert.equal(fallback.zramOrigSize, 1.5 * G);

  const clamped = memoryBreakdown({ used: 100, zramUsed: 500, usedWithoutZram: -20 });
  assert.equal(clamped.usedWithoutZram, 0);
});

test('swapSummary：只取普通 swap，仅 zram 时显示未启用', () => {
  const onlyZram = swapSummary({
    swapTotal: 0,
    swapUsed: 0,
    swapPercent: 0,
    // 即使调用方多传 zram 字段，本函数也不读取（类型上没有该字段）
    zram: { swapTotal: 8 * 1024 ** 3, swapUsed: 1.5 * 1024 ** 3 }
  } as Parameters<typeof swapSummary>[0]);
  assert.deepEqual(onlyZram, {
    known: true,
    enabled: false,
    total: 0,
    used: 0,
    percent: null
  });

  const enabled = swapSummary({ swapTotal: 4 * 1024 ** 3, swapUsed: 1024 ** 3, swapPercent: 25 });
  assert.deepEqual(enabled, {
    known: true,
    enabled: true,
    total: 4 * 1024 ** 3,
    used: 1024 ** 3,
    percent: 25
  });

  const derived = swapSummary({ swapTotal: 4000, swapUsed: 1000 });
  assert.equal(derived.percent, 25);

  const unknown = swapSummary({});
  assert.equal(unknown.known, false);
  assert.equal(unknown.enabled, false);
  assert.equal(unknown.percent, null);
});

test('buildHealthSummary：无异常时为 normal 且不误报缺失字段', () => {
  const res = buildHealthSummary({
    cpuPercent: 12,
    memPercent: 40,
    diskMount: '/',
    diskPercent: 30,
    stallLevel: '顺畅',
    failedUnits: 0,
    containers: [{ state: 'running', status: 'Up 2 hours' }]
  });
  assert.deepEqual(res, { level: 'normal', issues: [] });
  assert.equal(buildHealthSummary({}).level, 'normal');
});

test('buildHealthSummary：阈值 / 失败服务 / 容器 / 卡顿按现有字段汇总', () => {
  const res = buildHealthSummary({
    cpuPercent: 86,
    memPercent: 82,
    diskMount: '/data',
    diskPercent: 76,
    swapPercent: 81,
    stallLevel: '有压力',
    stallScore: 2.4,
    failedUnits: 2,
    containers: [{ state: 'exited' }, { state: 'running', status: 'Up (unhealthy)' }]
  });
  assert.equal(res.level, 'error');
  assert.deepEqual(
    res.issues.map((i) => [i.key, i.level]),
    [
      ['cpu', 'error'],
      ['memory', 'warning'],
      ['disk', 'warning'],
      ['swap', 'warning'],
      ['stall', 'warning'],
      ['failedUnits', 'warning'],
      ['containers', 'warning']
    ]
  );
  assert.match(res.issues[0].text, /CPU 86\.0% 过高/);
  assert.match(res.issues[2].text, /磁盘 \/data 76\.0% 偏高/);
  assert.match(res.issues[4].text, /卡顿 有压力（2\.4）/);
  assert.equal(res.issues[5].text, '2 个失败服务');
  assert.equal(res.issues[6].text, '2 个容器未运行');
});
