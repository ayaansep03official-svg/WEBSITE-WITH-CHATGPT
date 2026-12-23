const COOKIE = "gx_quiz_session";
const DAY_MIN = 1;
const DAY_MAX = 365;

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...extraHeaders
    }
  });
}

function b64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replaceAll("+", "-").replaceAll("/", "_");
}
function fromB64url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}
async function hmac(secret, value) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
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
function cookieHeader(value, maxAge) {
  return COOKIE + "=" + value + "; Path=/api/quizzes; HttpOnly; Secure; SameSite=Strict; Max-Age=" + maxAge;
}

// Failed admin logins: 5 attempts per IP in a 15-minute window,
// followed by a 15-minute cooldown. Only a keyed hash of the IP is stored.
async function adminRateLimitKey(request, secret) {
  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip) return null; // Fail closed if the trusted Cloudflare IP header is absent.
  const bytes = new TextEncoder().encode(secret + "|" + ip);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

export async function onRequest({ request, env }) {
  if (!env.QUIZ_DB) return json({ error: "Quiz database is not configured." }, 503);
  const url = new URL(request.url);
  const authenticated = await validSession(request, env.QUIZ_ADMIN_SECRET || "");
  if (request.method === "GET") {
    try {
      const rows = await env.QUIZ_DB.prepare("SELECT id, day, title, category, video_url FROM quizzes ORDER BY day ASC, id ASC").all();
      const questionRows = await env.QUIZ_DB.prepare("SELECT id, quiz_id, question_text, option_a, option_b, option_c, option_d, sort_order FROM quiz_questions ORDER BY quiz_id ASC, sort_order ASC, id ASC").all();
      const questions = questionRows.results || [];
      const quizzes = (rows.results || []).map(q => ({...q, questions: questions.filter(item => item.quiz_id === q.id)}));
      return json({ quizzes, authenticated });
    } catch { return json({ error: "Unable to load quizzes. Check the D1 table setup." }, 503); }
  }
  if (!sameOrigin(request)) return json({ error: "Request origin not allowed." }, 403);

  if (request.method === "POST") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "Invalid JSON." }, 400); }

    if (body?.action === "login") {
      if (!env.QUIZ_ADMIN_PASSWORD || !env.QUIZ_ADMIN_SECRET) {
        return json({ error: "Admin secrets are not configured in Cloudflare." }, 503);
      }
      const supplied = typeof body.password === "string" ? body.password : "";
      const now = Date.now();
      const windowMs = 15 * 60 * 1000;
      const lockoutMs = 15 * 60 * 1000;
      const maxAttempts = 5;
      let rateKey;
      try {
        rateKey = await adminRateLimitKey(request, env.QUIZ_ADMIN_SECRET);
        if (!rateKey) return json({ error: "Secure login protection is unavailable. Please try again later." }, 503);
        await env.QUIZ_DB.prepare(
          "CREATE TABLE IF NOT EXISTS admin_login_limits (ip_hash TEXT PRIMARY KEY, window_started INTEGER NOT NULL, attempts INTEGER NOT NULL, blocked_until INTEGER NOT NULL DEFAULT 0)"
        ).run();
        await env.QUIZ_DB.prepare(
          "DELETE FROM admin_login_limits WHERE window_started < ? AND blocked_until < ?"
        ).bind(now - 24 * 60 * 60 * 1000, now).run();
        const current = await env.QUIZ_DB.prepare(
          "SELECT blocked_until FROM admin_login_limits WHERE ip_hash = ?"
        ).bind(rateKey).first();
        if (Number(current?.blocked_until || 0) > now) {
          const retryAfter = Math.max(1, Math.ceil((Number(current.blocked_until) - now) / 1000));
          return json({ error: "Too many failed attempts. Please try again later." }, 429, { "retry-after": String(retryAfter) });
        }
      } catch {
        return json({ error: "Secure login protection is temporarily unavailable." }, 503);
      }

      const digest = async value => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
      const [a, b] = await Promise.all([digest(supplied), digest(env.QUIZ_ADMIN_PASSWORD)]);
      let diff = 0; for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
      if (diff !== 0) {
        try {
          await env.QUIZ_DB.prepare(
            "INSERT INTO admin_login_limits (ip_hash, window_started, attempts, blocked_until) VALUES (?, ?, 1, 0) ON CONFLICT(ip_hash) DO UPDATE SET window_started = CASE WHEN admin_login_limits.window_started <= ? THEN excluded.window_started ELSE admin_login_limits.window_started END, attempts = CASE WHEN admin_login_limits.window_started <= ? THEN 1 ELSE admin_login_limits.attempts + 1 END, blocked_until = CASE WHEN admin_login_limits.window_started <= ? THEN 0 WHEN admin_login_limits.attempts + 1 >= ? THEN ? ELSE admin_login_limits.blocked_until END"
          ).bind(rateKey, now, now - windowMs, now - windowMs, now - windowMs, maxAttempts, now + lockoutMs).run();
          const updated = await env.QUIZ_DB.prepare(
            "SELECT blocked_until FROM admin_login_limits WHERE ip_hash = ?"
          ).bind(rateKey).first();
          if (Number(updated?.blocked_until || 0) > now) {
            return json({ error: "Too many failed attempts. Please try again later." }, 429, { "retry-after": String(Math.max(1, Math.ceil((Number(updated.blocked_until) - now) / 1000))) });
          }
        } catch {
          return json({ error: "Secure login protection is temporarily unavailable." }, 503);
        }
        return json({ error: "Incorrect admin password." }, 401);
      }
      try {
        await env.QUIZ_DB.prepare("DELETE FROM admin_login_limits WHERE ip_hash = ?").bind(rateKey).run();
      } catch {
        return json({ error: "Secure login protection is temporarily unavailable." }, 503);
      }
      const payload = b64url(new TextEncoder().encode(JSON.stringify({ exp: Date.now() + 8 * 60 * 60 * 1000 })));
      const signature = b64url(await hmac(env.QUIZ_ADMIN_SECRET, payload));
      return json({ ok: true }, 200, { "set-cookie": cookieHeader(payload + "." + signature, 8 * 60 * 60) });
    }

    if (body?.action === "logout") {
      return json({ ok: true }, 200, { "set-cookie": cookieHeader("", 0) });
    }
    if (!authenticated) return json({ error: "Admin login required." }, 401);
    if (body?.action === "saveQuestion") {
      const quizId = Number(body.quizId);
      const question = typeof body.question === "string" ? body.question.trim() : "";
      const options = ["a","b","c","d"].map(k => typeof body["option"+k.toUpperCase()] === "string" ? body["option"+k.toUpperCase()].trim() : "");
      if (!Number.isInteger(quizId) || quizId < 1) return json({ error: "Choose a quiz first." }, 400);
      if (!question || question.length > 1000) return json({ error: "Question must be between 1 and 1,000 characters." }, 400);
      if (options.some(x => x.length > 300)) return json({ error: "Each option must be 300 characters or fewer." }, 400);
      try {
        const parent = await env.QUIZ_DB.prepare("SELECT id FROM quizzes WHERE id = ?").bind(quizId).first();
        if (!parent) return json({ error: "Selected quiz was not found." }, 404);
        const count = await env.QUIZ_DB.prepare("SELECT COUNT(*) AS total FROM quiz_questions WHERE quiz_id = ?").bind(quizId).first();
        const sortOrder = Number(count?.total || 0) + 1;
        await env.QUIZ_DB.prepare("INSERT INTO quiz_questions (quiz_id, question_text, option_a, option_b, option_c, option_d, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(quizId, question, ...options.map(x => x || null), sortOrder).run();
        return json({ ok: true });
      } catch { return json({ error: "Could not save question. Check the quiz questions migration." }, 503); }
    }
    if (body?.action !== "save") return json({ error: "Unknown action." }, 400);
    const id = body.id == null || body.id === "" ? null : Number(body.id);
    const day = Number(body.day);
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const category = typeof body.category === "string" ? body.category.trim() : "Python";
    const videoUrl = typeof body.videoUrl === "string" ? body.videoUrl.trim() : "";
    if (!Number.isInteger(day) || day < DAY_MIN || day > DAY_MAX) return json({ error: "Choose a day from 1 to 365." }, 400);
    if (id !== null && (!Number.isInteger(id) || id < 1)) return json({ error: "Invalid quiz record." }, 400);
    if (!title || title.length > 100) return json({ error: "Quiz title must be 1–100 characters." }, 400);
    if (category !== "Python") return json({ error: "For now, only the Python category is available." }, 400);
    let parsedVideo;
    try { parsedVideo = new URL(videoUrl); } catch { return json({ error: "Enter a valid YouTube video URL." }, 400); }
    if (!["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"].includes(parsedVideo.hostname.toLowerCase()) || !["https:", "http:"].includes(parsedVideo.protocol)) return json({ error: "Use a YouTube video link (youtube.com or youtu.be)." }, 400);
    try {
      if (id === null) {
        await env.QUIZ_DB.prepare("INSERT INTO quizzes (day, title, category, video_url) VALUES (?, ?, ?, ?)").bind(day, title, category, videoUrl).run();
      } else {
        const result = await env.QUIZ_DB.prepare("UPDATE quizzes SET day = ?, title = ?, category = ?, video_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(day, title, category, videoUrl, id).run();
        if (!result.meta?.changes) return json({ error: "Quiz not found. Refresh the list and try again." }, 404);
      }
      return json({ ok: true, id, day, title, category, videoUrl });
    } catch { return json({ error: "Could not save quiz. Check the D1 table setup." }, 503); }
  }

  if (request.method === "DELETE") {
    if (!authenticated) return json({ error: "Admin login required." }, 401);
    if (url.searchParams.has("questionId")) {
      const questionId = Number(url.searchParams.get("questionId"));
      if (!Number.isInteger(questionId) || questionId < 1) return json({ error: "Invalid question." }, 400);
      try {
        await env.QUIZ_DB.prepare("DELETE FROM quiz_questions WHERE id = ?").bind(questionId).run();
        return json({ ok: true });
      } catch { return json({ error: "Could not delete question." }, 503); }
    }
    const id = Number(url.searchParams.get("id"));
    if (!Number.isInteger(id) || id < 1) return json({ error: "Invalid quiz record." }, 400);
    try {
      await env.QUIZ_DB.prepare("DELETE FROM quizzes WHERE id = ?").bind(id).run();
      return json({ ok: true });
    } catch { return json({ error: "Could not delete quiz." }, 503); }
  }
  return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET, POST, DELETE" } });
}
