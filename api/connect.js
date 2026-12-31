const crypto = require("crypto");

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const SW = "Vm8Lk7Uj2msjCPVPVjrLa7zgfx3uz9E";

async function redis(cmd) {
  const r = await fetch(KV_URL, { method: "POST", headers: { Authorization: `Bearer ${KV_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify(cmd) });
  return r.json();
}
function parseJson(v, fb) { if (v == null) return fb; if (typeof v !== "string") return v; try { const p = JSON.parse(v); return typeof p === "string" ? JSON.parse(p) : p; } catch { return fb; } }
function fmtExp(input) {
  const ms = typeof input === "number" ? input : new Date(input).getTime();
  const dt = new Date(ms + 5.5 * 3600000), p = n => String(n).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${p(dt.getUTCMonth() + 1)}-${p(dt.getUTCDate())} ${p(dt.getUTCHours())}:${p(dt.getUTCMinutes())}:${p(dt.getUTCSeconds())}`;
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(200).json({ status: true, online: true, message: "SepaxYt Kuro API online. POST game, user_key, serial." });

  const { game, user_key, serial } = req.body || {};
  if (!game || !user_key || !serial) return res.status(200).json({ status: false, reason: "PASTE YOUR KEY!!" });
  const owner = (req.query?.owner || "").trim().toLowerCase();

  const srv = parseJson((await redis(["GET", "sx_server"]))?.result, {});
  if (srv.status === "off") return res.status(200).json({ status: false, reason: srv.offlineMsg || "Server maintenance" });

  const keys = parseJson((await redis(["GET", "sx_keys"]))?.result, []);
  const k = keys.find(x => x.user_key === user_key && (!x.game || x.game === game));
  if (!k) return res.status(200).json({ status: false, reason: "WRONG KEY!!" });

  if (owner) {
    const keyOwner = (k.registrator || "").trim().toLowerCase();
    if (keyOwner && keyOwner !== owner) return res.status(200).json({ status: false, reason: `KEY NOT FOR ${owner.toUpperCase()}!!` });
  }
  if (k.status !== 1) return res.status(200).json({ status: false, reason: "KEY BANNED!!" });

  let expMs = k.expired_date ? (typeof k.expired_date === "number" ? k.expired_date : new Date(k.expired_date).getTime()) : 0;
  if (!expMs || isNaN(expMs)) { expMs = Date.now() + (k.duration || 1) * 86400000; k.expired_date = expMs; }
  else if (expMs < Date.now()) return res.status(200).json({ status: false, reason: "KEY EXPIRED!!" });

  const expStr = fmtExp(expMs);
  let devs = k.devices ? k.devices.split(",").filter(Boolean) : [];
  if (!devs.includes(serial)) {
    if (devs.length >= (k.max_devices || 1)) return res.status(200).json({ status: false, reason: "KEY SLOTS FULL!!" });
    devs.push(serial); k.devices = devs.join(",");
  }
  await redis(["SET", "sx_keys", JSON.stringify(keys)]);

  const real = `${game}-${user_key}-${serial}-${SW}`;
  const token = crypto.createHash("md5").update(real).digest("hex");
  const now = Math.floor(Date.now() / 1000), expUnix = Math.floor(expMs / 1000);

  const resp = {
    status: true, message: "Login Success", reason: "SUCCESS",
    device: String(k.max_devices), max_devices: k.max_devices,
    expiry: expStr, exp: expUnix, expired_date: expStr,
    EXP: expStr, exdate: expStr, token, real,
    modname: srv.modname || "SepaxYt Kuro Panel Vip",
    mod_status: srv.ftextStatus || "Safe",
    credit: srv.ftextCredit || "Welcome to SepaxYt Kuro Panel Vip",
    notice: srv.notice || "",
    libName: srv.libName || "libSEPAXYT.so",
    libSize: srv.libSize || "", libPath: srv.libPath || "",
    ESP: srv.esp ? "on" : "off", Item: srv.items ? "on" : "off",
    AIM: srv.aimbot ? "on" : "off", SilentAim: srv.silentaim ? "on" : "off",
    BulletTrack: srv.bullettrack ? "on" : "off", Floating: srv.floatingtexts ? "on" : "off",
    Memory: srv.memory ? "on" : "off", Setting: srv.settings ? "on" : "off",
    rng: now,
    data: {
      real, token, modname: srv.modname || "SepaxYt Kuro Panel Vip",
      mod_status: srv.ftextStatus || "Safe", credit: srv.ftextCredit || "",
      notice: srv.notice || "", libName: srv.libName || "", libSize: srv.libSize || "", libPath: srv.libPath || "",
      ESP: srv.esp ? "on" : "off", Item: srv.items ? "on" : "off", AIM: srv.aimbot ? "on" : "off",
      SilentAim: srv.silentaim ? "on" : "off", BulletTrack: srv.bullettrack ? "on" : "off",
      Floating: srv.floatingtexts ? "on" : "off", Memory: srv.memory ? "on" : "off", Setting: srv.settings ? "on" : "off",
      expired_date: expStr, EXP: expStr, exdate: expStr, SLOT: k.max_devices,
      device: String(k.max_devices), key: k.id, rng: now
    }
  };
  return res.status(200).json(resp);
};