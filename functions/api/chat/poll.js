import { getSession, hasRedis } from '../../_lib/redis.js';

export async function onRequest(context) {
  const env = context.env || {};
  const url = new URL(context.request.url);
  const sessionId = url.searchParams.get('sessionId') || '';
  const afterId = Number(url.searchParams.get('afterId') || 0);

  if (!hasRedis(env) || !sessionId) {
    return new Response(
      JSON.stringify({ ok: true, humanTakeover: false, messages: [] }),
      { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }

  try {
    const sess = await getSession(env, sessionId);
    const messages = (sess?.messages || []).filter((m) => m.id > afterId);
    return new Response(
      JSON.stringify({
        ok: true,
        humanTakeover: Boolean(sess?.humanTakeover),
        messages
      }),
      { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, humanTakeover: false, messages: [], error: err.message }),
      { status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }
}
