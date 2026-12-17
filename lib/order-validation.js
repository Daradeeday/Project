const ALLOWED_AREAS = new Set(["ในหมู่บ้าน/ชุมชนเดียวกัน","นอกหมู่บ้าน"]);
const PRODUCTS = Object.freeze({
  "mini-butter": { name: "มินิคุกกี้เนยสด แบบกระปุก 3 ออนซ์", unit: "กระปุก", unitPrice: 10 },
  "mini-choc": { name: "มินิคุกกี้เนยสดช็อคชิพ กระปุก 3 ออนซ์", unit: "กระปุก", unitPrice: 10 },
  "pouch-butter": { name: "คุกกี้เนยสด แบบซอง 4 ชิ้น", unit: "ซอง", unitPrice: 15 },
  "pouch-choc": { name: "คุกกี้เนยสดช็อคชิพ แบบซอง 4 ชิ้น", unit: "ซอง", unitPrice: 15 }
});
function cleanText(value, maxLength) { return String(value ?? "").trim().slice(0, maxLength); }
function validateOrder(input) {
  const name = cleanText(input.name, 100);
  const phone = String(input.phone ?? "").replace(/\D/g, "");
  const address = cleanText(input.address, 500);
  const area = cleanText(input.area, 80);
  const note = cleanText(input.note, 500);
  if (name.length < 2) return { ok: false, error: "กรุณากรอกชื่อผู้รับให้ถูกต้อง" };
  if (!/^0?\d{8,9}$/.test(phone) || phone.length < 9 || phone.length > 10) return { ok: false, error: "กรุณากรอกเบอร์โทรศัพท์ให้ถูกต้อง" };
  if (!address) return { ok: false, error: "กรุณากรอกที่อยู่จัดส่ง" };
  if (!ALLOWED_AREAS.has(area)) return { ok: false, error: "กรุณาเลือกพื้นที่จัดส่ง" };
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 4) return { ok: false, error: "กรุณาเลือกสินค้าอย่างน้อย 1 รายการ" };
  const seen = new Set();
  const items = [];
  let quantity = 0, subtotal = 0;
  for (const item of input.items) {
    const id = String(item?.id || "");
    const product = PRODUCTS[id];
    const count = Number(item?.quantity);
    if (!product || seen.has(id) || !Number.isSafeInteger(count) || count < 1 || count > 30) return { ok: false, error: "รายการสินค้าหรือจำนวนไม่ถูกต้อง" };
    seen.add(id);
    quantity += count;
    subtotal += count * product.unitPrice;
    items.push({ id, name: product.name, unit: product.unit, quantity: count, unitPrice: product.unitPrice });
  }
  if (quantity < 1 || quantity > 30) return { ok: false, error: "จำนวนสินค้ารวมต้องอยู่ระหว่าง 1–30 ชิ้น" };
  const productSummary = items.map(p => p.name + " × " + p.quantity + " " + p.unit).join(" / ");
  return { ok: true, value: { name, phone, address, area, note, quantity, unitPrice: subtotal / quantity, subtotal, items, productSummary } };
}
module.exports = { validateOrder, ALLOWED_AREAS };