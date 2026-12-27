import crypto from "crypto";

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const SW = "Vm8Lk7Uj2JmsjCPVPVjrLa7zgfx3uz9E";

async function redis(cmd) {
  const r = await fetch(KV_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${KV_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd)
  });
  return r.json();
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();

  // Browser GET test ke liye friendly msg
  if (req.method !== "POST") {
    return res.status(200).json({ status: false, reason: "Use POST method with game, user_key, serial" });
  }

  const { game, user_key, serial } = req.body || {};
  if (!game || !user_key || !serial) {
    return res.status(200).json({ status: false, reason: "PASTE YOUR KEY!!" });
  }

  const srvRaw = await redis(["GET", "sx_server"]);
  const srv = JSON.parse(srvRaw?.result || "{}");
  if (srv.status === "off") {
    return res.status(200).json({ status: false, reason: srv.offlineMsg || "Server maintenance" });
  }

  const keysRaw = await redis(["GET", "sx_keys"]);
  const keys = JSON.parse(keysRaw?.result || "[]");
  const k = keys.find(x => x.user_key === user_key && x.game === game);

  if (!k) return res.status(200).json({ status: false, reason: "WRONG KEY!!" });
  if (k.status !== 1) return res.status(200).json({ status: false, reason: "KEY BANNED!!" });

  let exp = k.expired_date;
  if (!exp) {
    exp = new Date(Date.now() + k.duration * 86400000).toISOString();
    k.expired_date = exp;
  } else if (new Date(exp).getTime() < Date.now()) {
    return res.status(200).json({ status: false, reason: "KEY EXPIRED!!" });
  }

  let devs = k.devices ? k.devices.split(",").filter(Boolean) : [];
  if (!devs.includes(serial)) {
    if (devs.length >= k.max_devices) {
      return res.status(200).json({ status: false, reason: "KEY SLOTS FULL!!" });
    }
    devs.push(serial);
    k.devices = devs.join(",");
  }
  await redis(["SET", "sx_keys", JSON.stringify(keys)]);

  const real = `${game}-${user_key}-${serial}-${SW}`;
  const token = crypto.createHash("md5").update(real).digest("hex");
  const now = Math.floor(Date.now() / 1000);
  const expUnix = Math.floor(new Date(exp).getTime() / 1000);

  // ✅ FLAT + NESTED data dono (APK kisi bhi format me dhoondhe, kaam kare)
  return res.status(200).json({
    status: true,
    message: "Login Success",
    reason: "SUCCESS",
    device: devs.length,
    max_devices: k.max_devices,
    expiry: exp,
    exp: expUnix,
    expired_date: exp,
    EXP: exp,
    exdate: exp,
    token,
    real,
    modname: srv.modname || "@SepaxYt",
    mod_status: srv.ftextStatus || "Safe",
    credit: srv.ftextCredit || "Welcome to SepaxYt",
    ESP: srv.esp ? "on" : "off",
    Item: srv.items ? "on" : "off",
    AIM: srv.aimbot ? "on" : "off",
    SilentAim: srv.silentaim ? "on" : "off",
    BulletTrack: srv.bullettrack ? "on" : "off",
    Floating: srv.floatingtexts ? "on" : "off",
    Memory: srv.memory ? "on" : "off",
    Setting: srv.settings ? "on" : "off",
    rng: now,
    data: {
      SLOT: k.max_devices,
      EXP: exp,
      modname: srv.modname || "@SepaxYt",
      mod_status: srv.ftextStatus || "Safe",
      credit: srv.ftextCredit || "Welcome to SepaxYt",
      token,
      key: k.id,
      rng: now
    }
  });
}
