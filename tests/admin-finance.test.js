const test=require("node:test");
const assert=require("node:assert/strict");
const {createSession,sessionCookie}=require("../lib/admin-auth");
process.env.GOOGLE_APPS_SCRIPT_URL="https://script.example.test/exec";
process.env.ORDER_API_KEY="server-test-key";
process.env.ADMIN_SESSION_SECRET="x".repeat(48);
const handler=require("../api/admin/finance");
function res(){return {statusCode:200,headers:{},body:null,setHeader(k,v){this.headers[k]=v},status(c){this.statusCode=c;return this},json(v){this.body=v;return this}}}
function headers(){return {cookie:sessionCookie(createSession(process.env.ADMIN_SESSION_SECRET)),origin:"https://shop.example.test",host:"shop.example.test"}}
test("finance endpoint requires an authenticated owner",async()=>{const r=res();await handler({method:"GET",headers:{}},r);assert.equal(r.statusCode,401)});
test("GET combines orders, payment records and expenses",async()=>{const old=global.fetch;global.fetch=async(_u,o)=>{const a=JSON.parse(o.body).action;const payload={adminListOrders:{ok:true,orders:[]},adminListPayments:{ok:true,payments:[{state:"PAID"}]},adminListExpenses:{ok:true,expenses:[]}}[a];return {ok:true,json:async()=>payload}};try{const r=res();await handler({method:"GET",headers:headers()},r);assert.equal(r.statusCode,200);assert.equal(r.body.payments[0].state,"PAID")}finally{global.fetch=old}});
test("expense creation validates category, date and positive whole-baht amount",async()=>{const old=global.fetch;let sent;global.fetch=async(_u,o)=>{sent=JSON.parse(o.body);return {ok:true,json:async()=>({ok:true,expense:{expenseId:"EXP-1"}})}};try{const r=res();await handler({method:"POST",headers:headers(),body:{action:"saveExpense",category:"วัตถุดิบ",description:"เนย",amount:120,date:"2026-12-15"}},r);assert.equal(r.statusCode,200);assert.equal(sent.action,"adminSaveExpense");assert.equal(sent.amount,120);const bad=res();await handler({method:"POST",headers:headers(),body:{action:"saveExpense",category:"วัตถุดิบ",description:"เนย",amount:-1,date:"2026-12-15"}},bad);assert.equal(bad.statusCode,400)}finally{global.fetch=old}});
test("expense creation rejects cross-origin requests",async()=>{const h=headers();h.origin="https://evil.example";const r=res();await handler({method:"POST",headers:h,body:{action:"saveExpense"}},r);assert.equal(r.statusCode,403)});
