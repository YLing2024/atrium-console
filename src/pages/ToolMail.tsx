/**
 * `/tools/mail` 独立发信页：填写收件人、可选抄送、主题与正文，由服务端用已配置的
 * 邮箱发出。
 *
 * props：无。页面只能通过 `/tools/mail` 直接访问或从工具导航页进入，不依赖先打开
 * `/tools`，刷新与收藏都能落在同一页。
 *
 * 数据来源：`GET /api/admin/tools` 读取 `mail` 工具的 `configured`（未配置时禁用
 * 表单并提示），提交走 `POST /api/admin/tools/mail/send`。表单内容只存在组件与
 * Form 实例里，不写本地存储；成功后清空表单，失败保留输入便于修改重发。
 */
import { useEffect, useState } from 'react';
import { Alert, App, Button, Form, Input, Skeleton, Space, Typography } from 'antd';
import { getTools, sendMail } from '../api';
import { navigate } from '../router';

/** 发信表单字段；cc 可留空，提交时统一转成空串。 */
interface MailFormValues {
  to: string;
  cc?: string;
  subject: string;
  body: string;
}

export default function ToolMail() {
  const { message } = App.useApp();
  const [form] = Form.useForm<MailFormValues>();
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [loadError, setLoadError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [sending, setSending] = useState(false);

  // 直接从地址栏进入时也要知道是否可用；读不到清单时显示加载失败，不假装可发。
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const tools = await getTools();
        if (alive) setConfigured(Boolean(tools.find((item) => item.id === 'mail')?.configured));
      } catch (e) {
        if (alive) setLoadError((e as Error).message);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function handleFinish(values: MailFormValues) {
    if (sending) return;
    setSending(true);
    setSubmitError('');
    try {
      await sendMail({
        to: values.to.trim(),
        cc: (values.cc ?? '').trim(),
        subject: values.subject.trim(),
        body: values.body
      });
      form.resetFields();
      message.success('邮件已发送');
    } catch (e) {
      // 保留当前输入，错误信息直接使用后端返回的 error。
      setSubmitError((e as Error).message || '发送失败');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="tool-page">
      <Button type="link" className="tool-back" onClick={() => navigate('/tools')}>
        ‹ 工具
      </Button>

      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <Typography.Title level={4} style={{ margin: 0 }}>
          发邮件
        </Typography.Title>

        {loadError ? (
          <Alert type="error" showIcon message={loadError} />
        ) : configured === null ? (
          <Skeleton active paragraph={{ rows: 5 }} />
        ) : (
          <>
            {!configured && <Alert type="warning" showIcon message="邮件发送未配置" />}
            {submitError && <Alert type="error" showIcon message={submitError} />}

            <Form<MailFormValues>
              name="mail"
              form={form}
              layout="vertical"
              className="tool-page-form"
              style={{ maxWidth: 640 }}
              disabled={!configured || sending}
              onFinish={handleFinish}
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
                htmlType="submit"
                loading={sending}
                disabled={!configured || sending}
              >
                发送
              </Button>
            </Form>
          </>
        )}
      </Space>
    </div>
  );
}
