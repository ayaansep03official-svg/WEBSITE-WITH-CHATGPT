const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    }
  });
}

export async function onRequest({ request, env }) {
  if (!env.VISITOR_DB) return json({ error: "Counter database is not configured." }, 503);

  const origin = request.headers.get("Origin");
  if (request.method === "POST" && !origin) return json({ error: "Origin required." }, 403);
  if (origin) {
    try {
      if (new URL(origin).host !== new URL(request.url).host) {
        return json({ error: "Origin not allowed." }, 403);
      }
    } catch {
      return json({ error: "Invalid origin." }, 403);
    }
  }

  if (request.method === "GET") {
    try {
      const row = await env.VISITOR_DB.prepare("SELECT COUNT(*) AS total FROM visits").first();
      return json({ total: Number(row?.total || 0) });
    } catch {
      return json({ error: "Unable to read visitor count." }, 503);
    }
  }

  if (request.method !== "POST") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET, POST", "cache-control": "no-store" }
    });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON." }, 400);
  }

  const visitorId = body?.visitor_id;
  if (typeof visitorId !== "string" || !UUID_V4.test(visitorId)) {
    return json({ error: "Invalid visitor ID." }, 400);
  }

  try {
    // The primary key makes duplicate submissions idempotent.
    await env.VISITOR_DB.prepare(
      "INSERT OR IGNORE INTO visits (visitor_id) VALUES (?)"
    ).bind(visitorId).run();

    const row = await env.VISITOR_DB.prepare("SELECT COUNT(*) AS total FROM visits").first();
    return json({ total: Number(row?.total || 0) });
  } catch {
    return json({ error: "Unable to record visit." }, 503);
  }
}
