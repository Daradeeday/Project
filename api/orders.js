const SHEET_URL = process.env.GOOGLE_APPS_SCRIPT_URL;
const API_KEY = process.env.ORDER_API_KEY;
const { validateOrder } = require("../lib/order-validation");

async function callSheet(payload) {
  if (!SHEET_URL || !API_KEY) throw new Error("ระบบยังไม่ได้ตั้งค่า Google Sheets");
  const response = await fetch(SHEET_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, apiKey: API_KEY })
  });
  if (!response.ok) throw new Error("เชื่อมต่อ Google Sheets ไม่สำเร็จ");
  return response.json();
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method === "POST") {
      const validation = validateOrder(req.body || {});
      if (!validation.ok) return res.status(400).json({ error: validation.error });
      const order = validation.value;

      const result = await callSheet({
        action: "create",
        name: order.name,
        phone: order.phone,
        address: order.address,
        area: order.area,
        note: order.note,
        quantity: order.quantity,
        unitPrice: 15,
        subtotal: Math.floor(order.quantity / 7) * 100 + (order.quantity % 7) * 15
      });
      if (!result.ok) return res.status(result.code === "DAILY_LIMIT" ? 429 : 400).json({ error: result.error || "บันทึกคำสั่งซื้อไม่สำเร็จ", code: result.code });

      return res.status(201).json({
        orderId: result.orderId,
        shippingFee: result.shippingFee,
        total: result.total,
        paymentReady: Boolean(result.paymentReady)
      });
    }

    if (req.method === "GET" && String(req.query?.availability || "") === "1") {
      const result = await callSheet({ action: "dailyCapacity" });
      if (!result.ok) return res.status(503).json({ error: "ไม่สามารถตรวจสอบจำนวนคิววันนี้ได้" });
      return res.status(200).json({ limit: 20, count: result.count, remaining: Math.max(0, 20 - Number(result.count || 0)), full: Number(result.count || 0) >= 20 });
    }

    if (req.method === "GET") {
      const id = String(req.query?.id || "").trim();
      const phone = String(req.query?.phone || "").replace(/\D/g, "");
      if (!/^RH-[A-Z0-9-]{8,32}$/i.test(id) || phone.length < 9 || phone.length > 10) {
        return res.status(400).json({ error: "กรุณากรอกเลขออเดอร์และเบอร์โทรให้ถูกต้อง" });
      }
      const result = await callSheet({ action: "track", orderId: id, phone });
      if (!result.ok) return res.status(404).json({ error: "ไม่พบคำสั่งซื้อ กรุณาตรวจสอบข้อมูลอีกครั้ง" });
      return res.status(200).json(result.order);
    }

    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed" });
  } catch {
    return res.status(500).json({ error: "ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง" });
  }
};
