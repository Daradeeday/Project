const SHEET_URL = process.env.GOOGLE_APPS_SCRIPT_URL;
const API_KEY = process.env.ORDER_API_KEY;
async function callSheet(payload) {
  if (!SHEET_URL || !API_KEY) throw new Error("ระบบยังไม่ได้ตั้งค่า Google Sheets");
  const response = await fetch(SHEET_URL, { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({...payload, apiKey:API_KEY}) });
  if (!response.ok) throw new Error("เชื่อมต่อ Google Sheets ไม่สำเร็จ");
  return response.json();
}
module.exports = async (req,res) => {
  res.setHeader("Cache-Control","no-store");
  try {
    if (req.method === "POST") {
      const b=req.body||{};
      const name=String(b.name||"").trim(), phone=String(b.phone||"").replace(/\D/g,""), address=String(b.address||"").trim(), area=String(b.area||"");
      const quantity=Number(b.quantity);
      if(name.length<2||phone.length<9||phone.length>10||address.length<8||!area||!Number.isInteger(quantity)||quantity<1||quantity>30) return res.status(400).json({error:"กรุณาตรวจสอบข้อมูลให้ครบถ้วน"});
      const result=await callSheet({action:"create",name,phone,address,area,note:String(b.note||"").slice(0,500),quantity,unitPrice:15});
      if(!result.ok) return res.status(400).json({error:result.error||"บันทึกคำสั่งซื้อไม่สำเร็จ"});
      return res.status(201).json({orderId:result.orderId});
    }
    if (req.method === "GET") {
      const id=String(req.query.id||"").trim(), phone=String(req.query.phone||"").replace(/\D/g,"");
      if(!/^RH-[A-Z0-9-]{8,32}$/i.test(id)||phone.length<9||phone.length>10) return res.status(400).json({error:"กรุณากรอกเลขออเดอร์และเบอร์โทรให้ถูกต้อง"});
      const result=await callSheet({action:"track",orderId:id,phone});
      if(!result.ok) return res.status(404).json({error:"ไม่พบคำสั่งซื้อ กรุณาตรวจสอบข้อมูลอีกครั้ง"});
      return res.status(200).json(result.order);
    }
    res.setHeader("Allow","GET, POST"); return res.status(405).json({error:"Method not allowed"});
  } catch(e) { return res.status(500).json({error:e.message||"เกิดข้อผิดพลาด"}); }
};