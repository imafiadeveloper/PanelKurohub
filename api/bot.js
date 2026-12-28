// api/bot.js — SepaxYt Telegram Bot with Inline Control Panel & Activity Logs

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
  const dt = new Date(ms + 5.5 * 3600000);
  const p = (n) => String(n).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${p(dt.getUTCMonth() + 1)}-${p(dt.getUTCDate())} ${p(dt.getUTCHours())}:${p(dt.getUTCMinutes())}:${p(dt.getUTCSeconds())}`;
}

function mainMenu(serverOn = true) {
  return {
    inline_keyboard: [
      [
        { text: "➕ 1D Key", callback_data: "gen_1_1" },
        { text: "➕ 7D Key", callback_data: "gen_1_7" },
        { text: "➕ 30D Key", callback_data: "gen_1_30" },
      ],
      [
        { text: "📊 Live Stats", callback_data: "stats" },
        { text: serverOn ? "🟢 Server: ON" : "🔴 Server: OFF", callback_data: "toggle_srv" },
      ],
      [
        { text: "🧹 Clean Expired", callback_data: "clean_exp" },
        { text: "ℹ️ Commands", callback_data: "help" },
      ],
    ],
  };
}

async function tgCall(method, body) {
  await fetch(`${TG_API}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function sendMsg(chatId, text, replyMarkup = null) {
  const payload = { chat_id: chatId, text, parse_mode: "HTML" };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  await tgCall("sendMessage", payload);
}

async function editMsg(chatId, msgId, text, replyMarkup = null) {
  const payload = { chat_id: chatId, message_id: msgId, text, parse_mode: "HTML" };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  await tgCall("editMessageText", payload);
}

async function getKv(baseUrl) {
  const r = await fetch(`${baseUrl}/api/kv`);
  if (!r.ok) return { users: [], keys: [], refs: [], server: {}, logs: [] };
  return await r.json();
}

async function saveKv(baseUrl, key, value) {
  await fetch(`${baseUrl}/api/kv`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key, value }),
  });
}

async function pushLog(baseUrl, existingLogs, action) {
  const logs = Array.isArray(existingLogs) ? existingLogs.slice() : [];
  logs.unshift({ user: "TG-BOT", action, time: Date.now() });
  await saveKv(baseUrl, "sx_logs", logs.slice(0, 30));
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(200).send("SepaxYt Bot Webhook is Live!");
  }

  try {
    const update = req.body;
    const proto = req.headers["x-forwarded-proto"] || "https";
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    const baseUrl = `${proto}://${host}`;

    // === 1. HANDLE INLINE BUTTON CLICKS ===
    if (update?.callback_query) {
      const cq = update.callback_query;
      const fromId = String(cq.from?.id || "");
      const chatId = cq.message?.chat?.id;
      const msgId = cq.message?.message_id;
      const data = cq.data || "";

      if (fromId !== ADMIN_ID) {
        await tgCall("answerCallbackQuery", { callback_query_id: cq.id, text: "⛔ Access Denied!", show_alert: true });
        return res.status(200).json({ ok: true });
      }

      const d = await getKv(baseUrl);
      const keys = Array.isArray(d.keys) ? d.keys : [];
      const users = Array.isArray(d.users) ? d.users : [];
      const logs = Array.isArray(d.logs) ? d.logs : [];
      const srv = d.server || {};
      const isOn = (srv.status || "on") === "on";

      if (data.startsWith("gen_")) {
        const [, devStr, dayStr] = data.split("_");
        const maxDevices = parseInt(devStr, 10) || 1;
        const days = parseInt(dayStr, 10) || 30;
        const keyVal = randKey(20);
        const expMs = Date.now() + days * 86400000;
        const expStr = fmtDateTime(expMs);

        keys.push({
          id: Date.now(),
          game: "PUBG",
          user_key: keyVal,
          custom_name: "RANDOM",
          duration: days,
          max_devices: maxDevices,
          devices: "",
          expired_date: expStr,
          status: 1,
          registrator: "CHAUDHARY",
        });
        await saveKv(baseUrl, "sx_keys", keys);
        await pushLog(baseUrl, logs, `Generated ${days}D key via Bot`);
        await tgCall("answerCallbackQuery", { callback_query_id: cq.id, text: `✅ ${days}D Key Generated!` });
        await sendMsg(
          chatId,
          `🎉 <b>Key Generated!</b>\n\n🔑 Key: <code>${keyVal}</code>\n⏳ Expires: <b>${expStr}</b>\n📱 Devices: <b>${maxDevices}</b>\n🗓 Duration: <b>${days} Days</b>`,
          mainMenu(isOn)
        );
        return res.status(200).json({ ok: true });
      }

      if (data === "stats") {
        const active = keys.filter((k) => k.status === 1 && (!k.expired_date || new Date(k.expired_date).getTime() > Date.now())).length;
        const expired = keys.length - active;
        await tgCall("answerCallbackQuery", { callback_query_id: cq.id, text: "📊 Stats updated" });
        await editMsg(
          chatId,
          msgId,
          `📊 <b>SepaxYt Live Stats</b>\n\n` +
          `🔑 Total Keys: <b>${keys.length}</b>\n` +
          `✅ Active: <b>${active}</b>\n` +
          `⏳ Expired/Banned: <b>${expired}</b>\n` +
          `👥 Users: <b>${users.length}</b>\n` +
          `🌐 Server: <b>${isOn ? "ONLINE" : "OFFLINE"}</b>`,
          mainMenu(isOn)
        );
        return res.status(200).json({ ok: true });
      }

      if (data === "toggle_srv") {
        srv.status = isOn ? "off" : "on";
        await saveKv(baseUrl, "sx_server", srv);
        await pushLog(baseUrl, logs, `Toggled server → ${srv.status.toUpperCase()}`);
        const nowOn = srv.status === "on";
        await tgCall("answerCallbackQuery", {
          callback_query_id: cq.id,
          text: nowOn ? "🟢 Server ONLINE!" : "🔴 Server OFFLINE!",
          show_alert: true,
        });
        await editMsg(
          chatId,
          msgId,
          `⚡ <b>SepaxYt Control Panel</b>\n\n🌐 Server status changed to: <b>${nowOn ? "ONLINE 🟢" : "OFFLINE 🔴"}</b>`,
          mainMenu(nowOn)
        );
        return res.status(200).json({ ok: true });
      }

      if (data === "clean_exp") {
        const now = Date.now();
        const kept = keys.filter((k) => !k.expired_date || new Date(k.expired_date).getTime() > now);
        const removed = keys.length - kept.length;
        if (removed > 0) {
          await saveKv(baseUrl, "sx_keys", kept);
          await pushLog(baseUrl, logs, `Cleaned ${removed} expired key(s)`);
        }
        await tgCall("answerCallbackQuery", {
          callback_query_id: cq.id,
          text: removed ? `🧹 Deleted ${removed} expired keys!` : "✨ No expired keys!",
          show_alert: true,
        });
        await editMsg(
          chatId,
          msgId,
          `🧹 <b>Cleanup Done</b>\n\nDeleted: <b>${removed}</b> expired keys\nRemaining: <b>${kept.length}</b> keys`,
          mainMenu(isOn)
        );
        return res.status(200).json({ ok: true });
      }

      if (data === "help") {
        await tgCall("answerCallbackQuery", { callback_query_id: cq.id });
        await editMsg(
          chatId,
          msgId,
          `ℹ️ <b>Text Commands</b>\n\n` +
          `• <code>/panel</code> — Button menu\n` +
          `• <code>/gen 1 30</code> — Random key\n` +
          `• <code>/custom NAME 100 30</code> — Custom key\n` +
          `• <code>/ban KEY</code> — Ban/Pause key\n` +
          `• <code>/unban KEY</code> — Resume key\n` +
          `• <code>/del KEY</code> — Delete key\n` +
          `• <code>/stats</code> — Quick stats`,
          mainMenu(isOn)
        );
        return res.status(200).json({ ok: true });
      }

      await tgCall("answerCallbackQuery", { callback_query_id: cq.id });
      return res.status(200).json({ ok: true });
    }

    // === 2. HANDLE TEXT COMMANDS ===
    const msg = update?.message;
    if (!msg || !msg.text) return res.status(200).json({ ok: true });

    const chatId = msg.chat.id;
    const fromId = String(msg.from?.id || "");
    const text = msg.text.trim();

    if (fromId !== ADMIN_ID) {
      await sendMsg(chatId, "⛔ <b>Access Denied!</b>\nYeh bot sirf Owner ke liye hai.");
      return res.status(200).json({ ok: true });
    }

    const parts = text.split(/\s+/);
    const cmd = parts[0].toLowerCase().split("@")[0];

    if (cmd === "/start" || cmd === "/panel" || cmd === "/help") {
      const d = await getKv(baseUrl);
      const isOn = ((d.server || {}).status || "on") === "on";
      await sendMsg(
        chatId,
        `⚡ <b>SepaxYt Control Panel</b>\nNeeche buttons se 1 tap mein manage karo:`,
        mainMenu(isOn)
      );
      return res.status(200).json({ ok: true });
    }

    if (cmd === "/stats") {
      const d = await getKv(baseUrl);
      const keys = Array.isArray(d.keys) ? d.keys : [];
      const users = Array.isArray(d.users) ? d.users : [];
      const isOn = ((d.server || {}).status || "on") === "on";
      const active = keys.filter((k) => k.status === 1 && (!k.expired_date || new Date(k.expired_date).getTime() > Date.now())).length;

      await sendMsg(
        chatId,
        `📊 <b>SepaxYt Panel Stats</b>\n\n🔑 Total Keys: <b>${keys.length}</b>\n✅ Active: <b>${active}</b>\n⏳ Expired/Banned: <b>${keys.length - active}</b>\n👥 Users: <b>${users.length}</b>`,
        mainMenu(isOn)
      );
      return res.status(200).json({ ok: true });
    }

    if (cmd === "/gen") {
      const maxDevices = parseInt(parts[1], 10) || 1;
      const days = parseInt(parts[2], 10) || 30;
      const keyVal = randKey(20);
      const expStr = fmtDateTime(Date.now() + days * 86400000);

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
        expired_date: expStr,
        status: 1,
        registrator: "CHAUDHARY",
      });
      await saveKv(baseUrl, "sx_keys", keys);
      await pushLog(baseUrl, d.logs, `Generated ${days}D key via /gen`);

      await sendMsg(
        chatId,
        `🎉 <b>Key Generated!</b>\n\n🔑 Key: <code>${keyVal}</code>\n⏳ Expires: <b>${expStr}</b>\n📱 Devices: <b>${maxDevices}</b>`
      );
      return res.status(200).json({ ok: true });
    }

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

      const expStr = fmtDateTime(Date.now() + days * 86400000);
      keys.push({
        id: Date.now(),
        game: "PUBG",
        user_key: customName,
        custom_name: customName,
        duration: days,
        max_devices: maxDevices,
        devices: "",
        expired_date: expStr,
        status: 1,
        registrator: "CHAUDHARY",
      });
      await saveKv(baseUrl, "sx_keys", keys);
      await pushLog(baseUrl, d.logs, `Created custom key ${customName}`);

      await sendMsg(
        chatId,
        `🎉 <b>Custom Key Generated!</b>\n\n👤 Name: <b>${customName}</b>\n🔑 Key: <code>${customName}</code>\n⏳ Expires: <b>${expStr}</b>\n📱 Devices: <b>${maxDevices}</b>`
      );
      return res.status(200).json({ ok: true });
    }

    if (cmd === "/ban" || cmd === "/unban") {
      const target = parts[1];
      if (!target) {
        await sendMsg(chatId, `⚠️ Format: <code>${cmd} KEYNAME</code>`);
        return res.status(200).json({ ok: true });
      }
      const d = await getKv(baseUrl);
      const keys = Array.isArray(d.keys) ? d.keys : [];
      const k = keys.find((x) => x.user_key === target);
      if (!k) {
        await sendMsg(chatId, `❌ Key <code>${target}</code> nahi mili.`);
        return res.status(200).json({ ok: true });
      }
      k.status = cmd === "/ban" ? 0 : 1;
      await saveKv(baseUrl, "sx_keys", keys);
      await pushLog(baseUrl, d.logs, `${cmd === "/ban" ? "Banned" : "Unbanned"} key ${target}`);
      await sendMsg(
        chatId,
        cmd === "/ban"
          ? `⛔ Key <code>${target}</code> <b>BANNED</b> kar di gayi.`
          : `✅ Key <code>${target}</code> <b>UNBANNED</b> kar di gayi.`
      );
      return res.status(200).json({ ok: true });
    }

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
      await pushLog(baseUrl, d.logs, `Deleted key ${target}`);
      await sendMsg(chatId, `🗑 Key <code>${target}</code> delete ho gayi!`);
      return res.status(200).json({ ok: true });
    }

    await sendMsg(chatId, "❓ Unknown command. <code>/panel</code> bhejo.");
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("BOT ERROR:", err);
    return res.status(200).json({ ok: true });
  }
}
