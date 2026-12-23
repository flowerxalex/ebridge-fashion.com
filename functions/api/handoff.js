function jsonResp(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') {
    return jsonResp({ ok: false, error: 'Method Not Allowed' }, 405);
  }

  const env = context.env || {};
  const webhookUrl = env.FEISHU_WEBHOOK_URL || '';
  if (!webhookUrl) {
    return jsonResp({ ok: true, feishuConfigured: false, feishuSent: false });
  }

  try {
    const body = await context.request.json();
    const { sessionId, conversationId, triggerMessage, history } = body || {};

    const lines = (Array.isArray(history) ? history : [])
      .slice(-8)
      .map((item) => `${item.role === 'user' ? '👤 客户' : '🤖 AI'}: ${item.text}`)
      .join('\n');

    const payload = {
      msg_type: 'interactive',
      card: {
        header: {
          template: 'purple',
          title: { tag: 'plain_text', content: '🔔 EBRIDGE 官网客户请求转人工' }
        },
        elements: [
          {
            tag: 'div',
            text: {
              tag: 'lark_md',
              content:
                `**触发消息**：${triggerMessage || '转人工'}\n` +
                `**会话 ID**：\`${sessionId || 'unknown'}\`` +
                (conversationId ? `\n**Coze 对话 ID**：\`${conversationId}\`` : '')
            }
          },
          { tag: 'hr' },
          {
            tag: 'div',
            text: { tag: 'lark_md', content: `**最近对话记录**：\n${lines || '（暂无历史消息）'}` }
          }
        ]
      }
    };

    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    const ok = res.ok && (data.code === 0 || data.StatusCode === 0);
    if (!ok) {
      throw new Error(data.msg || data.StatusMessage || `Feishu webhook error (${res.status})`);
    }

    return jsonResp({ ok: true, feishuConfigured: true, feishuSent: true });
  } catch (err) {
    return jsonResp({ ok: false, error: err.message }, 500);
  }
}
