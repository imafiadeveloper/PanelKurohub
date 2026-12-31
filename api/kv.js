const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function redis(cmd) {
  const r = await fetch(KV_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${KV_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd)
  });
  return r.json();
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();

  try {
    if (req.method === "GET") {
      const [u, k, r, s, l] = await Promise.all([
        redis(["GET", "sx_users"]),
        redis(["GET", "sx_keys"]),
        redis(["GET", "sx_ref"]),
        redis(["GET", "sx_server"]),
        redis(["GET", "sx_logs"])
      ]);
      return res.status(200).json({
        users: JSON.parse(u?.result || "[]"),
        keys: JSON.parse(k?.result || "[]"),
        refs: JSON.parse(r?.result || "[]"),
        server: JSON.parse(s?.result || "null"),
        logs: JSON.parse(l?.result || "[]")
      });
    }

    if (req.method === "POST") {
      const { key, value } = req.body || {};
      if (!key) return res.status(400).json({ error: "Missing key" });

      // === LOGIN HANDLER ===
      if (key === "__login") {
        const { username, password } = value || {};
        const u = await redis(["GET", "sx_users"]);
        const users = JSON.parse(u?.result || "[]");
        const user = users.find(x => x.username === username && x.password === password);

        if (!user) return res.status(401).json({ error: "INVALID" });
        if (user.status === 0) return res.status(403).json({ error: "BANNED" });
        if (user.expiry && user.expiry < Date.now()) return res.status(403).json({ error: "EXPIRED" });

        const token = "tok_" + Date.now() + "_" + Math.random().toString(36).slice(2, 10);
        return res.status(200).json({ ok: true, user, token });
      }

      // === OTP SEND HANDLER (basic) ===
      if (key === "__otp_send") {
        // Optional: aap yahan Telegram API call kar sakte ho
        return res.status(200).json({ ok: true });
      }

      // === OTP VERIFY HANDLER (basic) ===
      if (key === "__otp_verify") {
        // Optional: actual code check
        return res.status(200).json({ ok: true });
      }

      // === GENERIC SAVE ===
      await redis(["SET", key, JSON.stringify(value)]);
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: "Method not allowed" });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};