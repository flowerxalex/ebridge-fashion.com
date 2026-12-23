const fs = require('fs');
const path = require('path');
const os = require('os');

const CONFIG_PATH = path.join(__dirname, 'coze.config.json');
const PRICE_PATH = path.join(__dirname, 'price_index.json');

function getLanIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return '';
}

let PRICE_ITEMS = [];
try {
  if (fs.existsSync(PRICE_PATH)) {
    const parsed = JSON.parse(fs.readFileSync(PRICE_PATH, 'utf8'));
    PRICE_ITEMS = Array.isArray(parsed.items) ? parsed.items : [];
  }
} catch (err) {
  console.error('Failed to load price_index.json:', err.message);
}

// In-memory live session store for real-time human takeover
const SESSIONS = new Map();
let NEXT_MSG_ID = 1;

function getOrCreateSession(sessionId) {
  const sid = sessionId || 'web_visitor';
  if (!SESSIONS.has(sid)) {
    SESSIONS.set(sid, {
      sessionId: sid,
      conversationId: '',
      humanTakeover: false,
      messages: [],
      updatedAt: Date.now()
    });
  }
  return SESSIONS.get(sid);
}

function recordMessage(sessionId, role, text, conversationId) {
  const sess = getOrCreateSession(sessionId);
  if (conversationId) sess.conversationId = conversationId;
  const msg = {
    id: NEXT_MSG_ID++,
    role,
    text,
    ts: Date.now()
  };
  sess.messages.push(msg);
  if (sess.messages.length > 100) {
    sess.messages = sess.messages.slice(-100);
  }
  sess.updatedAt = Date.now();
  return msg;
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

function findQuotesInMessage(message) {
  if (!PRICE_ITEMS.length || !message) return [];
  const tokens = String(message).match(/[A-Za-z0-9][A-Za-z0-9/_-]{2,}/g) || [];
  const hits = [];
  const seen = new Set();

  for (const tok of tokens) {
    const nq = normCode(tok);
    if (nq.length < 3) continue;
    for (const item of PRICE_ITEMS) {
      const k = normCode(item.key);
      if (k.includes(nq) && !seen.has(item.key)) {
        seen.add(item.key);
        hits.push(item);
        if (hits.length >= 5) return hits;
      }
    }
  }
  return hits;
}

function formatQuoteSummary(items) {
  return items
    .map((it) => {
      const f = it.fields || {};
      const code = String(it.key || '').replace(/#\d+$/, '');
      const comp = fieldLabel(f, ['成分', '织物', 'COMPOSITION', 'FIBER']);
      const width = fieldLabel(f, ['幅宽', 'WIDTH']);
      const gsm = fieldLabel(f, ['克重', 'G/M', 'WEIGHT', 'GSM']);
      const parts = [
        `编号：${code}${it.stock ? '（现货 IN STOCK）' : ''}`,
        `大货价：${it.price || '—'} RMB/米`,
        it.sample_price ? `米样价：${it.sample_price} RMB/米` : '',
        comp ? `成分：${comp}` : '',
        width ? `幅宽：${width}` : '',
        gsm ? `克重：${gsm}` : ''
      ].filter(Boolean);
      return parts.join(' | ');
    })
    .join('\n');
}

function loadConfig() {
  let fileCfg = {};
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      fileCfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    }
  } catch (err) {
    console.error('Failed to parse coze.config.json:', err.message);
  }

  return {
    cozeBaseUrl: (process.env.COZE_BASE_URL || fileCfg.cozeBaseUrl || 'https://api.coze.cn').replace(/\/+$/, ''),
    cozeApiToken: process.env.COZE_API_TOKEN || fileCfg.cozeApiToken || '',
    cozeBotId: process.env.COZE_BOT_ID || fileCfg.cozeBotId || '',
    cozeConsoleUrl: process.env.COZE_CONSOLE_URL || fileCfg.cozeConsoleUrl || 'https://www.coze.cn/space',
    publicBaseUrl: (process.env.PUBLIC_BASE_URL || fileCfg.publicBaseUrl || '').replace(/\/+$/, ''),
    feishuWebhookUrl: process.env.FEISHU_WEBHOOK_URL || fileCfg.feishuWebhookUrl || ''
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callCozeChat({ message, sessionId, conversationId }) {
  const cfg = loadConfig();
  const quoteHits = findQuotesInMessage(message);

  if (!cfg.cozeApiToken || !cfg.cozeBotId) {
    return {
      mode: 'demo',
      conversationId: conversationId || '',
      reply: getDemoReply(message, quoteHits)
    };
  }

  const promptMessage = quoteHits.length
    ? `用户提问：${message}\n\n[内部实时报价库匹配结果，请直接在对话框内自然回复客户：\n${formatQuoteSummary(quoteHits)}]`
    : message;

  const headers = {
    Authorization: `Bearer ${cfg.cozeApiToken}`,
    'Content-Type': 'application/json'
  };

  const url = conversationId
    ? `${cfg.cozeBaseUrl}/v3/chat?conversation_id=${encodeURIComponent(conversationId)}`
    : `${cfg.cozeBaseUrl}/v3/chat`;

  const createRes = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      bot_id: cfg.cozeBotId,
      user_id: sessionId || 'web_visitor',
      stream: false,
      auto_save_history: true,
      additional_messages: [
        {
          role: 'user',
          content: promptMessage,
          content_type: 'text'
        }
      ]
    })
  });

  const createData = await createRes.json();
  if (!createRes.ok || createData.code !== 0) {
    throw new Error(createData.msg || `Coze API error (${createRes.status})`);
  }

  const chatId = createData.data.id;
  const convId = createData.data.conversation_id;
  let status = createData.data.status;

  // Poll until Coze finishes generating the reply (max ~30s)
  for (let i = 0; i < 50 && (status === 'in_progress' || status === 'created'); i++) {
    await sleep(600);
    const retrieveRes = await fetch(
      `${cfg.cozeBaseUrl}/v3/chat/retrieve?conversation_id=${encodeURIComponent(convId)}&chat_id=${encodeURIComponent(chatId)}`,
      { headers }
    );
    const retrieveData = await retrieveRes.json();
    if (retrieveData.code === 0 && retrieveData.data) {
      status = retrieveData.data.status;
      if (status === 'failed' || status === 'canceled') {
        throw new Error(retrieveData.data.last_error?.msg || `Coze chat ${status}`);
      }
    }
  }

  const listRes = await fetch(
    `${cfg.cozeBaseUrl}/v3/chat/message/list?conversation_id=${encodeURIComponent(convId)}&chat_id=${encodeURIComponent(chatId)}`,
    { headers }
  );
  const listData = await listRes.json();
  if (listData.code !== 0 || !Array.isArray(listData.data)) {
    throw new Error(listData.msg || 'Failed to read Coze messages');
  }

  const answers = listData.data
    .filter((m) => m.role === 'assistant' && m.type === 'answer' && m.content)
    .map((m) => m.content);

  const rawReply = answers.join('\n') || '收到您的问题啦，请稍等或输入「转人工」联系我们的顾问 ✨';
  const cleanReply = rawReply.replace(/!\[[^\]]*\]\([^)]+\)/g, '').replace(/\n{3,}/g, '\n\n').trim() || '收到您的问题啦，请稍等或输入「转人工」联系我们的顾问 ✨';

  return {
    mode: 'coze',
    conversationId: convId,
    reply: cleanReply
  };
}

function getDemoReply(message, quoteHits) {
  if (quoteHits && quoteHits.length) {
    return `为您查到以下面料报价信息 💎\n\n${formatQuoteSummary(quoteHits)}\n\n如需申请米样或进一步确认货期，可以直接在这里告诉我或点击「转人工」联系飞书顾问哦 ✨`;
  }
  const m = (message || '').toLowerCase();
  if (m.includes('报价') || m.includes('价格') || m.includes('price')) {
    return '您可以直接把面料编号发给我（例如 ABATE/TF），我在对话框里就能立刻为您查询大货价、米样价、成分、幅宽与克重哦 💎';
  }
  if (m.includes('面料') || m.includes('品牌') || m.includes('合作')) {
    return 'EBRIDGE 长期与意大利及瑞士顶级面料厂商合作（如 Taiana、Texta、Menchi、Cervotessile 等），为全球服装品牌提供高端时尚面料 🌸\n\n您可以直接发我面料编号查报价，或说「转人工」通知飞书顾问～';
  }
  if (m.includes('米样') || m.includes('色卡') || m.includes('样品')) {
    return '申请色卡或米样可以直接在这里把面料编号和您的联系需求发给我，或者点击右上角「转人工」，我会立刻推送到顾问的飞书手机端 ✨';
  }
  return '收到您的消息：「' + message + '」💜\n当前网页聊天窗口已就绪，您可以直接发面料编号查报价，或者说「转人工」通知飞书顾问✨（填入 Coze Bot ID 和 Token 后即可启用完整 AI 知识库）';
}

async function sendFeishuHandoff({ sessionId, conversationId, triggerMessage, history, adminUrl }) {
  const cfg = loadConfig();
  if (!cfg.feishuWebhookUrl) {
    return { feishuConfigured: false, feishuSent: false };
  }

  const lines = (Array.isArray(history) ? history : [])
    .slice(-8)
    .map((item) => `${item.role === 'user' ? '👤 客户' : item.role === 'human' ? '👩‍💼 人工' : '🤖 AI'}: ${item.text}`)
    .join('\n');

  const now = new Date().toLocaleString('zh-CN', { hour12: false });

  const actions = [];
  if (adminUrl) {
    actions.push({
      tag: 'button',
      text: { tag: 'plain_text', content: '💬 手机端直接回复访客' },
      type: 'primary',
      url: adminUrl
    });
  }
  actions.push({
    tag: 'button',
    text: { tag: 'plain_text', content: '打开 Coze 后台' },
    type: 'default',
    url: cfg.cozeConsoleUrl
  });

  const payload = {
    msg_type: 'interactive',
    card: {
      header: {
        template: 'purple',
        title: {
          tag: 'plain_text',
          content: '🔔 EBRIDGE 官网客户请求转人工'
        }
      },
      elements: [
        {
          tag: 'div',
          text: {
            tag: 'lark_md',
            content:
              `**触发消息**：${triggerMessage || '转人工'}\n` +
              `**时间**：${now}\n` +
              `**会话 ID**：\`${sessionId || 'unknown'}\`` +
              (conversationId ? `\n**Coze 对话 ID**：\`${conversationId}\`` : '')
          }
        },
        { tag: 'hr' },
        {
          tag: 'div',
          text: {
            tag: 'lark_md',
            content: `**最近对话记录**：\n${lines || '（暂无历史消息）'}`
          }
        },
        {
          tag: 'action',
          actions
        }
      ]
    }
  };

  const res = await fetch(cfg.feishuWebhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  const data = await res.json().catch(() => ({}));
  const ok = res.ok && (data.code === 0 || data.StatusCode === 0);
  if (!ok) {
    throw new Error(data.msg || data.StatusMessage || `Feishu webhook error (${res.status})`);
  }

  return { feishuConfigured: true, feishuSent: true };
}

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

function shouldAutoHandoffFromReply(replyText) {
  if (!replyText) return false;
  return AI_HANDOFF_REPLY_HINTS.some((kw) => replyText.includes(kw));
}

function getAdminSessionUrl(req, sessionId) {
  const cfg = loadConfig();
  const q = `?session=${encodeURIComponent(sessionId || 'web_visitor')}`;
  if (cfg.publicBaseUrl) {
    return `${cfg.publicBaseUrl}/admin-chat.html${q}`;
  }
  let host = req.get('host') || '';
  if (!host) return '';
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) {
    const lanIp = getLanIp();
    if (lanIp) {
      host = host.replace(/^(localhost|127\.0\.0\.1)/i, lanIp);
    }
  }
  const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
  return `${proto}://${host}/admin-chat.html${q}`;
}

module.exports = function registerCozeRoutes(app) {
  app.get('/api/chat/status', (req, res) => {
    const cfg = loadConfig();
    res.json({
      ok: true,
      cozeConfigured: Boolean(cfg.cozeApiToken && cfg.cozeBotId),
      feishuConfigured: Boolean(cfg.feishuWebhookUrl)
    });
  });

  app.get('/api/chat/poll', (req, res) => {
    const sessionId = String(req.query.sessionId || '');
    const afterId = Number(req.query.afterId || 0);
    if (!sessionId) {
      return res.json({ ok: true, humanTakeover: false, messages: [] });
    }
    const sess = getOrCreateSession(sessionId);
    const messages = sess.messages.filter((m) => m.id > afterId);
    res.json({
      ok: true,
      humanTakeover: sess.humanTakeover,
      messages
    });
  });

  app.post('/api/chat', async (req, res) => {
    try {
      const { message, sessionId, conversationId, history } = req.body || {};
      if (!message || typeof message !== 'string') {
        return res.status(400).json({ ok: false, error: 'Missing message' });
      }

      const sess = getOrCreateSession(sessionId);
      recordMessage(sessionId, 'user', message, conversationId);

      // If human agent has taken over, pause AI replies so human & visitor chat directly
      if (sess.humanTakeover) {
        return res.json({
          ok: true,
          mode: 'human',
          waitingForHuman: true,
          conversationId: sess.conversationId || conversationId || '',
          reply: null
        });
      }

      const result = await callCozeChat({ message, sessionId, conversationId });
      recordMessage(sessionId, 'ai', result.reply, result.conversationId || conversationId);
      let feishuAutoTriggered = false;

      if (shouldAutoHandoffFromReply(result.reply)) {
        try {
          const combinedHistory = [
            ...(Array.isArray(history) ? history : []),
            { role: 'ai', text: result.reply }
          ];
          const handoffRes = await sendFeishuHandoff({
            sessionId,
            conversationId: result.conversationId || conversationId,
            triggerMessage: message,
            history: combinedHistory,
            adminUrl: getAdminSessionUrl(req, sessionId)
          });
          feishuAutoTriggered = Boolean(handoffRes.feishuSent);
        } catch (handoffErr) {
          console.error('[/api/chat auto-handoff] error:', handoffErr.message);
        }
      }

      res.json({ ok: true, ...result, feishuAutoTriggered });
    } catch (err) {
      console.error('[/api/chat] error:', err.message);
      res.status(500).json({
        ok: false,
        reply: 'AI 客服暂时遇到一点网络波动，您可以点击右上角「转人工」直接通知飞书顾问 💜'
      });
    }
  });

  app.post('/api/handoff', async (req, res) => {
    try {
      const { sessionId, conversationId, triggerMessage, history } = req.body || {};
      const sess = getOrCreateSession(sessionId);
      if (triggerMessage) {
        recordMessage(sessionId, 'user', triggerMessage, conversationId);
      }
      sess.humanTakeover = true;
      const result = await sendFeishuHandoff({
        sessionId,
        conversationId,
        triggerMessage,
        history: history && history.length ? history : sess.messages,
        adminUrl: getAdminSessionUrl(req, sessionId)
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      console.error('[/api/handoff] error:', err.message);
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // Mobile/Desktop Human Takeover Admin APIs
  app.get('/api/admin/sessions', (req, res) => {
    const list = Array.from(SESSIONS.values())
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((s) => ({
        sessionId: s.sessionId,
        humanTakeover: s.humanTakeover,
        updatedAt: s.updatedAt,
        lastMessage: s.messages[s.messages.length - 1] || null,
        messageCount: s.messages.length
      }));
    res.json({ ok: true, sessions: list });
  });

  app.post('/api/admin/reply', (req, res) => {
    const { sessionId, text, action } = req.body || {};
    if (!sessionId) {
      return res.status(400).json({ ok: false, error: 'Missing sessionId' });
    }
    const sess = getOrCreateSession(sessionId);

    if (action === 'release') {
      sess.humanTakeover = false;
      const msg = recordMessage(sessionId, 'ai', '人工顾问已结束当前接待，AI小意继续为您服务 ✨');
      return res.json({ ok: true, humanTakeover: false, message: msg });
    }

    if (action === 'takeover') {
      sess.humanTakeover = true;
      return res.json({ ok: true, humanTakeover: true });
    }

    if (!text || typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ ok: false, error: 'Missing text' });
    }
    sess.humanTakeover = true;
    const msg = recordMessage(sessionId, 'human', text.trim());
    res.json({ ok: true, humanTakeover: true, message: msg });
  });
};
