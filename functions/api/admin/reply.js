import { appendSessionMessage, getSession, hasRedis, saveSession, verifyAdminAuth } from '../../_lib/redis.js';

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
  const authed = await verifyAdminAuth(context);
  if (!authed) {
    return jsonResp({ ok: false, error: 'Unauthorized' }, 401);
  }

  const env = context.env || {};
  if (!hasRedis(env)) {
    return jsonResp({ ok: false, error: 'Upstash Redis 尚未配置' }, 400);
  }

  try {
    const { sessionId, text, action } = await context.request.json();
    if (!sessionId) return jsonResp({ ok: false, error: 'Missing sessionId' }, 400);

    const sess = await getSession(env, sessionId);

    if (action === 'release') {
      sess.humanTakeover = false;
      await saveSession(env, sess);
      const res = await appendSessionMessage(env, sessionId, 'ai', '人工顾问已结束当前接待，AI小意继续为您服务 ✨');
      return jsonResp({ ok: true, humanTakeover: false, message: res?.msg || null });
    }

    if (action === 'takeover') {
      sess.humanTakeover = true;
      await saveSession(env, sess);
      return jsonResp({ ok: true, humanTakeover: true });
    }

    if (!text || typeof text !== 'string' || !text.trim()) {
      return jsonResp({ ok: false, error: 'Missing text' }, 400);
    }

    sess.humanTakeover = true;
    await saveSession(env, sess);
    const res = await appendSessionMessage(env, sessionId, 'human', text.trim());
    return jsonResp({ ok: true, humanTakeover: true, message: res?.msg || null });
  } catch (err) {
    return jsonResp({ ok: false, error: err.message }, 500);
  }
}
