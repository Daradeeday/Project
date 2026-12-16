/**
 * Customer payment actions. Requires OperationalSheets.gs.
 * Configure PAYMENT_SLIP_FOLDER_ID in Apps Script Script Properties.
 * The Drive folder must remain private; do not enable link sharing.
 */
function paymentSheetWithExpiry_() {
  const sheet = getOperationalSheet_("Payments");
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(v => String(v).trim());
  if (headers.indexOf("expiresAt") === -1) {
    const col = sheet.getLastColumn() + 1;
    sheet.getRange(1, col).setValue("expiresAt");
    sheet.setFrozenRows(1);
  }
  return sheet;
}
function dateIso_(v) {
  if (!v) return "";
  var d = v instanceof Date ? v : new Date(v);
  return isNaN(d.getTime()) ? "" : d.toISOString();
}
function customerPaymentInfo(p) {
  const orderId = String(p.orderId || "").trim().toUpperCase();
  const phone = normalizePhone(p.phone);
  if (!/^RH-[0-9]{8}-[A-F0-9]{8}$/.test(orderId) || !/^0[0-9]{9}$/.test(phone)) return json({ok:false});
  const orders = getSheet(), lastOrder = orders.getLastRow();
  if (lastOrder < 2) return json({ok:false});
  const orderRows = orders.getRange(2,1,lastOrder-1,HEADERS.length).getValues();
  const verified = orderRows.some(r => String(r[1]).toUpperCase() === orderId && normalizePhone(r[3]) === phone);
  if (!verified) return json({ok:false});
  const sheet = paymentSheetWithExpiry_(), last = sheet.getLastRow();
  if (last < 2) return json({ok:false,error:"ร้านยังไม่ได้สร้างรายการชำระเงิน"});
  const rows = sheet.getRange(2,1,last-1,sheet.getLastColumn()).getValues();
  for (let i=rows.length-1;i>=0;i--) {
    const r=rows[i];
    if (String(r[1]) !== orderId) continue;
    let state=String(r[5]||"");
    const expiresAt=r[10] ? new Date(r[10]) : null;
    if (state === "PENDING_PAYMENT" && expiresAt && !isNaN(expiresAt.getTime()) && Date.now() >= expiresAt.getTime()) {
      state="EXPIRED"; sheet.getRange(i+2,6).setValue(state); sheet.getRange(i+2,9).setValue(new Date());
    }
    return json({ok:true,payment:{
      orderId, subtotal:Number(r[2]), shippingFee:Number(r[3]), total:Number(r[4]),
      state, createdAt:dateIso_(r[7]), expiresAt:dateIso_(r[10])
    }});
  }
  return json({ok:false,error:"ร้านยังไม่ได้สร้างรายการชำระเงิน"});
}
function customerSubmitSlip(p) {
  const info = customerPaymentInfo({orderId:p.orderId,phone:p.phone});
  const parsed = JSON.parse(info.getContent());
  if (!parsed.ok) return json({ok:false,error:parsed.error||"ไม่พบรายการชำระเงิน"});
  if (["PENDING_PAYMENT", "REJECTED"].indexOf(parsed.payment.state) === -1) {
    return json({ok:false,error:"รายการนี้ไม่อยู่ในสถานะที่ส่งสลิปได้"});
  }
  if (parsed.payment.expiresAt && Date.now() >= new Date(parsed.payment.expiresAt).getTime()) {
    return json({ok:false,error:"หมดเวลาชำระเงินแล้ว"});
  }
  const mime=String(p.mimeType||"");
  if (["image/jpeg","image/png","application/pdf"].indexOf(mime)===-1) return json({ok:false,error:"Unsupported file type"});
  const encoded=String(p.base64||"");
  if (!encoded || encoded.length > 4*1024*1024) return json({ok:false,error:"File too large"});
  const folderId=PropertiesService.getScriptProperties().getProperty("PAYMENT_SLIP_FOLDER_ID");
  if (!folderId) return json({ok:false,error:"Payment slip storage is not configured"});
  const lock=LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json({ok:false,error:"Please try again"});
  try {
    const sheet=paymentSheetWithExpiry_(), last=sheet.getLastRow(), rows=sheet.getRange(2,1,last-1,sheet.getLastColumn()).getValues();
    let target=-1;
    for(let i=rows.length-1;i>=0;i--) {
      if (String(rows[i][1]) === String(p.orderId) &&
          ["PENDING_PAYMENT", "REJECTED"].indexOf(String(rows[i][5])) !== -1) {
        target = i + 2;
        break;
      }
    }
    if (target < 0) return json({ok:false,error:"Payment state changed; refresh and try again"});
    const expiryValue = sheet.getRange(target, 11).getValue();
    if (expiryValue) {
      const expiryDate = expiryValue instanceof Date ? expiryValue : new Date(expiryValue);
      if (!isNaN(expiryDate.getTime()) && Date.now() >= expiryDate.getTime()) {
        sheet.getRange(target, 6).setValue("EXPIRED");
        sheet.getRange(target, 9).setValue(new Date());
        SpreadsheetApp.flush();
        return json({ok:false,error:"หมดเวลาชำระเงินแล้ว"});
      }
    }
    const bytes=Utilities.base64Decode(encoded);
    const expected = mime === "image/jpeg" ? [0xFF,0xD8,0xFF] :
      mime === "image/png" ? [0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A] :
      [0x25,0x50,0x44,0x46,0x2D];
    if (bytes.length < expected.length || expected.some((b,i) => bytes[i] !== b)) {
      return json({ok:false,error:"File content does not match its type"});
    }
    const blob=Utilities.newBlob(bytes,mime,String(p.fileName||"slip").replace(/[^A-Za-z0-9._-]/g,"_").slice(0,80));
    const file=DriveApp.getFolderById(folderId).createFile(blob);
    file.setSharing(DriveApp.Access.PRIVATE,DriveApp.Permission.NONE);
    sheet.getRange(target,7).setValue(file.getId());
    sheet.getRange(target,6).setValue("SLIP_SUBMITTED");
    sheet.getRange(target,9).setValue(new Date());
    SpreadsheetApp.flush();
    return json({ok:true,state:"SLIP_SUBMITTED"});
  } finally { lock.releaseLock(); }
}

function adminGetPaymentSlip(p) {
  const paymentId=String(p.paymentId||"").trim();
  if (!/^PAY-[A-F0-9-]{20,40}$/i.test(paymentId)) return json({ok:false,error:"Invalid payment"});
  const sheet=paymentSheetWithExpiry_(), last=sheet.getLastRow();
  if(last<2)return json({ok:false,error:"Payment not found"});
  const rows=sheet.getRange(2,1,last-1,sheet.getLastColumn()).getValues();
  for(let i=0;i<rows.length;i++) if(String(rows[i][0])===paymentId){
    if(String(rows[i][5])!=="SLIP_SUBMITTED" || !rows[i][6]) return json({ok:false,error:"Slip not available"});
    const file=DriveApp.getFileById(String(rows[i][6])), blob=file.getBlob();
    return json({ok:true,mimeType:blob.getContentType(),fileName:file.getName(),base64:Utilities.base64Encode(blob.getBytes())});
  }
  return json({ok:false,error:"Payment not found"});
}
