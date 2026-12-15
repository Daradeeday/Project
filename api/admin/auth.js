const {
  verifyPassword,
  createSession,
  verifySession,
  getCookie,
  sessionCookie,
  clearSessionCookie,
  isSameOrigin
} = require("../../lib/admin-auth");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  res.setHeader("Pragma", "no-cache");

  if (req.method === "GET") {
    const authenticated = verifySession(
      getCookie(req),
      process.env.ADMIN_SESSION_SECRET
    );
    return res.status(200).json({ authenticated });
  }

  if (req.method === "DELETE") {
    if (!isSameOrigin(req)) return res.status(403).json({ error: "คำขอไม่ถูกต้อง" });
    res.setHeader("Set-Cookie", clearSessionCookie());
    return res.status(200).json({ ok: true });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!isSameOrigin(req)) return res.status(403).json({ error: "คำขอไม่ถูกต้อง" });

  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!password || password.length > 256) {
    return res.status(400).json({ error: "กรุณากรอกรหัสผ่าน" });
  }

  const encodedHash = process.env.ADMIN_PASSWORD_HASH;
  const sessionSecret = process.env.ADMIN_SESSION_SECRET;
  if (!encodedHash || !sessionSecret) {
    return res.status(503).json({ error: "ระบบผู้ดูแลยังไม่ได้ตั้งค่า" });
  }

  try {
    const valid = await verifyPassword(password, encodedHash);
    if (!valid) return res.status(401).json({ error: "รหัสผ่านไม่ถูกต้อง" });

    const token = createSession(sessionSecret);
    res.setHeader("Set-Cookie", sessionCookie(token));
    return res.status(200).json({ ok: true });
  } catch {
    return res.status(503).json({ error: "ระบบเข้าสู่ระบบขัดข้อง กรุณาตรวจสอบการตั้งค่า" });
  }
};
