/**
 * 设计令牌的运行时读取：给 ECharts canvas 等不能直接解析 CSS `var()` 的场景用。
 *
 * 令牌或主题变化时调用方组件会随 antd token 重新渲染，再读取一次即可拿到新色值。
 * 模块本身不持有任何颜色字面值；无 DOM（单测 / SSR）或变量缺失时返回调用方给的兜底色。
 */
export function readCssVar(name: string, fallback: string): string {
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

/**
 * 读取 `--admin-*` 令牌；`name` 传不带前缀的短名（如 `chart-2`）。
 * @param name 令牌短名
 * @param fallback 变量缺失 / 无 DOM 时的兜底色（通常传 antd token 值）
 */
export function readAdminToken(name: string, fallback: string): string {
  return readCssVar(`--admin-${name}`, fallback);
}
