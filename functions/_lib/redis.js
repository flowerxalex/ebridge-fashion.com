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

export async function recordFabricInquiry(env, code) {
  if (!hasRedis(env) || !code) return;
  const clean = String(code).replace(/#\d+$/, '').trim();
  if (!clean) return;
  await redisCmd(env, ['ZINCRBY', 'eb:hot_fabrics', '1', clean]);
}

export async function getHotFabrics(env, limit = 10) {
  if (!hasRedis(env)) return [];
  const raw = await redisCmd(env, ['ZREVRANGE', 'eb:hot_fabrics', '0', String(limit - 1), 'WITHSCORES']);
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (let i = 0; i < raw.length; i += 2) {
    out.push({ code: raw[i], count: Number(raw[i + 1] || 0) });
  }
  return out;
}

export function getExpectedPin(env) {
  return String((env && env.ADMIN_PIN) || '8888');
}

export async function createAdminToken(env) {
  const token = crypto.randomUUID().replace(/-/g, '');
  if (hasRedis(env)) {
    await redisCmd(env, ['SET', `eb:admin_tok:${token}`, '1', 'EX', '604800']);
  }
  return token;
}

export async function verifyAdminAuth(context) {
  const env = context.env || {};
  const auth = context.request.headers.get('authorization') || '';
  const xTok = context.request.headers.get('x-admin-token') || '';
  const token = (auth.startsWith('Bearer ') ? auth.slice(7).trim() : xTok.trim());
  if (!token) return false;
  if (hasRedis(env)) {
    const val = await redisCmd(env, ['GET', `eb:admin_tok:${token}`]);
    return val === '1';
  }
  return token === getExpectedPin(env);
}
