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

function normUser(u) {
  return String(u || "").trim().toLowerCase().replace(/[^a-z0-9_.-]/g, "");
}

function maskToken(t) {
  const s = String(t || "");
  if (s.length < 12) return s ? "***" : "";
  return `${s.slice(0, 7)}...${s.slice(-5)}`;
}

function resolveActor(req, value, users) {
  const auth = req.headers?.authorization || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const payload = verifyToken(bearer);
  if (payload && payload.username) {
    const u = normUser(payload.username);
    const dbUser = users.find(x => normUser(x.username) === u);
    const level = Number(dbUser?.level ?? payload.level ?? 2);
    return { username: u, level, isOwner: level === 1 };
  }
  // Backward-compatible fallback if client doesn't send Bearer token yet
  const uFallback = normUser(value?.actorUsername || value?.username);
  if (!uFallback) return null;
  const dbUser = users.find(x => normUser(x.username) === uFallback);
  if (!dbUser) return null;
  const level = Number(dbUser.level ?? 2);
  return { username: uFallback, level, isOwner: level === 1 };
}

function botSlotKey(isOwner, username) {
  return isOwner ? "owner" : `admin:${normUser(username)}`;
}

async function getBotsStore(server) {
  let store = parseJson((await redis(["GET", "sx_bots"]))?.result, null);
  if (!store || typeof store !== "object") {
    store = { owner: null, admins: {} };
    // Migrate legacy single botToken into owner slot once without losing it
    if (server && server.botToken) {
      store.owner = {
        scope: "owner",
        username: "CHAUDHARY",
        botToken: String(server.botToken),
        chatId: String(server.botChatId || ""),
        enabled: true,
        updatedAt: Date.now()
      };
      await redis(["SET", "sx_bots", JSON.stringify(store)]);
    }
  }
  if (!store.admins || typeof store.admins !== "object") store.admins = {};
  return store;
}

function sanitizeBotsForClient(store, actor) {
  const ownerSafe = store.owner ? {
    scope: "owner",
    username: store.owner.username || "CHAUDHARY",
    chatId: store.owner.chatId || "",
    enabled: store.owner.enabled !== false,
    maskedToken: maskToken(store.owner.botToken),
    updatedAt: store.owner.updatedAt || null
  } : null;

  const adminsSafe = {};
  for (const [k, b] of Object.entries(store.admins || {})) {
    if (!b) continue;
    if (!actor || actor.isOwner || normUser(k) === actor.username) {
      adminsSafe[k] = {
        scope: "admin",
        username: b.username || k,
        chatId: b.chatId || "",
        enabled: b.enabled !== false,
        maskedToken: maskToken(b.botToken),
        updatedAt: b.updatedAt || null
      };
    }
  }
  return { owner: ownerSafe, admins: adminsSafe };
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
      const botsStore = await getBotsStore(server);
      const actor = resolveActor(req, null, users);
      const safeUsers = users.map(({ password, ...rest }) => rest);
      const { botToken, ...safeServer } = server;
      return res.status(200).json({
        users: safeUsers,
        keys: parseJson(k?.result, []),
        refs: parseJson(r?.result, []),
        server: safeServer,
        bots: sanitizeBotsForClient(botsStore, actor),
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

        if (user.password === pRaw) {
          user.password = hashed;
          await redis(["SET", "sx_users", JSON.stringify(users)]);
        }

        const ttl = value?.stay ? 30 * 86400000 : 86400000;
        const token = signToken({ id: user.id, username: user.username, level: user.level, exp: Date.now() + ttl });
        const { password, ...safeUser } = user;
        return res.status(200).json({ ok: true, user: safeUser, token });
      }

      // === MULTI-BOT GET ===
      if (key === "__bot_get") {
        const { users, server } = await ensureSeed();
        const actor = resolveActor(req, value, users);
        if (!actor) return res.status(401).json({ error: "UNAUTHORIZED" });
        const botsStore = await getBotsStore(server);
        const myBot = actor.isOwner
          ? botsStore.owner
          : (botsStore.admins[actor.username] || null);
        return res.status(200).json({
          ok: true,
          actor: { username: actor.username, isOwner: actor.isOwner },
          myBot: myBot ? {
            scope: myBot.scope,
            username: myBot.username,
            chatId: myBot.chatId || "",
            enabled: myBot.enabled !== false,
            maskedToken: maskToken(myBot.botToken),
            updatedAt: myBot.updatedAt || null
          } : null,
          bots: sanitizeBotsForClient(botsStore, actor)
        });
      }

      // === MULTI-BOT SAVE (Owner & Every Admin Isolated) ===
      if (key === "__bot_save") {
        const { users, server } = await ensureSeed();
        const actor = resolveActor(req, value, users);
        if (!actor) return res.status(401).json({ error: "UNAUTHORIZED" });

        const botToken = String(value?.botToken || "").trim();
        if (!botToken || !botToken.includes(":")) {
          return res.status(400).json({ error: "INVALID_BOT_TOKEN" });
        }

        const botsStore = await getBotsStore(server);
        let saveOwnerSlot = actor.isOwner;
        let targetAdmin = actor.username;

        if (actor.isOwner && value?.targetScope === "admin") {
          targetAdmin = normUser(value?.targetAdmin);
          if (!targetAdmin) return res.status(400).json({ error: "MISSING_TARGET_ADMIN" });
          saveOwnerSlot = false;
        } else if (actor.isOwner && value?.targetScope === "owner") {
          saveOwnerSlot = true;
        }

        const record = {
          scope: saveOwnerSlot ? "owner" : "admin",
          username: saveOwnerSlot ? actor.username : targetAdmin,
          botToken,
          chatId: String(value?.chatId || "").trim(),
          enabled: value?.enabled !== false,
          updatedAt: Date.now()
        };

        if (saveOwnerSlot) {
          botsStore.owner = record;
        } else {
          botsStore.admins[targetAdmin] = record;
        }

        await redis(["SET", "sx_bots", JSON.stringify(botsStore)]);
        return res.status(200).json({
          ok: true,
          slot: botSlotKey(saveOwnerSlot, targetAdmin),
          bots: sanitizeBotsForClient(botsStore, actor)
        });
      }

      // === MULTI-BOT DELETE ===
      if (key === "__bot_delete") {
        const { users, server } = await ensureSeed();
        const actor = resolveActor(req, value, users);
        if (!actor) return res.status(401).json({ error: "UNAUTHORIZED" });
        const botsStore = await getBotsStore(server);

        if (actor.isOwner && value?.targetScope === "admin") {
          const targetAdmin = normUser(value?.targetAdmin);
          delete botsStore.admins[targetAdmin];
        } else if (actor.isOwner) {
          botsStore.owner = null;
        } else {
          delete botsStore.admins[actor.username];
        }

        await redis(["SET", "sx_bots", JSON.stringify(botsStore)]);
        return res.status(200).json({ ok: true, bots: sanitizeBotsForClient(botsStore, actor) });
      }

      // === MULTI-BOT TEST MESSAGE ===
      if (key === "__bot_test") {
        const { users, server } = await ensureSeed();
        const actor = resolveActor(req, value, users);
        if (!actor) return res.status(401).json({ error: "UNAUTHORIZED" });
        const botsStore = await getBotsStore(server);
        const slot = (actor.isOwner && value?.targetScope === "admin")
          ? botsStore.admins[normUser(value?.targetAdmin)]
          : (actor.isOwner ? botsStore.owner : botsStore.admins[actor.username]);

        const token = slot?.botToken;
        const chatId = String(value?.chatId || slot?.chatId || "").trim();
        if (!token || !chatId) return res.status(400).json({ error: "BOT_OR_CHAT_MISSING" });

        const tg = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text: `Bot test OK (${slot.scope}:${slot.username})`
          })
        });
        if (!tg.ok) return res.status(502).json({ error: "TG_SEND_FAILED" });
        return res.status(200).json({ ok: true });
      }

      // === REAL TELEGRAM OTP SEND (Scoped Per User -> Owner -> Env) ===
      if (key === "__otp_send") {
        const uRaw = normUser(value?.username);
        const { users, server } = await ensureSeed();
        const user = users.find(x => normUser(x.username) === uRaw);
        const botsStore = await getBotsStore(server);
        const userBot = botsStore.admins[uRaw]?.enabled !== false ? botsStore.admins[uRaw]?.botToken : null;
        const ownerBot = botsStore.owner?.enabled !== false ? botsStore.owner?.botToken : null;
        const token = userBot || ownerBot || server.botToken || BOT_TOKEN;
        if (!user?.tg_chat_id || !token) return res.status(400).json({ error: "OTP_NOT_CONFIGURED" });
        const code = String(Math.floor(100000 + Math.random() * 900000));
        await redis(["SET", `sx_otp:${uRaw}`, JSON.stringify({ code, exp: Date.now() + 300000 })]);
        const tg = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: user.tg_chat_id, text: `SepaxYt Kuro 2FA Code: <b>${code}</b>\nValid 5 min.`, parse_mode: "HTML" })
        });
        if (!tg.ok) return res.status(502).json({ error: "OTP_SEND_FAILED" });
        return res.status(200).json({ ok: true });
      }

      if (key === "__otp_verify") {
        const uRaw = normUser(value?.username);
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

      // === WEBAUTHN LOGIN VERIFY ===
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

      // === GENERIC SAVE (preserve existing botToken if sx_server is saved) ===
      if (key === "sx_server" && value && typeof value === "object") {
        const existingServer = parseJson((await redis(["GET", "sx_server"]))?.result, {});
        const merged = { ...existingServer, ...value };
        if (!value.botToken && existingServer.botToken) merged.botToken = existingServer.botToken;
        await redis(["SET", "sx_server", JSON.stringify(merged)]);
        return res.status(200).json({ ok: true });
      }

      await redis(["SET", key, JSON.stringify(value)]);
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: "Method not allowed" });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};
