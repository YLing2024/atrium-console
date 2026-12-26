import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute, routePath } from '../src/router.ts';

test('parseRoute：根路径与未知路径返回 null（交由调用方重定向）', () => {
  assert.equal(parseRoute('/'), null);
  assert.equal(parseRoute('/nope'), null);
  assert.equal(parseRoute('/tools/nope'), null);
  assert.equal(parseRoute('/system/extra'), null);
});

test('parseRoute：各 Tab 路径映射到既有 section id', () => {
  assert.deepEqual(parseRoute('/system'), { section: 'system' });
  assert.deepEqual(parseRoute('/blog'), { section: 'blog' });
  assert.deepEqual(parseRoute('/manage'), { section: 'manage' });
  assert.deepEqual(parseRoute('/terminal'), { section: 'terminal' });
  assert.deepEqual(parseRoute('/tools'), { section: 'tools' });
});

test('parseRoute：/tools/bitwarden 与 /tools/push 解析为工具子页', () => {
  assert.deepEqual(parseRoute('/tools/bitwarden'), { section: 'tools', tool: 'bitwarden' });
  assert.deepEqual(parseRoute('/tools/bitwarden/'), { section: 'tools', tool: 'bitwarden' });
  assert.deepEqual(parseRoute('/tools/push'), { section: 'tools', tool: 'push' });
  assert.deepEqual(parseRoute('/tools/push/'), { section: 'tools', tool: 'push' });
  assert.equal(parseRoute('/tools/mail'), null);
});

test('parseRoute：/ssh 与历史别名 /sshkeys 归一为 manage', () => {
  assert.deepEqual(parseRoute('/ssh'), { section: 'manage' });
  assert.deepEqual(parseRoute('/sshkeys'), { section: 'manage' });
});

test('parseRoute：已移除的数据库路径 /db 与 /database 视为未知路由（由 readRoute 归一到系统页）', () => {
  assert.equal(parseRoute('/db'), null);
  assert.equal(parseRoute('/database'), null);
  assert.equal(parseRoute('/db/extra'), null);
  // 未知 section 的规范路径回退到系统页，与 readRoute() 对 null 的处理一致
  assert.equal(routePath('db'), '/system');
});

test('parseRoute：已移除的站点路径 /sites 视为未知路由（由 readRoute 归一到系统页）', () => {
  assert.equal(parseRoute('/sites'), null);
  assert.equal(parseRoute('/sites/extra'), null);
  assert.equal(routePath('sites'), '/system');
});

test('routePath：section 走规范路径，未知 section 回落系统页', () => {
  assert.equal(routePath('manage'), '/manage');
  assert.equal(routePath('tools'), '/tools');
  assert.equal(routePath('tools', 'bitwarden'), '/tools/bitwarden');
  assert.equal(routePath('tools', 'push'), '/tools/push');
  assert.equal(routePath('tools', 'nope'), '/tools');
  assert.equal(routePath('unknown'), '/system');
});
