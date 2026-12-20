/**
 * RINDA HOMEMADE — Google Apps Script API
 * Reference build for the feature branch.
 * IMPORTANT: test against a COPY of the production spreadsheet before deploying.
 * Script Properties required: ORDER_API_KEY and SHEET_ID
 */
const CONFIG = Object.freeze({
  TAB_NAME: "Orders", UNIT_PRICE: 15, MAX_QUANTITY: 1000, DAILY_ORDER_LIMIT: 20,
  MAX_NAME_LENGTH: 120, MAX_ADDRESS_LENGTH: 500,
  MAX_AREA_LENGTH: 120, MAX_NOTE_LENGTH: 500
});
const HEADERS = ["createdAt","orderId","name","phone","address","area","note","quantity","unitPrice","subtotal","shippingFee","status","updatedAt"];
const ORDER_STATUSES = ["ได้รับคำสั่งซื้อแล้ว","กำลังเตรียมสินค้า","พร้อมจัดส่ง","กำลังจัดส่ง","จัดส่งสำเร็จ"];

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) return json({ok:false,error:"Invalid request"});
    const payload = JSON.parse(e.postData.contents);
    if (!isAuthorized(payload.apiKey)) return json({ok:false,error:"Unauthorized"});
    switch (payload.action) {
      case "create": return handleCreate(payload);
      case "dailyCapacity": return handleDailyCapacity();
      case "track": return handleTrack(payload);
      case "adminListOrders": return handleAdminListOrders();
      case "adminUpdateOrder": return handleAdminUpdateOrder(payload);
      // OperationalSheets.gs actions
      case "adminListInventory": return adminListInventory();
      case "adminSaveIngredient": return adminSaveIngredient(payload);
      case "adminRecordStockMovement": return adminRecordStockMovement(payload);
      case "adminCreatePayment": return adminCreatePayment(payload);
      case "adminUpdatePayment": return adminUpdatePayment(payload);
      case "adminListPayments": return adminListPayments();
      // Customer payment actions (merged into OperationalSheets.gs)
      case "customerPaymentInfo": return customerPaymentInfo(payload);
      case "customerSubmitSlip": return customerSubmitSlip(payload);
      case "adminGetPaymentSlip": return adminGetPaymentSlip(payload);
      // FinanceExtensions.gs actions
      case "adminListExpenses": return adminListExpenses();
      case "adminSaveExpense": return adminSaveExpense(payload);
      default: return json({ok:false,error:"Unknown action"});
    }
  } catch (error) {
    console.error("API error:", error);
    return json({ok:false,error:"Server error"});
  }
}

function isAuthorized(providedKey) {
  const storedKey = PropertiesService.getScriptProperties().getProperty("ORDER_API_KEY");
  if (!storedKey || typeof providedKey !== "string") return false;
  return providedKey === storedKey;
}

function handleCreate(p) {
  const name=cleanText(p.name,CONFIG.MAX_NAME_LENGTH), phone=normalizePhone(p.phone);
  const address=cleanText(p.address,CONFIG.MAX_ADDRESS_LENGTH), area=cleanText(p.area,CONFIG.MAX_AREA_LENGTH);
  const note=cleanText(p.note||"",CONFIG.MAX_NOTE_LENGTH), quantity=Number(p.quantity);
  if (!name||!phone||!address||!area) return json({ok:false,error:"Missing required fields"});
  if (!/^0[0-9]{9}$/.test(phone)) return json({ok:false,error:"Invalid phone number"});
  if (!Number.isSafeInteger(quantity)||quantity<1||quantity>CONFIG.MAX_QUANTITY) return json({ok:false,error:"Invalid quantity"});
  const lock=LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json({ok:false,error:"Please try again"});
  try {
    const sheet=getSheet(), now=new Date();
    const today=Utilities.formatDate(now,Session.getScriptTimeZone(),"yyyy-MM-dd");
    const rows=sheet.getLastRow()>1?sheet.getRange(2,1,sheet.getLastRow()-1,1).getValues():[];
    const todayCount=rows.filter(function(row){const value=row[0];return value instanceof Date&&Utilities.formatDate(value,Session.getScriptTimeZone(),"yyyy-MM-dd")===today;}).length;
    if(todayCount>=CONFIG.DAILY_ORDER_LIMIT) return json({ok:false,code:"DAILY_LIMIT",error:"วันนี้ร้านรับครบ 20 ออเดอร์แล้ว ขออภัยในความไม่สะดวก"});
    const orderId="RH-"+Utilities.formatDate(now,Session.getScriptTimeZone(),"yyyyMMdd")+"-"+Utilities.getUuid().slice(0,8).toUpperCase();
    if (area !== "ในหมู่บ้าน/ชุมชนเดียวกัน" && area !== "นอกหมู่บ้าน") return json({ok:false,error:"Invalid delivery area"});
    const shippingFee = area === "ในหมู่บ้าน/ชุมชนเดียวกัน" ? 8 : 15;
    // The Vercel API validates each product ID and calculates the exact mixed-item subtotal.
    // Do not apply the legacy flat 15-baht price or 7-item discount here.
    const subtotal = Number(p.subtotal);
    if (!Number.isSafeInteger(subtotal) || subtotal < quantity * 10 || subtotal > quantity * 15) {
      return json({ok:false,error:"Invalid product subtotal"});
    }
    const unitPrice = subtotal / quantity;
    const total = subtotal + shippingFee;
    sheet.appendRow([now,orderId,safeCellText(name),safeCellText(phone),safeCellText(address),safeCellText(area),safeCellText(note),quantity,unitPrice,subtotal,shippingFee,ORDER_STATUSES[0],now]);
    try {
      createPaymentRecordForOrder_(orderId, subtotal, shippingFee);
      return json({ok:true,orderId,shippingFee,total,paymentReady:true});
    } catch (paymentError) {
      sheet.deleteRow(sheet.getLastRow());
      throw paymentError;
    }
  } finally { lock.releaseLock(); }
}

function handleDailyCapacity() {
  const sheet=getSheet(), now=new Date();
  const today=Utilities.formatDate(now,Session.getScriptTimeZone(),"yyyy-MM-dd");
  const rows=sheet.getLastRow()>1?sheet.getRange(2,1,sheet.getLastRow()-1,1).getValues():[];
  const count=rows.filter(function(row){const value=row[0];return value instanceof Date&&Utilities.formatDate(value,Session.getScriptTimeZone(),"yyyy-MM-dd")===today;}).length;
  return json({ok:true,count:count,limit:CONFIG.DAILY_ORDER_LIMIT});
}

function handleTrack(p) {
  const targetId=String(p.orderId||"").trim().toUpperCase(), targetPhone=normalizePhone(p.phone);
  if (!/^RH-[0-9]{8}-[A-F0-9]{8}$/.test(targetId)||!/^0[0-9]{9}$/.test(targetPhone)) return json({ok:false});
  const sheet=getSheet(), lastRow=sheet.getLastRow();
  if (lastRow<2) return json({ok:false});
  const rows=sheet.getRange(2,1,lastRow-1,HEADERS.length).getValues();
  for (let i=0;i<rows.length;i++) {
    const row=rows[i];
    if (String(row[1]||"").trim().toUpperCase()===targetId&&normalizePhone(row[3])===targetPhone) {
      return json({ok:true,order:{orderId:row[1],quantity:row[7],subtotal:row[9],shippingFee:row[10],status:row[11]}});
    }
  }
  return json({ok:false});
}

function handleAdminListOrders() {
  const sheet=getSheet(), lastRow=sheet.getLastRow();
  if (lastRow<2) return json({ok:true,orders:[]});
  const rows=sheet.getRange(2,1,lastRow-1,HEADERS.length).getValues();
  const orders=rows.slice(-500).reverse().map(function(row) {
    return {
      createdAt:row[0] instanceof Date?row[0].toISOString():String(row[0]||""),
      orderId:String(row[1]||""),name:String(row[2]||""),phone:String(row[3]||""),
      address:String(row[4]||""),area:String(row[5]||""),note:String(row[6]||""),
      quantity:Number(row[7]||0),unitPrice:Number(row[8]||CONFIG.UNIT_PRICE),
      subtotal:Number(row[9]||0),shippingFee:row[10]===""?null:Number(row[10]),
      status:String(row[11]||""),updatedAt:row[12] instanceof Date?row[12].toISOString():String(row[12]||"")
    };
  });
  return json({ok:true,orders});
}

function handleAdminUpdateOrder(p) {
  const orderId=String(p.orderId||"").trim().toUpperCase();
  if (!/^RH-[0-9]{8}-[A-F0-9]{8}$/.test(orderId)) return json({ok:false,error:"Invalid order ID"});
  const hasShipping=Object.prototype.hasOwnProperty.call(p,"shippingFee"), hasStatus=Object.prototype.hasOwnProperty.call(p,"status");
  if (!hasShipping&&!hasStatus) return json({ok:false,error:"No changes supplied"});
  if (hasShipping&&(p.shippingFee === "" || p.shippingFee === null || p.shippingFee === undefined || !Number.isSafeInteger(Number(p.shippingFee))||Number(p.shippingFee)<0||Number(p.shippingFee)>100000)) return json({ok:false,error:"Invalid shipping fee"});
  if (hasStatus&&ORDER_STATUSES.indexOf(String(p.status))===-1) return json({ok:false,error:"Invalid status"});
  const lock=LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json({ok:false,error:"Please try again"});
  try {
    const sheet=getSheet(), lastRow=sheet.getLastRow();
    if (lastRow<2) return json({ok:false,error:"Order not found"});
    const ids=sheet.getRange(2,2,lastRow-1,1).getValues(); let target=-1;
    for(let i=0;i<ids.length;i++) if(String(ids[i][0]||"").trim().toUpperCase()===orderId){target=i+2;break;}
    if(target===-1) return json({ok:false,error:"Order not found"});
    if(hasShipping) sheet.getRange(target,11).setValue(Number(p.shippingFee));
    if(hasStatus) sheet.getRange(target,12).setValue(String(p.status));
    sheet.getRange(target,13).setValue(new Date()); SpreadsheetApp.flush();
    return json({ok:true});
  } finally { lock.releaseLock(); }
}

function getSheet() {
  const sheetId=PropertiesService.getScriptProperties().getProperty("SHEET_ID");
  if(!sheetId) throw new Error("SHEET_ID script property is not configured");
  const spreadsheet=SpreadsheetApp.openById(sheetId);
  let sheet=spreadsheet.getSheetByName(CONFIG.TAB_NAME);
  if(!sheet){sheet=spreadsheet.insertSheet(CONFIG.TAB_NAME);}
  if(sheet.getLastRow()===0){sheet.appendRow(HEADERS);sheet.setFrozenRows(1);}
  else {
    const actual=sheet.getRange(1,1,1,HEADERS.length).getValues()[0].map(v=>String(v).trim());
    if(!HEADERS.every((h,i)=>actual[i]===h)) throw new Error("Orders sheet header mismatch");
  }
  return sheet;
}

function normalizePhone(value) {
  let digits=String(value??"").replace(/\D/g,"");
  if(digits.startsWith("66")&&digits.length===11) digits="0"+digits.slice(2);
  if(digits.length===9) digits="0"+digits;
  return digits;
}
function cleanText(value,maxLength) {
  if(value===null||value===undefined)return "";
  return String(value).replace(/[\u0000-\u001F\u007F]/g," ").trim().slice(0,maxLength);
}
function safeCellText(value) {
  const text=String(value??"");
  return /^[\s]*[=+\-@]/.test(text)?"'"+text:text;
}
function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
