import crypto from "crypto";

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ status: false, reason: "Method not allowed" });

  const { game, user_key, serial } = req.body || {};
  if (!game || !user_key || !serial) {
    return res.status(200).json({ status: false, reason: "PASTE YOUR KEY!!" });
  }

  // NOTE: Vercel serverless has no shared localStorage.
  // For production, connect to a real DB (e.g. Vercel KV / Upstash / MongoDB).
  // Here we validate format + token as per Connect.php logic.

  const STATIC_WORDS = "Vm8Lk7Uj2JmsjCPVPVjrLa7zgfx3uz9E";
  const real = `${game}-${user_key}-${serial}-${STATIC_WORDS}`;
  const token = crypto.createHash("md5").update(real).digest("hex");

  // Example valid key check (replace with DB query)
  const validKeys = ["DEMO-KEY-123"]; // configure your keys
  if (!validKeys.includes(user_key)) {
    return res.status(200).json({ status: false, reason: "WRONG KEY!!" });
  }

  return res.status(200).json({
    status: true,
    data: {
      SLOT: 3,
      EXP: "2025-12-31 23:59:59",
      modname: "@SepaxYt",
      mod_status: "Safe",
      credit: "Welcome to SepaxYt",
      token,
      key: 1,
      rng: Math.floor(Date.now() / 1000)
    }
  });
}
