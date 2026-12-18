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
  if (!/^PAY-[A-F0-9-]{20,40}$/i.test(paymentId) || ["PAID","REJECTED","EXPIRED"].indexOf(nextState) === -1) return json({ok:false,error:"Invalid payment update"});
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json({ok:false,error:"Please try again"});
  try {
    const paymentSheet = getOperationalSheet_("Payments"), last = paymentSheet.getLastRow();
    if (last < 2) return json({ok:false,error:"Payment not found"});
    const rows = paymentSheet.getRange(2,1,last-1,10).getValues();
    let target=-1, current="", orderId="";
    for(let i=0;i<rows.length;i++) if(String(rows[i][0])===paymentId) { target=i+2; current=String(rows[i][5]); orderId=String(rows[i][1]); break; }
    if(target===-1) return json({ok:false,error:"Payment not found"});
    if(current==="PAID" && nextState==="PAID") return json({ok:true,state:"PAID",alreadyConfirmed:true,confirmedNow:false,orderId});
    const transitions = { PENDING_PAYMENT:["EXPIRED"], SLIP_SUBMITTED:["PAID","REJECTED","EXPIRED"], REJECTED:["EXPIRED"] };
    if(!transitions[current] || transitions[current].indexOf(nextState)===-1) return json({ok:false,error:"Payment state transition not allowed"});

    let orderName="", quantity=0, orderStatus="", orderRow=null;
    if(nextState==="PAID") {
      const orders=getSheet(), orderLast=orders.getLastRow();
      if(orderLast<2) return json({ok:false,error:"Order not found"});
      const orderRows=orders.getRange(2,1,orderLast-1,HEADERS.length).getValues();
      let orderTarget=-1;
      for(let i=0;i<orderRows.length;i++) if(String(orderRows[i][1]).trim().toUpperCase()===orderId) { orderTarget=i+2; orderRow=orderRows[i]; break; }
      if(orderTarget<0) return json({ok:false,error:"Order not found"});
      orderName=String(orderRow[2]||""); quantity=Number(orderRow[7]||0); orderStatus=String(orderRow[11]||"");
      if(orderStatus==="ได้รับคำสั่งซื้อแล้ว") {
        orderStatus="กำลังเตรียมสินค้า";
        orders.getRange(orderTarget,12).setValue(orderStatus);
        orders.getRange(orderTarget,13).setValue(new Date());
      }
    }
    const now=new Date();
    paymentSheet.getRange(target,6).setValue(nextState);
    paymentSheet.getRange(target,9).setValue(now);
    if(nextState==="PAID") paymentSheet.getRange(target,10).setValue(now);
    SpreadsheetApp.flush();
    return json({ok:true,state:nextState,confirmedNow:nextState==="PAID",orderId,orderName,quantity,orderStatus,phone:String(orderRow && orderRow[3] || ""),area:String(orderRow && orderRow[5] || ""),subtotal:Number(orderRow && orderRow[9] || 0),shippingFee:Number(orderRow && orderRow[10] || 0),total:Number(rows[target-2][4]||0)});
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

/** Customer payment actions. Slip files are stored in the shop owner Telegram chat. */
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

function customerStageSlip(p) {
  const orderId=String(p.orderId||"").trim().toUpperCase(), phone=normalizePhone(p.phone);
  const mime=String(p.mimeType||""), fileName=String(p.fileName||"payment-slip").replace(/[\\\\/:*?"<>|]/g,"_").slice(0,100);
  const base64=String(p.base64||"");
  if(!/^RH-[0-9]{8}-[A-F0-9]{8}$/.test(orderId)||!/^0[0-9]{9}$/.test(phone))return json({ok:false,error:"ข้อมูลคำสั่งซื้อไม่ถูกต้อง"});
  if(["image/jpeg","image/png","application/pdf"].indexOf(mime)===-1||!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)||base64.length>4194304)return json({ok:false,error:"ไฟล์ไม่ถูกต้อง"});
  const bytes=Utilities.base64Decode(base64);
  if(!bytes.length||bytes.length>3*1024*1024)return json({ok:false,error:"ไฟล์ต้องไม่เกิน 3 MB"});
  const sig={"image/jpeg":[255,216,255],"image/png":[137,80,78,71],"application/pdf":[37,80,68,70]}[mime];
  if(!sig.every((v,i)=>(bytes[i]&255)===v))return json({ok:false,error:"ชนิดไฟล์ไม่ตรงกับเนื้อหาไฟล์"});
  const lock=LockService.getScriptLock();if(!lock.tryLock(10000))return json({ok:false,error:"ระบบกำลังประมวลผล กรุณาลองใหม่"});
  try{
    const info=JSON.parse(customerPaymentInfo({orderId,phone}).getContent());
    if(!info.ok||info.payment.state!=="PENDING_PAYMENT")return json({ok:false,error:"รายการนี้ไม่อยู่ในสถานะที่แนบสลิปได้"});
    if(info.payment.expiresAt&&Date.now()>=new Date(info.payment.expiresAt).getTime())return json({ok:false,error:"หมดเวลาชำระเงินแล้ว"});
    const sheet=paymentSheetWithExpiry_(),last=sheet.getLastRow(),rows=sheet.getRange(2,1,last-1,sheet.getLastColumn()).getValues();
    let target=-1,oldRef="";
    for(let i=rows.length-1;i>=0;i--)if(String(rows[i][1])===orderId&&String(rows[i][5])==="PENDING_PAYMENT"){target=i+2;oldRef=String(rows[i][6]||"");break;}
    if(target<0)return json({ok:false,error:"สถานะรายการเปลี่ยนไปแล้ว"});
    const blob=Utilities.newBlob(bytes,mime,fileName),file=DriveApp.createFile(blob);
    sheet.getRange(target,7).setValue("DRIVE:"+file.getId());sheet.getRange(target,9).setValue(new Date());SpreadsheetApp.flush();
    if(oldRef.indexOf("DRIVE:")===0){try{DriveApp.getFileById(oldRef.slice(6)).setTrashed(true)}catch(e){}}
    return json({ok:true,staged:true});
  }catch(e){console.error("customerStageSlip failed:",e&&e.name);return json({ok:false,error:"จัดเก็บสลิปชั่วคราวไม่สำเร็จ"});}
  finally{lock.releaseLock();}
}
function customerGetStagedSlip(p) {
  const orderId=String(p.orderId||"").trim().toUpperCase(),phone=normalizePhone(p.phone);
  if(!/^RH-[0-9]{8}-[A-F0-9]{8}$/.test(orderId)||!/^0[0-9]{9}$/.test(phone))return json({ok:false,error:"ข้อมูลคำสั่งซื้อไม่ถูกต้อง"});
  const info=JSON.parse(customerPaymentInfo({orderId,phone}).getContent());
  if(!info.ok||info.payment.state!=="PENDING_PAYMENT")return json({ok:false,error:"ไม่พบสลิปที่รอยืนยัน"});
  const sheet=paymentSheetWithExpiry_(),last=sheet.getLastRow(),rows=sheet.getRange(2,1,last-1,sheet.getLastColumn()).getValues();
  for(let i=rows.length-1;i>=0;i--)if(String(rows[i][1])===orderId&&String(rows[i][5])==="PENDING_PAYMENT"){
    const ref=String(rows[i][6]||"");if(ref.indexOf("DRIVE:")!==0)return json({ok:false,error:"กรุณาแนบสลิปก่อนยืนยัน"});
    const file=DriveApp.getFileById(ref.slice(6)),blob=file.getBlob();
    return json({ok:true,mimeType:blob.getContentType(),fileName:file.getName(),base64:Utilities.base64Encode(blob.getBytes())});
  }
  return json({ok:false,error:"ไม่พบสลิปที่รอยืนยัน"});
}
function customerDiscardStagedSlip(p) {
  const orderId=String(p.orderId||"").trim().toUpperCase(),phone=normalizePhone(p.phone);
  const info=JSON.parse(customerPaymentInfo({orderId,phone}).getContent());
  if(!info.ok)return json({ok:false});
  const sheet=paymentSheetWithExpiry_(),last=sheet.getLastRow(),rows=sheet.getRange(2,1,last-1,sheet.getLastColumn()).getValues();
  for(let i=rows.length-1;i>=0;i--)if(String(rows[i][1])===orderId&&String(rows[i][5])==="PENDING_PAYMENT"){
    const ref=String(rows[i][6]||"");if(ref.indexOf("DRIVE:")===0){try{DriveApp.getFileById(ref.slice(6)).setTrashed(true)}catch(e){}}
    sheet.getRange(i+2,7).clearContent();return json({ok:true});
  }return json({ok:false});
}

function customerSubmitSlip(p) {
  const orderId = String(p.orderId || "").trim().toUpperCase();
  const phone = normalizePhone(p.phone);
  const mime = String(p.mimeType || "");
  const telegramFileId = String(p.telegramFileId || "").trim();
  if (!/^RH-[0-9]{8}-[A-F0-9]{8}$/.test(orderId) || !/^0[0-9]{9}$/.test(phone)) return json({ok:false,error:"ข้อมูลคำสั่งซื้อไม่ถูกต้อง"});
  if (["image/jpeg","image/png","application/pdf"].indexOf(mime) === -1) return json({ok:false,error:"ชนิดไฟล์สลิปไม่รองรับ"});
  if (!/^[A-Za-z0-9_-]{20,512}$/.test(telegramFileId)) return json({ok:false,error:"ข้อมูลอ้างอิงไฟล์ Telegram ไม่ถูกต้อง"});
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json({ok:false,error:"ระบบกำลังประมวลผลรายการอื่น กรุณาลองใหม่"});
  try {
    const info = customerPaymentInfo({orderId,phone});
    const parsed = JSON.parse(info.getContent());
    if (!parsed.ok) return json({ok:false,error:parsed.error || "ไม่พบรายการชำระเงิน"});
    if (parsed.payment.state !== "PENDING_PAYMENT") return json({ok:false,error:"รายการนี้ไม่อยู่ในสถานะที่ส่งสลิปได้"});
    if (parsed.payment.expiresAt && Date.now() >= new Date(parsed.payment.expiresAt).getTime()) return json({ok:false,error:"หมดเวลาชำระเงินแล้ว"});
    const sheet = paymentSheetWithExpiry_(), last = sheet.getLastRow();
    if (last < 2) return json({ok:false,error:"ไม่พบรายการชำระเงินในชีต"});
    const rows = sheet.getRange(2,1,last-1,sheet.getLastColumn()).getValues();
    let target = -1;
    for (let i=rows.length-1;i>=0;i--) {
      if (String(rows[i][1]) === orderId && String(rows[i][5]) === "PENDING_PAYMENT") { target = i + 2; break; }
    }
    if (target < 0) return json({ok:false,error:"สถานะการชำระเงินเปลี่ยนไปแล้ว กรุณาโหลดหน้าใหม่"});
    const priorRef=String(sheet.getRange(target,7).getValue()||"");
    sheet.getRange(target,7).setValue("TG:" + telegramFileId);
    if(priorRef.indexOf("DRIVE:")===0){try{DriveApp.getFileById(priorRef.slice(6)).setTrashed(true)}catch(e){}}
    sheet.getRange(target,6).setValue("SLIP_SUBMITTED");
    sheet.getRange(target,9).setValue(new Date());
    SpreadsheetApp.flush();
    return json({ok:true,state:"SLIP_SUBMITTED"});
  } catch (error) {
    console.error("customerSubmitSlip sheet update failed:", error && error.name);
    return json({ok:false,error:"บันทึกสถานะการส่งสลิปลงชีตไม่สำเร็จ"});
  } finally { lock.releaseLock(); }
}

function adminGetPaymentSlip(p) {
  const paymentId = String(p.paymentId || "").trim();
  if (!/^PAY-[A-F0-9-]{20,40}$/i.test(paymentId)) return json({ok:false,error:"Invalid payment"});
  const sheet = paymentSheetWithExpiry_(), last = sheet.getLastRow();
  if (last < 2) return json({ok:false,error:"Payment not found"});
  const rows = sheet.getRange(2,1,last-1,sheet.getLastColumn()).getValues();
  for (let i=0;i<rows.length;i++) {
    if (String(rows[i][0]) !== paymentId) continue;
    const slipRef = String(rows[i][6] || "");
    if (String(rows[i][5]) !== "SLIP_SUBMITTED" || !slipRef) return json({ok:false,error:"Slip not available"});
    if (slipRef.indexOf("TG:") === 0) {
      const telegramFileId = slipRef.slice(3);
      return json({ok:true,telegramFileId});
    }
    if (slipRef.indexOf("payment-slips/") === 0) {
      const mimeType = /\.png$/i.test(slipRef) ? "image/png" : /\.pdf$/i.test(slipRef) ? "application/pdf" : "image/jpeg";
      return json({ok:true,blobPathname:slipRef,mimeType});
    }
    const file = DriveApp.getFileById(slipRef), blob = file.getBlob();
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
