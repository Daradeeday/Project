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

function isValidISODate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  if (!verifySession(getCookie(req), process.env.ADMIN_SESSION_SECRET)) {
    return res.status(401).json({ error: "กรุณาเข้าสู่ระบบใหม่" });
  }

  if (req.method === "GET") {
    try {
      const [orders, payments, expenses] = await Promise.all([
        callSheet({ action: "adminListOrders" }),
        callSheet({ action: "adminListPayments" }),
        callSheet({ action: "adminListExpenses" })
      ]);
      if (!orders.ok || !payments.ok || !expenses.ok) {
        return res.status(503).json({ error: "โหลดข้อมูลการเงินไม่สำเร็จ" });
      }
      return res.status(200).json({
        orders: orders.orders || [],
        payments: payments.payments || [],
        expenses: expenses.expenses || []
      });
    } catch {
      return res.status(503).json({
        error: "ไม่สามารถโหลดข้อมูลการเงินได้ กรุณาตรวจสอบการตั้งค่า Apps Script"
      });
    }
  }

  if (req.method === "POST") {
    if (!isSameOrigin(req)) return res.status(403).json({ error: "คำขอไม่ถูกต้อง" });
    const body = req.body || {};
    if (body.action !== "saveExpense") return res.status(400).json({ error: "ไม่รู้จักคำสั่ง" });

    const category = String(body.category || "").trim();
    const description = String(body.description || "").trim();
    const amount = Number(body.amount);
    const date = String(body.date || "");
    const allowed = ["วัตถุดิบ", "บรรจุภัณฑ์", "อุปกรณ์", "ค่าส่ง", "การตลาด", "อื่น ๆ"];

    if (!allowed.includes(category) || !description || description.length > 160 ||
        !Number.isSafeInteger(amount) || amount <= 0 || amount > 10000000 ||
        !isValidISODate(date)) {
      return res.status(400).json({
        error: "กรุณาตรวจสอบวันที่ หมวดหมู่ รายละเอียด และจำนวนเงิน"
      });
    }

    try {
      const result = await callSheet({
        action: "adminSaveExpense", category, description, amount, date
      });
      if (!result.ok) return res.status(400).json({ error: result.error || "บันทึกค่าใช้จ่ายไม่สำเร็จ" });
      return res.status(200).json({ ok: true, expense: result.expense });
    } catch {
      return res.status(503).json({ error: "บันทึกค่าใช้จ่ายไม่สำเร็จ" });
    }
  }

  res.setHeader("Allow", "GET, POST");
  return res.status(405).json({ error: "Method not allowed" });
};
