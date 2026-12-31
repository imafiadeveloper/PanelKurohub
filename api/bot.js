import crypto from "crypto";

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const SESSION_SECRET = process.env.SESSION_SECRET || process.env.JWT_SECRET || "change-me-secret";

function json(res, status, data) {
  res.status(status).setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(data));
}

function slug(val) {
  return String(val || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "");
}

function verifyToken(token) {
  if (!token || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url");
  if (sig !== expected) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (payload.exp && Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function getActor(req) {
  const auth = req.headers.authorization || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const cookieMatch = (req.headers.cookie || "").match(/(?:^|;\s*)sx_session=([^;]+)/);
  const raw = bearer || (cookieMatch ? decodeURIComponent(cookieMatch[1]) : "");
  const payload = verifyToken(raw);
  if (payload && payload.username) {
    return {
      username: slug(payload.username),
      role: payload.role === "owner" ? "owner" : "admin",
    };
  }
  const hdrUser = slug(req.headers["x-user"]);
  const hdrRole = req.headers["x-role"] === "owner" ? "owner" : "admin";
  if (hdrUser) return { username: hdrUser, role: hdrRole };
  return null;
}

async function kvCmd(command, ...args) {
  const r = await fetch(`${KV_URL}/${command}/${args.map(encodeURIComponent).join("/")}`, {
    headers: { Authorization: `Bearer ${KV_TOKEN}` },
  });
  const data = await r.json();
  return data.result;
}

async function kvGetJson(key) {
  const raw = await kvCmd("get", key);
  if (!raw) return null;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function kvSetJson(key, value) {
  await kvCmd("set", key, JSON.stringify(value));
}

async function kvDel(key) {
  await kvCmd("del", key);
}

function botKeyFor(role, username) {
  if (role === "owner") return "bot:owner";
  return `bot:admin:${slug(username)}`;
}

function maskToken(token) {
  if (!token || token.length < 12) return "";
  return `${token.slice(0, 8)}...${token.slice(-6)}`;
}

async function sendTelegram(token, chatId, text) {
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
  return r.json();
}

export default async function handler(req, res) {
  if (!KV_URL || !KV_TOKEN) {
    return json(res, 500, { ok: false, error: "KV env vars missing" });
  }

  // 1) Telegram Webhook Mode (isolated per owner or per admin)
  if (req.method === "POST" && (req.query.scope || req.query.botId)) {
    const scope = String(req.query.scope || "").toLowerCase();
    const botId = slug(req.query.botId || "");
    const key = scope === "owner" ? "bot:owner" : `bot:admin:${botId}`;
    const cfg = await kvGetJson(key);
    if (!cfg || !cfg.token || !cfg.enabled) {
      return json(res, 404, { ok: false, error: "Bot not active for this scope" });
    }

    const update = req.body || {};
    const msg = update.message || update.edited_message;
    if (msg && msg.chat && msg.text) {
      const chatId = msg.chat.id;
      const text = msg.text.trim();
      if (text === "/start" || text === "/status") {
        await sendTelegram(
          cfg.token,
          chatId,
          `Active bot: ${scope === "owner" ? "OWNER" : `ADMIN (${botId})`}\nPanel ready.`
        );
      }
    }
    return json(res, 200, { ok: true });
  }

  // 2) Authenticated Panel API
  const actor = getActor(req);
  if (!actor) return json(res, 401, { ok: false, error: "Unauthorized" });

  if (req.method === "GET") {
    const myKey = botKeyFor(actor.role, actor.username);
    const myBot = await kvGetJson(myKey);
    const ownerBot = await kvGetJson("bot:owner");

    let allAdmins = [];
    if (actor.role === "owner") {
      const keys = (await kvCmd("keys", "bot:admin:*")) || [];
      for (const k of keys) {
        const b = await kvGetJson(k);
        if (b) {
          allAdmins.push({
            username: b.username || k.replace("bot:admin:", ""),
            enabled: Boolean(b.enabled),
            chatId: b.chatId || "",
            webhookUrl: b.webhookUrl || "",
            maskedToken: maskToken(b.token),
            updatedAt: b.updatedAt || null,
          });
        }
      }
    }

    return json(res, 200, {
      ok: true,
      actor,
      bot: myBot ? { ...myBot, token: "", maskedToken: maskToken(myBot.token) } : null,
      ownerBotStatus: ownerBot
        ? { enabled: Boolean(ownerBot.enabled), maskedToken: maskToken(ownerBot.token) }
        : null,
      admins: allAdmins,
    });
  }

  if (req.method === "POST") {
    const body = req.body || {};
    const action = body.action || "save";
    const targetRole = actor.role === "owner" && body.targetScope === "owner" ? "owner" : actor.role;
    const targetUser =
      actor.role === "owner" && targetRole === "admin" && body.targetAdmin
        ? slug(body.targetAdmin)
        : actor.username;

    if (targetRole === "admin" && !targetUser) {
      return json(res, 400, { ok: false, error: "Admin username required" });
    }

    const key = botKeyFor(targetRole, targetUser);
    const existing = (await kvGetJson(key)) || {};

    if (action === "delete") {
      await kvDel(key);
      return json(res, 200, { ok: true, deletedKey: key });
    }

    const token = String(body.token || existing.token || "").trim();
    if (!token || !token.includes(":")) {
      return json(res, 400, { ok: false, error: "Valid Telegram bot token required" });
    }

    const host = req.headers["x-forwarded-host"] || req.headers.host;
    const proto = req.headers["x-forwarded-proto"] || "https";
    const webhookUrl =
      targetRole === "owner"
        ? `${proto}://${host}/api/bot?scope=owner`
        : `${proto}://${host}/api/bot?scope=admin&botId=${encodeURIComponent(targetUser)}`;

    const record = {
      scope: targetRole,
      username: targetRole === "owner" ? "owner" : targetUser,
      token,
      chatId: String(body.chatId ?? existing.chatId ?? "").trim(),
      enabled: body.enabled !== undefined ? Boolean(body.enabled) : true,
      webhookUrl,
      updatedAt: new Date().toISOString(),
    };

    await kvSetJson(key, record);

    let webhookResult = null;
    if (body.setWebhook !== false) {
      const wr = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: webhookUrl }),
      });
      webhookResult = await wr.json();
    }

    if (action === "test" && record.chatId) {
      await sendTelegram(token, record.chatId, `Test OK (${record.scope}:${record.username})`);
    }

    return json(res, 200, {
      ok: true,
      savedKey: key,
      webhookUrl,
      webhookResult,
    });
  }

  return json(res, 405, { ok: false, error: "Method not allowed" });
}
