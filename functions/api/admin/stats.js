import { getHotFabrics, hasRedis, verifyAdminAuth } from '../../_lib/redis.js';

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
    return new Response(JSON.stringify({ ok: true, hotFabrics: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  const hotFabrics = await getHotFabrics(env, 10);
  return new Response(JSON.stringify({ ok: true, hotFabrics }), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}
