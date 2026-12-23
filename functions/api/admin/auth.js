import { createAdminToken, getExpectedPin, verifyAdminAuth } from '../../_lib/redis.js';

function jsonResp(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}

export async function onRequest(context) {
  const env = context.env || {};
  if (context.request.method === 'GET') {
    const authed = await verifyAdminAuth(context);
    return jsonResp({ ok: true, authenticated: authed });
  }

  if (context.request.method !== 'POST') {
    return jsonResp({ ok: false, error: 'Method Not Allowed' }, 405);
  }

  try {
    const { pin } = await context.request.json();
    if (!pin || String(pin).trim() !== getExpectedPin(env)) {
      return jsonResp({ ok: false, error: '密码错误，请重试' }, 401);
    }
    const token = await createAdminToken(env);
    return jsonResp({ ok: true, token });
  } catch (err) {
    return jsonResp({ ok: false, error: err.message }, 400);
  }
}
