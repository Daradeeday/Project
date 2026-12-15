# ติดตั้ง Finance module ใน Google Apps Script

## ก่อนเริ่ม

ไฟล์ส่วนขยายนี้ต้องติดตั้งใน **Apps Script project เดิมที่ Vercel ใช้งานอยู่** เพื่อให้ใช้ Google Sheets ชุดเดิมและ Web App URL เดิมได้ อย่าวางทับ Code.gs หรือสร้าง deployment ใหม่แยกจากระบบร้านโดยไม่ตั้งใจ

ไฟล์ที่เกี่ยวข้อง:
- `OperationalSheets.gs` — ตารางวัตถุดิบ การเคลื่อนไหวสต็อก และ Payments
- `FinanceExtensions.gs` — ตาราง Expenses และคำสั่งอ่าน/บันทึกรายจ่าย
- `ProductionCode.gs` — reference build สำหรับตรวจสอบ routing; ไม่ใช่คำสั่งให้แทนที่ Code.gs ที่ใช้งานจริง

## เพิ่มไฟล์

1. เปิด Apps Script project ที่ผูกกับ `GOOGLE_APPS_SCRIPT_URL` ใน Vercel
2. เพิ่มเนื้อหา `OperationalSheets.gs` เป็นไฟล์ .gs ใหม่ หากไฟล์ชุดเดียวกันยังไม่มีอยู่
3. เพิ่มเนื้อหา `FinanceExtensions.gs` เป็นไฟล์ .gs ใหม่
4. ตรวจสอบว่าโปรเจกต์เดิมมี helper ที่ส่วนขยายต้องใช้: `getSheet()`, `json()`, `cleanText()`, `safeCellText()` และมีค่าคงที่ `HEADERS` ที่ตรงกับแท็บ Orders
5. ตรวจสอบ Script Properties ของโปรเจกต์เดิมว่ามี `ORDER_API_KEY` และ `SHEET_ID` ตามรูปแบบที่โค้ดเดิมใช้อยู่ ห้ามเปลี่ยนค่าโดยไม่ตรวจสอบการตั้งค่าของ Production

## เพิ่ม routing ใน doPost เดิม

เพิ่ม cases ต่อไปนี้ใน switch ของ `doPost` โดยไม่ลบหรือเปลี่ยน routing เดิม:

```javascript
case "adminListInventory": return adminListInventory();
case "adminSaveIngredient": return adminSaveIngredient(payload);
case "adminRecordStockMovement": return adminRecordStockMovement(payload);
case "adminCreatePayment": return adminCreatePayment(payload);
case "adminUpdatePayment": return adminUpdatePayment(payload);
case "adminListPayments": return adminListPayments();
case "adminListExpenses": return adminListExpenses();
case "adminSaveExpense": return adminSaveExpense(payload);
```

ข้อควรระวัง: ใน reference build รุ่นก่อนหน้า routing ของ Inventory/Payments เรียกชื่อ handler ที่ไม่มีอยู่จริงใน `OperationalSheets.gs`; ให้ใช้ชื่อฟังก์ชันตามรายการด้านบน

## Deploy อย่างปลอดภัย

1. สำรอง Apps Script project และ Google Sheet ก่อนแก้ไข
2. ตรวจสอบว่าไม่มีฟังก์ชันชื่อซ้ำระหว่างไฟล์ .gs ทั้งหมด
3. ทดสอบกับสำเนา Spreadsheet และ deployment สำหรับทดสอบก่อน
4. เมื่อทดสอบผ่าน จึงเปิด Deploy > Manage deployments > Edit Web app > New version > Deploy ใน deployment เดิม โดยคง URL และสิทธิ์การเข้าถึงเดิม
5. ตรวจสอบ Vercel ว่า `GOOGLE_APPS_SCRIPT_URL` และ `ORDER_API_KEY` ยังตรงกับ Apps Script

## หลักการรายรับ

ระบบนับรายรับเฉพาะ Payments ที่ `state === "PAID"` และใช้ `verifiedAt` เป็นวันที่รับเงินจริงก่อน fallback ไป `updatedAt` หรือ `createdAt` รายการที่ยังรอชำระหรือส่งสลิปแต่ยังไม่ยืนยันจะไม่ถูกรวมเป็นรายรับ

หากยังไม่มี payment records หรือ action `adminListPayments` ใน Apps Script ที่ใช้งานจริง หน้า Finance จะแจ้งข้อผิดพลาดแทนการแสดงตัวเลขศูนย์ที่ทำให้เข้าใจผิด

## ขอบเขตตัวเลข

ยอดคงเหลือรุ่นแรกหมายถึงยอดรับชำระที่ยืนยันแล้ว ลบค่าใช้จ่ายที่บันทึกในระบบ ยังไม่ใช่กำไรสุทธิทางบัญชีเต็มรูปแบบ เพราะต้นทุนวัตถุดิบ สินค้าคงเหลือ ของเสีย และต้นทุนการผลิตจะเชื่อมในเฟส Inventory & Production
