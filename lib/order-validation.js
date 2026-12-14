const ALLOWED_AREAS = new Set([
  "ในหมู่บ้าน/ชุมชนเดียวกัน",
  "พื้นที่ใกล้เคียง",
  "พื้นที่อื่น (รอร้านยืนยัน)"
]);

function cleanText(value, maxLength) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function validateOrder(input) {
  const name = cleanText(input.name, 100);
  const phone = String(input.phone ?? "").replace(/\\D/g, "");
  const address = cleanText(input.address, 500);
  const area = cleanText(input.area, 80);
  const note = cleanText(input.note, 500);
  const quantity = Number(input.quantity);

  if (name.length < 2) return { ok: false, error: "กรุณากรอกชื่อผู้รับให้ถูกต้อง" };
  if (!/^0?\\d{8,9}$/.test(phone) || phone.length < 9 || phone.length > 10) {
    return { ok: false, error: "กรุณากรอกเบอร์โทรศัพท์ให้ถูกต้อง" };
  }
  if (address.length < 8) return { ok: false, error: "กรุณากรอกที่อยู่จัดส่งให้ครบถ้วน" };
  if (!ALLOWED_AREAS.has(area)) return { ok: false, error: "กรุณาเลือกพื้นที่จัดส่ง" };
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 30) {
    return { ok: false, error: "จำนวนสินค้าต้องอยู่ระหว่าง 1–30 ถุง" };
  }

  return {
    ok: true,
    value: { name, phone, address, area, note, quantity, unitPrice: 15, subtotal: quantity * 15 }
  };
}

module.exports = { validateOrder, ALLOWED_AREAS };
