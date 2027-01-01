const crypto = require("crypto");

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function redis(cmd) {
  if (!KV_URL || !KV_TOKEN) return null;
  const r = await fetch(KV_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${KV_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd)
  });
  return r.json().catch(() => null);
}

function parseJson(v, fb) {
  if (v == null) return fb;
  if (typeof v !== "string") return v;
  try {
    const p = JSON.parse(v);
    return typeof p === "string" ? JSON.parse(p) : p;
  } catch { return fb; }
}

function decodeHex(hex) {
  const s = String(hex || "").trim();
  if (!/^[0-9a-fA-F]+$/.test(s) || s.length % 2 !== 0) return s;
  return Buffer.from(s, "hex").toString("utf8");
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") return res.status(200).end();

  const owner = String(req.query?.owner || "CHAUDHARY");

  if (req.method === "GET") {
    return res.status(200).json({ ok: true, service: "keyauth-compat-1.0", owner });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ success: false, message: "Method not allowed" });
  }

  const relayUrl = process.env.KEYAUTH_RELAY_URL;
  if (relayUrl) {
    try {
      const rawBody = typeof req.body === "string" ? req.body : new URLSearchParams(req.body || {}).toString();
      const r = await fetch(relayUrl, {
        method: "POST",
        headers: { "Content-Type": req.headers["content-type"] || "application/x-www-form-urlencoded" },
        body: rawBody
      });
      const txt = await r.text();
      res.status(r.status).setHeader("Content-Type", r.headers.get("content-type") || "text/plain; charset=utf-8");
      return res.send(txt);
    } catch {
      return res.status(502).send("RELAY_ERROR");
    }
  }

  let params = {};
  if (typeof req.body === "string") {
    params = Object.fromEntries(new URLSearchParams(req.body));
  } else if (req.body && typeof req.body === "object") {
    params = req.body;
  }

  const rawType = String(params.type || "").trim();
  const type = decodeHex(rawType);

  if (type === "init") {
    return res.status(200).json({
      success: true,
      message: "Initialized",
      sessionid: "sepax_" + crypto.randomBytes(6).toString("hex"),
      owner,
      appinfo: {
        numUsers: "1",
        numKeys: "1",
        version: "1.0",
        customerPanelLink: "https://sepax.dpdns.org"
      }
    });
  }

  if (type === "license" || type === "login") {
    const keyInput = String(params.key || params.username || "").trim();
    const keys = parseJson((await redis(["GET", "sx_keys"]))?.result, []);
    const found = keys.find(k => String(k.key || "").trim() === keyInput && k.status !== "banned");
    if (!found) {
      return res.status(200).json({ success: false, message: "Invalid license key" });
    }
    return res.status(200).json({
      success: true,
      message: "Logged in!",
      info: {
        username: keyInput,
        subscriptions: [{ subscription: "VIP", key: keyInput, expiry: String(Math.floor((found.expiry || Date.now() + 86400000) / 1000)) }]
      }
    });
  }

  return res.status(200).json({ success: true, message: "OK" });
};
