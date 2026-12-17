const QRCode = require("qrcode");
const { put, del } = require("@vercel/blob");

const SHEET_URL = process.env.GOOGLE_APPS_SCRIPT_URL;
const API_KEY = process.env.ORDER_API_KEY;
const PROMPTPAY_ID = String(process.env.PROMPTPAY_ID || "").replace(/\D/g, "");
const BANK_NAME = process.env.BANK_NAME || "";
const BANK_ACCOUNT_NAME = process.env.BANK_ACCOUNT_NAME || "";
const BANK_ACCOUNT_NUMBER = process.env.BANK_ACCOUNT_NUMBER || "";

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
function crc16(text) {
  let crc = 0xffff;
  for (let i = 0; i < text.length; i++) {
    crc ^= text.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
    crc &= 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}
function tlv(id, value) {
  const v = String(value);
  return id + String(v.length).padStart(2, "0") + v;
}
function promptPayPayload(phone, amount) {
  const normalized = phone.length === 10 ? "0066" + phone.slice(1) : phone;
  const merchant = tlv("00", "A000000677010111") + tlv("01", normalized);
  const account = tlv("29", merchant);
  const body = tlv("00", "01") + tlv("01", "12") + account +
    tlv("52", "0000") + tlv("53", "764") + tlv("54", Number(amount).toFixed(2)) +
    tlv("58", "TH");
  // EMVCo CRC field is the literal ID + length ("6304"), followed by CRC16.
  // "630204" would incorrectly encode a two-character value instead of the CRC placeholder.
  const checksumInput = body + "6304";
  return checksumInput + crc16(checksumInput);
}
function validOrderId(v) { return /^RH-[0-9]{8}-[A-F0-9]{8}$/.test(v); }
function normalizePhone(v) {
  let n = String(v || "").replace(/\D/g, "");
  if (n.startsWith("66") && n.length === 11) n = "0" + n.slice(2);
  return n;
}
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private");
  try {
    if (req.method === "GET") {
      const orderId = String(req.query?.id || "").trim().toUpperCase();
      const phone = normalizePhone(req.query?.phone);
      if (!validOrderId(orderId) || !/^0[0-9]{9}$/.test(phone))
        return res.status(400).json({ error: "กรุณากรอกเลขออเดอร์และเบอร์โทรให้ถูกต้อง" });
      const result = await callSheet({ action: "customerPaymentInfo", orderId, phone });
      if (!result.ok) return res.status(404).json({ error: result.error || "ไม่พบรายการชำระเงิน" });
      const payment = result.payment;
      const methods = {};
      if (PROMPTPAY_ID.length === 10 && payment.state === "PENDING_PAYMENT") {
        const payload = promptPayPayload(PROMPTPAY_ID, payment.total);
        methods.promptpay = {
          qrDataUrl: await QRCode.toDataURL(payload, { errorCorrectionLevel: "M", margin: 2, width: 320 }),
          payload
        };
      }
      if (BANK_NAME && BANK_ACCOUNT_NAME && BANK_ACCOUNT_NUMBER) {
        methods.bankTransfer = { bankName: BANK_NAME, accountName: BANK_ACCOUNT_NAME, accountNumber: BANK_ACCOUNT_NUMBER };
      }
      return res.status(200).json({ payment, methods });
    }
    if (req.method === "POST") {
      const body = req.body || {};
      const orderId = String(body.orderId || "").trim().toUpperCase();
      const phone = normalizePhone(body.phone);
      const mimeType = String(body.mimeType || "");
      const fileName = String(body.fileName || "payment-slip").slice(0, 100);
      const base64 = String(body.base64 || "");
      if (!validOrderId(orderId) || !/^0[0-9]{9}$/.test(phone))
        return res.status(400).json({ error: "ข้อมูลคำสั่งซื้อไม่ถูกต้อง" });
      if (!["image/jpeg", "image/png", "application/pdf"].includes(mimeType) ||
          !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length > 4 * 1024 * 1024)
        return res.status(400).json({ error: "รองรับไฟล์ JPG, PNG หรือ PDF ขนาดไม่เกิน 3.5 MB" });
      const bytes = Buffer.from(base64, "base64");
      if (!bytes.length || bytes.length > 3 * 1024 * 1024) {
        return res.status(400).json({ error: "ไฟล์สลิปต้องมีขนาดไม่เกิน 3 MB" });
      }
      const signatures = {
        "image/jpeg": [0xff, 0xd8, 0xff],
        "image/png": [0x89, 0x50, 0x4e, 0x47],
        "application/pdf": [0x25, 0x50, 0x44, 0x46]
      };
      if (!signatures[mimeType].every((value, index) => bytes[index] === value)) {
        return res.status(400).json({ error: "ชนิดไฟล์ไม่ตรงกับเนื้อหาไฟล์" });
      }

      const extension = mimeType === "image/jpeg" ? "jpg" : mimeType === "image/png" ? "png" : "pdf";
      const pathname = "payment-slips/" + orderId + "-" + Date.now() + "." + extension;
      let stored;
      try {
        stored = await put(pathname, bytes, {
          access: "private",
          addRandomSuffix: true,
          contentType: mimeType
        });
      } catch (storageError) {
        console.error("Private slip storage upload failed:", storageError && storageError.name);
        return res.status(503).json({ error: "พื้นที่จัดเก็บสลิปยังไม่พร้อม กรุณาตรวจสอบ Vercel Private Blob Store" });
      }

      let result;
      try {
        result = await callSheet({
          action: "customerSubmitSlip",
          orderId, phone, mimeType, fileName,
          blobPathname: stored.pathname
        });
      } catch (sheetError) {
        try { await del(stored.pathname); } catch {}
        throw sheetError;
      }
      if (!result.ok) {
        try { await del(stored.pathname); } catch {}
        return res.status(400).json({ error: result.error || "ส่งหลักฐานไม่สำเร็จ" });
      }
      return res.status(200).json({ ok: true, state: result.state });
    }
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed" });
  } catch {
    return res.status(503).json({ error: "ระบบชำระเงินขัดข้องชั่วคราว กรุณาลองใหม่" });
  }
};

module.exports._test = { crc16, promptPayPayload };

module.exports.config = { api: { bodyParser: { sizeLimit: "4.5mb" } } };
