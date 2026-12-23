import { hasRedis, listSessions } from '../../_lib/redis.js';

export async function onRequest(context) {
  const env = context.env || {};
  if (!hasRedis(env)) {
    return new Response(
      JSON.stringify({ ok: true, redisConfigured: false, sessions: [] }),
      { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }
  try {
    const sessions = await listSessions(env, 25);
    return new Response(
      JSON.stringify({ ok: true, redisConfigured: true, sessions }),
      { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err.message, sessions: [] }),
      { status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }
}
