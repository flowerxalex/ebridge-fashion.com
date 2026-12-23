export async function onRequest() {
  return new Response(
    JSON.stringify({ ok: true, humanTakeover: false, messages: [] }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    }
  );
}
