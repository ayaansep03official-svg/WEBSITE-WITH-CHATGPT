const COOKIE = "gx_quiz_session";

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

function fromB64url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

async function validSession(request, secret) {
  if (!secret) return false;
  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.split(";").map(v => v.trim()).find(v => v.startsWith(COOKIE + "="));
  if (!match) return false;
  const token = match.slice(COOKIE.length + 1).split(".");
  if (token.length !== 2) return false;
  try {
    const payload = token[0];
    const data = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    if (!data.exp || data.exp < Date.now()) return false;
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    return await crypto.subtle.verify("HMAC", key, fromB64url(token[1]), new TextEncoder().encode(payload));
  } catch { return false; }
}

function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  try { return new URL(origin).host === new URL(request.url).host; }
  catch { return false; }
}

export async function onRequest({ request, env }) {
  if (!env.QUIZ_DB) return json({ error: "Support database is not configured." }, 503);
  const url = new URL(request.url);
  const authenticated = await validSession(request, env.QUIZ_ADMIN_SECRET || "");

  if (request.method === "GET") {
    // A ticket lookup must return the public ticket response even if the visitor is also logged in as admin.
    if (authenticated && !url.searchParams.has("ticket")) {
      try {
        const rows = await env.QUIZ_DB.prepare(
          "SELECT id, ticket_code, name, message, reply, replied_at, status, created_at FROM help_requests ORDER BY id DESC LIMIT 200"
        ).all();
        return json({ requests: rows.results || [] });
      } catch {
        return json({ error: "Unable to load help requests. Please check the support inbox migration." }, 503);
      }
    }
    const ticket = (url.searchParams.get("ticket") || "").trim().toUpperCase();
    const access = (url.searchParams.get("access") || "").trim().toLowerCase();
    if (!/^[A-F0-9]{8}$/.test(ticket) || !/^[a-f0-9]{24}$/.test(access)) {
      return json({ error: "Enter your Ticket ID and private Access Code." }, 400);
    }
    try {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(access));
      const accessHash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
      const row = await env.QUIZ_DB.prepare(
        "SELECT ticket_code, message, reply, replied_at, status, created_at FROM help_requests WHERE ticket_code = ? AND access_hash = ?"
      ).bind(ticket, accessHash).first();
      if (!row) return json({ error: "Ticket ID or Access Code is incorrect." }, 404);
      return json({ ticket: row });
    } catch {
      return json({ error: "Support inbox is temporarily unavailable. Please try again." }, 503);
    }
  }

  if (!sameOrigin(request)) return json({ error: "Request origin not allowed." }, 403);

  if (request.method === "POST") {
    let body;
    try { body = await request.json(); }
    catch { return json({ error: "Invalid request. Please try again." }, 400); }

    // Honeypot field: quietly accept automated form submissions without storing them.
    if (typeof body.website === "string" && body.website.trim()) return json({ ok: true });

    const name = typeof body.name === "string" ? body.name.trim().slice(0, 60) : "";
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (message.length < 10) return json({ error: "Please describe your problem in at least 10 characters." }, 400);
    if (message.length > 2000) return json({ error: "Your message must be 2,000 characters or fewer." }, 413);

    try {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
      const ticketCode = hex.slice(0, 8).toUpperCase();
      const accessCode = hex.slice(8, 32);
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(accessCode));
      const accessHash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
      await env.QUIZ_DB.prepare(
        "INSERT INTO help_requests (ticket_code, access_hash, name, message) VALUES (?, ?, ?, ?)"
      ).bind(ticketCode, accessHash, name || null, message).run();
      return json({ ok: true, ticketCode, accessCode }, 201);
    } catch {
      return json({ error: "Your request could not be saved. Please try again later." }, 503);
    }
  }

  if (request.method === "PATCH") {
    if (!authenticated) return json({ error: "Admin login required." }, 401);
    let body;
    try { body = await request.json(); }
    catch { return json({ error: "Invalid request." }, 400); }
    const id = Number(url.searchParams.get("id"));
    if (!Number.isInteger(id) || id < 1) return json({ error: "Invalid help request." }, 400);
    try {
      if (typeof body.reply === "string") {
        const reply = body.reply.trim();
        if (reply.length < 1 || reply.length > 2000) return json({ error: "Reply must be between 1 and 2,000 characters." }, 400);
        const result = await env.QUIZ_DB.prepare(
          "UPDATE help_requests SET reply = ?, replied_at = CURRENT_TIMESTAMP WHERE id = ?"
        ).bind(reply, id).run();
        if (!result.meta?.changes) return json({ error: "Help request not found." }, 404);
        return json({ ok: true });
      }
      if (body.status !== "resolved" && body.status !== "open") return json({ error: "Invalid request status." }, 400);
      const result = await env.QUIZ_DB.prepare("UPDATE help_requests SET status = ? WHERE id = ?").bind(body.status, id).run();
      if (!result.meta?.changes) return json({ error: "Help request not found." }, 404);
      return json({ ok: true });
    } catch { return json({ error: "Could not update this help request." }, 503); }
  }

  if (request.method === "DELETE") {
    if (!authenticated) return json({ error: "Admin login required." }, 401);
    const id = Number(url.searchParams.get("id"));
    if (!Number.isInteger(id) || id < 1) return json({ error: "Invalid help request." }, 400);
    try {
      const result = await env.QUIZ_DB.prepare("DELETE FROM help_requests WHERE id = ?").bind(id).run();
      if (!result.meta?.changes) return json({ error: "Help request not found." }, 404);
      return json({ ok: true });
    } catch { return json({ error: "Could not delete this help request." }, 503); }
  }

  return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET, POST, PATCH, DELETE" } });
}
