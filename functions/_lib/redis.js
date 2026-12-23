export function hasRedis(env) {
  return Boolean(env && env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN);
}

async function redisCmd(env, args) {
  const url = env.UPSTASH_REDIS_REST_URL.replace(/\/+$/, '');
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.UPSTASH_REDIS_REST_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(args)
  });
  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(data.error || `Redis HTTP ${res.status}`);
  }
  return data.result;
}

export async function getSession(env, sessionId) {
  if (!hasRedis(env) || !sessionId) return null;
  const raw = await redisCmd(env, ['GET', `eb:sess:${sessionId}`]);
  if (!raw) {
    return {
      sessionId,
      conversationId: '',
      humanTakeover: false,
      messages: [],
      updatedAt: Date.now()
    };
  }
  return JSON.parse(raw);
}

export async function saveSession(env, sess) {
  if (!hasRedis(env) || !sess || !sess.sessionId) return;
  sess.updatedAt = Date.now();
  if (sess.messages.length > 100) {
    sess.messages = sess.messages.slice(-100);
  }
  await redisCmd(env, ['SET', `eb:sess:${sess.sessionId}`, JSON.stringify(sess), 'EX', '86400']);
  await redisCmd(env, ['ZADD', 'eb:sessions', String(sess.updatedAt), sess.sessionId]);
}

export async function appendSessionMessage(env, sessionId, role, text, conversationId) {
  if (!hasRedis(env) || !sessionId) return null;
  const sess = await getSession(env, sessionId);
  if (conversationId) sess.conversationId = conversationId;
  const id = await redisCmd(env, ['INCR', 'eb:msg_id']);
  const msg = { id: Number(id), role, text, ts: Date.now() };
  sess.messages.push(msg);
  await saveSession(env, sess);
  return { sess, msg };
}

export async function listSessions(env, limit = 20) {
  if (!hasRedis(env)) return [];
  const ids = await redisCmd(env, ['ZREVRANGE', 'eb:sessions', '0', String(limit - 1)]);
  if (!Array.isArray(ids) || !ids.length) return [];
  const out = [];
  for (const sid of ids) {
    const sess = await getSession(env, sid);
    if (sess && sess.messages && sess.messages.length) {
      out.push({
        sessionId: sess.sessionId,
        humanTakeover: Boolean(sess.humanTakeover),
        updatedAt: sess.updatedAt,
        lastMessage: sess.messages[sess.messages.length - 1] || null,
        messageCount: sess.messages.length
      });
    }
  }
  return out;
}
