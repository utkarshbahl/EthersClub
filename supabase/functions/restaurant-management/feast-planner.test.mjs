import assert from "node:assert/strict";
import test from "node:test";
import { FeastPlanError, MAX_GROUP_SIZE, recommendFeast } from "./feast-planner.mjs";

const item = (id, fields = {}) => ({
  id,
  name: id,
  price: 4,
  quantity: 10,
  servings: 1,
  is_active: true,
  is_available: true,
  dietary_tags: [],
  allergens: [],
  ...fields,
});

test("finds a bundle that meets shared diet and allergen rules within budget", () => {
  const plan = recommendFeast({
    menuItems: [
      item("vegan", { price: 4, servings: 2, dietary_tags: ["vegan"] }),
      item("milk", { price: 1, allergens: ["milk"], dietary_tags: ["vegetarian"] }),
      item("meat", { price: 1 }),
    ],
    existingItems: [],
    groupSize: 3,
    budgetCents: 800,
    dietaryTags: ["vegetarian", "vegan"],
    excludedAllergens: ["milk"],
  });

  assert.equal(plan.complete, true);
  assert.equal(plan.budget_met, true);
  assert.equal(plan.suggested_total_cents, 800);
  assert.deepEqual(plan.items.map(({ item_id, quantity }) => ({ item_id, quantity })), [
    { item_id: "vegan", quantity: 2 },
  ]);
});

test("accounts for current cart servings, current prices, and stock", () => {
  const plan = recommendFeast({
    menuItems: [
      item("current", { price: 4, quantity: 2 }),
      item("extra", { price: 3, quantity: 1 }),
    ],
    existingItems: [{ menu_item_id: "current", quantity: 2 }],
    groupSize: 3,
    budgetCents: 1100,
    dietaryTags: [],
    excludedAllergens: [],
  });

  assert.equal(plan.current_total_cents, 800);
  assert.equal(plan.budget_met, true);
  assert.equal(plan.current_servings, 2);
  assert.equal(plan.complete, true);
  assert.equal(plan.items[0].item_id, "extra");
  assert.equal(plan.items[0].quantity, 1);
});

test("returns the best stock-limited partial bundle under budget", () => {
  const plan = recommendFeast({
    menuItems: [item("small-batch", { price: 3, quantity: 1, servings: 2 })],
    existingItems: [],
    groupSize: 5,
    budgetCents: 2000,
    dietaryTags: [],
    excludedAllergens: [],
  });

  assert.equal(plan.complete, false);
  assert.equal(plan.budget_met, true);
  assert.equal(plan.matched_servings, 2);
  assert.equal(plan.items[0].quantity, 1);
});

test("refuses to plan around an existing cart item that conflicts with preferences", () => {
  assert.throws(
    () => recommendFeast({
      menuItems: [item("unsafe", { allergens: ["peanuts"] })],
      existingItems: [{ menu_item_id: "unsafe", quantity: 1 }],
      groupSize: 1,
      budgetCents: 1000,
      dietaryTags: [],
      excludedAllergens: ["peanuts"],
    }),
    FeastPlanError,
  );
});

test("flags a current cart that already exceeds the group budget", () => {
  const plan = recommendFeast({
    menuItems: [item("current", { price: 10 })],
    existingItems: [{ menu_item_id: "current", quantity: 1 }],
    groupSize: 1,
    budgetCents: 500,
    dietaryTags: [],
    excludedAllergens: [],
  });

  assert.equal(plan.budget_met, false);
  assert.equal(plan.complete, false);
  assert.equal(plan.items.length, 0);
});

test("rejects groups larger than the planner's bounded maximum", () => {
  assert.throws(
    () => recommendFeast({
      menuItems: [],
      existingItems: [],
      groupSize: MAX_GROUP_SIZE + 1,
      budgetCents: 10000,
      dietaryTags: [],
      excludedAllergens: [],
    }),
    /supports groups of up to 25 people/,
  );
});
