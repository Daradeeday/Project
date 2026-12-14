const test = require("node:test");
const assert = require("node:assert/strict");

process.env.GOOGLE_APPS_SCRIPT_URL = "https://script.example.test/exec";
process.env.ORDER_API_KEY = "test-server-key";
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.TELEGRAM_CHAT_ID;

const handler = require("../api/orders");

function responseRecorder() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

test("POST creates an order with server-authoritative price", async () => {
  const originalFetch = global.fetch;
  let sent;
  global.fetch = async (_url, options) => {
    sent = JSON.parse(options.body);
    return { ok: true, json: async () => ({ ok: true, orderId: "RH-20261214-ABCD" }) };
  };
  try {
    const res = responseRecorder();
    await handler({
      method: "POST",
      body: {
        name: "สมชาย ใจดี",
        phone: "081-234-5678",
        address: "บ้านเลขที่ 12 หมู่ 3",
        area: "พื้นที่ใกล้เคียง",
        note: "",
        quantity: 2,
        unitPrice: 1
      }
    }, res);
    assert.equal(res.statusCode, 201);
    assert.equal(res.body.orderId, "RH-20261214-ABCD");
    assert.equal(sent.action, "create");
    assert.equal(sent.phone, "0812345678");
    assert.equal(sent.unitPrice, 15);
    assert.equal(sent.apiKey, "test-server-key");
  } finally {
    global.fetch = originalFetch;
  }
});

test("POST rejects invalid phone numbers before contacting Sheets", async () => {
  const originalFetch = global.fetch;
  let called = false;
  global.fetch = async () => { called = true; throw new Error("should not be called"); };
  try {
    const res = responseRecorder();
    await handler({
      method: "POST",
      body: {
        name: "สมชาย", phone: "abc", address: "บ้านเลขที่ 12 หมู่ 3",
        area: "พื้นที่ใกล้เคียง", quantity: 1
      }
    }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(called, false);
  } finally {
    global.fetch = originalFetch;
  }
});

test("GET tracks an order using normalized phone digits", async () => {
  const originalFetch = global.fetch;
  let sent;
  global.fetch = async (_url, options) => {
    sent = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({
        ok: true,
        order: { orderId: "RH-20261214-ABCD", phone: "0812345678", status: "ได้รับคำสั่งซื้อแล้ว" }
      })
    };
  };
  try {
    const res = responseRecorder();
    await handler({
      method: "GET",
      query: { id: "RH-20261214-ABCD", phone: "081-234-5678" }
    }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(sent.action, "track");
    assert.equal(sent.phone, "0812345678");
    assert.equal(res.body.orderId, "RH-20261214-ABCD");
  } finally {
    global.fetch = originalFetch;
  }
});

test("unsupported methods return 405", async () => {
  const res = responseRecorder();
  await handler({ method: "PUT" }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.Allow, "GET, POST");
});
