// api/bot.js — SepaxYt Telegram Bot Webhook (Synced with /api/kv)

const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_ID = String(process.env.ADMIN_ID || "8167337368");

const TG_API = `https://api.telegram.org/bot${BOT_TOKEN}`;

function randKey(len = 20) {
  const c = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < len; i++) s += c[Math.floor(Math.random() * c.length)];
  return s;
}

function fmtDateTime(ms) {
  // IST (UTC +5:30) format: YYYY-MM-DD HH:MM:SS
  const dt = new Date(ms + 5.5 * 3600000);
  const p = (n) => String(n).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${p(dt.getUTCMonth() + 1)}-${p(dt.getUTCDate())} ${p(dt.getUTCHours())}:${p(dt.getUTCMinutes())}:${p(dt.getUTCSeconds())}`;
}

async function sendMsg(chatId, text) {
  await fetch(`${TG_API}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: "HTML",
    }),
  });
}

async function getKv(baseUrl) {
  const r = await fetch(`${baseUrl}/api/kv`);
  if (!r.ok) return { users: [], keys: [], refs: [], server: {} };
  return await r.json();
}

async function saveKv(baseUrl, key, value) {
  await fetch(`${baseUrl}/api/kv`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key, value }),
  });
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(200).send("SepaxYt Bot Webhook is Live!");
  }

  try {
    const update = req.body;
    const msg = update?.message;
    if (!msg || !msg.text) return res.status(200).json({ ok: true });

    const chatId = msg.chat.id;
    const fromId = String(msg.from?.id || "");
    const text = msg.text.trim();

    // Admin lock — sirf tumhari User ID par kaam karega
    if (fromId !== ADMIN_ID) {
      await sendMsg(chatId, "⛔ <b>Access Denied!</b>\nYeh bot sirf Owner ke liye hai.");
      return res.status(200).json({ ok: true });
    }

    const proto = req.headers["x-forwarded-proto"] || "https";
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    const baseUrl = `${proto}://${host}`;

    const parts = text.split(/\s+/);
    const cmd = parts[0].toLowerCase().split("@")[0];

    // /start or /help
    if (cmd === "/start" || cmd === "/help") {
      const help = [
        "⚡ <b>SepaxYt Key Bot — Commands</b>",
        "",
        "🎲 <b>Random Key:</b>",
        "<code>/gen &lt;devices&gt; &lt;days&gt;</code>",
        "Example: <code>/gen 1 30</code>",
        "",
        "✨ <b>Custom Key:</b>",
        "<code>/custom &lt;NAME&gt; &lt;devices&gt; &lt;days&gt;</code>",
        "Example: <code>/custom FREEVIPLOADER 100 30</code>",
        "",
        "📊 <b>Stats:</b> <code>/stats</code>",
        "🗑 <b>Delete Key:</b> <code>/del &lt;KEY&gt;</code>",
      ].join("\n");
      await sendMsg(chatId, help);
      return res.status(200).json({ ok: true });
    }

    // /stats
    if (cmd === "/stats") {
      const d = await getKv(baseUrl);
      const keys = Array.isArray(d.keys) ? d.keys : [];
      const users = Array.isArray(d.users) ? d.users : [];
      const active = keys.filter((k) => k.status === 1 && (!k.expired_date || k.expired_date > Date.now())).length;
      const expired = keys.length - active;

      await sendMsg(
        chatId,
        `📊 <b>SepaxYt Panel Stats</b>\n\n` +
        `🔑 Total Keys: <b>${keys.length}</b>\n` +
        `✅ Active Keys: <b>${active}</b>\n` +
        `⏳ Expired Keys: <b>${expired}</b>\n` +
        `👥 Total Users: <b>${users.length}</b>`
      );
      return res.status(200).json({ ok: true });
    }

    // /gen <devices> <days>
    if (cmd === "/gen") {
      const maxDevices = parseInt(parts[1], 10) || 1;
      const days = parseInt(parts[2], 10) || 30;
      const keyVal = randKey(20);
      const expMs = Date.now() + days * 86400000;
      const expStr = fmtDateTime(expMs);

      const d = await getKv(baseUrl);
      const keys = Array.isArray(d.keys) ? d.keys : [];
      keys.push({
        id: Date.now(),
        game: "PUBG",
        user_key: keyVal,
        custom_name: "RANDOM",
        duration: days,
        max_devices: maxDevices,
        devices: "",
        expired_date: expMs,
        status: 1,
        registrator: "CHAUDHARY",
      });
      await saveKv(baseUrl, "sx_keys", keys);

      await sendMsg(
        chatId,
        `🎉 <b>Key Generated Successfully!</b> 🎊\n\n` +
        `👤 Custom Name: <b>RANDOM</b>\n` +
        `🔑 Your Key: <code>${keyVal}</code>\n` +
        `⏳ Expires: <b>${expStr}</b>\n` +
        `📱 Devices: <b>${maxDevices}</b>`
      );
      return res.status(200).json({ ok: true });
    }

    // /custom <NAME> <devices> <days>
    if (cmd === "/custom") {
      const customName = (parts[1] || "").toUpperCase().replace(/[^A-Z0-9_-]/g, "");
      const maxDevices = parseInt(parts[2], 10) || 1;
      const days = parseInt(parts[3], 10) || 30;

      if (customName.length < 3) {
        await sendMsg(chatId, "⚠️ Format: <code>/custom FREEVIPLOADER 100 30</code>");
        return res.status(200).json({ ok: true });
      }

      const d = await getKv(baseUrl);
      const keys = Array.isArray(d.keys) ? d.keys : [];
      if (keys.some((k) => k.user_key === customName)) {
        await sendMsg(chatId, `⚠️ Key <code>${customName}</code> pehle se exist karti hai!`);
        return res.status(200).json({ ok: true });
      }

      const expMs = Date.now() + days * 86400000;
      const expStr = fmtDateTime(expMs);
      keys.push({
        id: Date.now(),
        game: "PUBG",
        user_key: customName,
        custom_name: customName,
        duration: days,
        max_devices: maxDevices,
        devices: "",
        expired_date: expMs,
        status: 1,
        registrator: "CHAUDHARY",
      });
      await saveKv(baseUrl, "sx_keys", keys);

      await sendMsg(
        chatId,
        `🎉 <b>Custom Key Generated Successfully!</b> 🎊\n\n` +
        `👤 Custom Name: <b>${customName}</b>\n` +
        `🔑 Your Key: <code>${customName}</code>\n` +
        `⏳ Expires: <b>${expStr}</b>\n` +
        `📱 Devices: <b>${maxDevices}</b>`
      );
      return res.status(200).json({ ok: true });
    }

    // /del <KEY>
    if (cmd === "/del") {
      const target = parts[1];
      if (!target) {
        await sendMsg(chatId, "⚠️ Format: <code>/del KEYNAME</code>");
        return res.status(200).json({ ok: true });
      }
      const d = await getKv(baseUrl);
      const keys = Array.isArray(d.keys) ? d.keys : [];
      const nk = keys.filter((k) => k.user_key !== target);
      if (nk.length === keys.length) {
        await sendMsg(chatId, `❌ Key <code>${target}</code> nahi mili.`);
        return res.status(200).json({ ok: true });
      }
      await saveKv(baseUrl, "sx_keys", nk);
      await sendMsg(chatId, `🗑 Key <code>${target}</code> delete ho gayi!`);
      return res.status(200).json({ ok: true });
    }

    await sendMsg(chatId, "❓ Unknown command. <code>/help</code> bhejo.");
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("BOT ERROR:", err);
    return res.status(200).json({ ok: true });
  }
}
