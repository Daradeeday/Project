/**
 * RINDA HOMEMADE — persistent payment and inventory operations.
 * Load alongside ProductionCode.gs in the same Apps Script project.
 * These actions are intended to be called only by authenticated Vercel server routes.
 */
const RINDA_OPS_SHEET_HEADERS_2026 = Object.freeze({
  Ingredients: ["ingredientId","name","unit","unitCost","currentStock","minimumStock","updatedAt"],
  StockMovements: ["movementId","ingredientId","type","quantity","unit","reference","note","createdAt"],
  Payments: ["paymentId","orderId","subtotal","shippingFee","total","state","slipFileId","createdAt","updatedAt","verifiedAt"]
});

function getOperationalSheet_(name) {
  const ss = getSheet().getParent();
  const headers = RINDA_OPS_SHEET_HEADERS_2026[name];
  if (!headers) throw new Error("Unsupported operational sheet");
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  } else {
    const actual = sheet.getRange(1, 1, 1, headers.length).getValues()[0].map(v => String(v).trim());
    if (!headers.every((h, i) => actual[i] === h)) throw new Error(name + " sheet header mismatch");
  }
  return sheet;
}

function adminListInventory() {
  const sheet = getOperationalSheet_("Ingredients");
  const last = sheet.getLastRow();
  const ingredients = last < 2 ? [] : sheet.getRange(2, 1, last - 1, 7).getValues().map(r => ({
    ingredientId: String(r[0]), name: String(r[1]), unit: String(r[2]),
    unitCost: Number(r[3]), currentStock: Number(r[4]), minimumStock: Number(r[5]),
    updatedAt: r[6] instanceof Date ? r[6].toISOString() : String(r[6] || "")
  }));
  const movementsSheet = getOperationalSheet_("StockMovements");
  const mLast = movementsSheet.getLastRow();
  const movements = mLast < 2 ? [] : movementsSheet.getRange(Math.max(2, mLast - 99), 1, Math.min(100, mLast - 1), 8).getValues().reverse().map(r => ({
    movementId: String(r[0]), ingredientId: String(r[1]), type: String(r[2]),
    quantity: Number(r[3]), unit: String(r[4]), reference: String(r[5] || ""),
    note: String(r[6] || ""), createdAt: r[7] instanceof Date ? r[7].toISOString() : String(r[7] || "")
  }));
  return json({ok:true, ingredients, movements});
}

function adminSaveIngredient(p) {
  const name = cleanText(p.name, 120), unit = cleanText(p.unit, 24);
  const unitCost = Number(p.unitCost), minimumStock = Number(p.minimumStock);
  if (!name || !unit || !Number.isFinite(unitCost) || unitCost < 0 ||
      !Number.isFinite(minimumStock) || minimumStock < 0) {
    return json({ok:false,error:"Invalid ingredient fields"});
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json({ok:false,error:"Please try again"});
  try {
    const sheet = getOperationalSheet_("Ingredients"), last = sheet.getLastRow();
    const requestedId = String(p.ingredientId || "").trim();
    const id = requestedId || ("ING-" + Utilities.getUuid().slice(0, 8).toUpperCase());
    let rowNumber = -1;
    if (last >= 2) {
      const ids = sheet.getRange(2, 1, last - 1, 1).getValues();
      for (let i=0;i<ids.length;i++) if (String(ids[i][0]) === id) { rowNumber=i+2; break; }
    }
    const now = new Date();
    if (rowNumber === -1) {
      const initialStock = p.initialStock === undefined || p.initialStock === "" ? 0 : Number(p.initialStock);
      if (!Number.isFinite(initialStock) || initialStock < 0) return json({ok:false,error:"Invalid initial stock"});
      sheet.appendRow([id,safeCellText(name),safeCellText(unit),unitCost,initialStock,minimumStock,now]);
    } else {
      const currentStock = Number(sheet.getRange(rowNumber,5).getValue());
      sheet.getRange(rowNumber,2,1,6).setValues([[safeCellText(name),safeCellText(unit),unitCost,currentStock,minimumStock,now]]);
    }
    return json({ok:true,ingredientId:id});
  } finally { lock.releaseLock(); }
}

function adminRecordStockMovement(p) {
  const ingredientId = String(p.ingredientId || "").trim();
  const type = String(p.type || "");
  const quantity = Number(p.quantity);
  const allowed = ["PURCHASE","PRODUCTION_USE","ADJUSTMENT_IN","ADJUSTMENT_OUT"];
  if (!ingredientId || allowed.indexOf(type) === -1 || !Number.isFinite(quantity) || quantity <= 0) {
    return json({ok:false,error:"Invalid stock movement"});
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json({ok:false,error:"Please try again"});
  try {
    const sheet = getOperationalSheet_("Ingredients"), last = sheet.getLastRow();
    if (last < 2) return json({ok:false,error:"Ingredient not found"});
    const rows = sheet.getRange(2,1,last-1,7).getValues();
    let target = -1, ingredient;
    for(let i=0;i<rows.length;i++) if(String(rows[i][0])===ingredientId){target=i+2;ingredient=rows[i];break;}
    if(target===-1) return json({ok:false,error:"Ingredient not found"});
    const increase = type === "PURCHASE" || type === "ADJUSTMENT_IN";
    const current = Number(ingredient[4]), next = current + (increase ? quantity : -quantity);
    if (!Number.isFinite(current) || next < 0) return json({ok:false,error:"Insufficient stock"});
    const now = new Date();
    sheet.getRange(target,5).setValue(next);
    sheet.getRange(target,7).setValue(now);
    getOperationalSheet_("StockMovements").appendRow([
      "MOV-" + Utilities.getUuid().slice(0,8).toUpperCase(), ingredientId, type, quantity,
      safeCellText(String(ingredient[2])), safeCellText(cleanText(p.reference,100)),
      safeCellText(cleanText(p.note,300)), now
    ]);
    return json({ok:true,currentStock:next});
  } finally { lock.releaseLock(); }
}

function adminCreatePayment(p) {
  const orderId = String(p.orderId || "").trim().toUpperCase();
  if (!/^RH-[0-9]{8}-[A-F0-9]{8}$/.test(orderId)) return json({ok:false,error:"Invalid order ID"});
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json({ok:false,error:"Please try again"});
  try {
    const orders = getSheet(), last = orders.getLastRow();
    if (last < 2) return json({ok:false,error:"Order not found"});
    const rows = orders.getRange(2,1,last-1,HEADERS.length).getValues();
    let row;
    for(let i=0;i<rows.length;i++) if(String(rows[i][1]).toUpperCase()===orderId){row=rows[i];break;}
    if (!row) return json({ok:false,error:"Order not found"});
    if (row[10] === "" || row[10] === null || row[10] === undefined) return json({ok:false,error:"Shipping fee must be set first"});
    const subtotal = Number(row[9]), shippingFee = Number(row[10]), total = subtotal + shippingFee;
    if (!Number.isSafeInteger(subtotal) || !Number.isSafeInteger(shippingFee) || !Number.isSafeInteger(total)) {
      return json({ok:false,error:"Invalid order total"});
    }
    const payments = getOperationalSheet_("Payments"), pLast = payments.getLastRow();
    if (pLast >= 2) {
      const prior = payments.getRange(2,1,pLast-1,10).getValues();
      for(let i=0;i<prior.length;i++) {
        if(String(prior[i][1])===orderId && ["PENDING_PAYMENT","SLIP_SUBMITTED","PAID"].indexOf(String(prior[i][5]))!==-1) {
          return json({ok:false,error:"An active payment record already exists"});
        }
      }
    }
    const now = new Date(), paymentId = "PAY-" + Utilities.getUuid().toUpperCase();
    const expiresAt = new Date(now.getTime() + 12 * 60 * 60 * 1000);
    const paymentHeaders = payments.getRange(1, 1, 1, payments.getLastColumn()).getValues()[0].map(v => String(v).trim());
    if (paymentHeaders.indexOf("expiresAt") === -1) payments.getRange(1, payments.getLastColumn() + 1).setValue("expiresAt");
    payments.appendRow([paymentId,orderId,subtotal,shippingFee,total,"PENDING_PAYMENT","",now,now,"",expiresAt]);
    return json({ok:true,payment:{paymentId,orderId,subtotal,shippingFee,total,state:"PENDING_PAYMENT"}});
  } finally { lock.releaseLock(); }
}

function adminUpdatePayment(p) {
  const paymentId = String(p.paymentId || "").trim();
  const nextState = String(p.state || "");
  if (!/^PAY-[A-F0-9-]{20,40}$/i.test(paymentId) || ["PAID","REJECTED","EXPIRED"].indexOf(nextState) === -1) {
    return json({ok:false,error:"Invalid payment update"});
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json({ok:false,error:"Please try again"});
  try {
    const sheet = getOperationalSheet_("Payments"), last = sheet.getLastRow();
    if (last < 2) return json({ok:false,error:"Payment not found"});
    const rows = sheet.getRange(2,1,last-1,10).getValues();
    let target=-1, current="";
    for(let i=0;i<rows.length;i++) if(String(rows[i][0])===paymentId){target=i+2;current=String(rows[i][5]);break;}
    if(target===-1) return json({ok:false,error:"Payment not found"});
    const transitions = {
      PENDING_PAYMENT:["PAID","EXPIRED"],
      SLIP_SUBMITTED:["PAID","REJECTED","EXPIRED"],
      REJECTED:["EXPIRED"]
    };
    if(!transitions[current] || transitions[current].indexOf(nextState)===-1) return json({ok:false,error:"Payment state transition not allowed"});
    const now=new Date();
    sheet.getRange(target,6).setValue(nextState);
    sheet.getRange(target,9).setValue(now);
    if(nextState==="PAID") sheet.getRange(target,10).setValue(now);
    SpreadsheetApp.flush();
    return json({ok:true,state:nextState});
  } finally { lock.releaseLock(); }
}


function adminListPayments() {
  const sheet = getOperationalSheet_("Payments"), last = sheet.getLastRow();
  const payments = last < 2 ? [] : sheet.getRange(2,1,last-1,11).getValues().slice(-300).reverse().map(r => ({
    paymentId:String(r[0]), orderId:String(r[1]), subtotal:Number(r[2]),
    shippingFee:Number(r[3]), total:Number(r[4]), state:String(r[5]),
    slipFileId:String(r[6] || ""),
    createdAt:r[7] instanceof Date ? r[7].toISOString() : String(r[7] || ""),
    updatedAt:r[8] instanceof Date ? r[8].toISOString() : String(r[8] || ""),
    verifiedAt:r[9] instanceof Date ? r[9].toISOString() : String(r[9] || ""),
    expiresAt:r[10] instanceof Date ? r[10].toISOString() : String(r[10] || "")
  }));
  return json({ok:true,payments});
}


/** Create payment row for a new order while the caller holds the script lock. */
function createPaymentRecordForOrder_(orderId, subtotal, shippingFee) {
  const sheet = paymentSheetWithExpiry_();
  const last = sheet.getLastRow();
  if (last >= 2) {
    const rows = sheet.getRange(2, 1, last - 1, 10).getValues();
    for (let i = 0; i < rows.length; i++) {
      if (String(rows[i][1]) === orderId && ["PENDING_PAYMENT","SLIP_SUBMITTED","PAID"].indexOf(String(rows[i][5])) !== -1) {
        return { paymentId:String(rows[i][0]), orderId, subtotal:Number(rows[i][2]), shippingFee:Number(rows[i][3]), total:Number(rows[i][4]), state:String(rows[i][5]) };
      }
    }
  }
  const now = new Date(), expiresAt = new Date(now.getTime() + 12 * 60 * 60 * 1000);
  const paymentId = "PAY-" + Utilities.getUuid().toUpperCase();
  sheet.appendRow([paymentId,orderId,subtotal,shippingFee,subtotal+shippingFee,"PENDING_PAYMENT","",now,now,"",expiresAt]);
  return { paymentId, orderId, subtotal, shippingFee, total:subtotal+shippingFee, state:"PENDING_PAYMENT" };
}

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
  return v instanceof Date ? v.toISOString() : (v ? new Date(v).toISOString() : "");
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
  let stage = "PAYMENT_LOOKUP";
  let createdFile = null;
  let probeFile = null;
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    const info = customerPaymentInfo({orderId:p.orderId,phone:p.phone});
    const parsed = JSON.parse(info.getContent());
    if (!parsed.ok) return json({ok:false,error:parsed.error||"ไม่พบรายการชำระเงิน"});
    if (parsed.payment.state !== "PENDING_PAYMENT") return json({ok:false,error:"รายการนี้ไม่อยู่ในสถานะที่ส่งสลิปได้"});
    if (parsed.payment.expiresAt && Date.now() >= new Date(parsed.payment.expiresAt).getTime()) return json({ok:false,error:"หมดเวลาชำระเงินแล้ว"});

    const mime = String(p.mimeType||"");
    if (["image/jpeg","image/png","application/pdf"].indexOf(mime) === -1) return json({ok:false,error:"Unsupported file type"});
    const encoded = String(p.base64||"");
    if (!encoded || encoded.length > 5*1024*1024) return json({ok:false,error:"File too large"});
    stage = "DRIVE_PROPERTY_READ";
    const folderIdValue = PropertiesService.getScriptProperties().getProperty("PAYMENT_SLIP_FOLDER_ID");
    const folderId = String(folderIdValue || "").trim();
    if (!folderId) return json({ok:false,error:"Payment slip storage is not configured (SLIP_DRIVE_FOLDER_ID_MISSING)"});

    stage = "PAYMENT_LOCK";
    if (!lock.tryLock(10000)) return json({ok:false,error:"Please try again"});
    locked = true;

    stage = "PAYMENT_ROW_LOOKUP";
    const sheet = paymentSheetWithExpiry_();
    const last = sheet.getLastRow();
    if (last < 2) return json({ok:false,error:"ไม่พบรายการชำระเงินในชีต"});
    const rows = sheet.getRange(2,1,last-1,sheet.getLastColumn()).getValues();
    let target = -1;
    for (let i=rows.length-1;i>=0;i--) {
      if (String(rows[i][1])===String(p.orderId) && String(rows[i][5])==="PENDING_PAYMENT") { target=i+2; break; }
    }
    if (target < 0) return json({ok:false,error:"Payment state changed; refresh and try again"});

    stage = "FILE_DECODE";
    const bytes = Utilities.base64Decode(encoded);
    const expected = mime==="image/jpeg" ? [0xFF,0xD8,0xFF] : mime==="image/png" ? [0x89,0x50,0x4E,0x47] : [0x25,0x50,0x44,0x46];
    if (expected.some((b,i)=>(bytes[i] & 0xFF)!==b)) return json({ok:false,error:"File content does not match its type"});
    const blob = Utilities.newBlob(bytes,mime,String(p.fileName||"slip").replace(/[^A-Za-z0-9._-]/g,"_").slice(0,80));

    stage = "DRIVE_FOLDER_LOOKUP";
    const folder = DriveApp.getFolderById(folderId);

    stage = "DRIVE_FOLDER_VERIFY";
    // Force a real metadata read so lookup and authorization failures are distinguishable.
    folder.getId();

    stage = "DRIVE_PROBE_CREATE";
    probeFile = folder.createFile(
      "RINDA_SLIP_WRITE_TEST_" + Utilities.getUuid() + ".txt",
      "Temporary Google Drive write-permission check.",
      MimeType.PLAIN_TEXT
    );

    stage = "DRIVE_PROBE_CLEANUP";
    probeFile.setTrashed(true);
    probeFile = null;

    stage = "DRIVE_FILE_CREATE";
    // Capture only safe diagnostic attributes; never log or return slip contents.
    console.log("Slip upload metadata: mime=" + mime + ", bytes=" + bytes.length);
    createdFile = folder.createFile(blob);

    stage = "PAYMENT_ROW_SAVE";
    sheet.getRange(target,7).setValue(createdFile.getId());
    sheet.getRange(target,6).setValue("SLIP_SUBMITTED");
    sheet.getRange(target,9).setValue(new Date());
    SpreadsheetApp.flush();

    return json({ok:true,state:"SLIP_SUBMITTED"});
  } catch (error) {
    const errorText = String(error && error.message ? error.message : error).toLowerCase();
    let driveFailureCode = "";
    if (stage === "DRIVE_FOLDER_LOOKUP" || stage === "DRIVE_FOLDER_VERIFY") {
      // OAuth/scope failures are not the same as a folder ACL failure.
      if (/authorization is required|authentication required|oauth|scope|app isn't verified|app has not been verified|service invoked too many times/.test(errorText)) {
        driveFailureCode = "SLIP_DRIVE_AUTHORIZATION_REQUIRED";
      } else if (/permission|not have access|access denied|forbidden|insufficient/.test(errorText)) {
        driveFailureCode = "SLIP_DRIVE_FOLDER_PERMISSION";
      } else if (/not found|does not exist|no item|invalid id|invalid argument/.test(errorText)) {
        driveFailureCode = "SLIP_DRIVE_FOLDER_NOT_FOUND_OR_INVALID";
      } else {
        driveFailureCode = "SLIP_DRIVE_FOLDER_ACCESS_UNKNOWN";
      }
    } else if (stage === "DRIVE_FILE_CREATE") {
      if (/quota|storage|space/.test(errorText)) driveFailureCode = "SLIP_DRIVE_QUOTA";
      else if (/permission|not have access|access denied|forbidden/.test(errorText)) driveFailureCode = "SLIP_DRIVE_PERMISSION";
      else if (/size|too large|maximum/.test(errorText)) driveFailureCode = "SLIP_DRIVE_FILE_SIZE";
      else if (/invalid argument|blob|mime/.test(errorText)) driveFailureCode = "SLIP_DRIVE_BLOB";
      else driveFailureCode = "SLIP_DRIVE_CREATE_UNKNOWN";
    }
    // Log only the stage and safe diagnostic code; never log folder IDs or slip contents.
    console.error("customerSubmitSlip failed at " + stage + " [" + (driveFailureCode || "UNCLASSIFIED") + "]");
    if (probeFile) {
      try { probeFile.setTrashed(true); } catch (probeCleanupError) { console.error("Drive probe cleanup failed"); }
    }
    if (createdFile && stage === "PAYMENT_ROW_SAVE") {
      try { createdFile.setTrashed(true); } catch (cleanupError) { console.error("Slip cleanup failed"); }
    }
    const messages = {
      PAYMENT_LOOKUP: "ตรวจสอบรายการชำระเงินไม่สำเร็จ (PAYMENT_LOOKUP_FAILED)",
      PAYMENT_LOCK: "ระบบกำลังประมวลผลรายการอื่น กรุณาลองใหม่ (PAYMENT_LOCK_FAILED)",
      PAYMENT_ROW_LOOKUP: "อ่านข้อมูลรายการชำระเงินจากชีตไม่สำเร็จ (PAYMENT_SHEET_READ_FAILED)",
      FILE_DECODE: "อ่านไฟล์สลิปไม่สำเร็จ (SLIP_FILE_READ_FAILED)",
      DRIVE_PROPERTY_READ: "อ่านการตั้งค่าโฟลเดอร์เก็บสลิปไม่สำเร็จ (SLIP_DRIVE_PROPERTY_READ_FAILED)",
      DRIVE_FOLDER_LOOKUP: driveFailureCode === "SLIP_DRIVE_AUTHORIZATION_REQUIRED"
        ? "Apps Script ยังไม่ได้รับอนุญาตให้ใช้ Google Drive กรุณาอนุญาตสิทธิ์ Drive ให้โปรเจกต์ Apps Script (SLIP_DRIVE_AUTHORIZATION_REQUIRED)"
        : driveFailureCode === "SLIP_DRIVE_FOLDER_PERMISSION"
          ? "บัญชีที่รัน Apps Script ไม่มีสิทธิ์เข้าถึงโฟลเดอร์เก็บสลิป (SLIP_DRIVE_FOLDER_PERMISSION)"
          : driveFailureCode === "SLIP_DRIVE_FOLDER_NOT_FOUND_OR_INVALID"
            ? "ไม่พบโฟลเดอร์เก็บสลิป หรือค่าที่กำหนดไม่ใช่ Folder ID ที่ถูกต้อง (SLIP_DRIVE_FOLDER_NOT_FOUND_OR_INVALID)"
            : "ตรวจสอบโฟลเดอร์เก็บสลิปไม่สำเร็จ (SLIP_DRIVE_FOLDER_ACCESS_UNKNOWN)",
      DRIVE_FOLDER_VERIFY: driveFailureCode === "SLIP_DRIVE_AUTHORIZATION_REQUIRED"
        ? "Apps Script ยังไม่ได้รับอนุญาตให้อ่านข้อมูล Google Drive (SLIP_DRIVE_AUTHORIZATION_REQUIRED)"
        : driveFailureCode === "SLIP_DRIVE_FOLDER_PERMISSION"
          ? "บัญชีที่รัน Apps Script ไม่มีสิทธิ์อ่านโฟลเดอร์เก็บสลิป (SLIP_DRIVE_FOLDER_PERMISSION)"
          : "อ่านข้อมูลโฟลเดอร์เก็บสลิปไม่สำเร็จ (SLIP_DRIVE_FOLDER_ACCESS_UNKNOWN)",
      DRIVE_PROBE_CREATE: "Google Drive ไม่อนุญาตให้ Apps Script สร้างไฟล์ทดสอบในโฟลเดอร์นี้ (SLIP_DRIVE_PROBE_CREATE_FAILED)",
      DRIVE_PROBE_CLEANUP: "สร้างไฟล์ทดสอบได้ แต่ลบไฟล์ทดสอบไม่สำเร็จ (SLIP_DRIVE_PROBE_CLEANUP_FAILED)",
      DRIVE_FILE_CREATE: driveFailureCode === "SLIP_DRIVE_QUOTA"
        ? "พื้นที่ Google Drive ไม่เพียงพอหรือถึงโควตาการสร้างไฟล์ (SLIP_DRIVE_QUOTA)"
        : driveFailureCode === "SLIP_DRIVE_PERMISSION"
          ? "บัญชี Apps Script ไม่มีสิทธิ์สร้างไฟล์สลิปจริง (SLIP_DRIVE_PERMISSION)"
          : driveFailureCode === "SLIP_DRIVE_FILE_SIZE"
            ? "ไฟล์สลิปมีขนาดเกินข้อจำกัดของ Google Drive (SLIP_DRIVE_FILE_SIZE)"
            : driveFailureCode === "SLIP_DRIVE_BLOB"
              ? "รูปแบบข้อมูลไฟล์สลิปไม่ถูกต้อง (SLIP_DRIVE_BLOB)"
              : "สร้างไฟล์สลิปจริงไม่สำเร็จหลังผ่านการทดสอบโฟลเดอร์ (" + (driveFailureCode || "SLIP_DRIVE_CREATE_UNKNOWN") + ")",
      PAYMENT_ROW_SAVE: "บันทึกสถานะสลิปลงชีตไม่สำเร็จ (PAYMENT_SHEET_SAVE_FAILED)"
    };
    return json({ok:false,error:messages[stage]||"ส่งสลิปไม่สำเร็จ (SLIP_SUBMIT_FAILED)"});
  } finally {
    if (locked) lock.releaseLock();
  }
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

/*
 * Add the two action cases shown in FINANCE_SETUP.md to the existing doPost switch.
 */
const RH_FINANCE_HEADERS = ["expenseId","date","category","description","amount","createdAt"];

function getFinanceSheet_() {
  const ss = getSheet().getParent();
  let sh = ss.getSheetByName("Expenses");
  if (!sh) sh = ss.insertSheet("Expenses");

  // Initialize headers for both newly created and pre-existing empty sheets.
  if (sh.getLastRow() === 0) {
    sh.appendRow(RH_FINANCE_HEADERS);
    sh.setFrozenRows(1);
  } else {
    const actual = sh.getRange(1, 1, 1, RH_FINANCE_HEADERS.length)
      .getValues()[0].map(v => String(v).trim());
    if (!RH_FINANCE_HEADERS.every((h, i) => actual[i] === h)) {
      throw new Error("Expenses sheet header mismatch");
    }
  }
  return sh;
}

function adminListExpenses() {
  const sh = getFinanceSheet_();
  const last = sh.getLastRow();
  const expenses = last < 2 ? [] :
    sh.getRange(2, 1, last - 1, 6).getValues().slice(-1000).reverse().map(r => ({
      expenseId: String(r[0]),
      date: r[1] instanceof Date
        ? Utilities.formatDate(r[1], Session.getScriptTimeZone(), "yyyy-MM-dd")
        : String(r[1] || ""),
      category: String(r[2]),
      description: String(r[3]),
      amount: Number(r[4]),
      createdAt: r[5] instanceof Date ? r[5].toISOString() : String(r[5] || "")
    }));
  return json({ ok: true, expenses });
}

function adminSaveExpense(p) {
  const category = cleanText(p.category, 40);
  const description = cleanText(p.description, 160);
  const amount = Number(p.amount);
  const date = String(p.date || "");
  const allowed = ["วัตถุดิบ", "บรรจุภัณฑ์", "อุปกรณ์", "ค่าส่ง", "การตลาด", "อื่น ๆ"];

  if (allowed.indexOf(category) === -1 || !description ||
      !Number.isSafeInteger(amount) || amount <= 0 || amount > 10000000 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return json({ ok: false, error: "Invalid expense" });
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json({ ok: false, error: "Please try again" });

  try {
    const parts = date.split("-").map(Number);
    const expenseDate = new Date(parts[0], parts[1] - 1, parts[2]);
    if (expenseDate.getFullYear() !== parts[0] ||
        expenseDate.getMonth() !== parts[1] - 1 ||
        expenseDate.getDate() !== parts[2]) {
      return json({ ok: false, error: "Invalid date" });
    }

    const id = "EXP-" + Utilities.getUuid().toUpperCase();
    const now = new Date();
    getFinanceSheet_().appendRow([
      id, expenseDate, safeCellText(category), safeCellText(description), amount, now
    ]);
    return json({
      ok: true,
      expense: { expenseId: id, date, category, description, amount }
    });
  } finally {
    lock.releaseLock();
  }
}
