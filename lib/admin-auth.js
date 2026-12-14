const crypto = require("node:crypto");

const COOKIE_NAME = "rinda_admin_session";
const SESSION_SECONDS = 8 * 60 * 60;

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function parsePasswordHash(encoded) {
  const parts = String(encoded || "").split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt" ||
      !/^[a-f0-9]{32,128}$/i.test(parts[1]) ||
      !/^[a-f0-9]{128}$/i.test(parts[2])) {
    throw new Error("ADMIN_PASSWORD_HASH must use scrypt$saltHex$hashHex format");
  }
  return { salt: parts[1], hash: parts[2] };
}

function scryptAsync(password, salt, length) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, length, (error, key) => error ? reject(error) : resolve(key));
  });
}

async function verifyPassword(password, encodedHash) {
  const { salt, hash } = parsePasswordHash(encodedHash);
  const derived = await scryptAsync(String(password), Buffer.from(salt, "hex"), 64);
  return safeEqual(derived, Buffer.from(hash, "hex"));
}

function sign(value, secret) {
  return crypto.createHmac("sha256", secret).update(value).digest("base64url");
}

function createSession(secret, now = Date.now()) {
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error("ADMIN_SESSION_SECRET must be at least 32 bytes");
  const payload = Buffer.from(JSON.stringify({
    role: "owner",
    iat: Math.floor(now / 1000),
    exp: Math.floor(now / 1000) + SESSION_SECONDS
  })).toString("base64url");
  return payload + "." + sign(payload, secret);
}

function verifySession(token, secret, now = Date.now()) {
  if (!token || !secret || Buffer.byteLength(secret) < 32) return false;
  const parts = String(token).split(".");
  if (parts.length !== 2) return false;
  const expected = sign(parts[0], secret);
  if (!safeEqual(parts[1], expected)) return false;
  try {
    const payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    const current = Math.floor(now / 1000);
    return payload.role === "owner" &&
      Number.isInteger(payload.iat) &&
      Number.isInteger(payload.exp) &&
      payload.iat <= current + 60 &&
      payload.exp > current &&
      payload.exp - payload.iat <= SESSION_SECONDS;
  } catch {
    return false;
  }
}

function getCookie(req, name = COOKIE_NAME) {
  const header = String(req.headers?.cookie || "");
  for (const item of header.split(";")) {
    const index = item.indexOf("=");
    if (index < 0) continue;
    if (item.slice(0, index).trim() === name) return item.slice(index + 1).trim();
  }
  return "";
}

function sessionCookie(token) {
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_SECONDS}`;
}

function clearSessionCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

function isSameOrigin(req) {
  const origin = req.headers?.origin;
  const host = req.headers?.host;
  if (!origin || !host) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host === host && parsed.protocol === "https:";
  } catch {
    return false;
  }
}

module.exports = {
  COOKIE_NAME,
  SESSION_SECONDS,
  parsePasswordHash,
  verifyPassword,
  createSession,
  verifySession,
  getCookie,
  sessionCookie,
  clearSessionCookie,
  isSameOrigin
};
