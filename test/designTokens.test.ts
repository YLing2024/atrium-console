import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { buildAntdTheme } from '../src/antdTheme.ts';
import { readAdminToken, readCssVar } from '../src/designTokens.ts';

const tokensCss = readFileSync(
  fileURLToPath(new URL('../src/styles/tokens.css', import.meta.url)),
  'utf8'
);

test('tokens.css：浅色与深色令牌齐全，且含主题桥接需要的语义色', () => {
  const required = [
    '--admin-bg',
    '--admin-surface',
    '--admin-surface-2',
    '--admin-text',
    '--admin-text-2',
    '--admin-line',
    '--admin-accent',
    '--admin-accent-strong',
    '--admin-accent-soft',
    '--admin-on-accent',
    '--admin-success',
    '--admin-warning',
    '--admin-error',
    '--admin-chart-2',
    '--admin-shadow',
    '--admin-shadow-lg',
    '--admin-blob-mint',
    '--admin-blob-lav',
    '--admin-blob-peach'
  ];
  for (const name of required) {
    const occurrences = tokensCss.split(`${name}:`).length - 1;
    // 浅色 1 处 + 深色（显式属性 + 系统偏好媒体查询）2 处
    assert.equal(occurrences, 3, `${name} 应在浅色、深色属性与系统暗色块各出现一次`);
  }
  assert.match(tokensCss, /--admin-accent:\s*#F26B1D/);
  assert.match(tokensCss, /--admin-bg:\s*#14161A/);
  assert.match(tokensCss, /@media \(prefers-color-scheme: dark\)/);
});

test('buildAntdTheme：浅色映射暖橙主色与圆角 / 控件高度', () => {
  const cfg = buildAntdTheme('light');
  assert.equal(cfg.cssVar, true);
  assert.equal(cfg.token?.colorPrimary, '#F26B1D');
  assert.equal(cfg.token?.colorPrimaryHover, '#E45F13');
  assert.equal(cfg.token?.colorBgContainer, '#FFFFFF');
  assert.equal(cfg.token?.colorBgLayout, 'transparent');
  assert.equal(cfg.token?.colorText, '#1B1F26');
  assert.equal(cfg.token?.colorBorderSecondary, '#E8ECF2');
  assert.equal(cfg.token?.borderRadius, 12);
  assert.equal(cfg.token?.borderRadiusLG, 22);
  assert.equal(cfg.token?.borderRadiusSM, 10);
  assert.equal(cfg.token?.controlHeight, 38);
  // 不全局改 colorTextLightSolid：浅色主按钮文字由 CSS 处理
  assert.equal(cfg.token?.colorTextLightSolid, undefined);
});

test('buildAntdTheme：深色映射亮蓝主色、语义软色与深色阴影', () => {
  const cfg = buildAntdTheme('dark');
  assert.equal(cfg.token?.colorPrimary, '#4C8DFF');
  assert.equal(cfg.token?.colorBgContainer, '#22242A');
  assert.equal(cfg.token?.colorText, '#F2F4F8');
  assert.equal(cfg.token?.colorSuccess, '#34D399');
  assert.equal(cfg.token?.colorWarning, '#FBBF24');
  assert.equal(cfg.token?.colorError, '#F87171');
  assert.equal(cfg.token?.colorBgMask, 'rgba(0, 0, 0, 0.5)');
  assert.equal(cfg.token?.boxShadow, '0 14px 36px rgba(0, 0, 0, 0.35)');
  assert.notEqual(cfg.algorithm, buildAntdTheme('light').algorithm);
});

test('readAdminToken：无 DOM 时回退到调用方兜底色', () => {
  assert.equal(readCssVar('--admin-chart-2', 'fallback'), 'fallback');
  assert.equal(readAdminToken('chart-2', 'fallback'), 'fallback');
});

function collectSourceFiles(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) collectSourceFiles(full, out);
    else if (entry.endsWith('.css') || entry.endsWith('.tsx')) out.push(full);
  }
}

test('样式与组件源码：颜色字面值只允许出现在 tokens.css 与 antdTheme.ts', () => {
  const srcRoot = fileURLToPath(new URL('../src', import.meta.url));
  const files: string[] = [];
  collectSourceFiles(srcRoot, files);
  const colorLiteral = /#[0-9a-fA-F]{3,8}\b|rgba?\(/g;
  const hits: string[] = [];
  for (const file of files) {
    if (file.endsWith('/styles/tokens.css') || file.endsWith('/antdTheme.ts')) continue;
    const text = readFileSync(file, 'utf8');
    const matches = text.match(colorLiteral);
    if (matches) hits.push(`${file.slice(srcRoot.length)}: ${matches.join(', ')}`);
  }
  assert.deepEqual(hits, []);
});
