const crypto = require("crypto");

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const SW = "Vm8Lk7Uj2msjCPVPVjrLa7zgfx3uz9E";

async function redis(cmd) {
  if (!KV_URL || !KV_TOKEN) return null;
  const r = await fetch(KV_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${KV_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(cmd),
  });
  return r.json().catch(() => null);
}

function parseJson(v, fb) {
  if (v == null) return fb;
  if (typeof v !== "string") return v;
  try {
    const p = JSON.parse(v);
    return typeof p === "string" ? JSON.parse(p) : p;
  } catch {
    return fb;
  }
}

function fmtExp(input) {
  const ms = typeof input === "number" ? input : new Date(input).getTime();
  const dt = new Date(ms + 5.5 * 3600000);
  const p = (n) => String(n).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${p(dt.getUTCMonth() + 1)}-${p(dt.getUTCDate())} ${p(dt.getUTCHours())}:${p(dt.getUTCMinutes())}:${p(dt.getUTCSeconds())}`;
}

function renderBlockHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Access Denied</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: #12121a;
      font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      padding: 24px;
      color: #fff;
    }
    .card {
      width: 100%;
      max-width: 440px;
      background: #1b1726;
      border-radius: 18px;
      padding: 36px 24px 30px;
      text-align: center;
      border-top: 4px solid #ff2e63;
      box-shadow: 0 18px 50px rgba(0, 0, 0, 0.55);
    }
    .icon {
      font-size: 56px;
      line-height: 1;
      margin-bottom: 18px;
    }
    .title {
      font-size: 32px;
      font-weight: 800;
      letter-spacing: 0.5px;
      color: #f4e8ff;
      text-shadow: 0 0 18px rgba(186, 85, 255, 0.75);
      margin-bottom: 12px;
    }
    .sub {
      font-size: 22px;
      font-weight: 700;
      color: #e2c6ff;
      text-shadow: 0 0 14px rgba(168, 85, 247, 0.65);
      margin-bottom: 26px;
    }
    .footer {
      font-size: 14px;
      color: #93c5fd;
      font-weight: 600;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">&#9888;&#65039;</div>
    <div class="title">Access Restricted</div>
    <div class="sub">Direct browser access blocked</div>
    <div class="footer">Panel developer :- @luafucker</div>
  </div>
</body>
</html>`;
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Cache-Control", "no-store, max-age=0, no-cache");

  if (req.method === "OPTIONS") return res.status(200).end();

  if (req.method !== "POST") {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.status(403).send(renderBlockHtml());
  }

  const body = typeof req.body === "string" ? parseJson(req.body, {}) : (req.body || {});
  const { game, user_key, serial } = body;

  if (!game || !user_key || !serial) {
    return res.status(200).json({ status: false, reason: "PASTE YOUR KEY!!" });
  }

  const owner = (req.query?.owner || "").trim().toLowerCase();

  const srv = parseJson((await redis(["GET", "sx_server"]))?.result, {});
  if (srv.status === "off") {
    return res.status(200).json({ status: false, reason: srv.offlineMsg || "Server maintenance" });
  }

  const keys = parseJson((await redis(["GET", "sx_keys"]))?.result, []);
  const k = keys.find((x) => x.user_key === user_key && (!x.game || x.game === game));
  if (!k) return res.status(200).json({ status: false, reason: "WRONG KEY!!" });

  if (owner) {
    const keyOwner = (k.registrator || "").trim().toLowerCase();
    if (keyOwner && keyOwner !== owner) {
      return res.status(200).json({ status: false, reason: `KEY NOT FOR ${owner.toUpperCase()}!!` });
    }
  }
  if (k.status !== 1) return res.status(200).json({ status: false, reason: "KEY BANNED!!" });

  let expMs = k.expired_date
    ? typeof k.expired_date === "number"
      ? k.expired_date
      : new Date(k.expired_date).getTime()
    : 0;
  if (!expMs || isNaN(expMs)) {
    expMs = Date.now() + (k.duration || 1) * 86400000;
    k.expired_date = expMs;
  } else if (expMs < Date.now()) {
    return res.status(200).json({ status: false, reason: "KEY EXPIRED!!" });
  }

  const expStr = fmtExp(expMs);
  let devs = k.devices ? k.devices.split(",").filter(Boolean) : [];
  let changed = false;

  if (!devs.includes(serial)) {
    if (devs.length >= (k.max_devices || 1)) {
      return res.status(200).json({ status: false, reason: "KEY SLOTS FULL!!" });
    }
    devs.push(serial);
    k.devices = devs.join(",");
    changed = true;
  }

  if (changed) {
    await redis(["SET", "sx_keys", JSON.stringify(keys)]);
  }

  const real = `${game}-${user_key}-${serial}-${SW}`;
  const token = crypto.createHash("md5").update(real).digest("hex");
  const now = Math.floor(Date.now() / 1000);

  return res.status(200).json({
    status: true,
    data: {
      real,
      token,
      modname: srv.modname || "VIP MOD",
      mod_status: srv.ftextStatus || "Safe",
      credit: srv.ftextCredit || "MOD STATUS :- 100% SAFE",
      ESP: srv.esp ? "on" : "off",
      Item: srv.items ? "on" : "off",
      AIM: srv.aimbot ? "on" : "off",
      SilentAim: srv.silentaim ? "on" : "off",
      BulletTrack: srv.bullettrack ? "on" : "off",
      Floating: srv.floatingtexts ? "on" : "off",
      Memory: srv.memory ? "on" : "off",
      Setting: srv.settings ? "on" : "off",
      expired_date: expStr,
      EXP: expStr,
      exdate: expStr,
      device: String(k.max_devices ?? 1),
      rng: now,
    },
  });
};
