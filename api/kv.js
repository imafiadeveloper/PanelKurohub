import crypto from "crypto";

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const AUTH_SECRET = process.env.AUTH_SECRET || KV_TOKEN || "change-me";

const DEFAULT_ADMIN = [{
  id: 1,
  username: "CHAUDHARY",
  password: "CHAUDHARY",
  fullname: "Chaudhary Admin",
  level: 1,
  status: 1,
  saldo: 999999,
  uplink: "CHAUDHARY",
  expiry: Date.now() + 365 * 86400000
}];

const DEFAULT_SERVER = {
  modname: "@Src_Leaker_Vip",
  supportUrl: "https://t.me/luafucker",
  status: "on",
  offlineMsg: "Under maintenance",
  esp: false,
  items: false,
  aimbot: false,
  silentaim: false,
  bullettrack: false,
  memory: false,
  floatingtexts: false,
  settings: false,
  ftextStatus: "Safe",
  ftextCredit: "Welcome to @Src_Leaker_Vip",
  libName: "libSRCLEAKER.so",
  libSize: "555 KB",
  libPath: "SrcLeaker/team/libSRCLEAKER.so"
};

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
  if (!KV_URL || !KV_TOKEN) {
    throw new Error("Missing KV_REST_API_URL or KV_REST_API_TOKEN");
  }
  const r = await fetch(KV_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${KV_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd)
  });
  const data = await r.json().catch(() => null);
  if (!r.ok || data?.error) {
    throw new Error(data?.error || `Redis HTTP ${r.status}`);
  }
  return data;
}

function signToken(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", AUTH_SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}

async function ensureSeededUsers() {
  const uRes = await redis(["GET", "sx_users"]);
  let users = parseJson(uRes?.result, []);
  if (!Array.isArray(users) || users.length === 0) {
    users = DEFAULT_ADMIN;
    await redis(["SET", "sx_users", JSON.stringify(users)]);
  }
  return users;
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") return res.status(200).end();

  try {
    if (req.method === "GET") {
      const [users, k, r, s, l] = await Promise.all([
        ensureSeededUsers(),
        redis(["GET", "sx_keys"]),
        redis(["GET", "sx_ref"]),
        redis(["GET", "sx_server"]),
        redis(["GET", "sx_logs"])
      ]);

      let server = parseJson(s?.result, null);
      if (!server || typeof server !== "object") {
        server = DEFAULT_SERVER;
        await redis(["SET", "sx_server", JSON.stringify(server)]);
      }

      const safeUsers = users.map(({ password, ...rest }) => rest);

      return res.status(200).json({
        users: safeUsers,
        keys: parseJson(k?.result, []),
        refs: parseJson(r?.result, []),
        server,
        logs: parseJson(l?.result, [])
      });
    }

    if (req.method === "POST") {
      const { key, value } = req.body || {};
      if (!key) return res.status(400).json({ error: "Missing key" });

      if (key === "__login") {
        const uRaw = String(value?.username || "").trim().toLowerCase();
        const pRaw = String(value?.password || "").trim();
        const users = await ensureSeededUsers();

        const user = users.find(
          x => String(x.username || "").trim().toLowerCase() === uRaw && String(x.password || "") === pRaw
        );
        if (!user) return res.status(401).json({ error: "INVALID_CREDENTIALS" });
        if (Number(user.status) !== 1) return res.status(403).json({ error: "BANNED" });
        if (Number(user.level) !== 1 && user.expiry && Number(user.expiry) <= Date.now()) {
          return res.status(403).json({ error: "EXPIRED" });
        }

        const ttl = value?.stay ? 30 * 86400000 : 86400000;
        const { password, ...safeUser } = user;
        const token = signToken({
          id: user.id,
          username: user.username,
          level: user.level,
          exp: Date.now() + ttl
        });
        return res.status(200).json({ ok: true, user: safeUser, token });
      }

      if (key === "__otp_send") {
        const uRaw = String(value?.username || "").trim().toLowerCase();
        const users = await ensureSeededUsers();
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
