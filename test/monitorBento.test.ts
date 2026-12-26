import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  KPI_BENTO_SPAN,
  LIVE_BENTO_SPAN,
  PRESSURE_BENTO_SPAN,
  TREND_BENTO_SPAN,
  trendCardGridClass
} from '../src/monitorBento.ts';

test('固定 12 列栅格：第 1 行 4×3=12，第 2/3/4 行各 3×4=12', () => {
  assert.equal(KPI_BENTO_SPAN * 4, 12);
  assert.equal(TREND_BENTO_SPAN.cpu + TREND_BENTO_SPAN.mem + PRESSURE_BENTO_SPAN, 12);
  assert.equal(LIVE_BENTO_SPAN * 3, 12);
});

test('Bento 栅格：CPU + 内存 + 压力 = 12 列，磁盘 + 网络 + 压力 = 12 列', () => {
  assert.equal(TREND_BENTO_SPAN.cpu + TREND_BENTO_SPAN.mem + PRESSURE_BENTO_SPAN, 12);
  assert.equal(TREND_BENTO_SPAN.disk + TREND_BENTO_SPAN.net + PRESSURE_BENTO_SPAN, 12);
  assert.equal(TREND_BENTO_SPAN.cpu, 4);
  assert.equal(TREND_BENTO_SPAN.mem, 4);
  assert.equal(TREND_BENTO_SPAN.disk, 4);
  assert.equal(TREND_BENTO_SPAN.net, 4);
  assert.equal(LIVE_BENTO_SPAN, 4);
});

test('trendCardGridClass：按指标映射跨列类，未知 key 回退 4 列', () => {
  assert.equal(trendCardGridClass('cpu'), 'monitor-bento-span-4');
  assert.equal(trendCardGridClass('mem'), 'monitor-bento-span-4');
  assert.equal(trendCardGridClass('disk'), 'monitor-bento-span-4');
  assert.equal(trendCardGridClass('net'), 'monitor-bento-span-4');
  assert.equal(trendCardGridClass('unknown'), 'monitor-bento-span-4');
});
