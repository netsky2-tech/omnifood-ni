function clean(value, maxLen) {
  if (value == null) return null;
  const s = String(value).trim();
  return s ? s.slice(0, maxLen) : null;
}

export async function onRequestPost(context) {
  try {
    const db = context.env?.DB;
    if (!db) {
      return new Response(JSON.stringify({ ok: false, error: 'db_unavailable' }), {
        status: 503,
        headers: { 'content-type': 'application/json' },
      });
    }
    const body = await context.request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return new Response(JSON.stringify({ ok: false, error: 'invalid_json' }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      });
    }

    const businessName = clean(body.businessName, 160);
    const contactName = clean(body.contactName, 160);
    const contactPhone = clean(body.contactPhone, 60);

    if (!contactName && !contactPhone && !businessName) {
      return new Response(JSON.stringify({ ok: false, error: 'missing_contact' }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      });
    }

    const extraJson = body.extra && typeof body.extra === 'object'
      ? clean(JSON.stringify(body.extra), 1000)
      : null;
    const country = clean(context.request.cf?.country, 8) || 'XX';

    await db
      .prepare(
        `INSERT INTO demo_leads (
          business_name, business_type, terminal_count, demo_priority,
          contact_name, contact_phone, contact_email, extra_json,
          source_path, referrer, utm_source, utm_medium, utm_campaign, country
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        businessName,
        clean(body.businessType, 80),
        clean(body.terminalCount, 60),
        clean(body.demoPriority, 160),
        contactName,
        contactPhone,
        clean(body.contactEmail, 160),
        extraJson,
        clean(body.sourcePath, 200),
        clean(body.referrer, 300),
        clean(body.utm_source, 80),
        clean(body.utm_medium, 80),
        clean(body.utm_campaign, 120),
        country,
      )
      .run();

    return new Response(JSON.stringify({ ok: true }), {
      status: 201,
      headers: { 'content-type': 'application/json' },
    });
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'internal_error' }), {
      status: 500,
      headers: { 'content-type': 'application/json' },
    });
  }
}
