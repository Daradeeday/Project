const test = require("node:test");
const assert = require("node:assert/strict");
const { calculateRecipeCost, applyStockMovement, isLowStock } = require("../lib/inventory");

test("calculates recipe cost from ingredient unit costs", () => {
  const result = calculateRecipeCost([
    { ingredientId: "butter", quantity: 0.2, unit: "kg" },
    { ingredientId: "flour", quantity: 0.5, unit: "kg" }
  ], [
    { id: "butter", name: "Butter", unitCost: 220, unit: "kg" },
    { id: "flour", name: "Flour", unitCost: 42, unit: "kg" }
  ]);
  assert.equal(result.totalCost, 65);
  assert.equal(result.lines.length, 2);
});

test("rejects missing ingredients and invalid recipe quantities", () => {
  assert.throws(() => calculateRecipeCost([{ ingredientId: "missing", quantity: 1 }], []));
  assert.throws(() => calculateRecipeCost([{ ingredientId: "butter", quantity: 0 }], [
    { id: "butter", unitCost: 10 }
  ]));
});

test("stock purchases increase inventory and production use decreases it", () => {
  assert.equal(applyStockMovement(2, { type: "PURCHASE", quantity: 5 }), 7);
  assert.equal(applyStockMovement(7, { type: "PRODUCTION_USE", quantity: 3 }), 4);
});

test("prevents negative stock and unsupported movement types", () => {
  assert.throws(() => applyStockMovement(1, { type: "PRODUCTION_USE", quantity: 2 }), /Insufficient stock/);
  assert.throws(() => applyStockMovement(1, { type: "UNKNOWN", quantity: 1 }));
});

test("flags stock at or below its minimum threshold", () => {
  assert.equal(isLowStock(3, 3), true);
  assert.equal(isLowStock(4, 3), false);
});
