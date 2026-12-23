import { hasRedis, listSessions, verifyAdminAuth } from '../../_lib/redis.js';

export async function onRequest(context) {
  const authed = await verifyAdminAuth(context);
  if (!authed) {
    return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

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
