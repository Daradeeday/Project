# ติดตั้ง Finance module ใน Google Apps Script (อ้างอิง Code.gs ที่ใช้งานจริง)

## ผลตรวจ Code.gs ที่ส่งมา

ไฟล์ Code.gs ปัจจุบันใช้ `CONFIG.SHEET_ID` แบบกำหนดค่าไว้ในโค้ด และ `getSheet()` คืนค่าเป็นแท็บ Orders (Sheet) ไม่ใช่ Spreadsheet ทั้งหมด ดังนั้น:
- `OperationalSheets.gs` และ `FinanceExtensions.gs` ใช้ `getSheet().getParent()` ได้ตรงกับโครงสร้างนี้
- มี helper ที่ส่วนขยายต้องใช้ครบแล้ว: `getSheet()`, `json()`, `cleanText()`, `safeCellText()`
- มี `HEADERS` ของ Orders ตรงกับโครงสร้างที่ทั้งสองส่วนขยายใช้งาน
- Code.gs ปัจจุบันยังไม่มี routing สำหรับ Payments/Expenses

**ห้ามแทนที่ Code.gs เดิมด้วย `ProductionCode.gs` ใน repository** เพราะ reference build นั้นใช้การตั้งค่า SHEET_ID แบบ Script Properties ซึ่งไม่ตรงกับ Code.gs ที่คุณส่งมา และการแทนที่อาจกระทบการเชื่อมต่อ Google Sheet จริง

## ไฟล์ที่ต้องเพิ่ม

ใน Apps Script project เดิมที่ใช้ URL อยู่ใน Vercel ให้เพิ่มไฟล์ใหม่ 2 ไฟล์:
1. `OperationalSheets.gs` — สร้างตาราง Ingredients, StockMovements, Payments และฟังก์ชันจัดการ
2. `FinanceExtensions.gs` — สร้างตาราง Expenses และฟังก์ชันจัดการรายจ่าย

อย่าสร้าง `CONFIG`, `HEADERS`, `getSheet()`, `json()`, `cleanText()` หรือ `safeCellText()` ซ้ำ เพราะมีอยู่ใน Code.gs เดิมแล้ว

## เพิ่ม routing ใน doPost เดิม

ใน `switch (payload.action)` ของ Code.gs เดิม เพิ่ม cases ต่อไปนี้ก่อน `default` โดยคง cases create, track, adminListOrders และ adminUpdateOrder ไว้ทั้งหมด:

```javascript
case "adminListInventory":
  return adminListInventory();

case "adminSaveIngredient":
  return adminSaveIngredient(payload);

case "adminRecordStockMovement":
  return adminRecordStockMovement(payload);

case "adminCreatePayment":
  return adminCreatePayment(payload);

case "adminUpdatePayment":
  return adminUpdatePayment(payload);

case "adminListPayments":
  return adminListPayments();

case "adminListExpenses":
  return adminListExpenses();

case "adminSaveExpense":
  return adminSaveExpense(payload);
```

## การตั้งค่าและ Deploy

1. สำรอง Apps Script project และ Google Sheet ก่อนแก้ไข
2. เพิ่มไฟล์ .gs ใหม่ทั้งสองไฟล์ และเพิ่ม routing ตามด้านบน
3. ตรวจสอบว่าไม่มีชื่อฟังก์ชันซ้ำในโปรเจกต์
4. ทดสอบกับสำเนา Spreadsheet ก่อน ห้ามทดลองเขียนข้อมูลทดสอบลง Sheet จริง
5. เมื่อผ่านการทดสอบ จึง Deploy > Manage deployments > Edit Web app > New version > Deploy ใน deployment เดิม โดยคง URL และสิทธิ์เดิม
6. ไม่ต้องเปลี่ยน `CONFIG.SHEET_ID` หรือ Script Properties ของ Production Code.gs ที่ส่งมา

## หลักการรายรับ

รายรับนับเฉพาะ Payments ที่ `state === "PAID"` และใช้ `verifiedAt` เป็นวันที่รับเงินจริงก่อน fallback ไป `updatedAt` หรือ `createdAt` รายการที่ยังรอชำระหรือส่งสลิปแต่ยังไม่ยืนยันจะไม่ถูกรวมเป็นรายรับ

ฟังก์ชัน `adminCreatePayment` สร้างรายการรอรับชำระหลังตั้งค่าส่งแล้ว และ `adminUpdatePayment` ใช้เปลี่ยนสถานะเป็น PAID เมื่อผู้ดูแลตรวจสอบแล้วเท่านั้น อย่างไรก็ตาม ต้องตรวจสอบว่าเว็บไซต์มีหน้าหรือ API สำหรับเรียกสอง action นี้อยู่จริงก่อนเปิดใช้รายงานรายรับ

## ขอบเขตตัวเลข

ยอดคงเหลือรุ่นแรกคือยอดรับชำระที่ยืนยันแล้ว ลบค่าใช้จ่ายที่บันทึกในระบบ ยังไม่ใช่กำไรสุทธิทางบัญชีเต็มรูปแบบ เพราะต้นทุนวัตถุดิบ สินค้าคงเหลือ ของเสีย และต้นทุนการผลิตจะเชื่อมในเฟส Inventory & Production
