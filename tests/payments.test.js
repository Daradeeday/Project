const test = require("node:test");
const assert = require("node:assert/strict");
const { _test } = require("../api/payments");

test("CRC16-CCITT matches the standard check vector", () => {
  assert.equal(_test.crc16("123456789"), "29B1");
});

test("PromptPay payload encodes Thai mobile proxy and exact amount", () => {
  const payload = _test.promptPayPayload("0997519170", 125);
  assert.match(payload, /^00020101021229/);
  // Thai mobile proxy format: 0066 followed by the 9 digits after the leading zero.
  assert.ok(payload.includes("0066997519170"));
  assert.ok(payload.includes("5406125.00"));
  assert.match(payload, /6304[0-9A-F]{4}$/);
  assert.equal(payload.slice(-4), _test.crc16(payload.slice(0, -4)));
});
