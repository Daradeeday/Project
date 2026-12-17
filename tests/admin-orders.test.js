const test = require("node:test");
const assert = require("node:assert/strict");
const { createSession, sessionCookie } = require("../lib/admin-auth");

process.env.GOOGLE_APPS_SCRIPT_URL = "https://script.example.test/exec";
process.env.ORDER_API_KEY = "server-test-key";
process.env.ADMIN_SESSION_SECRET = "x".repeat(48);
const handler = require("../api/admin/orders");

function responseRecorder() {
  return {
    statusCode: 200, headers: {}, body: undefined,
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}
function ownerHeaders() {
  return {
    cookie: sessionCookie(createSession(process.env.ADMIN_SESSION_SECRET)),
    origin: "https://shop.example.test",
    host: "shop.example.test"
  };
}

test("rejects unauthenticated admin requests", async () => {
  const res = responseRecorder();
  await handler({ method: "GET", headers: {} }, res);
  assert.equal(res.statusCode, 401);
});

test("GET returns orders from the authorized Apps Script action", async () => {
  const originalFetch = global.fetch;
  let payload;
  global.fetch = async (_url, options) => {
    payload = JSON.parse(options.body);
    return { ok: true, json: async () => ({ ok: true, orders: [{ orderId: "RH-20261214-1234ABCD" }] }) };
  };
  try {
    const res = responseRecorder();
    await handler({ method: "GET", headers: ownerHeaders() }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(payload.action, "adminListOrders");
    assert.equal(payload.apiKey, "server-test-key");
    assert.equal(res.body.orders.length, 1);
  } finally { global.fetch = originalFetch; }
});

test("PATCH validates and forwards shipping fee and fulfillment status", async () => {
  const originalFetch = global.fetch;
  let payload;
  global.fetch = async (_url, options) => {
    payload = JSON.parse(options.body);
    const result = payload.action === "adminListPayments" ? { ok: true, payments: [{ orderId: "RH-20261214-1234ABCD", state: "PAID" }] } : { ok: true };
    return { ok: true, json: async () => result };
  };
  try {
    const res = responseRecorder();
    await handler({
      method: "PATCH", headers: ownerHeaders(),
      body: { orderId: "RH-20261214-1234ABCD", shippingFee: 35, status: "กำลังเตรียมสินค้า" }
    }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(payload.action, "adminUpdateOrder");
    assert.equal(payload.shippingFee, 35);
    assert.equal(payload.status, "กำลังเตรียมสินค้า");
  } finally { global.fetch = originalFetch; }
});

test("PATCH rejects invalid fees and cross-origin requests", async () => {
  const res1 = responseRecorder();
  await handler({
    method: "PATCH", headers: ownerHeaders(),
    body: { orderId: "RH-20261214-1234ABCD", shippingFee: -1 }
  }, res1);
  assert.equal(res1.statusCode, 400);

  const headers = ownerHeaders();
  headers.origin = "https://attacker.example";
  const res2 = responseRecorder();
  await handler({
    method: "PATCH", headers,
    body: { orderId: "RH-20261214-1234ABCD", status: "จัดส่งสำเร็จ" }
  }, res2);
  assert.equal(res2.statusCode, 403);
});
