# ติดตั้ง Finance module ใน Google Apps Script

ไฟล์ `FinanceExtensions.gs` เพิ่มตาราง Expenses และ actions สำหรับบันทึก/อ่านค่าใช้จ่าย

**สำคัญ:** อย่าวางทับ Code.gs เดิมที่ใช้งานจริง ให้เพิ่มเนื้อหา FinanceExtensions.gs เป็นไฟล์ใหม่ใน Apps Script project เดิม และเพิ่ม 2 cases ต่อไปนี้ใน switch(action) ภายใน doPost เดิม:

```javascript
case "adminListExpenses": return adminListExpenses();
case "adminSaveExpense": return adminSaveExpense(payload);
```

จากนั้นบันทึกและ Deploy > Manage deployments > Edit Web app > New version > Deploy โดยคง URL เดิมและสิทธิ์การเข้าถึงเดิมไว้

ระบบการเงินจะนับรายรับจาก Payments เฉพาะ state = PAID เท่านั้น และค่าใช้จ่ายจาก Expenses เท่านั้น หากยังไม่มี payment records หรือ action adminListPayments ใน Apps Script ที่ใช้งานจริง หน้า Finance จะแจ้งข้อผิดพลาดแทนการแสดงตัวเลขศูนย์ที่ทำให้เข้าใจผิด

**ขอบเขตตัวเลข:** กำไรสุทธิในรุ่นเริ่มต้นหมายถึงยอดชำระที่ยืนยันแล้ว ลบค่าใช้จ่ายที่บันทึกในระบบ ยังไม่ใช่กำไรทางบัญชีเต็มรูปแบบ เพราะต้นทุนวัตถุดิบ/สินค้าคงเหลือจะเชื่อมในเฟสคลังสินค้าและสูตรการผลิต
