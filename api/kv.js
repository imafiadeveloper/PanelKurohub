const crypto = require("crypto");

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const AUTH_SECRET = process.env.AUTH_SECRET || KV_TOKEN || "sepaxyt-kuro-secret";
const BOT_TOKEN = process.env.BOT_TOKEN;

async function redis(cmd) {
  const r = await fetch(KV_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${KV_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd)
  });
  return r.json();
}

function parseJson(v, fb) {
  if (v == null) return fb;
  if (typeof v !== "string") return v;
  try {
    const p = JSON.parse(v);
    return typeof p === "string" ? JSON.parse(p) : p;
  } catch { return fb; }
}

function hashPw(pw) {
  return crypto.createHash("sha256").update(String(pw)).digest("hex");
}

function signToken(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", AUTH_SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", AUTH_SECRET).update(body).digest("base64url");
  if (sig !== expected) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    if (payload.exp && payload.exp < Date.now()) return null;
    return payload;
  } catch { return null; }
}

const DEFAULT_ADMIN = [{
  id: 1,
  username: "CHAUDHARY",
  password: hashPw("CHAUDHARY"),
  fullname: "Chaudhary Admin",
  level: 1,
  status: 1,
  saldo: 999999,
  uplink: "CHAUDHARY",
  expiry: Date.now() + 365 * 86400000,
  created_at: Date.now()
}];

const DEFAULT_SERVER = {
  modname: "SepaxYt Kuro Panel Vip",
  supportUrl: "https://t.me/luafucker",
  status: "on",
  offlineMsg: "Under maintenance",
  esp: false, items: false, aimbot: false, silentaim: false,
  bullettrack: false, memory: false, floatingtexts: false, settings: false,
  ftextStatus: "Safe",
  ftextCredit: "Welcome to SepaxYt Kuro Panel Vip",
  libName: "libSRCLEAKER.so",
  libSize: "555 KB",
  libPath: "SrcLeaker/team/libSRCLEAKER.so",
  pricing: { "1": 80, "3": 240, "7": 560, "30": 2400, "60": 4800 }
};

async function ensureSeed() {
  let u = parseJson((await redis(["GET", "sx_users"]))?.result, []);
  if (!Array.isArray(u) || !u.length) {
    u = DEFAULT_ADMIN;
    await redis(["SET", "sx_users", JSON.stringify(u)]);
  }
  let s = parseJson((await redis(["GET", "sx_server"]))?.result, null);
  if (!s || typeof s !== "object") {
    s = DEFAULT_SERVER;
    await redis(["SET", "sx_server", JSON.stringify(s)]);
  }
  return { users: u, server: s };
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") return res.status(200).end();

  try {
    if (req.method === "GET") {
      const { users, server } = await ensureSeed();
      const [k, r, l, p] = await Promise.all([
        redis(["GET", "sx_keys"]),
        redis(["GET", "sx_ref"]),
        redis(["GET", "sx_logs"]),
        redis(["GET", "sx_pricing"])
      ]);
      const safeUsers = users.map(({ password, ...rest }) => rest);
      return res.status(200).json({
        users: safeUsers,
        keys: parseJson(k?.result, []),
        refs: parseJson(r?.result, []),
        server,
        logs: parseJson(l?.result, []),
        pricing: parseJson(p?.result, server.pricing || DEFAULT_SERVER.pricing)
      });
    }

    if (req.method === "POST") {
      const { key, value } = req.body || {};
      if (!key) return res.status(400).json({ error: "Missing key" });

      // === LOGIN ===
      if (key === "__login") {
        const uRaw = String(value?.username || "").trim().toLowerCase();
        const pRaw = String(value?.password || "").trim();
        const { users } = await ensureSeed();
        const hashed = hashPw(pRaw);
        const user = users.find(x =>
          String(x.username || "").trim().toLowerCase() === uRaw &&
          (x.password === hashed || x.password === pRaw)
        );
        if (!user) return res.status(401).json({ error: "INVALID" });
        if (Number(user.status) !== 1) return res.status(403).json({ error: "BANNED" });
        if (Number(user.level) !== 1 && user.expiry && Number(user.expiry) < Date.now())
          return res.status(403).json({ error: "EXPIRED" });

        // Auto-migrate plain password
        if (user.password === pRaw) {
          user.password = hashed;
          await redis(["SET", "sx_users", JSON.stringify(users)]);
        }

        const ttl = value?.stay ? 30 * 86400000 : 86400000;
        const token = signToken({ id: user.id, username: user.username, level: user.level, exp: Date.now() + ttl });
        const { password, ...safeUser } = user;
        return res.status(200).json({ ok: true, user: safeUser, token });
      }

      // === REAL TELEGRAM OTP SEND ===
      if (key === "__otp_send") {
        const uRaw = String(value?.username || "").trim().toLowerCase();
        const { users, server } = await ensureSeed();
        const user = users.find(x => String(x.username || "").trim().toLowerCase() === uRaw);
        const token = server.botToken || BOT_TOKEN;
        if (!user?.tg_chat_id || !token) return res.status(400).json({ error: "OTP_NOT_CONFIGURED" });
        const code = String(Math.floor(100000 + Math.random() * 900000));
        await redis(["SET", `sx_otp:${uRaw}`, JSON.stringify({ code, exp: Date.now() + 300000 })]);
        const tg = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: user.tg_chat_id, text: `🔐 SepaxYt Kuro 2FA Code: <b>${code}</b>\nValid 5 min.`, parse_mode: "HTML" })
        });
        if (!tg.ok) return res.status(502).json({ error: "OTP_SEND_FAILED" });
        return res.status(200).json({ ok: true });
      }

      if (key === "__otp_verify") {
        const uRaw = String(value?.username || "").trim().toLowerCase();
        const code = String(value?.code || "").trim();
        const rec = parseJson((await redis(["GET", `sx_otp:${uRaw}`]))?.result, null);
        if (!rec || rec.exp < Date.now() || rec.code !== code)
          return res.status(401).json({ error: "INVALID_OTP" });
        await redis(["DEL", `sx_otp:${uRaw}`]);
        return res.status(200).json({ ok: true });
      }

      // === WEBAUTHN (FINGERPRINT) REGISTER CHALLENGE/SAVE ===
      if (key === "__webauthn_register") {
        const { username, credentialId, publicKey } = value || {};
        const { users } = await ensureSeed();
        const user = users.find(x => x.username === username);
        if (!user) return res.status(404).json({ error: "USER_NOT_FOUND" });
        user.webauthn = { credentialId, publicKey, createdAt: Date.now() };
        await redis(["SET", "sx_users", JSON.stringify(users)]);
        return res.status(200).json({ ok: true });
      }

      // === WEBAUTHN LOGIN VERIFY (simplified flow for client biometric gate) ===
      if (key === "__webauthn_login") {
        const { username } = value || {};
        const { users } = await ensureSeed();
        const user = users.find(x => x.username === username && x.webauthn?.credentialId);
        if (!user) return res.status(401).json({ error: "NO_BIOMETRIC" });
        const token = signToken({ id: user.id, username: user.username, level: user.level, exp: Date.now() + 86400000 });
        const { password, ...safeUser } = user;
        return res.status(200).json({ ok: true, user: safeUser, token });
      }

      // === REGISTER (server-side) ===
      if (key === "__register") {
        const { username, password, refCode } = value || {};
        const uRaw = String(username || "").trim().toLowerCase();
        const pRaw = String(password || "").trim();
        if (uRaw.length < 4 || pRaw.length < 6) return res.status(400).json({ error: "INVALID_INPUT" });
        const { users } = await ensureSeed();
        if (users.some(x => String(x.username || "").toLowerCase() === uRaw))
          return res.status(409).json({ error: "USERNAME_TAKEN" });
        const refs = parseJson((await redis(["GET", "sx_ref"]))?.result, []);
        const ref = refs.find(x => String(x.code || "").toUpperCase() === String(refCode || "").toUpperCase() && !x.used_by);
        if (!ref) return res.status(400).json({ error: "INVALID_REFERRAL" });
        const nu = {
          id: Date.now(), username: uRaw, password: hashPw(pRaw), fullname: "",
          level: 2, status: 1, saldo: Number(ref.set_saldo) || 0,
          uplink: ref.created_by || "CHAUDHARY", ref_code: ref.code,
          expiry: Date.now() + 30 * 86400000, created_at: Date.now()
        };
        users.push(nu);
        ref.used_by = uRaw;
        await redis(["SET", "sx_users", JSON.stringify(users)]);
        await redis(["SET", "sx_ref", JSON.stringify(refs)]);
        const { password: _, ...safe } = nu;
        return res.status(200).json({ ok: true, user: safe });
      }

      // === PASSWORD RESET (server-side) ===
      if (key === "__reset_password") {
        const { username, refCode, newPassword } = value || {};
        const uRaw = String(username || "").trim().toLowerCase();
        const np = String(newPassword || "").trim();
        if (np.length < 6) return res.status(400).json({ error: "WEAK_PASSWORD" });
        const { users } = await ensureSeed();
        const user = users.find(x => String(x.username || "").toLowerCase() === uRaw);
        if (!user) return res.status(404).json({ error: "USER_NOT_FOUND" });
        const refs = parseJson((await redis(["GET", "sx_ref"]))?.result, []);
        const okRef = refs.some(x => String(x.code || "").toUpperCase() === String(refCode || "").toUpperCase() && String(x.used_by || "").toLowerCase() === uRaw) || user.ref_code === String(refCode || "").toUpperCase();
        if (!okRef) return res.status(403).json({ error: "REF_VERIFY_FAILED" });
        user.password = hashPw(np);
        await redis(["SET", "sx_users", JSON.stringify(users)]);
        return res.status(200).json({ ok: true });
      }

      // === GENERIC SAVE (strip password if user array being saved? handle by client already hashed) ===
      await redis(["SET", key, JSON.stringify(value)]);
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: "Method not allowed" });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};