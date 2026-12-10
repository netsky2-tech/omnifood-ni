const ALLOWED_TYPES = new Set([
  'page_view',
  'whatsapp_click',
  'demo_cta_click',
  'demo_form_submit',
]);

function clean(value, maxLen) {
  if (value == null) return null;
  const s = String(value).trim();
  return s ? s.slice(0, maxLen) : null;
}

export async function onRequestPost(context) {
  try {
    const db = context.env?.DB;
    if (!db) {
      return new Response(null, { status: 204 });
    }
    const body = await context.request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return new Response(JSON.stringify({ ok: false }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      });
    }
    const eventType = clean(body.event_type, 40);
    const path = clean(body.path, 200);
    if (!eventType || !ALLOWED_TYPES.has(eventType) || !path) {
      return new Response(JSON.stringify({ ok: false }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      });
    }
    const country = clean(context.request.cf?.country, 8) || 'XX';

    await db
      .prepare(
        `INSERT INTO web_events (
          event_type, path, referrer, utm_source, utm_medium, utm_campaign, cta_label, device_type, country
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        eventType,
        path,
        clean(body.referrer, 300),
        clean(body.utm_source, 80),
        clean(body.utm_medium, 80),
        clean(body.utm_campaign, 120),
        clean(body.cta_label, 120),
        clean(body.device_type, 24),
        country,
      )
      .run();

    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 204 });
  }
}
