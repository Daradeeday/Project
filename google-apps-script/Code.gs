/** RINDA HOMEMADE — Single authenticated Apps Script API entry point.
 * Required Script Properties: SHEET_ID, ORDER_API_KEY, PAYMENT_SLIP_FOLDER_ID.
 * Keep this as the only doPost() in the project.
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) return json({ok:false,error:"Invalid request"});
    var payload = JSON.parse(e.postData.contents);
    if (!isAuthorized(payload.apiKey)) return json({ok:false,error:"Unauthorized"});
    switch (payload.action) {
      case "create": return handleCreate(payload);
      case "dailyCapacity": return handleDailyCapacity();
      case "track": return handleTrack(payload);
      case "adminListOrders": return handleAdminListOrders();
      case "adminUpdateOrder": return handleAdminUpdateOrder(payload);
      case "adminListInventory": return adminListInventory();
      case "adminSaveIngredient": return adminSaveIngredient(payload);
      case "adminRecordStockMovement": return adminRecordStockMovement(payload);
      case "adminCreatePayment": return adminCreatePayment(payload);
      case "adminUpdatePayment": return adminUpdatePayment(payload);
      case "adminListPayments": return adminListPayments();
      case "customerPaymentInfo": return customerPaymentInfo(payload);
      case "customerSubmitSlip": return customerSubmitSlip(payload);
      case "adminGetPaymentSlip": return adminGetPaymentSlip(payload);
      case "adminListExpenses": return adminListExpenses();
      case "adminSaveExpense": return adminSaveExpense(payload);
      default: return json({ok:false,error:"Unknown action"});
    }
  } catch (error) {
    console.error("RINDA API error:", error && error.stack ? error.stack : error);
    return json({ok:false,error:"Server error"});
  }
}

function isAuthorized(providedKey) {
  var storedKey = PropertiesService.getScriptProperties().getProperty("ORDER_API_KEY");
  return !!storedKey && typeof providedKey === "string" && providedKey === storedKey;
}
