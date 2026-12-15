/** RINDA HOMEMADE — Finance extension. Add alongside the live Apps Script code.
 * Add the two action cases shown in FINANCE_SETUP.md to the existing doPost switch.
 */
const RH_FINANCE_HEADERS = ["expenseId","date","category","description","amount","createdAt"];

function getFinanceSheet_() {
  const ss = getSheet().getParent();
  let sh = ss.getSheetByName("Expenses");
  if (!sh) sh = ss.insertSheet("Expenses");

  // Initialize headers for both newly created and pre-existing empty sheets.
  if (sh.getLastRow() === 0) {
    sh.appendRow(RH_FINANCE_HEADERS);
    sh.setFrozenRows(1);
  } else {
    const actual = sh.getRange(1, 1, 1, RH_FINANCE_HEADERS.length)
      .getValues()[0].map(v => String(v).trim());
    if (!RH_FINANCE_HEADERS.every((h, i) => actual[i] === h)) {
      throw new Error("Expenses sheet header mismatch");
    }
  }
  return sh;
}

function adminListExpenses() {
  const sh = getFinanceSheet_();
  const last = sh.getLastRow();
  const expenses = last < 2 ? [] :
    sh.getRange(2, 1, last - 1, 6).getValues().slice(-1000).reverse().map(r => ({
      expenseId: String(r[0]),
      date: r[1] instanceof Date
        ? Utilities.formatDate(r[1], Session.getScriptTimeZone(), "yyyy-MM-dd")
        : String(r[1] || ""),
      category: String(r[2]),
      description: String(r[3]),
      amount: Number(r[4]),
      createdAt: r[5] instanceof Date ? r[5].toISOString() : String(r[5] || "")
    }));
  return json({ ok: true, expenses });
}

function adminSaveExpense(p) {
  const category = cleanText(p.category, 40);
  const description = cleanText(p.description, 160);
  const amount = Number(p.amount);
  const date = String(p.date || "");
  const allowed = ["วัตถุดิบ", "บรรจุภัณฑ์", "อุปกรณ์", "ค่าส่ง", "การตลาด", "อื่น ๆ"];

  if (allowed.indexOf(category) === -1 || !description ||
      !Number.isSafeInteger(amount) || amount <= 0 || amount > 10000000 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return json({ ok: false, error: "Invalid expense" });
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json({ ok: false, error: "Please try again" });

  try {
    const parts = date.split("-").map(Number);
    const expenseDate = new Date(parts[0], parts[1] - 1, parts[2]);
    if (expenseDate.getFullYear() !== parts[0] ||
        expenseDate.getMonth() !== parts[1] - 1 ||
        expenseDate.getDate() !== parts[2]) {
      return json({ ok: false, error: "Invalid date" });
    }

    const id = "EXP-" + Utilities.getUuid().toUpperCase();
    const now = new Date();
    getFinanceSheet_().appendRow([
      id, expenseDate, safeCellText(category), safeCellText(description), amount, now
    ]);
    return json({
      ok: true,
      expense: { expenseId: id, date, category, description, amount }
    });
  } finally {
    lock.releaseLock();
  }
}
