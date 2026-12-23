(function () {
  const STORAGE_KEY = 'ebridge_ai_chat_v1';
  const HANDOFF_KEYWORDS = ['转人工', '人工客服', '人工', '找客服', '真人客服', '真人', '联系人工', '下单', 'human', 'agent'];
  const SAMPLE_HANDOFF_KEYWORDS = ['下米样', '订米样', '买米样', '要米样', '寄米样', '申请米样', '申请面料色卡', '申请色卡', '要色卡', '寄色卡', '订色卡', '下样', 'sample order'];

  const fab = document.getElementById('ebAiFab');
  const panel = document.getElementById('ebChatPanel');
  const closeBtn = document.getElementById('ebChatClose');
  const handoffBtn = document.getElementById('ebHandoffBtn');
  const bodyEl = document.getElementById('ebChatBody');
  const statusBar = document.getElementById('ebStatusBar');
  const inputEl = document.getElementById('ebChatInput');
  const sendBtn = document.getElementById('ebSendBtn');
  const chipsWrap = document.getElementById('ebQuickChips');

  if (!fab || !panel) return;

  let state = loadState();
  let isSending = false;
  let lastPollId = Number(state.lastPollId || 0);
  let pollTimer = null;

  function loadState() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || 'null');
      if (saved && Array.isArray(saved.messages) && saved.sessionId) {
        return saved;
      }
    } catch (_) {}
    return {
      sessionId: 'eb_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now(),
      conversationId: '',
      handedOff: false,
      lastPollId: 0,
      messages: [
        {
          role: 'ai',
          text: '你好呀 ✨ 我是 EBRIDGE 智能面料顾问「AI小意」～\n无论是意大利/瑞士高端面料咨询、报价查询，还是需要帮您转接飞书人工客服，都可以随时告诉我哦 💜'
        }
      ]
    };
  }

  function saveState() {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function renderMessages() {
    bodyEl.innerHTML = '';
    state.messages.forEach((m) => appendBubbleElement(m.role, m.text));
    if (state.handedOff) {
      statusBar.classList.add('show');
    }
    scrollToBottom();
  }

  function appendBubbleElement(role, text) {
    const row = document.createElement('div');
    row.className = `eb-msg-row ${role}`;

    if (role === 'ai' || role === 'human') {
      const avatar = document.createElement('div');
      avatar.className = 'eb-msg-mini-avatar' + (role === 'human' ? ' human' : '');
      avatar.textContent = role === 'human' ? '👩🏻' : '✨';
      row.appendChild(avatar);
    }

    const bubble = document.createElement('div');
    bubble.className = 'eb-bubble';
    if (role === 'human') {
      const tag = document.createElement('div');
      tag.className = 'eb-human-tag';
      tag.textContent = '真人顾问';
      bubble.appendChild(tag);
      const content = document.createElement('div');
      content.textContent = text;
      bubble.appendChild(content);
    } else {
      bubble.textContent = text;
    }
    row.appendChild(bubble);

    bodyEl.appendChild(row);
    return row;
  }

  function showTyping() {
    const row = document.createElement('div');
    row.className = 'eb-msg-row ai';
    row.id = 'ebTypingRow';

    const avatar = document.createElement('div');
    avatar.className = 'eb-msg-mini-avatar';
    avatar.textContent = '✨';

    const bubble = document.createElement('div');
    bubble.className = 'eb-bubble';
    bubble.innerHTML = '<div class="eb-typing"><span></span><span></span><span></span></div>';

    row.appendChild(avatar);
    row.appendChild(bubble);
    bodyEl.appendChild(row);
    scrollToBottom();
  }

  function hideTyping() {
    const el = document.getElementById('ebTypingRow');
    if (el) el.remove();
  }

  function scrollToBottom() {
    bodyEl.scrollTop = bodyEl.scrollHeight;
  }

  function openPanel() {
    panel.classList.add('open');
    fab.classList.add('hidden');
    startPolling();
    setTimeout(() => inputEl && inputEl.focus(), 220);
  }

  function closePanel() {
    panel.classList.remove('open');
    fab.classList.remove('hidden');
  }

  async function pollServerMessages() {
    try {
      const res = await fetch(
        `/api/chat/poll?sessionId=${encodeURIComponent(state.sessionId)}&afterId=${lastPollId}`
      );
      const data = await res.json();
      if (!data.ok || !Array.isArray(data.messages)) return;

      let added = false;
      data.messages.forEach((m) => {
        if (m.id > lastPollId) {
          lastPollId = m.id;
          state.lastPollId = lastPollId;
        }
        if (m.role === 'human') {
          const already = state.messages.some((x) => x.serverId === m.id);
          if (!already) {
            state.messages.push({ role: 'human', text: m.text, serverId: m.id });
            appendBubbleElement('human', m.text);
            statusBar.classList.add('show');
            state.handedOff = true;
            added = true;
          }
        }
      });
      if (added) {
        saveState();
        scrollToBottom();
      }
    } catch (_) {}
  }

  function startPolling() {
    if (pollTimer) return;
    pollServerMessages();
    pollTimer = setInterval(pollServerMessages, 2500);
  }

  function isSampleOrder(text) {
    const lower = text.toLowerCase();
    return SAMPLE_HANDOFF_KEYWORDS.some((kw) => lower.includes(kw));
  }

  function needsHandoff(text) {
    const lower = text.toLowerCase();
    return HANDOFF_KEYWORDS.some((kw) => lower.includes(kw)) || isSampleOrder(text);
  }

  async function triggerHandoff(reasonText) {
    statusBar.classList.add('show');
    state.handedOff = true;
    saveState();

    try {
      const res = await fetch('/api/handoff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: state.sessionId,
          conversationId: state.conversationId,
          triggerMessage: reasonText,
          history: state.messages.slice(-10)
        })
      });
      const data = await res.json();
      if (data.ok && data.feishuSent) {
        return '已为您通知飞书人工客服 🔔\n如果下米样，物品贵重，您可加我们  WX：Nicolas0012  可以更好的做账单给您核对 。';
      }
      if (data.ok && !data.feishuConfigured) {
        return '如果下米样，物品贵重，您可加我们  WX：Nicolas0012  可以更好的做账单给您核对 。\n（提示：飞书 Webhook 尚未配置）';
      }
      return '已为您记录转人工请求，我们的客服团队会尽快与您联系 ✨';
    } catch (_) {
      return '网络好像开小差了，请稍后再试或点击右下角微信图标直接联系我们 💜';
    }
  }

  async function sendMessage(rawText) {
    const text = (rawText !== undefined ? rawText : inputEl.value).trim();
    if (!text || isSending) return;

    isSending = true;
    sendBtn.disabled = true;
    if (rawText === undefined) {
      inputEl.value = '';
      inputEl.style.height = 'auto';
    }

    state.messages.push({ role: 'user', text });
    saveState();
    appendBubbleElement('user', text);
    scrollToBottom();
    showTyping();

    try {
      if (needsHandoff(text)) {
        const handoffReply = await triggerHandoff(text);
        hideTyping();
        state.messages.push({ role: 'ai', text: handoffReply });
        saveState();
        appendBubbleElement('ai', handoffReply);
        scrollToBottom();
        return;
      }

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: state.sessionId,
          conversationId: state.conversationId,
          message: text,
          history: state.messages.slice(-10)
        })
      });

      const data = await res.json();
      hideTyping();

      if (data.conversationId) {
        state.conversationId = data.conversationId;
      }

      if (data.feishuAutoTriggered) {
        statusBar.classList.add('show');
        state.handedOff = true;
      }

      if (data.waitingForHuman) {
        saveState();
        scrollToBottom();
        return;
      }

      const rawReply = data.reply || '抱歉，我刚刚走神了一下，您可以再说一遍吗？✨';
      const reply = rawReply.replace(/!\[[^\]]*\]\([^)]+\)/g, '').replace(/\n{3,}/g, '\n\n').trim() || '抱歉，我刚刚走神了一下，您可以再说一遍吗？✨';
      state.messages.push({ role: 'ai', text: reply });
      saveState();
      appendBubbleElement('ai', reply);
      scrollToBottom();
    } catch (_) {
      hideTyping();
      const errText = '连接客服服务时遇到一点小问题，您可以点击右上角「转人工」或稍后重试 💜';
      state.messages.push({ role: 'ai', text: errText });
      saveState();
      appendBubbleElement('ai', errText);
      scrollToBottom();
    } finally {
      isSending = false;
      sendBtn.disabled = false;
      inputEl.focus();
    }
  }

  fab.addEventListener('click', openPanel);
  closeBtn.addEventListener('click', closePanel);

  handoffBtn.addEventListener('click', () => {
    sendMessage('转人工客服');
  });

  sendBtn.addEventListener('click', () => sendMessage());

  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  inputEl.addEventListener('input', () => {
    inputEl.style.height = 'auto';
    inputEl.style.height = Math.min(inputEl.scrollHeight, 96) + 'px';
  });

  if (chipsWrap) {
    chipsWrap.addEventListener('click', (e) => {
      const btn = e.target.closest('.eb-chip');
      if (!btn) return;
      const msg = btn.getAttribute('data-msg');
      if (msg) sendMessage(msg);
    });
  }

  renderMessages();
  startPolling();
})();
