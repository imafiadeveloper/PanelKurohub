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
      const rawBody =
        typeof req.body === "string"
          ? req.body
          : new URLSearchParams(req.body || {}).toString();
      const r = await fetch(relayUrl, {
        method: "POST",
        headers: {
          "Content-Type": req.headers["content-type"] || "application/x-www-form-urlencoded"
        },
        body: rawBody
      });
      const txt = await r.text();
      res
        .status(r.status)
        .setHeader("Content-Type", r.headers.get("content-type") || "text/plain; charset=utf-8");
      return res.send(txt);
    } catch (e) {
      return res.status(502).send("RELAY_ERROR");
    }
  }

  let params = {};
  if (typeof req.body === "string") {
    params = Object.fromEntries(new URLSearchParams(req.body));
  } else if (req.body && typeof req.body === "object") {
    params = req.body;
  }

  const type = String(params.type || "").trim();
  const isInit = type === "init" || type === "696e6974";

  return res.status(200).json({
    success: true,
    message: isInit ? "Initialized" : "OK",
    sessionid: "sepax_" + Date.now().toString(36),
    owner,
    appinfo: {
      numUsers: "1",
      numKeys: "1",
      version: "1.0",
      customerPanelLink: "https://sepax.dpdns.org"
    },
    info: {
      username: owner,
      subscriptions: [
        {
          subscription: "VIP",
          key: "SEPAX-VIP",
          expiry: String(Math.floor(Date.now() / 1000) + 86400 * 30)
        }
      ]
    }
  });
};
