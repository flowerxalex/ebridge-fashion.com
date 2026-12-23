import { appendSessionMessage, getSession, hasRedis, saveSession } from '../_lib/redis.js';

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

  try {
    const body = await context.request.json();
    const { sessionId, conversationId, triggerMessage, history } = body || {};

    let sessMessages = Array.isArray(history) ? history : [];
    if (hasRedis(env) && sessionId) {
      if (triggerMessage) {
        await appendSessionMessage(env, sessionId, 'user', triggerMessage, conversationId);
      }
      const sess = await getSession(env, sessionId);
      sess.humanTakeover = true;
      await saveSession(env, sess);
      if (sess.messages && sess.messages.length) {
        sessMessages = sess.messages;
      }
    }

    if (!webhookUrl) {
      return jsonResp({ ok: true, feishuConfigured: false, feishuSent: false });
    }

    const lines = sessMessages
      .slice(-8)
      .map((item) => `${item.role === 'user' ? '👤 客户' : item.role === 'human' ? '👩🏻 人工' : '🤖 AI'}: ${item.text}`)
      .join('\n');

    const reqOrigin = new URL(context.request.url).origin;
    const adminUrl = `${reqOrigin}/admin-chat.html?session=${encodeURIComponent(sessionId || 'web_visitor')}`;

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
          },
          {
            tag: 'action',
            actions: [
              {
                tag: 'button',
                text: { tag: 'plain_text', content: '💬 手机端直接回复访客' },
                type: 'primary',
                url: adminUrl
              }
            ]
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
