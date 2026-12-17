const {
  verifySession, getCookie, isSameOrigin
} = require("../../lib/admin-auth");

const SHEET_URL = process.env.GOOGLE_APPS_SCRIPT_URL;
const API_KEY = process.env.ORDER_API_KEY;

async function callSheet(payload) {
  if (!SHEET_URL || !API_KEY) throw new Error("ระบบยังไม่ได้ตั้งค่า");
  const response = await fetch(SHEET_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, apiKey: API_KEY })
  });
  if (!response.ok) throw new Error("เชื่อมต่อฐานข้อมูลไม่สำเร็จ");
  return response.json();
}

function authenticated(req) {
  return verifySession(getCookie(req), process.env.ADMIN_SESSION_SECRET);
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  if (!authenticated(req)) return res.status(401).json({ error: "กรุณาเข้าสู่ระบบใหม่" });

  if (req.method === "GET") {
    try {
      const result = await callSheet({ action: "adminListOrders" });
      if (!result.ok) return res.status(400).json({ error: result.error || "โหลดรายการไม่สำเร็จ" });
      return res.status(200).json({ orders: Array.isArray(result.orders) ? result.orders : [] });
    } catch {
      return res.status(503).json({ error: "ไม่สามารถโหลดรายการออเดอร์ได้" });
    }
  }

  if (req.method === "PATCH") {
    if (!isSameOrigin(req)) return res.status(403).json({ error: "คำขอไม่ถูกต้อง" });
    const body = req.body || {};
    const orderId = typeof body.orderId === "string" ? body.orderId.trim().toUpperCase() : "";
    if (!/^RH-[0-9]{8}-[A-F0-9]{8}$/.test(orderId)) {
      return res.status(400).json({ error: "เลขออเดอร์ไม่ถูกต้อง" });
    }
    const allowedStatuses = [
      "ได้รับคำสั่งซื้อแล้ว", "กำลังเตรียมสินค้า", "พร้อมจัดส่ง",
      "กำลังจัดส่ง", "จัดส่งสำเร็จ"
    ];
    const payload = { action: "adminUpdateOrder", orderId };
    if (Object.prototype.hasOwnProperty.call(body, "shippingFee")) {
      const fee = Number(body.shippingFee);
      if (!Number.isSafeInteger(fee) || fee < 0 || fee > 100000) {
        return res.status(400).json({ error: "ค่าจัดส่งต้องเป็นจำนวนเต็มตั้งแต่ 0 ถึง 100,000 บาท" });
      }
      payload.shippingFee = fee;
    }
    if (Object.prototype.hasOwnProperty.call(body, "status")) {
      if (!allowedStatuses.includes(body.status)) {
        return res.status(400).json({ error: "สถานะออเดอร์ไม่ถูกต้อง" });
      }
      payload.status = body.status;
    }
    if (!("shippingFee" in payload) && !("status" in payload)) {
      return res.status(400).json({ error: "ไม่มีข้อมูลที่ต้องการแก้ไข" });
    }
    try {
      if (payload.status === "กำลังเตรียมสินค้า") {
        const paymentData = await callSheet({ action: "adminListPayments" });
        const paid = (paymentData.payments || []).some(payment => payment.orderId === orderId && payment.state === "PAID");
        if (!paymentData.ok || !paid) {
          return res.status(409).json({ error: "เริ่มเตรียมสินค้าได้หลังยืนยันรับชำระเงินแล้วเท่านั้น" });
        }
      }
      const result = await callSheet(payload);
      if (!result.ok) return res.status(400).json({ error: result.error || "บันทึกไม่สำเร็จ" });
      return res.status(200).json({ ok: true });
    } catch {
      return res.status(503).json({ error: "บันทึกข้อมูลไม่สำเร็จ กรุณาลองใหม่" });
    }
  }

  res.setHeader("Allow", "GET, PATCH");
  return res.status(405).json({ error: "Method not allowed" });
};
