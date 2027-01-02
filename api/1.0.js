const crypto = require("crypto");

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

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

function decodeHex(val) {
  const s = String(val || "").trim();
  if (!s) return "";
  if (/^[0-9a-fA-F]+$/.test(s) && s.length % 2 === 0) {
    try {
      return Buffer.from(s, "hex").toString("utf8").trim();
    } catch {
      return s;
    }
  }
  return s;
}

function readRawBody(req) {
  return new Promise((resolve) => {
    if (typeof req.body === "string") return resolve(req.body);
    if (req.body && typeof req.body === "object") return resolve(req.body);
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
    });
    req.on("end", () => resolve(data));
    req.on("error", () => resolve(""));
  });
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Cache-Control", "no-store, max-age=0, no-cache");

  if (req.method === "OPTIONS") return res.status(200).end();

  const owner = String(req.query?.owner || "CHAUDHARY");

  if (req.method === "GET") {
    return res.status(200).json({
      ok: true,
      service: "keyauth-compat-1.0",
      owner,
    });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ success: false, message: "Method not allowed" });
  }

  const relayUrl = process.env.KEYAUTH_RELAY_URL;
  const raw = await readRawBody(req);

  if (relayUrl) {
    try {
      const bodyStr =
        typeof raw === "string"
          ? raw
          : new URLSearchParams(raw || {}).toString();
      const r = await fetch(relayUrl, {
        method: "POST",
        headers: {
          "Content-Type":
            req.headers["content-type"] || "application/x-www-form-urlencoded",
        },
        body: bodyStr,
      });
      const txt = await r.text();
      res
        .status(r.status)
        .setHeader(
          "Content-Type",
          r.headers.get("content-type") || "text/plain; charset=utf-8"
        );
      return res.send(txt);
    } catch {
      return res.status(502).send("RELAY_ERROR");
    }
  }

  let params = {};
  if (typeof raw === "string" && raw.length > 0) {
    try {
      params = JSON.parse(raw);
    } catch {
      params = Object.fromEntries(new URLSearchParams(raw));
    }
  } else if (raw && typeof raw === "object") {
    params = raw;
  }

  const type = decodeHex(params.type || req.query?.type || "").toLowerCase();
  const keyInput = decodeHex(params.key || params.username || "");
  const hwid = decodeHex(params.hwid || params.serial || "");
  const sessionid = "sepax_" + crypto.randomBytes(8).toString("hex");

  console.log("[KEYAUTH_1_0]", JSON.stringify({ type, hasKey: Boolean(keyInput), hwid }));

  if (!type || type === "init") {
    return res.status(200).json({
      success: true,
      message: "Initialized",
      sessionid,
      owner,
      appinfo: {
        numUsers: "1",
        numOnlineUsers: "1",
        numKeys: "1",
        version: "1.0",
        customerPanelLink: "https://sepax.dpdns.org",
      },
    });
  }

  if (type === "license" || type === "login") {
    const keys = parseJson((await redis(["GET", "sx_keys"]))?.result, []);
    const found = keys.find(
      (k) =>
        String(k.user_key || k.key || "").trim() === keyInput &&
        k.status !== "banned" &&
        k.status !== 0
    );

    if (!found) {
      return res.status(200).json({
        success: false,
        message: "Invalid license key",
      });
    }

    const expSec = Math.floor(
      (found.expired_date || found.expiry || Date.now() + 86400000) / 1000
    );

    return res.status(200).json({
      success: true,
      message: "Logged in!",
      info: {
        username: keyInput,
        subscriptions: [
          {
            subscription: "VIP",
            key: keyInput,
            expiry: String(expSec),
          },
        ],
        ip: req.headers["x-forwarded-for"] || "127.0.0.1",
        hwid,
      },
    });
  }

  if (type === "check" || type === "var" || type === "log") {
    return res.status(200).json({
      success: true,
      message: "OK",
      sessionid,
    });
  }

  return res.status(200).json({
    success: true,
    message: "OK",
    sessionid,
  });
};
