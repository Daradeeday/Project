const test=require("node:test");
const assert=require("node:assert/strict");
const {calculateOrderTotal,transitionPayment,createPaymentRecord}=require("../lib/payment");
test("calculates exact order total after shipping is set",()=>assert.equal(calculateOrderTotal(150,35),185));
test("does not create payment before shipping fee is known",()=>assert.throws(()=>createPaymentRecord({orderId:"RH-20261214-1234ABCD",subtotal:150,shippingFee:null})));
test("creates pending payment record with a fixed total",()=>{const p=createPaymentRecord({orderId:"RH-20261214-1234ABCD",subtotal:150,shippingFee:35,now:new Date("2026-12-14T00:00:00Z")});assert.equal(p.total,185);assert.equal(p.state,"PENDING_PAYMENT")});
test("customer may submit a slip but cannot confirm payment",()=>{assert.equal(transitionPayment("PENDING_PAYMENT","SLIP_SUBMITTED","CUSTOMER"),"SLIP_SUBMITTED");assert.throws(()=>transitionPayment("PENDING_PAYMENT","PAID","CUSTOMER"))});
test("only owner can mark paid and paid state is terminal",()=>{assert.equal(transitionPayment("SLIP_SUBMITTED","PAID","OWNER"),"PAID");assert.throws(()=>transitionPayment("PAID","REJECTED","OWNER"))});
test("only owner may reject submitted evidence",()=>assert.throws(()=>transitionPayment("SLIP_SUBMITTED","REJECTED","CUSTOMER")));
