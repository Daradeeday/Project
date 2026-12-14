// RINDA HOMEMADE — Google Apps Script backend
// Create a Google Sheet, copy its ID into SHEET_ID, then deploy as Web App.
const SHEET_ID = "PASTE_GOOGLE_SHEET_ID_HERE";
const API_KEY = "SET_THE_SAME_RANDOM_SECRET_AS_VERCEL_ORDER_API_KEY";
const TAB_NAME = "Orders";
const HEADERS = ["createdAt","orderId","name","phone","address","area","note","quantity","unitPrice","subtotal","shippingFee","status","updatedAt"];
function doPost(e) {
  try {
    const p=JSON.parse(e.postData.contents||"{}");
    if(p.apiKey!==API_KEY) return json({ok:false,error:"Unauthorized"});
    const sh=getSheet();
    if(p.action==="create") {
      const id="RH-"+Utilities.formatDate(new Date(),Session.getScriptTimeZone(),"yyyyMMdd")+"-"+Utilities.getUuid().slice(0,4).toUpperCase();
      const now=new Date(), qty=Number(p.quantity), price=15;
      sh.appendRow([now,id,p.name,p.phone,p.address,p.area,p.note||"",qty,price,qty*price,"","ได้รับคำสั่งซื้อแล้ว",now]);
      return json({ok:true,orderId:id});
    }
    if(p.action==="track") {
      const rows=sh.getDataRange().getValues();
      for(let i=1;i<rows.length;i++) {
        const r=rows[i];
        if(String(r[1]).toLowerCase()===String(p.orderId).toLowerCase() && String(r[3])===String(p.phone)) {
          return json({ok:true,order:{orderId:r[1],quantity:r[7],subtotal:r[9],shippingFee:r[10],status:r[11]}});
        }
      }
      return json({ok:false});
    }
    return json({ok:false,error:"Unknown action"});
  } catch(err) { return json({ok:false,error:"Server error"}); }
}
function getSheet() {
  const ss=SpreadsheetApp.openById(SHEET_ID);
  let sh=ss.getSheetByName(TAB_NAME);
  if(!sh) sh=ss.insertSheet(TAB_NAME);
  if(sh.getLastRow()===0) { sh.appendRow(HEADERS); sh.setFrozenRows(1); }
  return sh;
}
function json(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
// Owner workflow: edit status in column L and shippingFee in column K.
// Allowed statuses: ได้รับคำสั่งซื้อแล้ว, กำลังเตรียมสินค้า, พร้อมจัดส่ง, กำลังจัดส่ง, จัดส่งสำเร็จ
