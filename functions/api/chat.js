import { appendSessionMessage, getSession, hasRedis, recordFabricInquiry, saveSession } from '../_lib/redis.js';

const AI_HANDOFF_REPLY_HINTS = [
  '通知飞书',
  '飞书人工',
  '人工客服',
  '转接人工',
  '专员和您对接',
  '专员与您对接',
  '专员对接',
  '专员联系',
  '人工跟进',
  '信息核对',
  '付款及寄送',
  '完成登记'
];

function jsonResp(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}

function normCode(s) {
  return String(s || '').toUpperCase().replace(/\s+/g, '').trim();
}

function fieldLabel(f, hints) {
  for (const k in (f || {})) {
    const up = k.toUpperCase().replace(/\s+/g, '');
    if (hints.some((h) => up.includes(h))) return f[k];
  }
  return '';
}

async function findQuotesInMessage(message, requestUrl) {
  const tokens = String(message || '').match(/[A-Za-z0-9][A-Za-z0-9/_-]{2,}/g) || [];
  if (!tokens.length) return [];

  try {
    const priceUrl = new URL('/price_index.json', requestUrl).toString();
    const res = await fetch(priceUrl);
    if (!res.ok) return [];
    const parsed = await res.json();
    const items = Array.isArray(parsed.items) ? parsed.items : [];
    const hits = [];
    const seen = new Set();

    for (const tok of tokens) {
      const nq = normCode(tok);
      if (nq.length < 3) continue;
      for (const item of items) {
        const k = normCode(item.key);
        if (k.includes(nq) && !seen.has(item.key)) {
          seen.add(item.key);
          hits.push(item);
          if (hits.length >= 5) return hits;
        }
      }
    }
    return hits;
  } catch (_) {
    return [];
  }
}

function formatQuoteSummary(items) {
  return items
    .map((it) => {
      const f = it.fields || {};
      const code = String(it.key || '').replace(/#\d+$/, '');
      const comp = fieldLabel(f, ['成分', '织物', 'COMPOSITION', 'FIBER']);
      const width = fieldLabel(f, ['幅宽', 'WIDTH']);
      const gsm = fieldLabel(f, ['克重', 'G/M', 'WEIGHT', 'GSM']);
      return [
        `编号：${code}${it.stock ? '（现货 IN STOCK）' : ''}`,
        `大货价：${it.price || '—'} RMB/米`,
        it.sample_price ? `米样价：${it.sample_price} RMB/米` : '',
        comp ? `成分：${comp}` : '',
        width ? `幅宽：${width}` : '',
        gsm ? `克重：${gsm}` : ''
      ]
        .filter(Boolean)
        .join(' | ');
    })
    .join('\n');
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function sendFeishu(env, { sessionId, conversationId, triggerMessage, history, adminUrl }) {
  if (!env.FEISHU_WEBHOOK_URL) return false;
  const lines = (Array.isArray(history) ? history : [])
    .slice(-8)
    .map((item) => `${item.role === 'user' ? '👤 客户' : item.role === 'human' ? '👩🏻 人工' : '🤖 AI'}: ${item.text}`)
    .join('\n');

  const actions = [];
  if (adminUrl) {
    actions.push({
      tag: 'button',
      text: { tag: 'plain_text', content: '💬 手机端直接回复访客' },
      type: 'primary',
      url: adminUrl
    });
  }

  const elements = [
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
  ];
  if (actions.length) {
    elements.push({ tag: 'action', actions });
  }

  const payload = {
    msg_type: 'interactive',
    card: {
      header: {
        template: 'purple',
        title: { tag: 'plain_text', content: '🔔 EBRIDGE 官网客户请求转人工' }
      },
      elements
    }
  };

  const res = await fetch(env.FEISHU_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json().catch(() => ({}));
  return res.ok && (data.code === 0 || data.StatusCode === 0);
}

async function callCozeStreaming({ baseUrl, token, botId, sessionId, conversationId, promptMessage }) {
  const createUrl = conversationId
    ? `${baseUrl}/v3/chat?conversation_id=${encodeURIComponent(conversationId)}`
    : `${baseUrl}/v3/chat`;

  const res = await fetch(createUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'text/event-stream'
    },
    body: JSON.stringify({
      bot_id: botId,
      user_id: sessionId || 'web_visitor',
      stream: true,
      auto_save_history: true,
      additional_messages: [{ role: 'user', content: promptMessage, content_type: 'text' }]
    })
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Coze HTTP ${res.status}: ${errText.slice(0, 120)}`);
  }

  let raw = '';
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
  } else {
    raw = await res.text();
  }

  if (raw.trim().startsWith('{')) {
    const errObj = JSON.parse(raw);
    if (errObj.code && errObj.code !== 0) {
      throw new Error(`Coze code ${errObj.code}: ${errObj.msg || ''}`);
    }
  }

  let convId = conversationId || '';
  let deltaText = '';
  let completedText = '';
  let currentEvent = '';

  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith('event:')) {
      currentEvent = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]' || dataStr === '"[DONE]"') continue;
      try {
        const obj = JSON.parse(dataStr);
        if (obj.conversation_id) convId = obj.conversation_id;
        if (currentEvent === 'conversation.message.delta' && obj.role === 'assistant' && obj.type === 'answer' && obj.content) {
          deltaText += obj.content;
        } else if (currentEvent === 'conversation.message.completed' && obj.role === 'assistant' && obj.type === 'answer' && obj.content) {
          completedText = obj.content;
        } else if (currentEvent === 'error' || currentEvent === 'conversation.chat.failed') {
          throw new Error(obj.msg || obj.last_error?.msg || 'Coze stream failed');
        }
      } catch (e) {
        if (e.message && e.message.includes('Coze stream failed')) throw e;
      }
    }
  }

  const rawReply = completedText || deltaText || '收到您的问题啦，请稍等或输入「转人工」联系我们的顾问 ✨';
  const reply = rawReply.replace(/!\[[^\]]*\]\([^)]+\)/g, '').replace(/\n{3,}/g, '\n\n').trim() || '收到您的问题啦，请稍等或输入「转人工」联系我们的顾问 ✨';
  return { convId, reply, rawEmpty: !raw.trim() };
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') {
    return jsonResp({ ok: false, error: 'Method Not Allowed' }, 405);
  }

  const env = context.env || {};
  try {
    const body = await context.request.json();
    const { message, sessionId, conversationId, history } = body || {};
    if (!message || typeof message !== 'string') {
      return jsonResp({ ok: false, error: 'Missing message' }, 400);
    }

    const token = env.COZE_API_TOKEN || '';
    const botId = env.COZE_BOT_ID || '';
    const baseUrl = (env.COZE_BASE_URL || 'https://api.coze.cn').replace(/\/+$/, '');
    const reqOrigin = new URL(context.request.url).origin;
    const adminUrl = `${reqOrigin}/admin-chat.html?session=${encodeURIComponent(sessionId || 'web_visitor')}`;

    if (hasRedis(env) && sessionId) {
      const existing = await getSession(env, sessionId);
      await appendSessionMessage(env, sessionId, 'user', message, conversationId);
      if (existing && existing.humanTakeover) {
        return jsonResp({
          ok: true,
          mode: 'human',
          waitingForHuman: true,
          conversationId: existing.conversationId || conversationId || '',
          reply: null
        });
      }
    }

    const quoteHits = await findQuotesInMessage(message, context.request.url);
    if (hasRedis(env) && quoteHits.length) {
      await Promise.all(quoteHits.map((it) => recordFabricInquiry(env, it.key).catch(() => {})));
    }

    if (!token || !botId) {
      return jsonResp({
        ok: true,
        mode: 'demo',
        conversationId: '',
        reply: quoteHits.length
          ? `为您查到以下面料报价信息 💎\n\n${formatQuoteSummary(quoteHits)}\n\n如果下米样，物品贵重，您可加我们  WX：Nicolas0012  可以更好的做账单给您核对 。`
          : '请在 EdgeOne Pages 环境变量中配置 COZE_API_TOKEN 和 COZE_BOT_ID 后即可启用 AI小意 ✨'
      });
    }

    const promptMessage = quoteHits.length
      ? `用户提问：${message}\n\n[内部实时报价库匹配结果，请直接在对话框内自然回复客户：\n${formatQuoteSummary(quoteHits)}]`
      : message;

    const { convId, reply } = await callCozeStreaming({
      baseUrl,
      token,
      botId,
      sessionId,
      conversationId,
      promptMessage
    });

    if (hasRedis(env) && sessionId) {
      await appendSessionMessage(env, sessionId, 'ai', reply, convId);
    }

    let feishuAutoTriggered = false;
    if (AI_HANDOFF_REPLY_HINTS.some((kw) => reply.includes(kw))) {
      if (hasRedis(env) && sessionId) {
        const sess = await getSession(env, sessionId);
        sess.humanTakeover = true;
        await saveSession(env, sess);
      }
      feishuAutoTriggered = await sendFeishu(env, {
        sessionId,
        conversationId: convId,
        triggerMessage: message,
        history: [...(Array.isArray(history) ? history : []), { role: 'ai', text: reply }],
        adminUrl
      }).catch(() => false);
    }

    return jsonResp({ ok: true, mode: 'coze', conversationId: convId, reply, feishuAutoTriggered });
  } catch (err) {
    return jsonResp({
      ok: false,
      debugError: err.message,
      reply: 'AI 客服暂时遇到一点网络波动，您可以点击右上角「转人工」直接通知飞书顾问 💜'
    }, 500);
  }
}
