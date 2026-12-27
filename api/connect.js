import crypto from "crypto";
const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const SW = "Vm8Lk7Uj2JmsjCPVPVjrLa7zgfx3uz9E";

async function redis(cmd) {
  const r = await fetch(KV_URL, { method: "POST",
    headers: { Authorization: `Bearer ${KV_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd) });
  return r.json();
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method !== "POST") return res.status(405).json({ status: false, reason: "Method not allowed" });
  const { game, user_key, serial } = req.body || {};
  if (!game || !user_key || !serial) return res.status(200).json({ status: false, reason: "PASTE YOUR KEY!!" });

  const srv = JSON.parse((await redis(["GET", "sx_server"])).result || "{}");
  if (srv.status === "off") return res.status(200).json({ status: false, reason: srv.offlineMsg || "Maintenance" });

  const keys = JSON.parse((await redis(["GET", "sx_keys"])).result || "[]");
  const k = keys.find(x => x.user_key === user_key && x.game === game);
  if (!k) return res.status(200).json({ status: false, reason: "WRONG KEY!!" });
  if (k.status !== 1) return res.status(200).json({ status: false, reason: "KEY BANNED!!" });

  let exp = k.expired_date;
  if (!exp) { exp = new Date(Date.now() + k.duration * 86400000).toISOString(); k.expired_date = exp; }
  else if (new Date(exp).getTime() < Date.now()) return res.status(200).json({ status: false, reason: "KEY EXPIRED!!" });

  let devs = k.devices ? k.devices.split(",").filter(Boolean) : [];
  if (!devs.includes(serial)) {
    if (devs.length >= k.max_devices) return res.status(200).json({ status: false, reason: "KEY SLOTS FULL!!" });
    devs.push(serial); k.devices = devs.join(",");
  }
  await redis(["SET", "sx_keys", JSON.stringify(keys)]);

  const token = crypto.createHash("md5").update(`${game}-${user_key}-${serial}-${SW}`).digest("hex");
  return res.status(200).json({ status: true, data: {
    SLOT: k.max_devices, EXP: exp, modname: srv.modname || "@SepaxYt",
    mod_status: srv.ftextStatus || "Safe", credit: srv.ftextCredit || "Welcome to SepaxYt",
    token, key: k.id, rng: Math.floor(Date.now() / 1000)
  }});
}