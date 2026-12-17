const SHEET_URL = process.env.GOOGLE_APPS_SCRIPT_URL;
const API_KEY = process.env.ORDER_API_KEY;
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_CHAT_IDS = [...new Set([process.env.TELEGRAM_CHAT_ID, process.env.TELEGRAM_CHAT_ID_2].map((id) => String(id || "").trim()).filter(Boolean))];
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

async function notifyTelegram(order) {
  if (!TELEGRAM_BOT_TOKEN || TELEGRAM_CHAT_IDS.length === 0) return { sent: false };
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"]/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"
  }[ch]));
  const message = [
    "🍪 <b>RINDA HOMEMADE</b>",
    "━━━━━━━━━━━━━━━━━━",
    "🛎️ <b>มีคำสั่งซื้อใหม่</b>",
    "",
    `เลขออเดอร์: <code>${escapeHtml(order.orderId)}</code>`,
    `📦 จำนวน: <b>${escapeHtml(order.quantity)} ถุง</b>`,
    `ชื่อ: ${escapeHtml(order.name)}`,
    `โทร: <code>${escapeHtml(order.phone)}</code>`,
    `พื้นที่: ${escapeHtml(order.area)}`,
    "",
    `ค่าสินค้า: <b>${escapeHtml(order.subtotal)} บาท</b>`,
    `ค่าจัดส่ง: ${escapeHtml(order.shippingFee)} บาท`,
    `ยอดรวม: ${escapeHtml(order.total)} บาท`,
    "สถานะ: ได้รับคำสั่งซื้อแล้ว"
  ].join("\n");

  try {
    const results = await Promise.all(TELEGRAM_CHAT_IDS.map(async (chatId) => {
      try {
        const response = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text: message, parse_mode: "HTML" })
        });
        if (!response.ok) return false;
        const result = await response.json();
        return Boolean(result.ok);
      } catch {
        return false;
      }
    }));
    return { sent: results.length > 0 && results.every(Boolean), recipients: results.length };
  } catch {
    return { sent: false };
  }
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

      const notification = await notifyTelegram({
        orderId: result.orderId,
        name: order.name,
        phone: order.phone,
        area: order.area,
        quantity: order.quantity,
        subtotal: Math.floor(order.quantity / 7) * 100 + (order.quantity % 7) * 15,
        shippingFee: result.shippingFee,
        total: result.total
      });

      return res.status(201).json({
        orderId: result.orderId,
        shippingFee: result.shippingFee,
        total: result.total,
        paymentReady: Boolean(result.paymentReady),
        notificationSent: notification.sent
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
