import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coreLabel, formatCorePercent, summarizeCores } from '../src/monitorCores.ts';

test('coreLabel：统一 Core 标签，缺 id 时使用原始下标', () => {
  assert.equal(coreLabel(0, 5), 'Core 0');
  assert.equal(coreLabel('12', 0), 'Core 12');
  assert.equal(coreLabel(undefined, 3), 'Core 3');
  assert.equal(coreLabel('  ', 4), 'Core 4');
});

test('formatCorePercent：四舍五入、钳制范围与非法值破折号', () => {
  assert.equal(formatCorePercent(41.4), '41%');
  assert.equal(formatCorePercent('99.6'), '100%');
  assert.equal(formatCorePercent(120), '100%');
  assert.equal(formatCorePercent(-3), '0%');
  assert.equal(formatCorePercent(null), '—');
  assert.equal(formatCorePercent('bad'), '—');
});

test('summarizeCores：空数据返回 null，不渲染每核区', () => {
  assert.equal(summarizeCores(undefined), null);
  assert.equal(summarizeCores(null), null);
  assert.equal(summarizeCores([]), null);
  assert.deepEqual(summarizeCores([null, undefined]), null);
});

test('summarizeCores：按核号数值排序、阈值分档并标记最忙核', () => {
  const summary = summarizeCores([
    { id: 10, usage_percent: 20 },
    { id: 0, usage_percent: 86 },
    { id: 2, usage_percent: 72 },
    { id: 1, usage_percent: 'bad' }
  ]);
  assert.ok(summary);
  assert.equal(summary.count, 4);
  assert.deepEqual(summary.items.map((item) => item.label), ['Core 0', 'Core 1', 'Core 2', 'Core 10']);
  assert.equal(summary.items[0].busiest, true);
  assert.equal(summary.items[0].tone, 'error');
  assert.equal(summary.items[1].percent, null);
  assert.equal(summary.items[1].tone, 'normal');
  assert.equal(summary.items[2].tone, 'warning');
  assert.equal(summary.busiest?.label, 'Core 0');
  assert.equal(summary.busiest?.percent, 86);
});

test('summarizeCores：数值相同并列时取核号靠前者，非法项不参与最忙核', () => {
  const summary = summarizeCores([
    { id: 3, usage_percent: 50 },
    { id: 1, usage_percent: 50 },
    { id: 2, usage_percent: null }
  ]);
  assert.ok(summary);
  assert.deepEqual(summary.items.map((item) => item.label), ['Core 1', 'Core 2', 'Core 3']);
  assert.equal(summary.busiest?.label, 'Core 1');
  assert.equal(summary.items.filter((item) => item.busiest).length, 1);
});
