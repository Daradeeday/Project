const QRCode = require("qrcode");

const SHEET_URL = process.env.GOOGLE_APPS_SCRIPT_URL;
const API_KEY = process.env.ORDER_API_KEY;
const PROMPTPAY_ID = String(process.env.PROMPTPAY_ID || "").replace(/\D/g, "");
const BANK_NAME = process.env.BANK_NAME || "";
const BANK_ACCOUNT_NAME = process.env.BANK_ACCOUNT_NAME || "";
const BANK_ACCOUNT_NUMBER = process.env.BANK_ACCOUNT_NUMBER || "";
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
const TELEGRAM_CHAT_IDS = [...new Set([process.env.TELEGRAM_CHAT_ID, process.env.TELEGRAM_CHAT_ID_2].map((id) => String(id || "").trim()).filter(Boolean))];

async function sendSlipToTelegram(bytes, mimeType, fileName, orderId) {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_IDS.length) {
    throw new Error("Telegram storage is not configured");
  }
  const results = [];
  try {
    for (const chatId of TELEGRAM_CHAT_IDS) {
      const form = new FormData();
      form.append("chat_id", chatId);
      form.append("caption", "RINDA HOMEMADE - หลักฐานการชำระเงิน\\nออเดอร์: " + orderId);
      form.append("document", new Blob([bytes], { type: mimeType }), fileName || "payment-slip");
      const response = await fetch("https://api.telegram.org/bot" + TELEGRAM_BOT_TOKEN + "/sendDocument", {
        method: "POST",
        body: form
      });
      const data = await response.json();
      if (!response.ok || !data.ok || !data.result?.document?.file_id) {
        console.error("Telegram sendDocument failed:", data && data.error_code);
        throw new Error("Telegram could not store the slip for every admin");
      }
      results.push({ fileId: data.result.document.file_id, chatId, messageId: data.result.message_id });
    }
  } catch (error) {
    await deleteTelegramMessages(results.map(({ chatId, messageId }) => ({ chatId, messageId })));
    throw error;
  }
  return {
    fileId: results[0].fileId,
    messages: results.map(({ chatId, messageId }) => ({ chatId, messageId }))
  };
}
async function deleteTelegramMessages(messages) {
  if (!Array.isArray(messages) || !TELEGRAM_BOT_TOKEN) return;
  await Promise.all(messages.map(async ({ chatId, messageId }) => {
    if (!chatId || !messageId) return;
    try {
      await fetch("https://api.telegram.org/bot" + TELEGRAM_BOT_TOKEN + "/deleteMessage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, message_id: messageId })
      });
    } catch {}
  }));
}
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
      const body=req.body||{},orderId=String(body.orderId||"").trim().toUpperCase(),phone=normalizePhone(body.phone);
      if(!validOrderId(orderId)||!/^0[0-9]{9}$/.test(phone))return res.status(400).json({error:"ข้อมูลคำสั่งซื้อไม่ถูกต้อง"});
      if(body.action==="submit"){
        if(!TELEGRAM_BOT_TOKEN||!TELEGRAM_CHAT_IDS.length)return res.status(503).json({error:"ระบบรับสลิปยังไม่ได้ตั้งค่า Telegram"});
        const mimeType=String(body.mimeType||""),fileName=String(body.fileName||"payment-slip").slice(0,100),base64=String(body.base64||"");
        if(!["image/jpeg","image/png","application/pdf"].includes(mimeType)||!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)||base64.length>4*1024*1024)return res.status(400).json({error:"รองรับ JPG, PNG หรือ PDF ขนาดไม่เกิน 3 MB"});
        const bytes=Buffer.from(base64,"base64");
        if(!bytes.length||bytes.length>3*1024*1024)return res.status(400).json({error:"ไฟล์สลิปไม่ถูกต้อง"});
        const signatures={"image/jpeg":[0xff,0xd8,0xff],"image/png":[0x89,0x50,0x4e,0x47],"application/pdf":[0x25,0x50,0x44,0x46]}[mimeType];
        if(!signatures.every((value,index)=>bytes[index]===value))return res.status(400).json({error:"ชนิดไฟล์ไม่ตรงกับเนื้อหาไฟล์"});
        const payment=await callSheet({action:"customerPaymentInfo",orderId,phone});
        if(!payment.ok||payment.payment?.state!=="PENDING_PAYMENT")return res.status(400).json({error:payment.error||"รายการนี้ไม่อยู่ในสถานะที่ส่งสลิปได้"});
        if(payment.payment.expiresAt&&Date.now()>=new Date(payment.payment.expiresAt).getTime())return res.status(400).json({error:"หมดเวลาชำระเงินแล้ว"});
        let telegram;
        try{telegram=await sendSlipToTelegram(bytes,mimeType,fileName,orderId)}
        catch(e){return res.status(503).json({error:"ส่งสลิปเข้า Telegram ไม่สำเร็จ กรุณาลองใหม่"})}
        let result;
        try{result=await callSheet({action:"customerSubmitSlip",orderId,phone,mimeType,telegramFileId:telegram.fileId})}
        catch(e){await deleteTelegramMessages(telegram.messages);throw e}
        if(!result.ok){await deleteTelegramMessages(telegram.messages);return res.status(400).json({error:result.error||"บันทึกสถานะส่งสลิปไม่สำเร็จ"})}
        return res.status(200).json({ok:true,state:result.state});
      }
      return res.status(400).json({error:"ไม่รู้จักคำสั่ง"});
    }
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed" });
  } catch {
    return res.status(503).json({ error: "ระบบชำระเงินขัดข้องชั่วคราว กรุณาลองใหม่" });
  }
};

module.exports._test = { crc16, promptPayPayload };

module.exports.config = { api: { bodyParser: { sizeLimit: "4.5mb" } } };
