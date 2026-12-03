export class FeastPlanError extends Error {}

export const MAX_GROUP_SIZE = 25;

const toCents = (amount) => Math.round(Number(amount) * 100);

const itemServesGroupNeeds = (item, dietaryTags, excludedAllergens) => {
  const itemTags = new Set(item.dietary_tags || []);
  if (itemTags.has("vegan")) itemTags.add("vegetarian");
  if (![...dietaryTags].every((tag) => itemTags.has(tag))) return false;
  return !(item.allergens || []).some((allergen) => excludedAllergens.has(allergen));
};

const isBetterPlan = (candidate, existing) =>
  !existing ||
  candidate.cost < existing.cost ||
  (
    candidate.cost === existing.cost &&
    Object.keys(candidate.quantities).length > Object.keys(existing.quantities).length
  );

export function recommendFeast({
  menuItems,
  existingItems,
  groupSize,
  budgetCents,
  dietaryTags,
  excludedAllergens,
}) {
  if (!Number.isInteger(groupSize) || groupSize < 1 || groupSize > MAX_GROUP_SIZE) {
    throw new FeastPlanError(`Feast planning supports groups of up to ${MAX_GROUP_SIZE} people.`);
  }

  const menuById = new Map(menuItems.map((item) => [item.id, item]));
  const requiredTags = new Set(dietaryTags);
  const excluded = new Set(excludedAllergens);
  let currentServings = 0;
  let currentTotalCents = 0;

  for (const orderItem of existingItems) {
    const item = menuById.get(orderItem.menu_item_id);
    if (!item || !item.is_active || !item.is_available || item.quantity < orderItem.quantity) {
      throw new FeastPlanError("Remove unavailable items from the shared cart before planning a feast.");
    }
    if (!itemServesGroupNeeds(item, requiredTags, excluded)) {
      throw new FeastPlanError("The shared cart includes items outside the group's saved food preferences.");
    }
    currentServings += item.servings * orderItem.quantity;
    currentTotalCents += toCents(item.price) * orderItem.quantity;
  }

  const targetServings = Math.max(0, groupSize - currentServings);
  const remainingBudgetCents = Math.max(0, budgetCents - currentTotalCents);
  if (targetServings === 0 || remainingBudgetCents === 0) {
    return {
      items: [],
      group_size: groupSize,
      current_servings: currentServings,
      target_servings: targetServings,
      matched_servings: 0,
      current_total_cents: currentTotalCents,
      suggested_total_cents: 0,
      remaining_budget_cents: remainingBudgetCents,
      budget_met: currentTotalCents <= budgetCents,
      complete: targetServings === 0 && currentTotalCents <= budgetCents,
    };
  }

  const candidates = menuItems.filter((item) =>
    item.is_active &&
    item.is_available &&
    item.quantity > 0 &&
    itemServesGroupNeeds(item, requiredTags, excluded)
  ).sort((left, right) =>
    toCents(left.price) / left.servings - toCents(right.price) / right.servings ||
    left.name.localeCompare(right.name)
  );
  const plans = Array(targetServings + 1).fill(null);
  plans[0] = { cost: 0, quantities: {} };

  for (const item of candidates) {
    const nextPlans = plans.map((plan) =>
      plan ? { cost: plan.cost, quantities: { ...plan.quantities } } : null
    );
    const priceCents = toCents(item.price);
    const servings = Math.min(100, Math.max(1, item.servings));
    const maxQuantity = Math.min(item.quantity, Math.ceil(targetServings / servings));

    for (let covered = 0; covered <= targetServings; covered += 1) {
      const currentPlan = plans[covered];
      if (!currentPlan) continue;

      for (let quantity = 1; quantity <= maxQuantity; quantity += 1) {
        const cost = currentPlan.cost + priceCents * quantity;
        if (cost > remainingBudgetCents) break;
        const nextCovered = Math.min(targetServings, covered + servings * quantity);
        const quantities = {
          ...currentPlan.quantities,
          [item.id]: (currentPlan.quantities[item.id] || 0) + quantity,
        };
        const candidate = { cost, quantities };
        if (isBetterPlan(candidate, nextPlans[nextCovered])) {
          nextPlans[nextCovered] = candidate;
        }
      }
    }
    for (let covered = 0; covered <= targetServings; covered += 1) {
      plans[covered] = nextPlans[covered];
    }
  }

  let matchedServings = targetServings;
  while (matchedServings > 0 && !plans[matchedServings]) matchedServings -= 1;
  const chosenPlan = plans[matchedServings] || plans[0];
  const items = Object.entries(chosenPlan.quantities).map(([itemId, quantity]) => {
    const item = menuById.get(itemId);
    return {
      item_id: item.id,
      name: item.name,
      quantity,
      unit_price: Number(item.price),
      servings: item.servings,
    };
  });

  return {
    items,
    group_size: groupSize,
    current_servings: currentServings,
    target_servings: targetServings,
    matched_servings: matchedServings,
    current_total_cents: currentTotalCents,
    suggested_total_cents: chosenPlan.cost,
    remaining_budget_cents: remainingBudgetCents,
    budget_met: currentTotalCents <= budgetCents,
    complete: matchedServings === targetServings,
  };
}
