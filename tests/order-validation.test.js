const test = require("node:test");
const assert = require("node:assert/strict");
const { validateOrder } = require("../lib/order-validation");

test("accepts a valid RINDA order and calculates price on the server", () => {
  const result = validateOrder({
    name: "สมชาย ใจดี",
    phone: "0812345678",
    address: "บ้านเลขที่ 12 หมู่ 3",
    area: "พื้นที่ใกล้เคียง",
    quantity: 2,
    unitPrice: 999
  });
  assert.equal(result.ok, true);
  assert.equal(result.value.unitPrice, 15);
  assert.equal(result.value.subtotal, 30);
});

test("rejects invalid quantities", () => {
  for (const quantity of [0, -1, 1.5, 31, "abc"]) {
    assert.equal(validateOrder({
      name: "สมชาย", phone: "0812345678", address: "บ้านเลขที่ 12 หมู่ 3",
      area: "พื้นที่ใกล้เคียง", quantity
    }).ok, false);
  }
});

test("rejects unknown delivery areas", () => {
  const result = validateOrder({
    name: "สมชาย", phone: "0812345678", address: "บ้านเลขที่ 12 หมู่ 3",
    area: "ฟรีค่าส่ง", quantity: 1
  });
  assert.equal(result.ok, false);
});

test("limits customer-provided text lengths", () => {
  const result = validateOrder({
    name: "สมชาย ใจดี", phone: "0812345678", address: "บ้านเลขที่ 12 หมู่ 3",
    area: "พื้นที่ใกล้เคียง", note: "x".repeat(1000), quantity: 1
  });
  assert.equal(result.ok, true);
  assert.equal(result.value.note.length, 500);
});
