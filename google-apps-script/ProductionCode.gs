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
    const subtotal=Math.floor(quantity/7)*100+(quantity%7)*CONFIG.UNIT_PRICE;
    sheet.appendRow([now,orderId,safeCellText(name),safeCellText(phone),safeCellText(address),safeCellText(area),safeCellText(note),quantity,CONFIG.UNIT_PRICE,subtotal,"",ORDER_STATUSES[0],now]);
    return json({ok:true,orderId});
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
