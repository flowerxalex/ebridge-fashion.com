import { hasRedis } from '../../_lib/redis.js';

export async function onRequest(context) {
  const env = context.env || {};
  return new Response(
    JSON.stringify({
      ok: true,
      runtime: 'edgeone-functions',
      cozeConfigured: Boolean(env.COZE_API_TOKEN && env.COZE_BOT_ID),
      feishuConfigured: Boolean(env.FEISHU_WEBHOOK_URL),
      redisConfigured: hasRedis(env)
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    }
  );
}
