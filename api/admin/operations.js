const { verifySession, getCookie, isSameOrigin } = require("../../lib/admin-auth");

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

async function notifyOrderConfirmed(result) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatIds = [...new Set([process.env.TELEGRAM_CHAT_ID, process.env.TELEGRAM_CHAT_ID_2].map((id) => String(id || "").trim()).filter(Boolean))];
  if (!token || !chatIds.length) return false;
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"]/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"
  }[ch]));
  const text = [
    "🍪 <b>RINDA HOMEMADE</b>",
    "━━━━━━━━━━━━━━━━━━",
    "🛎️ <b>ยืนยันออเดอร์แล้ว</b>",
    "",
    "เลขออเดอร์: <code>" + escapeHtml(result.orderId) + "</code>",
    "📦 จำนวนรวม: <b>" + escapeHtml(result.quantity) + " รายการ</b>",
    "ชื่อ: " + escapeHtml(result.orderName),
    "โทร: <code>" + escapeHtml(result.phone) + "</code>",
    "พื้นที่: " + escapeHtml(result.area),
    "",
    "ค่าสินค้า: <b>" + escapeHtml(result.subtotal) + " บาท</b>",
    "ค่าจัดส่ง: " + escapeHtml(result.shippingFee) + " บาท",
    "ยอดรวม: " + escapeHtml(result.total) + " บาท",
    "สถานะ: " + escapeHtml(result.orderStatus || "กำลังเตรียมสินค้า")
  ].join("\n");
  try {
    const results = await Promise.all(chatIds.map(async (chatId) => {
      const response = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML" })
      });
      const data = await response.json();
      return Boolean(response.ok && data.ok);
    }));
    return results.every(Boolean);
  } catch (error) {
    console.error("Telegram order confirmation notification failed:", error && error.name);
    return false;
  }
}

function owner(req) {
  return verifySession(getCookie(req), process.env.ADMIN_SESSION_SECRET);
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  if (!owner(req)) return res.status(401).json({ error: "กรุณาเข้าสู่ระบบใหม่" });

  if (req.method === "GET") {
    try {
      if (String(req.query?.payments || "") === "1") {
        const paymentData = await callSheet({ action: "adminListPayments" });
        if (!paymentData.ok) return res.status(400).json({ error: "โหลดรายการชำระเงินไม่สำเร็จ" });
        return res.status(200).json({ payments: paymentData.payments || [] });
      }
      const [inventory, paymentData] = await Promise.all([
        callSheet({ action: "adminListInventory" }),
        callSheet({ action: "adminListPayments" })
      ]);
      if (!inventory.ok || !paymentData.ok) return res.status(400).json({ error: "โหลดข้อมูลไม่สำเร็จ" });
      return res.status(200).json({
        ingredients: inventory.ingredients || [],
        movements: inventory.movements || [],
        payments: paymentData.payments || []
      });
    } catch {
      return res.status(503).json({ error: "ไม่สามารถโหลดข้อมูลคลังสินค้าได้" });
    }
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!isSameOrigin(req)) return res.status(403).json({ error: "คำขอไม่ถูกต้อง" });

  const body = req.body || {};
  let payload;
  if (body.action === "saveIngredient") {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const unit = typeof body.unit === "string" ? body.unit.trim() : "";
    const unitCost = Number(body.unitCost), minimumStock = Number(body.minimumStock);
    if (!name || !unit || !Number.isFinite(unitCost) || unitCost < 0 ||
        !Number.isFinite(minimumStock) || minimumStock < 0) {
      return res.status(400).json({ error: "ข้อมูลวัตถุดิบไม่ถูกต้อง" });
    }
    payload = { action: "adminSaveIngredient", name, unit, unitCost, minimumStock };
    if (body.ingredientId) payload.ingredientId = String(body.ingredientId);
    if (body.initialStock !== undefined) {
      const initialStock = Number(body.initialStock);
      if (!Number.isFinite(initialStock) || initialStock < 0) return res.status(400).json({ error: "สต็อกเริ่มต้นไม่ถูกต้อง" });
      payload.initialStock = initialStock;
    }
  } else if (body.action === "recordMovement") {
    const types = ["PURCHASE", "PRODUCTION_USE", "ADJUSTMENT_IN", "ADJUSTMENT_OUT"];
    const quantity = Number(body.quantity);
    if (!body.ingredientId || !types.includes(body.type) || !Number.isFinite(quantity) || quantity <= 0) {
      return res.status(400).json({ error: "ข้อมูลเคลื่อนไหวสต็อกไม่ถูกต้อง" });
    }
    payload = {
      action: "adminRecordStockMovement", ingredientId: String(body.ingredientId),
      type: body.type, quantity, reference: String(body.reference || "").slice(0, 100),
      note: String(body.note || "").slice(0, 300)
    };
  } else if (body.action === "createPayment") {
    const orderId = String(body.orderId || "").trim().toUpperCase();
    if (!/^RH-[0-9]{8}-[A-F0-9]{8}$/.test(orderId)) return res.status(400).json({ error: "เลขออเดอร์ไม่ถูกต้อง" });
    payload = { action: "adminCreatePayment", orderId };
  } else if (body.action === "updatePayment") {
    const paymentId = String(body.paymentId || "");
    if (!/^PAY-[A-F0-9-]{20,40}$/i.test(paymentId) || !["PAID", "REJECTED", "EXPIRED"].includes(body.state)) {
      return res.status(400).json({ error: "ข้อมูลการชำระเงินไม่ถูกต้อง" });
    }
    payload = { action: "adminUpdatePayment", paymentId, state: body.state };
  } else if (body.action === "getPaymentSlip") {
    const paymentId = String(body.paymentId || "");
    if (!/^PAY-[A-F0-9-]{20,40}$/i.test(paymentId)) return res.status(400).json({ error: "เลขรายการชำระเงินไม่ถูกต้อง" });
    payload = { action: "adminGetPaymentSlip", paymentId };
  } else {
    return res.status(400).json({ error: "ไม่รู้จักคำสั่ง" });
  }

  try {
    if (body.action === "updatePayment" && body.state === "PAID") {
      const currentPayments = await callSheet({ action: "adminListPayments" });
      const currentPayment = (currentPayments.payments || []).find(item => item.paymentId === payload.paymentId);
      if (!currentPayments.ok || !currentPayment || currentPayment.state !== "SLIP_SUBMITTED") {
        return res.status(409).json({ error: "ยืนยันรับเงินได้เฉพาะรายการที่ลูกค้าส่งสลิปแล้วเท่านั้น" });
      }
    }
    const result = await callSheet(payload);
    if (!result.ok) return res.status(400).json({ error: result.error || "บันทึกไม่สำเร็จ" });
    if (body.action === "updatePayment" && body.state === "PAID" && result.confirmedNow) {
      const telegramNotified = await notifyOrderConfirmed(result);
      return res.status(200).json({ ...result, telegramNotified });
    }
    if (body.action === "getPaymentSlip" && result.telegramFileId) {
      const token = process.env.TELEGRAM_BOT_TOKEN;
      if (!token) return res.status(503).json({ error: "ระบบยังไม่ได้ตั้งค่า Telegram" });
      const metaResponse = await fetch("https://api.telegram.org/bot" + token + "/getFile?file_id=" + encodeURIComponent(result.telegramFileId));
      const meta = await metaResponse.json();
      if (!metaResponse.ok || !meta.ok || !meta.result?.file_path) {
        return res.status(404).json({ error: "ไม่พบไฟล์สลิปใน Telegram" });
      }
      const fileResponse = await fetch("https://api.telegram.org/file/bot" + token + "/" + meta.result.file_path);
      if (!fileResponse.ok) return res.status(404).json({ error: "ดาวน์โหลดสลิปจาก Telegram ไม่สำเร็จ" });
      const bytes = Buffer.from(await fileResponse.arrayBuffer());
      if (bytes.length > 3 * 1024 * 1024) return res.status(413).json({ error: "ไฟล์สลิปใหญ่เกินกำหนด" });
      return res.status(200).json({
        ok: true,
        mimeType: fileResponse.headers.get("content-type") || result.mimeType || "application/octet-stream",
        base64: bytes.toString("base64")
      });
    }
    // Backward compatibility for slips uploaded before the Telegram migration.
    if (body.action === "getPaymentSlip" && result.blobPathname) {
      return res.status(410).json({ error: "สลิปเดิมอยู่ในพื้นที่จัดเก็บรุ่นก่อน กรุณาตรวจสอบรายการเดิม" });
    }
    return res.status(200).json(result);
  } catch {
    return res.status(503).json({ error: "บันทึกข้อมูลไม่สำเร็จ กรุณาลองใหม่" });
  }
};
