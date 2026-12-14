const MOVEMENT_TYPES = new Set(["PURCHASE", "PRODUCTION_USE", "ADJUSTMENT_IN", "ADJUSTMENT_OUT"]);

function finitePositive(value, label) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    throw new Error(`${label} must be a positive number`);
  }
  return number;
}

function calculateRecipeCost(recipeItems, ingredients) {
  if (!Array.isArray(recipeItems) || recipeItems.length === 0) {
    throw new Error("Recipe must contain at least one ingredient");
  }
  const byId = new Map(ingredients.map((item) => [String(item.id), item]));
  const lines = recipeItems.map((line) => {
    const ingredient = byId.get(String(line.ingredientId));
    if (!ingredient) throw new Error(`Unknown ingredient: ${line.ingredientId}`);
    const quantity = finitePositive(line.quantity, "Recipe quantity");
    const unitCost = finitePositive(ingredient.unitCost, "Ingredient unit cost");
    return {
      ingredientId: String(ingredient.id),
      name: String(ingredient.name || ingredient.id),
      quantity,
      unit: String(line.unit || ingredient.unit || ""),
      unitCost,
      lineCost: Math.round(quantity * unitCost * 100) / 100
    };
  });
  const totalCost = Math.round(lines.reduce((sum, line) => sum + line.lineCost, 0) * 100) / 100;
  return { lines, totalCost };
}

function applyStockMovement(currentStock, movement) {
  const stock = Number(currentStock);
  if (!Number.isFinite(stock) || stock < 0) throw new Error("Current stock must be non-negative");
  if (!movement || !MOVEMENT_TYPES.has(movement.type)) throw new Error("Unsupported stock movement");
  const quantity = finitePositive(movement.quantity, "Movement quantity");
  const increases = movement.type === "PURCHASE" || movement.type === "ADJUSTMENT_IN";
  const nextStock = stock + (increases ? quantity : -quantity);
  if (nextStock < 0) throw new Error("Insufficient stock");
  return Math.round(nextStock * 1000) / 1000;
}

function isLowStock(currentStock, minimumStock) {
  const current = Number(currentStock);
  const minimum = Number(minimumStock);
  if (!Number.isFinite(current) || current < 0 || !Number.isFinite(minimum) || minimum < 0) {
    throw new Error("Stock values must be non-negative numbers");
  }
  return current <= minimum;
}

module.exports = { calculateRecipeCost, applyStockMovement, isLowStock, MOVEMENT_TYPES };
