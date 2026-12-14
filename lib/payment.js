const PAYMENT_STATES = Object.freeze(["PENDING_PAYMENT","SLIP_SUBMITTED","PAID","REJECTED","EXPIRED"]);
const TRANSITIONS = Object.freeze({
  PENDING_PAYMENT: new Set(["SLIP_SUBMITTED","PAID","EXPIRED"]),
  SLIP_SUBMITTED: new Set(["PAID","REJECTED","EXPIRED"]),
  REJECTED: new Set(["SLIP_SUBMITTED","EXPIRED"]),
  PAID: new Set(),
  EXPIRED: new Set()
});

function calculateOrderTotal(subtotal, shippingFee) {
  const goods = Number(subtotal), delivery = Number(shippingFee);
  if (!Number.isSafeInteger(goods) || goods < 0) throw new Error("Invalid subtotal");
  if (!Number.isSafeInteger(delivery) || delivery < 0) throw new Error("Invalid shipping fee");
  const total = goods + delivery;
  if (!Number.isSafeInteger(total)) throw new Error("Order total is out of range");
  return total;
}

function transitionPayment(currentState, nextState, actor) {
  if (!PAYMENT_STATES.includes(currentState) || !PAYMENT_STATES.includes(nextState)) {
    throw new Error("Unknown payment state");
  }
  if (actor !== "OWNER" && actor !== "CUSTOMER") throw new Error("Unknown actor");
  if (nextState === "PAID" && actor !== "OWNER") {
    throw new Error("Only the owner can confirm payment");
  }
  if (["REJECTED","EXPIRED"].includes(nextState) && actor !== "OWNER") {
    throw new Error("Only the owner can reject or expire a payment");
  }
  if (!TRANSITIONS[currentState].has(nextState)) {
    throw new Error("Payment state transition is not allowed");
  }
  return nextState;
}

function createPaymentRecord({orderId, subtotal, shippingFee, now = new Date()}) {
  if (typeof orderId !== "string" || !/^RH-[0-9]{8}-[A-F0-9]{8}$/.test(orderId)) {
    throw new Error("Invalid order ID");
  }
  if (shippingFee === null || shippingFee === undefined || shippingFee === "") {
    throw new Error("Shipping fee must be set before payment");
  }
  return {
    orderId,
    subtotal: Number(subtotal),
    shippingFee: Number(shippingFee),
    total: calculateOrderTotal(subtotal, shippingFee),
    state: "PENDING_PAYMENT",
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    verifiedAt: null
  };
}

module.exports = { PAYMENT_STATES, calculateOrderTotal, transitionPayment, createPaymentRecord };
