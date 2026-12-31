const crypto = require("crypto");

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const ENV_BOT_TOKEN = process.env.BOT_TOKEN;
const ENV_ADMIN_ID = String(process.env.ADMIN_ID || "8167337368");

async function redis(cmd) {
  const r = await fetch(KV_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${KV_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd)
  });
  return r.json();
}
function parseJson(v, fb) { if (v == null) return fb; if (typeof v !== "string") return v; try { const p = JSON.parse(v); return typeof p === "string" ? JSON.parse(p) : p; } catch { return fb; } }

function randKey(len = 20) {
  const c = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let s = ""; for (let i = 0; i < len; i++) s += c[Math.floor(Math.random() * c.length)]; return s;
}
function fmtDateTime(ms) {
  const dt = new Date(ms + 5.5 * 3600000), p = n => String(n).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${p(dt.getUTCMonth() + 1)}-${p(dt.getUTCDate())} ${p(dt.getUTCHours())}:${p(dt.getUTCMinutes())}:${p(dt.getUTCSeconds())}`;
}
function mainMenu(on = true) {
  return {
    inline_keyboard: [
      [{ text: "➕ 1D Key", callback_data: "gen_1_1" }, { text: "➕ 7D Key", callback_data: "gen_1_7" }, { text: "➕ 30D Key", callback_data: "gen_1_30" }],
      [{ text: "📊 Live Stats", callback_data: "stats" }, { text: on ? "🟢 Server: ON" : "🔴 Server: OFF", callback_data: "toggle_srv" }],
      [{ text: "🧹 Clean Expired", callback_data: "clean_exp" }, { text: "ℹ️ Commands", callback_data: "help" }]
    ]
  };
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(200).send("SepaxYt Kuro Bot Webhook Live!");
  try {
    const update = req.body || {};
    const proto = req.headers["x-forwarded-proto"] || "https";
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    const baseUrl = `${proto}://${host}`;

    const srvRaw = parseJson((await redis(["GET", "sx_server"]))?.result, {});
    const BOT_TOKEN = srvRaw.botToken || ENV_BOT_TOKEN;
    const ADMIN_ID = String(srvRaw.adminChatId || ENV_ADMIN_ID);
    if (!BOT_TOKEN) return res.status(200).json({ ok: true });
    const TG = `https://api.telegram.org/bot${BOT_TOKEN}`;

    const tgCall = async (method, body) => {
      const r = await fetch(`${TG}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      return r.json().catch(() => ({}));
    };
    const sendMsg = (chatId, text, mk = null) => tgCall("sendMessage", mk ? { chat_id: chatId, text, parse_mode: "HTML", reply_markup: mk } : { chat_id: chatId, text, parse_mode: "HTML" });
    const editMsg = (chatId, msgId, text, mk = null) => tgCall("editMessageText", mk ? { chat_id: chatId, message_id: msgId, text, parse_mode: "HTML", reply_markup: mk } : { chat_id: chatId, message_id: msgId, text, parse_mode: "HTML" });

    const getKv = async () => {
      const r = await fetch(`${baseUrl}/api/kv`);
      return r.ok ? await r.json() : { users: [], keys: [], refs: [], server: {}, logs: [] };
    };
    const saveKv = (key, value) => fetch(`${baseUrl}/api/kv`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, value }) });
    const pushLog = async (logs, action) => { const arr = Array.isArray(logs) ? logs.slice() : []; arr.unshift({ user: "TG-BOT", action, time: Date.now() }); await saveKv("sx_logs", arr.slice(0, 30)); };

    // CALLBACK QUERY
    if (update.callback_query) {
      const cq = update.callback_query, fromId = String(cq.from?.id || ""), chatId = cq.message?.chat?.id, msgId = cq.message?.message_id, data = cq.data || "";
      if (fromId !== ADMIN_ID) { await tgCall("answerCallbackQuery", { callback_query_id: cq.id, text: "⛔ Access Denied!", show_alert: true }); return res.status(200).json({ ok: true }); }
      const d = await getKv(), keys = Array.isArray(d.keys) ? d.keys : [], users = Array.isArray(d.users) ? d.users : [], logs = Array.isArray(d.logs) ? d.logs : [], srv = d.server || {}, isOn = (srv.status || "on") === "on";

      if (data.startsWith("gen_")) {
        const [, devStr, dayStr] = data.split("_"), maxDevices = parseInt(devStr, 10) || 1, days = parseInt(dayStr, 10) || 30, keyVal = randKey(20), expMs = Date.now() + days * 86400000, expStr = fmtDateTime(expMs);
        keys.push({ id: Date.now(), game: "PUBG", user_key: keyVal, custom_name: "RANDOM", duration: days, max_devices: maxDevices, devices: "", expired_date: expMs, created_at: Date.now(), status: 1, registrator: "CHAUDHARY" });
        await saveKv("sx_keys", keys); await pushLog(logs, `Bot generated ${days}D key`);
        await tgCall("answerCallbackQuery", { callback_query_id: cq.id, text: `✅ ${days}D Key Generated!` });
        await sendMsg(chatId, `🎉 <b>Key Generated!</b>\n\n🔑 <code>${keyVal}</code>\n⏳ ${expStr}\n📱 ${maxDevices} Device(s)`, mainMenu(isOn));
        return res.status(200).json({ ok: true });
      }
      if (data === "stats") {
        const active = keys.filter(k => k.status === 1 && (!k.expired_date || new Date(k.expired_date).getTime() > Date.now())).length;
        await tgCall("answerCallbackQuery", { callback_query_id: cq.id, text: "📊 Stats updated" });
        await editMsg(chatId, msgId, `📊 <b>SepaxYt Kuro Stats</b>\n\n🔑 Total: <b>${keys.length}</b>\n✅ Active: <b>${active}</b>\n⏳ Expired: <b>${keys.length - active}</b>\n👥 Users: <b>${users.length}</b>\n🌐 Server: <b>${isOn ? "ONLINE" : "OFFLINE"}</b>`, mainMenu(isOn));
        return res.status(200).json({ ok: true });
      }
      if (data === "toggle_srv") {
        srv.status = isOn ? "off" : "on"; await saveKv("sx_server", srv); await pushLog(logs, `Server -> ${srv.status.toUpperCase()}`);
        const nowOn = srv.status === "on";
        await tgCall("answerCallbackQuery", { callback_query_id: cq.id, text: nowOn ? "🟢 ONLINE!" : "🔴 OFFLINE!", show_alert: true });
        await editMsg(chatId, msgId, `⚡ <b>SepaxYt Kuro Control</b>\n🌐 <b>${nowOn ? "ONLINE 🟢" : "OFFLINE 🔴"}</b>`, mainMenu(nowOn));
        return res.status(200).json({ ok: true });
      }
      if (data === "clean_exp") {
        const now = Date.now(), kept = keys.filter(k => !k.expired_date || new Date(k.expired_date).getTime() > now), removed = keys.length - kept.length;
        if (removed > 0) { await saveKv("sx_keys", kept); await pushLog(logs, `Cleaned ${removed} expired`); }
        await tgCall("answerCallbackQuery", { callback_query_id: cq.id, text: removed ? `🧹 Deleted ${removed}` : "✨ No expired", show_alert: true });
        await editMsg(chatId, msgId, `🧹 <b>Cleanup Done</b>\nDeleted: <b>${removed}</b>\nRemaining: <b>${kept.length}</b>`, mainMenu(isOn));
        return res.status(200).json({ ok: true });
      }
      if (data === "help") {
        await tgCall("answerCallbackQuery", { callback_query_id: cq.id });
        await editMsg(chatId, msgId, `ℹ️ <b>Commands</b>\n\n• <code>/panel</code>\n• <code>/gen 1 30</code>\n• <code>/custom NAME 100 30</code>\n• <code>/ban KEY</code>\n• <code>/unban KEY</code>\n• <code>/del KEY</code>\n• <code>/stats</code>\n• <code>/broadcast MSG</code>`, mainMenu(isOn));
        return res.status(200).json({ ok: true });
      }
      await tgCall("answerCallbackQuery", { callback_query_id: cq.id });
      return res.status(200).json({ ok: true });
    }

    // TEXT COMMANDS
    const msg = update.message; if (!msg || !msg.text) return res.status(200).json({ ok: true });
    const chatId = msg.chat.id, fromId = String(msg.from?.id || ""), text = msg.text.trim();
    if (fromId !== ADMIN_ID) { await sendMsg(chatId, "⛔ <b>Access Denied!</b>"); return res.status(200).json({ ok: true }); }

    const parts = text.split(/\s+/), cmd = parts[0].toLowerCase().split("@")[0];
    if (cmd === "/start" || cmd === "/panel" || cmd === "/help") {
      const d = await getKv(), isOn = ((d.server || {}).status || "on") === "on";
      await sendMsg(chatId, `⚡ <b>SepaxYt Kuro Panel</b>\nTap buttons to manage:`, mainMenu(isOn));
      return res.status(200).json({ ok: true });
    }
    if (cmd === "/stats") {
      const d = await getKv(), keys = d.keys || [], users = d.users || [], isOn = ((d.server || {}).status || "on") === "on", active = keys.filter(k => k.status === 1 && (!k.expired_date || new Date(k.expired_date).getTime() > Date.now())).length;
      await sendMsg(chatId, `📊 <b>Stats</b>\n\n🔑 Total: <b>${keys.length}</b>\n✅ Active: <b>${active}</b>\n👥 Users: <b>${users.length}</b>`, mainMenu(isOn));
      return res.status(200).json({ ok: true });
    }
    if (cmd === "/gen") {
      const maxDevices = parseInt(parts[1], 10) || 1, days = parseInt(parts[2], 10) || 30, keyVal = randKey(20), expMs = Date.now() + days * 86400000;
      const d = await getKv(), keys = d.keys || [];
      keys.push({ id: Date.now(), game: "PUBG", user_key: keyVal, custom_name: "RANDOM", duration: days, max_devices: maxDevices, devices: "", expired_date: expMs, created_at: Date.now(), status: 1, registrator: "CHAUDHARY" });
      await saveKv("sx_keys", keys); await pushLog(d.logs, `Generated ${days}D key`);
      await sendMsg(chatId, `🎉 <b>Key:</b> <code>${keyVal}</code>\n⏳ ${fmtDateTime(expMs)}\n📱 ${maxDevices}`);
      return res.status(200).json({ ok: true });
    }
    if (cmd === "/custom") {
      const cname = (parts[1] || "").toUpperCase().replace(/[^A-Z0-9_-]/g, ""), maxDevices = parseInt(parts[2], 10) || 1, days = parseInt(parts[3], 10) || 30;
      if (cname.length < 3) { await sendMsg(chatId, "⚠️ <code>/custom NAME 100 30</code>"); return res.status(200).json({ ok: true }); }
      const d = await getKv(), keys = d.keys || [];
      if (keys.some(k => k.user_key === cname)) { await sendMsg(chatId, "⚠️ Key exists!"); return res.status(200).json({ ok: true }); }
      keys.push({ id: Date.now(), game: "PUBG", user_key: cname, custom_name: cname, duration: days, max_devices: maxDevices, devices: "", expired_date: Date.now() + days * 86400000, created_at: Date.now(), status: 1, registrator: "CHAUDHARY" });
      await saveKv("sx_keys", keys); await pushLog(d.logs, `Created custom ${cname}`);
      await sendMsg(chatId, `🎉 <b>${cname}</b> created!\n⏳ ${days}D\n📱 ${maxDevices}`);
      return res.status(200).json({ ok: true });
    }
    if (cmd === "/ban" || cmd === "/unban") {
      const target = parts[1]; if (!target) { await sendMsg(chatId, `⚠️ <code>${cmd} KEY</code>`); return res.status(200).json({ ok: true }); }
      const d = await getKv(), keys = d.keys || [], k = keys.find(x => x.user_key === target);
      if (!k) { await sendMsg(chatId, "❌ Not found"); return res.status(200).json({ ok: true }); }
      k.status = cmd === "/ban" ? 0 : 1; await saveKv("sx_keys", keys); await pushLog(d.logs, `${cmd} ${target}`);
      await sendMsg(chatId, cmd === "/ban" ? `⛔ Banned <code>${target}</code>` : `✅ Unbanned <code>${target}</code>`);
      return res.status(200).json({ ok: true });
    }
    if (cmd === "/del") {
      const target = parts[1]; if (!target) { await sendMsg(chatId, "⚠️ <code>/del KEY</code>"); return res.status(200).json({ ok: true }); }
      const d = await getKv(), keys = d.keys || [], nk = keys.filter(k => k.user_key !== target);
      if (nk.length === keys.length) { await sendMsg(chatId, "❌ Not found"); return res.status(200).json({ ok: true }); }
      await saveKv("sx_keys", nk); await pushLog(d.logs, `Deleted ${target}`);
      await sendMsg(chatId, `🗑 Deleted <code>${target}</code>`);
      return res.status(200).json({ ok: true });
    }
    if (cmd === "/broadcast") {
      const textMsg = text.slice(cmd.length).trim();
      if (!textMsg) { await sendMsg(chatId, "⚠️ <code>/broadcast Your msg</code>"); return res.status(200).json({ ok: true }); }
      const d = await getKv(), srv = d.server || {};
      srv.notice = textMsg; await saveKv("sx_server", srv);
      await sendMsg(chatId, `📢 Notice broadcasted to panel!`);
      return res.status(200).json({ ok: true });
    }

    await sendMsg(chatId, "❓ Unknown. Use /panel");
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("BOT ERR:", err);
    return res.status(200).json({ ok: true });
  }
};