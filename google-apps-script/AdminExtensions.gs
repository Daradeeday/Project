/**
 * RINDA HOMEMADE — Admin API extension
 *
 * Add the dispatch block shown in README to the live doPost() after authorization.
 * These functions depend on CONFIG, HEADERS, getSheet(), normalizePhone(), and json()
 * from the existing Security Hardened Code.gs.
 *
 * Supported actions: adminListOrders, adminUpdateOrder
 */
function handleAdminListOrders() {
  const sheet = getSheet();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return json({ ok: true, orders: [] });

  const rows = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
  const orders = rows.map(function(row) {
    return {
      createdAt: row[0] instanceof Date ? row[0].toISOString() : String(row[0] || ""),
      orderId: String(row[1] || ""),
      name: String(row[2] || ""),
      phone: String(row[3] || ""),
      address: String(row[4] || ""),
      area: String(row[5] || ""),
      note: String(row[6] || ""),
      quantity: Number(row[7] || 0),
      unitPrice: Number(row[8] || CONFIG.UNIT_PRICE),
      subtotal: Number(row[9] || 0),
      shippingFee: row[10] === "" ? null : Number(row[10]),
      status: String(row[11] || ""),
      updatedAt: row[12] instanceof Date ? row[12].toISOString() : String(row[12] || "")
    };
  });
  orders.reverse();
  return json({ ok: true, orders: orders.slice(0, 500) });
}

function handleAdminUpdateOrder(p) {
  const orderId = String(p.orderId || "").trim().toUpperCase();
  if (!/^RH-[0-9]{8}-[A-F0-9]{8}$/.test(orderId)) {
    return json({ ok: false, error: "Invalid order ID" });
  }

  const hasShipping = Object.prototype.hasOwnProperty.call(p, "shippingFee");
  const hasStatus = Object.prototype.hasOwnProperty.call(p, "status");
  const statuses = [
    "ได้รับคำสั่งซื้อแล้ว",
    "กำลังเตรียมสินค้า",
    "พร้อมจัดส่ง",
    "กำลังจัดส่ง",
    "จัดส่งสำเร็จ"
  ];

  if (!hasShipping && !hasStatus) return json({ ok: false, error: "No changes supplied" });
  if (hasShipping && (!Number.isSafeInteger(Number(p.shippingFee)) ||
      Number(p.shippingFee) < 0 || Number(p.shippingFee) > 100000)) {
    return json({ ok: false, error: "Invalid shipping fee" });
  }
  if (hasStatus && statuses.indexOf(String(p.status)) === -1) {
    return json({ ok: false, error: "Invalid status" });
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json({ ok: false, error: "Please try again" });

  try {
    const sheet = getSheet();
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return json({ ok: false, error: "Order not found" });
    const ids = sheet.getRange(2, 2, lastRow - 1, 1).getValues();
    let targetRow = -1;
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0] || "").trim().toUpperCase() === orderId) {
        targetRow = i + 2;
        break;
      }
    }
    if (targetRow === -1) return json({ ok: false, error: "Order not found" });

    if (hasShipping) sheet.getRange(targetRow, 11).setValue(Number(p.shippingFee));
    if (hasStatus) sheet.getRange(targetRow, 12).setValue(String(p.status));
    sheet.getRange(targetRow, 13).setValue(new Date());
    SpreadsheetApp.flush();
    return json({ ok: true });
  } finally {
    lock.releaseLock();
  }
}
