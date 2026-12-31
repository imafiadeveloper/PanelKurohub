import crypto from "crypto";

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const AUTH_SECRET = process.env.AUTH_SECRET || KV_TOKEN || "change-me";

function parseJson(val, fallback) {
  if (val == null) return fallback;
  if (typeof val !== "string") return val;
  try {
    const parsed = JSON.parse(val);
    return typeof parsed === "string" ? JSON.parse(parsed) : parsed;
  } catch {
    return fallback;
  }
}

async function redis(cmd) {
  const r = await fetch(KV_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${KV_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd)
  });
  return r.json();
}

function signToken(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", AUTH_SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") return res.status(200).end();

  try {
    if (req.method === "GET") {
      const [u, k, r, s, l] = await Promise.all([
        redis(["GET", "sx_users"]),
        redis(["GET", "sx_keys"]),
        redis(["GET", "sx_ref"]),
        redis(["GET", "sx_server"]),
        redis(["GET", "sx_logs"])
      ]);
      const users = parseJson(u?.result, []);
      const safeUsers = Array.isArray(users)
        ? users.map(({ password, ...rest }) => rest)
        : [];
      return res.status(200).json({
        users: safeUsers,
        keys: parseJson(k?.result, []),
        refs: parseJson(r?.result, []),
        server: parseJson(s?.result, null),
        logs: parseJson(l?.result, [])
      });
    }

    if (req.method === "POST") {
      const { key, value } = req.body || {};
      if (!key) return res.status(400).json({ error: "Missing key" });

      if (key === "__login") {
        const uRaw = String(value?.username || "").trim().toLowerCase();
        const pRaw = String(value?.password || "").trim();
        const uRes = await redis(["GET", "sx_users"]);
        const users = parseJson(uRes?.result, []);
        const user = users.find(x => String(x.username || "").trim().toLowerCase() === uRaw && x.password === pRaw);
        if (!user) return res.status(401).json({ error: "INVALID_CREDENTIALS" });
        if (user.status !== 1) return res.status(403).json({ error: "BANNED" });
        if (user.level !== 1 && user.expiry && Number(user.expiry) <= Date.now()) {
          return res.status(403).json({ error: "EXPIRED" });
        }
        const ttl = value?.stay ? 30 * 86400000 : 86400000;
        const { password, ...safeUser } = user;
        const token = signToken({ id: user.id, username: user.username, level: user.level, exp: Date.now() + ttl });
        return res.status(200).json({ ok: true, user: safeUser, token });
      }

      if (key === "__otp_send") {
        const uRaw = String(value?.username || "").trim().toLowerCase();
        const uRes = await redis(["GET", "sx_users"]);
        const users = parseJson(uRes?.result, []);
        const user = users.find(x => String(x.username || "").trim().toLowerCase() === uRaw);
        const srv = parseJson((await redis(["GET", "sx_server"]))?.result, {});
        if (!user?.tg_chat_id || !srv?.botToken) {
          return res.status(400).json({ error: "OTP_NOT_CONFIGURED" });
        }
        const code = String(Math.floor(100000 + Math.random() * 900000));
        await redis(["SET", `sx_otp:${uRaw}`, JSON.stringify({ code, exp: Date.now() + 300000 })]);
        const tg = await fetch(`https://api.telegram.org/bot${srv.botToken}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: user.tg_chat_id, text: `Your @Src_Leaker_Vip 2FA OTP: ${code}` })
        });
        if (!tg.ok) return res.status(502).json({ error: "OTP_SEND_FAILED" });
        return res.status(200).json({ ok: true });
      }

      if (key === "__otp_verify") {
        const uRaw = String(value?.username || "").trim().toLowerCase();
        const code = String(value?.code || "").trim();
        const rec = parseJson((await redis(["GET", `sx_otp:${uRaw}"]))?.result, null);
        if (!rec || rec.exp < Date.now() || rec.code !== code) {
          return res.status(401).json({ error: "INVALID_OTP" });
        }
        await redis(["DEL", `sx_otp:${uRaw}`]);
        return res.status(200).json({ ok: true });
      }

      await redis(["SET", key, JSON.stringify(value)]);
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: "Method not allowed" });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
