/**
 * `/tools/push` 独立推送页：一个入口、三个 Tab（邮箱推送 / 飞书推送 / NTFY 推送）。
 * 每个通道各自读取配置状态，未配置时只在该 Tab 内提示并禁用表单，不影响其它通道。
 *
 * props：无。页面可由 `/tools/push` 直接打开、刷新或收藏，不依赖先经过 `/tools`。
 *
 * 数据来源：挂载时请求 `GET /api/admin/tools/push/status` 取得三通道 `configured`；
 * 提交分别走 `/api/admin/tools/push/{email,feishu,ntfy}/send`。输入只保存在组件与
 * 各自 Form 实例里，不写本地存储；成功清空当前 Tab 表单，失败保留输入并展示后端 error。
 */
import { useEffect, useState } from 'react';
import { Alert, App, Button, Card, Form, Input, Select, Skeleton, Space, Switch, Tabs, Typography } from 'antd';
import {
  getPushStatus,
  sendPushEmail,
  sendPushFeishu,
  sendPushNtfy,
  type PushStatus
} from '../api';
import { navigate } from '../router';

/** 三个推送通道的标识（与状态响应键、错误提示键一一对应）。 */
type PushChannel = 'email' | 'feishu' | 'ntfy';

/** 邮箱推送表单字段；cc 可留空，提交时统一转成去空白后的字符串。 */
interface EmailFormValues {
  to: string;
  cc?: string;
  subject: string;
  body: string;
}

/** 飞书推送表单字段；text 提交前去首尾空白，与后端校验口径一致。 */
interface FeishuFormValues {
  text: string;
}

/** NTFY 推送表单字段；priority 默认 3，markdown 默认 true。 */
interface NtfyFormValues {
  title: string;
  message: string;
  priority: number;
  tags?: string;
  markdown: boolean;
}

/** 标签输入校验：可选；填写时按逗号拆项，每项非空且最多 10 个（与后端契约一致）。 */
function validateTags(_: unknown, value?: string): Promise<void> {
  const raw = (value ?? '').trim();
  if (!raw) return Promise.resolve();
  const items = raw.split(',').map((item) => item.trim());
  if (items.some((item) => !item)) return Promise.reject(new Error('标签不能包含空项'));
  if (items.length > 10) return Promise.reject(new Error('标签最多 10 个'));
  return Promise.resolve();
}

/** 把标签输入规整为无空格的逗号分隔字符串；空输入返回 undefined（不提交该可选字段）。 */
function normalizeTags(value?: string): string | undefined {
  const items = (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return items.length > 0 ? items.join(',') : undefined;
}

/**
 * 推送独立页：邮箱 / 飞书 / NTFY 三通道 Tabs 表单，成功只清空当前通道。
 * 无 props；通过路由 `/tools/push` 挂载，输入不写本地存储。
 */
export default function ToolPush() {
  const { message } = App.useApp();
  const [emailForm] = Form.useForm<EmailFormValues>();
  const [feishuForm] = Form.useForm<FeishuFormValues>();
  const [ntfyForm] = Form.useForm<NtfyFormValues>();
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [loadError, setLoadError] = useState('');
  const [errors, setErrors] = useState<Partial<Record<PushChannel, string>>>({});
  const [sending, setSending] = useState<PushChannel | null>(null);

  // 直接打开或刷新本页也要拿最新配置状态；卸载后忽略晚到的响应。
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const next = await getPushStatus();
        if (alive) setStatus(next);
      } catch (e) {
        if (alive) setLoadError(e instanceof Error ? e.message : '状态加载失败');
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // 统一提交壳：同页互斥提交、仅清当前通道错误、成功由调用方清空对应表单。
  async function submit(
    channel: PushChannel,
    action: () => Promise<unknown>,
    onSuccess: () => void
  ): Promise<void> {
    if (sending) return;
    setSending(channel);
    setErrors((prev) => ({ ...prev, [channel]: '' }));
    try {
      await action();
      onSuccess();
      message.success('已推送');
    } catch (e) {
      const text = e instanceof Error && e.message ? e.message : '推送失败';
      setErrors((prev) => ({ ...prev, [channel]: text }));
    } finally {
      setSending(null);
    }
  }

  async function handleEmailFinish(values: EmailFormValues) {
    await submit(
      'email',
      () =>
        sendPushEmail({
          to: values.to.trim(),
          cc: (values.cc ?? '').trim(),
          subject: values.subject.trim(),
          body: values.body
        }),
      () => emailForm.resetFields()
    );
  }

  async function handleFeishuFinish(values: FeishuFormValues) {
    await submit(
      'feishu',
      () => sendPushFeishu({ text: values.text.trim() }),
      () => feishuForm.resetFields()
    );
  }

  async function handleNtfyFinish(values: NtfyFormValues) {
    const tags = normalizeTags(values.tags);
    await submit(
      'ntfy',
      () =>
        sendPushNtfy({
          title: values.title.trim(),
          message: values.message,
          priority: values.priority,
          ...(tags ? { tags } : {}),
          markdown: values.markdown
        }),
      () => ntfyForm.resetFields()
    );
  }

  const emailReady = Boolean(status?.email?.configured);
  const feishuReady = Boolean(status?.feishu?.configured);
  const ntfyReady = Boolean(status?.ntfy?.configured);
  const busy = sending !== null;

  return (
    <div className="tool-page">
      <Button type="text" shape="round" className="tool-back" onClick={() => navigate('/tools')}>
        ‹ 工具
      </Button>

      <div className="system-head tool-head">
        <div>
          <h1 className="page-title">推送</h1>
          <Typography.Text type="secondary" className="page-subtitle">
            邮箱、飞书与 NTFY 三种通道，未配置的通道不影响其它通道。
          </Typography.Text>
        </div>
      </div>

      {loadError ? (
        <Alert type="error" showIcon message={loadError} />
      ) : status === null ? (
        <Card className="monitor-card tool-page-card">
          <Skeleton active paragraph={{ rows: 5 }} />
        </Card>
      ) : (
        <Card className="monitor-card tool-page-card">
          <Tabs
            defaultActiveKey="email"
            items={[
              {
                key: 'email',
                label: '邮箱推送',
                children: (
                  <Space direction="vertical" size={16} style={{ width: '100%' }}>
                    {!emailReady && <Alert type="warning" showIcon message="邮箱推送未配置" />}
                    {errors.email && <Alert type="error" showIcon message={errors.email} />}

                    <Form<EmailFormValues>
                      name="push-email"
                      form={emailForm}
                      layout="vertical"
                      className="tool-page-form"
                      style={{ maxWidth: 640 }}
                      disabled={!emailReady || busy}
                      onFinish={handleEmailFinish}
                    >
                      <Form.Item
                        name="to"
                        label="收件人"
                        rules={[{ required: true, whitespace: true, message: '请填写收件人' }]}
                      >
                        <Input placeholder="多个地址用逗号分隔" autoComplete="off" />
                      </Form.Item>

                      <Form.Item name="cc" label="抄送">
                        <Input placeholder="多个地址用逗号分隔" autoComplete="off" />
                      </Form.Item>

                      <Form.Item
                        name="subject"
                        label="主题"
                        rules={[
                          { required: true, whitespace: true, message: '请填写主题' },
                          { max: 200, message: '主题不能超过 200 个字符' }
                        ]}
                      >
                        <Input maxLength={200} autoComplete="off" />
                      </Form.Item>

                      <Form.Item
                        name="body"
                        label="正文"
                        rules={[
                          { required: true, whitespace: true, message: '请填写正文' },
                          { max: 20000, message: '正文不能超过 20000 个字符' }
                        ]}
                      >
                        <Input.TextArea rows={10} />
                      </Form.Item>

                      <Button
                        type="primary"
                        shape="round"
                        htmlType="submit"
                        loading={sending === 'email'}
                        disabled={!emailReady || busy}
                      >
                        发送
                      </Button>
                    </Form>
                  </Space>
                )
              },
              {
                key: 'feishu',
                label: '飞书推送',
                children: (
                  <Space direction="vertical" size={16} style={{ width: '100%' }}>
                    {!feishuReady && <Alert type="warning" showIcon message="飞书推送未配置" />}
                    {errors.feishu && <Alert type="error" showIcon message={errors.feishu} />}

                    <Form<FeishuFormValues>
                      name="push-feishu"
                      form={feishuForm}
                      layout="vertical"
                      className="tool-page-form"
                      style={{ maxWidth: 640 }}
                      disabled={!feishuReady || busy}
                      onFinish={handleFeishuFinish}
                    >
                      <Form.Item
                        name="text"
                        label="消息内容"
                        rules={[
                          { required: true, whitespace: true, message: '请填写消息内容' },
                          { max: 4000, message: '消息内容不能超过 4000 个字符' }
                        ]}
                      >
                        <Input.TextArea
                          rows={8}
                          maxLength={4000}
                          placeholder="发送到已配置的飞书会话"
                        />
                      </Form.Item>

                      <Button
                        type="primary"
                        shape="round"
                        htmlType="submit"
                        loading={sending === 'feishu'}
                        disabled={!feishuReady || busy}
                      >
                        发送
                      </Button>
                    </Form>
                  </Space>
                )
              },
              {
                key: 'ntfy',
                label: 'NTFY 推送',
                children: (
                  <Space direction="vertical" size={16} style={{ width: '100%' }}>
                    {!ntfyReady && <Alert type="warning" showIcon message="NTFY 推送未配置" />}
                    {errors.ntfy && <Alert type="error" showIcon message={errors.ntfy} />}

                    <Form<NtfyFormValues>
                      name="push-ntfy"
                      form={ntfyForm}
                      layout="vertical"
                      className="tool-page-form"
                      style={{ maxWidth: 640 }}
                      initialValues={{ priority: 3, markdown: true }}
                      disabled={!ntfyReady || busy}
                      onFinish={handleNtfyFinish}
                    >
                      <Form.Item
                        name="title"
                        label="标题"
                        rules={[
                          { required: true, whitespace: true, message: '请填写标题' },
                          { max: 200, message: '标题不能超过 200 个字符' }
                        ]}
                      >
                        <Input maxLength={200} autoComplete="off" />
                      </Form.Item>

                      <Form.Item
                        name="message"
                        label="正文"
                        rules={[
                          { required: true, whitespace: true, message: '请填写正文' },
                          { max: 4000, message: '正文不能超过 4000 个字符' }
                        ]}
                      >
                        <Input.TextArea rows={6} maxLength={4000} />
                      </Form.Item>

                      <Form.Item
                        name="priority"
                        label="优先级"
                        rules={[{ required: true, message: '请选择优先级' }]}
                      >
                        <Select
                          style={{ width: 120 }}
                          options={[1, 2, 3, 4, 5].map((value) => ({
                            value,
                            label: String(value)
                          }))}
                        />
                      </Form.Item>

                      <Form.Item name="tags" label="标签" rules={[{ validator: validateTags }]}>
                        <Input placeholder="多个标签用逗号分隔" autoComplete="off" />
                      </Form.Item>

                      <Form.Item name="markdown" label="Markdown 渲染" valuePropName="checked">
                        <Switch />
                      </Form.Item>

                      <Button
                        type="primary"
                        shape="round"
                        htmlType="submit"
                        loading={sending === 'ntfy'}
                        disabled={!ntfyReady || busy}
                      >
                        发送
                      </Button>
                    </Form>
                  </Space>
                )
              }
            ]}
          />
        </Card>
      )}
    </div>
  );
}
