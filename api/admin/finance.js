const { verifySession, getCookie, isSameOrigin } = require("../../lib/admin-auth");
const SHEET_URL = process.env.GOOGLE_APPS_SCRIPT_URL;
const API_KEY = process.env.ORDER_API_KEY;

async function callSheet(action, payload = {}) {
  if (!SHEET_URL || !API_KEY) throw new Error("ระบบยังไม่ได้ตั้งค่า");

  const startedAt = Date.now();
  try {
    const response = await fetch(SHEET_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, action, apiKey: API_KEY })
    });

    if (!response.ok) {
      console.error("[finance] Apps Script request failed", {
        action, httpStatus: response.status, durationMs: Date.now() - startedAt
      });
      throw new Error("เชื่อมต่อฐานข้อมูลไม่สำเร็จ");
    }

    const result = await response.json();
    console.info("[finance] Apps Script request completed", {
      action,
      httpStatus: response.status,
      ok: result && result.ok === true,
      error: result && result.ok === false
        ? String(result.error || "No error message returned").slice(0, 200)
        : undefined,
      durationMs: Date.now() - startedAt,
      responseKeys: result && typeof result === "object" ? Object.keys(result) : []
    });
    return result;
  } catch (error) {
    console.error("[finance] Apps Script request error", {
      action,
      durationMs: Date.now() - startedAt,
      error: String(error && error.message || error).slice(0, 200)
    });
    throw error;
  }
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
      const actions = ["adminListOrders", "adminListPayments", "adminListExpenses"];
      const results = await Promise.allSettled(actions.map(action => callSheet(action)));
      const [ordersResult, paymentsResult, expensesResult] = results;

      if (results.some(result =>
        result.status !== "fulfilled" || !result.value || result.value.ok !== true
      )) {
        console.error("[finance] One or more finance data sources failed", {
          results: results.map((result, index) => ({
            action: actions[index],
            status: result.status,
            ok: result.status === "fulfilled" && result.value
              ? result.value.ok === true
              : false
          }))
        });
        return res.status(503).json({ error: "โหลดข้อมูลการเงินไม่สำเร็จ" });
      }

      const orders = ordersResult.value;
      const payments = paymentsResult.value;
      const expenses = expensesResult.value;
      return res.status(200).json({
        orders: orders.orders || [],
        payments: payments.payments || [],
        expenses: expenses.expenses || []
      });
    } catch (error) {
      console.error("[finance] Finance GET failed", {
        error: String(error && error.message || error).slice(0, 200)
      });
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
      const result = await callSheet("adminSaveExpense", {
        category, description, amount, date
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
