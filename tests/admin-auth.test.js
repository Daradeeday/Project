const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const {
  parsePasswordHash,
  verifyPassword,
  createSession,
  verifySession,
  getCookie,
  sessionCookie,
  clearSessionCookie,
  isSameOrigin
} = require("../lib/admin-auth");

test("parses only the expected scrypt password hash format", () => {
  assert.throws(() => parsePasswordHash("plain-text"));
  assert.throws(() => parsePasswordHash("scrypt$bad$salt"));
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.randomBytes(64).toString("hex");
  assert.deepEqual(parsePasswordHash(`scrypt$${salt}$${hash}`), { salt, hash });
});

test("verifies scrypt password hashes without storing plaintext", async () => {
  const salt = crypto.randomBytes(16);
  const key = await new Promise((resolve, reject) =>
    crypto.scrypt("test-password", salt, 64, (err, derived) => err ? reject(err) : resolve(derived))
  );
  const encoded = `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
  assert.equal(await verifyPassword("test-password", encoded), true);
  assert.equal(await verifyPassword("wrong-password", encoded), false);
});

test("signs owner sessions and rejects tampering and expiry", () => {
  const secret = "x".repeat(48);
  const now = 1_800_000_000_000;
  const token = createSession(secret, now);
  assert.equal(verifySession(token, secret, now + 1000), true);
  assert.equal(verifySession(token + "x", secret, now + 1000), false);
  assert.equal(verifySession(token, secret, now + 9 * 60 * 60 * 1000), false);
  assert.equal(verifySession(token, "y".repeat(48), now + 1000), false);
});

test("session cookies are HttpOnly, Secure and SameSite Strict", () => {
  const cookie = sessionCookie("abc");
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(clearSessionCookie(), /Max-Age=0/);
});

test("reads only the requested cookie", () => {
  assert.equal(getCookie({ headers: { cookie: "a=1; rinda_admin_session=token" } }), "token");
  assert.equal(getCookie({ headers: { cookie: "a=1" } }), "");
});

test("requires HTTPS same-origin requests for state changes", () => {
  assert.equal(isSameOrigin({ headers: { origin: "https://shop.example", host: "shop.example" } }), true);
  assert.equal(isSameOrigin({ headers: { origin: "https://evil.example", host: "shop.example" } }), false);
  assert.equal(isSameOrigin({ headers: { origin: "http://shop.example", host: "shop.example" } }), false);
});
