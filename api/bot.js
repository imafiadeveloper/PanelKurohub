const crypto = require("crypto");

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const AUTH_SECRET = process.env.AUTH_SECRET || KV_TOKEN || "sepaxyt-kuro-secret";
const ENV_BOT_TOKEN = process.env.BOT_TOKEN;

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

function normUser(u) {
  return String(u || "").trim().toLowerCase().replace(/[^a-z0-9_.-]/g, "");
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

async function getBotsStore(server) {
  let store = parseJson((await redis(["GET", "sx_bots"]))?.result, null);
  if (!store || typeof store !== "object") store = { owner: null, admins: {} };
  if (!store.admins || typeof store.admins !== "object") store.admins = {};
  if (!store.owner && server?.botToken) {
    store.owner = {
      scope: "owner",
      username: "CHAUDHARY",
      botToken: String(server.botToken),
      chatId: String(server.botChatId || server.adminChatId || ""),
      enabled: true
    };
  }
  return store;
}

async function tgApi(token, method, body) {
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  return r.json();
}

function panelKeyboard(serverOn) {
  return {
    inline_keyboard: [
      [
        { text: "+ 1D Key", callback_data: "gen:1" },
        { text: "+ 7D Key", callback_data: "gen:7" },
        { text: "+ 30D Key", callback_data: "gen:30" }
      ],
      [
        { text: "Live Stats", callback_data: "stats" },
        { text: serverOn ? "Server: ON" : "Server: OFF", callback_data: "toggle_srv" }
      ],
      [
        { text: "Clean Expired", callback_data: "clean_exp" },
        { text: "Commands", callback_data: "cmds" }
      ]
    ]
  };
}

function makeKey(prefix = "VIP") {
  const rnd = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `${prefix}-${rnd}`;
}

async function getStatsText() {
  const [usersRaw, keysRaw, srvRaw] = await Promise.all([
    redis(["GET", "sx_users"]),
    redis(["GET", "sx_keys"]),
    redis(["GET", "sx_server"])
  ]);
  const users = parseJson(usersRaw?.result, []);
  const keys = parseJson(keysRaw?.result, []);
  const srv = parseJson(srvRaw?.result, {});
  const now = Date.now();
  const active = keys.filter(k => k.status !== "banned" && (!k.expiry || Number(k.expiry) > now)).length;
  const expiredOrBanned = keys.length - active;
  return {
    srvOn: srv.status !== "off",
    text:
      `<b>SEPAX-YT PANEL</b>\n` +
      `Total Keys: <b>${keys.length}</b>\n` +
      `Active: <b>${active}</b>\n` +
      `Expired/Banned: <b>${expiredOrBanned}</b>\n` +
      `Users: <b>${users.length}</b>`
  };
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (!KV_URL || !KV_TOKEN) return res.status(500).json({ error: "KV env missing" });

  try {
    const srv = parseJson((await redis(["GET", "sx_server"]))?.result, {});
    const botsStore = await getBotsStore(srv);

    if (req.method === "POST" && req.body && (req.body.action === "setWebhook" || req.body.action === "info")) {
      const auth = req.headers.authorization || "";
      const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
      const cleanBearer = bearer && bearer !== "undefined" && bearer !== "null" ? bearer : "";
      const payload = cleanBearer ? verifyToken(cleanBearer) : null;
      const actorUser = normUser(payload?.username || req.body.actorUsername);
      const users = parseJson((await redis(["GET", "sx_users"]))?.result, []);
      const dbUser = users.find(u => normUser(u.username) === actorUser);
      if (!dbUser) return res.status(401).json({ ok: false, error: "Unauthorized" });

      const isOwner = Number(dbUser.level ?? payload?.level ?? 2) === 1;
      const scope = (isOwner && req.body.targetScope === "owner") ? "owner" : "admin";
      const adminId = normUser(isOwner && scope === "admin" ? req.body.targetAdmin : actorUser);
      const slot = scope === "owner" ? botsStore.owner : botsStore.admins[adminId];
      const token = req.body.botToken || slot?.botToken || (scope === "owner" ? ENV_BOT_TOKEN : "");
      if (!token) return res.status(400).json({ ok: false, error: "Bot token not found in slot" });

      if (req.body.action === "info") {
        const info = await fetch(`https://api.telegram.org/bot${token}/getWebhookInfo`).then(r => r.json());
        return res.status(200).json({ ok: Boolean(info.ok), result: info.result });
      }

      const host = req.headers["x-forwarded-host"] || req.headers.host;
      const proto = req.headers["x-forwarded-proto"] || "https";
      const url = req.body.webhookUrl || (
        scope === "owner"
          ? `${proto}://${host}/api/bot?scope=owner`
          : `${proto}://${host}/api/bot?scope=admin&botId=${encodeURIComponent(adminId)}`
      );
      const setRes = await tgApi(token, "setWebhook", { url });
      return res.status(200).json({ ok: Boolean(setRes.ok), url, result: setRes });
    }

    if (req.method === "POST") {
      const scope = String(req.query?.scope || "").toLowerCase();
      const botId = normUser(req.query?.botId || req.query?.user || "");
      const slot = scope === "owner"
        ? botsStore.owner
        : (botsStore.admins[botId] || (botId === "chaudhary" ? botsStore.owner : null));
      const token = slot?.enabled === false ? null : (slot?.botToken || (scope === "owner" ? ENV_BOT_TOKEN : null));
      if (!token) return res.status(200).json({ ok: true, skipped: "no_bot_token" });

      const update = req.body || {};

      if (update.callback_query) {
        const cq = update.callback_query;
        const chatId = cq.message?.chat?.id;
        const data = String(cq.data || "");
        await tgApi(token, "answerCallbackQuery", { callback_query_id: cq.id });

        if (data.startsWith("gen:")) {
          const days = Number(data.split(":")[1]) || 1;
          const keys = parseJson((await redis(["GET", "sx_keys"]))?.result, []);
          const keyStr = makeKey("VIP");
          keys.unshift({
            key: keyStr, days, devices: 1, status: "active",
            created_by: scope === "owner" ? "OWNER" : botId,
            expiry: Date.now() + days * 86400000, created_at: Date.now()
          });
          await redis(["SET", "sx_keys", JSON.stringify(keys)]);
          await tgApi(token, "sendMessage", {
            chat_id: chatId,
            text: `Generated <b>${days}D</b> Key:\n<code>${keyStr}</code>`,
            parse_mode: "HTML"
          });
          return res.status(200).json({ ok: true });
        }

        if (data === "toggle_srv") {
          const cur = parseJson((await redis(["GET", "sx_server"]))?.result, {});
          cur.status = cur.status === "off" ? "on" : "off";
          await redis(["SET", "sx_server", JSON.stringify(cur)]);
          const st = await getStatsText();
          await tgApi(token, "sendMessage", {
            chat_id: chatId, text: st.text, parse_mode: "HTML", reply_markup: panelKeyboard(st.srvOn)
          });
          return res.status(200).json({ ok: true });
        }

        if (data === "clean_exp") {
          const keys = parseJson((await redis(["GET", "sx_keys"]))?.result, []);
          const now = Date.now();
          const kept = keys.filter(k => k.status === "active" && (!k.expiry || Number(k.expiry) > now));
          await redis(["SET", "sx_keys", JSON.stringify(kept)]);
          await tgApi(token, "sendMessage", {
            chat_id: chatId,
            text: `Cleaned ${keys.length - kept.length} expired/banned keys.`,
            parse_mode: "HTML"
          });
          return res.status(200).json({ ok: true });
        }

        if (data === "cmds") {
          await tgApi(token, "sendMessage", {
            chat_id: chatId,
            text:
              `/start /panel - Menu\n` +
              `/gen &lt;dev&gt; &lt;days&gt;\n` +
              `/custom NAME dev days\n` +
              `/ban KEY | /unban KEY | /del KEY\n` +
              `/stats\n` +
              `/broadcast MSG`,
            parse_mode: "HTML"
          });
          return res.status(200).json({ ok: true });
        }

        const st = await getStatsText();
        await tgApi(token, "sendMessage", {
          chat_id: chatId, text: st.text, parse_mode: "HTML", reply_markup: panelKeyboard(st.srvOn)
        });
        return res.status(200).json({ ok: true });
      }

      const msg = update.message || update.edited_message;
      const chatId = msg?.chat?.id;
      const text = String(msg?.text || "").trim();
      if (!chatId || !text) return res.status(200).json({ ok: true });

      const parts = text.split(/\s+/);
      const cmd = parts[0].toLowerCase().split("@")[0];

      if (cmd === "/start" || cmd === "/panel") {
        const st = await getStatsText();
        await tgApi(token, "sendMessage", {
          chat_id: chatId, text: st.text, parse_mode: "HTML", reply_markup: panelKeyboard(st.srvOn)
        });
      } else if (cmd === "/stats") {
        const st = await getStatsText();
        await tgApi(token, "sendMessage", { chat_id: chatId, text: st.text, parse_mode: "HTML" });
      } else if (cmd === "/gen") {
        const dev = Number(parts[1]) || 1;
        const days = Number(parts[2]) || 1;
        const keys = parseJson((await redis(["GET", "sx_keys"]))?.result, []);
        const keyStr = makeKey("VIP");
        keys.unshift({
          key: keyStr, days, devices: dev, status: "active",
          created_by: scope === "owner" ? "OWNER" : botId,
          expiry: Date.now() + days * 86400000, created_at: Date.now()
        });
        await redis(["SET", "sx_keys", JSON.stringify(keys)]);
        await tgApi(token, "sendMessage", {
          chat_id: chatId,
          text: `Key: <code>${keyStr}</code>\nDevices: <b>${dev}</b> | Days: <b>${days}</b>`,
          parse_mode: "HTML"
        });
      } else if (cmd === "/custom" && parts[1]) {
        const name = parts[1].toUpperCase();
        const dev = Number(parts[2]) || 1;
        const days = Number(parts[3]) || 1;
        const keys = parseJson((await redis(["GET", "sx_keys"]))?.result, []);
        const keyStr = `${name}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
        keys.unshift({
          key: keyStr, days, devices: dev, status: "active",
          created_by: scope === "owner" ? "OWNER" : botId,
          expiry: Date.now() + days * 86400000, created_at: Date.now()
        });
        await redis(["SET", "sx_keys", JSON.stringify(keys)]);
        await tgApi(token, "sendMessage", {
          chat_id: chatId,
          text: `Custom Key: <code>${keyStr}</code>`,
          parse_mode: "HTML"
        });
      } else if ((cmd === "/ban" || cmd === "/unban" || cmd === "/del") && parts[1]) {
        const target = parts[1].trim();
        let keys = parseJson((await redis(["GET", "sx_keys"]))?.result, []);
        if (cmd === "/del") keys = keys.filter(k => k.key !== target);
        else keys = keys.map(k => k.key === target ? { ...k, status: cmd === "/ban" ? "banned" : "active" } : k);
        await redis(["SET", "sx_keys", JSON.stringify(keys)]);
        await tgApi(token, "sendMessage", { chat_id: chatId, text: `Done: ${cmd} ${target}` });
      } else if (cmd === "/broadcast") {
        const bodyTxt = text.replace(/^\/broadcast\s*/i, "");
        await tgApi(token, "sendMessage", {
          chat_id: chatId, text: `<b>Broadcast</b>\n${bodyTxt || "Panel notice"}`, parse_mode: "HTML"
        });
      }

      return res.status(200).json({ ok: true });
    }

    return res.status(200).json({ ok: true, service: "multi-bot-webhook" });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};
