const { verifySession, getCookie } = require("../../lib/admin-auth");
const SHEET_URL=process.env.GOOGLE_APPS_SCRIPT_URL, API_KEY=process.env.ORDER_API_KEY;
module.exports=async(req,res)=>{
 res.setHeader("Cache-Control","no-store, private");
 if(!verifySession(getCookie(req),process.env.ADMIN_SESSION_SECRET))return res.status(401).json({error:"กรุณาเข้าสู่ระบบใหม่"});
 if(req.method!=="GET"){res.setHeader("Allow","GET");return res.status(405).end();}
 const paymentId=String(req.query?.id||"");
 if(!/^PAY-[A-F0-9-]{20,40}$/i.test(paymentId))return res.status(400).json({error:"ข้อมูลไม่ถูกต้อง"});
 try{
  const r=await fetch(SHEET_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"adminGetPaymentSlip",paymentId,apiKey:API_KEY})});
  const d=await r.json();if(!r.ok||!d.ok)return res.status(404).json({error:d.error||"ไม่พบสลิป"});
  const allowed=["image/jpeg","image/png","application/pdf"];if(!allowed.includes(d.mimeType))return res.status(415).json({error:"ชนิดไฟล์ไม่รองรับ"});
  const bytes=Buffer.from(d.base64,"base64");if(bytes.length>4*1024*1024)return res.status(413).json({error:"ไฟล์ใหญ่เกินกำหนด"});
  res.setHeader("Content-Type",d.mimeType);res.setHeader("Content-Length",bytes.length);res.setHeader("Content-Disposition","inline; filename=\"payment-slip\"");return res.status(200).send(bytes);
 }catch{return res.status(503).json({error:"ไม่สามารถเปิดหลักฐานได้"});}
};
