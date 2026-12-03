import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { FeastPlanError, MAX_GROUP_SIZE, recommendFeast } from "./feast-planner.mjs";

const allowedDietaryTags = new Set([
  "vegetarian",
  "vegan",
  "halal",
  "gluten_free",
  "dairy_free",
  "keto",
  "pescatarian",
]);
const allowedAllergens = new Set([
  "milk",
  "eggs",
  "fish",
  "shellfish",
  "peanuts",
  "tree_nuts",
  "wheat",
  "soy",
  "sesame",
]);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type RequestBody = {
  action?: string;
  restaurantId?: string;
  restaurantSlug?: string;
  orderId?: string;
  inviteCode?: string;
  status?: string;
  items?: unknown;
  deliveryAddress?: string;
  customerPhone?: string;
  customerNote?: string;
  itemId?: string;
  isFavorite?: boolean;
  name?: string;
  description?: string;
  category?: string;
  address?: string;
  phone?: string;
  email?: string;
  currency?: string;
  managerEmail?: string;
  userId?: string;
  isActive?: boolean;
  price?: number;
  quantity?: number;
  isAvailable?: boolean;
  imageUrl?: string;
  dietaryTags?: unknown;
  allergens?: unknown;
  servings?: number;
  excludedAllergens?: unknown;
  budget?: number;
};

class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function respond(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function requiredText(value: unknown, label: string, maximum: number) {
  if (typeof value !== "string") {
    throw new RequestError(`${label} is required.`, 400);
  }
  const text = value.trim();
  if (!text || text.length > maximum) {
    throw new RequestError(`${label} must be between 1 and ${maximum} characters.`, 400);
  }
  return text;
}

function optionalText(value: unknown, label: string, maximum: number) {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.trim().length > maximum) {
    throw new RequestError(`${label} must be 0 to ${maximum} characters.`, 400);
  }
  return value.trim();
}

function requireUuid(value: unknown, label: string) {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  ) {
    throw new RequestError(`${label} is invalid.`, 400);
  }
  return value;
}

function parseAllowedTags(value: unknown, label: string, allowed: Set<string>) {
  if (!Array.isArray(value) || value.length > allowed.size) {
    throw new RequestError(`${label} contains too many or invalid values.`, 400);
  }
  const tags = value.map((entry) => {
    if (typeof entry !== "string") {
      throw new RequestError(`${label} contains an invalid value.`, 400);
    }
    const tag = entry.trim().toLowerCase();
    if (!allowed.has(tag)) {
      throw new RequestError(`${label} contains an unsupported value: ${tag}.`, 400);
    }
    return tag;
  });
  return [...new Set(tags)];
}

function parseOrderItems(value: unknown) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 100) {
    throw new RequestError("Add between 1 and 100 items before continuing.", 400);
  }
  const seen = new Set<string>();
  return value.map((entry) => {
    if (!isRecord(entry)) {
      throw new RequestError("The order contains an invalid item.", 400);
    }
    const itemId = requireUuid(entry.itemId, "Menu item ID");
    const quantity = entry.quantity;
    if (!Number.isInteger(quantity) || (quantity as number) < 1 || (quantity as number) > 1000000) {
      throw new RequestError("Item quantities must be whole numbers greater than zero.", 400);
    }
    if (seen.has(itemId)) {
      throw new RequestError("The order contains a duplicate item.", 400);
    }
    seen.add(itemId);
    return { itemId, quantity: quantity as number };
  });
}

function checkQueryError(error: { message: string } | null, message: string) {
  if (error) {
    console.error(message, error.message);
    throw new RequestError(message, 502);
  }
}

type UserDirectoryAdminClient = {
  auth: {
    admin: {
      listUsers(options: { page: number; perPage: number }): Promise<{
        data: { users: Array<{ id: string; email?: string | null }> } | null;
        error: { message: string } | null;
      }>;
    };
  };
};

async function findUserByEmail(adminClient: UserDirectoryAdminClient, email: string) {
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) {
      console.error("Could not look up a restaurant manager:", error.message);
      throw new RequestError("Could not look up that account.", 502);
    }
    if (!data || !Array.isArray(data.users)) {
      console.error("The Auth user directory returned an invalid response.");
      throw new RequestError("Could not read the account directory.", 502);
    }

    const user = data.users.find((candidate) => candidate.email?.toLowerCase() === email);
    if (user) return user;
    if (data.users.length < 1000) return null;
  }

  throw new RequestError("Could not finish searching the account directory.", 503);
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return respond({ error: "Method not allowed." }, 405);
  }

  try {
    const authorization = request.headers.get("Authorization");
    const accessToken = authorization?.startsWith("Bearer ")
      ? authorization.slice("Bearer ".length)
      : "";
    if (!accessToken) {
      throw new RequestError("Sign in is required.", 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      console.error("Required restaurant function environment variables are missing.");
      throw new RequestError("The restaurant service is not configured.", 500);
    }

    const authClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: authData, error: authError } = await authClient.auth.getUser(accessToken);
    if (authError || !authData.user) {
      throw new RequestError("Your session is invalid or expired. Sign in again.", 401);
    }

    let parsedBody: unknown;
    try {
      parsedBody = await request.json();
    } catch {
      throw new RequestError("A valid JSON request body is required.", 400);
    }
    if (!isRecord(parsedBody)) {
      throw new RequestError("A valid JSON request body is required.", 400);
    }
    const body = parsedBody as RequestBody;
    if (typeof body.action !== "string") {
      throw new RequestError("An action is required.", 400);
    }

    const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const adminIds = (Deno.env.get("ADMIN_USER_IDS") || "")
      .split(",")
      .map((id) => id.trim().toLowerCase())
      .filter(Boolean);
    const isPlatformAdmin = adminIds.includes(authData.user.id.toLowerCase());

    const requirePlatformAdmin = () => {
      if (adminIds.length === 0) {
        console.error("ADMIN_USER_IDS is not configured.");
        throw new RequestError("Administrator access has not been configured.", 500);
      }
      if (!isPlatformAdmin) {
        throw new RequestError("You are not authorized to manage restaurants.", 403);
      }
    };

    const requireRestaurantManager = async (restaurantId: string) => {
      const { data, error } = await serviceClient
        .from("restaurant_memberships")
        .select("role")
        .eq("restaurant_id", restaurantId)
        .eq("user_id", authData.user.id)
        .maybeSingle();
      checkQueryError(error, "Could not verify restaurant access.");
      if (data?.role !== "manager") {
        throw new RequestError("You are not a manager of this restaurant.", 403);
      }
    };

    const getGroupOrder = async (orderId: string) => {
      const { data: membership, error: membershipError } = await serviceClient
        .from("customer_order_collaborators")
        .select("role")
        .eq("order_id", orderId)
        .eq("user_id", authData.user.id)
        .maybeSingle();
      checkQueryError(membershipError, "Could not verify access to this shared order.");
      if (!membership) throw new RequestError("You are not part of this shared order.", 403);

      const { data: order, error: orderError } = await serviceClient
        .from("customer_orders")
        .select("id, restaurant_id, created_by, invite_code, status, total, created_at, updated_at, placed_at")
        .eq("id", orderId)
        .maybeSingle();
      checkQueryError(orderError, "Could not load this shared order.");
      if (!order) throw new RequestError("Shared order not found.", 404);

      const [restaurantResult, itemsResult, collaboratorsResult] = await Promise.all([
        serviceClient
          .from("restaurants")
          .select("id, name, currency")
          .eq("id", order.restaurant_id)
          .maybeSingle(),
        serviceClient
          .from("customer_order_items")
          .select("id, menu_item_id, item_name, unit_price, quantity, added_by")
          .eq("order_id", orderId)
          .order("created_at"),
        serviceClient
          .from("customer_order_collaborators")
          .select("user_id, role, joined_at")
          .eq("order_id", orderId)
          .order("joined_at"),
      ]);
      checkQueryError(restaurantResult.error, "Could not load the restaurant for this order.");
      checkQueryError(itemsResult.error, "Could not load shared order items.");
      checkQueryError(collaboratorsResult.error, "Could not load order collaborators.");
      return {
        order,
        restaurant: restaurantResult.data,
        items: itemsResult.data || [],
        collaborators: collaboratorsResult.data || [],
      };
    };

    if (body.action === "admin_list_restaurants") {
      requirePlatformAdmin();
      const { data: restaurants, error } = await serviceClient
        .from("restaurants")
        .select("id, name, slug, category, is_active, created_at")
        .order("created_at", { ascending: false });
      checkQueryError(error, "Could not load restaurants.");

      const { data: memberships, error: membershipError } = await serviceClient
        .from("restaurant_memberships")
        .select("restaurant_id, user_id, role")
        .eq("role", "manager");
      checkQueryError(membershipError, "Could not load restaurant managers.");

      const managerRows = await Promise.all(
        (memberships || []).map(async (membership) => {
          const { data, error: userError } = await serviceClient.auth.admin.getUserById(
            membership.user_id,
          );
          if (userError) {
            console.error("Could not load restaurant manager account:", userError.message);
            throw new RequestError("Could not load restaurant manager accounts.", 502);
          }
          if (!data.user) {
            throw new RequestError("A restaurant manager account could not be found.", 502);
          }
          return {
            restaurantId: membership.restaurant_id,
            userId: membership.user_id,
            email: data.user.email || data.user.phone || data.user.id,
          };
        }),
      );
      const result = (restaurants || []).map((restaurant) => ({
        ...restaurant,
        managers: managerRows.filter((manager) => manager.restaurantId === restaurant.id),
      }));
      return respond({ restaurants: result });
    }

    if (body.action === "admin_create_restaurant") {
      requirePlatformAdmin();
      const name = requiredText(body.name, "Restaurant name", 120);
      const slugBase =
        name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
          .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "restaurant";
      const slug = `${slugBase}-${crypto.randomUUID().slice(0, 8)}`;
      const restaurant = {
        name,
        slug,
        description: optionalText(body.description, "Description", 2000) || "",
        category: optionalText(body.category, "Category", 80) || "",
        address: optionalText(body.address, "Address", 500) || "",
        phone: optionalText(body.phone, "Phone", 40) || "",
        email: optionalText(body.email, "Email", 254) || "",
        currency: (optionalText(body.currency, "Currency", 3) || "USD").toUpperCase(),
        created_by: authData.user.id,
      };
      if (!/^[A-Z]{3}$/.test(restaurant.currency)) {
        throw new RequestError("Currency must be a three-letter code, such as USD.", 400);
      }

      const { data, error } = await serviceClient
        .from("restaurants")
        .insert(restaurant)
        .select("id, name, slug, category, is_active, created_at")
        .single();
      checkQueryError(error, "Could not create the restaurant.");
      return respond({ restaurant: data }, 201);
    }

    if (body.action === "admin_add_manager") {
      requirePlatformAdmin();
      const restaurantId = requireUuid(body.restaurantId, "Restaurant ID");
      const email = requiredText(body.managerEmail, "Manager email", 254).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new RequestError("Enter a valid manager email address.", 400);
      }
      const manager = await findUserByEmail(serviceClient, email);
      if (!manager) {
        throw new RequestError("No account has that email. Ask the manager to create an account first.", 404);
      }

      const { error } = await serviceClient
        .from("restaurant_memberships")
        .upsert(
          {
            restaurant_id: restaurantId,
            user_id: manager.id,
            role: "manager",
            added_by: authData.user.id,
          },
          { onConflict: "restaurant_id,user_id" },
        );
      checkQueryError(error, "Could not assign the restaurant manager.");
      return respond({ assigned: true, manager: { id: manager.id, email } });
    }

    if (body.action === "admin_remove_manager") {
      requirePlatformAdmin();
      const restaurantId = requireUuid(body.restaurantId, "Restaurant ID");
      const userId = requireUuid(body.userId, "Manager ID");
      const { data, error } = await serviceClient
        .from("restaurant_memberships")
        .delete()
        .eq("restaurant_id", restaurantId)
        .eq("user_id", userId)
        .eq("role", "manager")
        .select("user_id")
        .maybeSingle();
      checkQueryError(error, "Could not remove the restaurant manager.");
      if (!data) throw new RequestError("Restaurant manager not found.", 404);
      return respond({ removed: true });
    }

    if (body.action === "admin_delete_restaurant") {
      requirePlatformAdmin();
      const restaurantId = requireUuid(body.restaurantId, "Restaurant ID");
      const { data, error } = await serviceClient
        .from("restaurants")
        .delete()
        .eq("id", restaurantId)
        .select("id")
        .maybeSingle();
      if (error?.code === "23503") {
        throw new RequestError(
          "This restaurant has order history and cannot be deleted. Pause it to preserve its records.",
          409,
        );
      }
      checkQueryError(error, "Could not delete the restaurant.");
      if (!data) throw new RequestError("Restaurant not found.", 404);
      return respond({ deleted: true });
    }

    if (body.action === "admin_set_restaurant_active") {
      requirePlatformAdmin();
      const restaurantId = requireUuid(body.restaurantId, "Restaurant ID");
      if (typeof body.isActive !== "boolean") {
        throw new RequestError("A restaurant status is required.", 400);
      }
      const { data, error } = await serviceClient
        .from("restaurants")
        .update({ is_active: body.isActive })
        .eq("id", restaurantId)
        .select("id")
        .maybeSingle();
      checkQueryError(error, "Could not update restaurant status.");
      if (!data) throw new RequestError("Restaurant not found.", 404);
      return respond({ updated: true });
    }

    if (body.action === "customer_set_favorite") {
      const restaurantId = requireUuid(body.restaurantId, "Restaurant ID");
      if (typeof body.isFavorite !== "boolean") {
        throw new RequestError("Choose whether to save or remove this restaurant.", 400);
      }
      const { data, error } = await serviceClient.rpc("set_customer_favorite", {
        p_user_id: authData.user.id,
        p_restaurant_id: restaurantId,
        p_is_favorite: body.isFavorite,
      });
      if (error) {
        console.error("Could not update customer favorite:", error.message);
        throw new RequestError(error.message || "Could not update this favorite.", error.code === "P0001" ? 409 : 502);
      }
      if (typeof data !== "boolean") {
        throw new RequestError("The favorite service returned an invalid response.", 502);
      }
      return respond({ is_favorite: data });
    }

    if (body.action === "customer_get_food_preferences") {
      const { data, error } = await serviceClient
        .from("customer_food_preferences")
        .select("dietary_tags, excluded_allergens")
        .eq("user_id", authData.user.id)
        .maybeSingle();
      checkQueryError(error, "Could not load your group-planning food needs.");
      return respond({
        preferences: data || { dietary_tags: [], excluded_allergens: [] },
      });
    }

    if (body.action === "customer_save_food_preferences") {
      const dietaryTags = parseAllowedTags(
        body.dietaryTags,
        "Dietary preferences",
        allowedDietaryTags,
      );
      const excludedAllergens = parseAllowedTags(
        body.excludedAllergens,
        "Allergen exclusions",
        allowedAllergens,
      );
      const { error } = await serviceClient
        .from("customer_food_preferences")
        .upsert(
          {
            user_id: authData.user.id,
            dietary_tags: dietaryTags,
            excluded_allergens: excludedAllergens,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" },
        );
      checkQueryError(error, "Could not save your group-planning food needs.");
      return respond({ preferences: { dietary_tags: dietaryTags, excluded_allergens: excludedAllergens } });
    }

    if (body.action === "customer_list_restaurants") {
      const [restaurantsResult, favoritesResult] = await Promise.all([
        serviceClient
          .from("restaurants")
          .select("id, name, slug, description, category, currency")
          .eq("is_active", true)
          .order("name"),
        serviceClient
          .from("customer_favorites")
          .select("restaurant_id")
          .eq("user_id", authData.user.id),
      ]);
      checkQueryError(restaurantsResult.error, "Could not load restaurants.");
      checkQueryError(favoritesResult.error, "Could not load your saved restaurants.");
      const favoriteIds = new Set((favoritesResult.data || []).map((favorite) => favorite.restaurant_id));
      return respond({
        restaurants: (restaurantsResult.data || []).map((restaurant) => ({
          ...restaurant,
          is_favorite: favoriteIds.has(restaurant.id),
        })),
      });
    }

    if (body.action === "customer_list_menu") {
      const restaurantSlug = body.restaurantSlug === undefined
        ? undefined
        : requiredText(body.restaurantSlug, "Restaurant slug", 120);
      if (restaurantSlug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(restaurantSlug)) {
        throw new RequestError("Restaurant slug is invalid.", 400);
      }
      const restaurantFilter = restaurantSlug === undefined
        ? { column: "id", value: requireUuid(body.restaurantId, "Restaurant ID") }
        : { column: "slug", value: restaurantSlug };
      const { data: restaurant, error: restaurantError } = await serviceClient
        .from("restaurants")
        .select("id, name, slug, description, category, currency")
        .eq(restaurantFilter.column, restaurantFilter.value)
        .eq("is_active", true)
        .maybeSingle();
      checkQueryError(restaurantError, "Could not load this restaurant.");
      if (!restaurant) throw new RequestError("This restaurant is not available.", 404);

      const [itemsResult, favoriteResult] = await Promise.all([
        serviceClient
          .from("menu_items")
          .select("id, name, description, category, price, quantity, is_available, is_active, image_url, dietary_tags, allergens, servings")
          .eq("restaurant_id", restaurant.id)
          .eq("is_active", true)
          .order("category")
          .order("name"),
        serviceClient
          .from("customer_favorites")
          .select("restaurant_id")
          .eq("user_id", authData.user.id)
          .eq("restaurant_id", restaurant.id)
          .maybeSingle(),
      ]);
      checkQueryError(itemsResult.error, "Could not load this menu.");
      checkQueryError(favoriteResult.error, "Could not load this restaurant's favorite status.");
      return respond({
        restaurant: { ...restaurant, is_favorite: Boolean(favoriteResult.data) },
        items: itemsResult.data || [],
      });
    }

    if (body.action === "customer_group_recommendations") {
      const orderId = requireUuid(body.orderId, "Shared order ID");
      if (typeof body.budget !== "number" || !Number.isFinite(body.budget) || body.budget <= 0 || body.budget > 100000) {
        throw new RequestError("The total group budget must be between 0.01 and 100,000.", 400);
      }
      const group = await getGroupOrder(orderId);
      if (group.order.status !== "draft") {
        throw new RequestError("The feast planner only works with an open shared cart.", 409);
      }
      if (group.collaborators.length > MAX_GROUP_SIZE) {
        throw new RequestError(
          `The feast planner supports groups of up to ${MAX_GROUP_SIZE} people.`,
          409,
        );
      }
      const memberIds = group.collaborators.map((member) => member.user_id);
      const [preferencesResult, menuResult] = await Promise.all([
        serviceClient
          .from("customer_food_preferences")
          .select("user_id, dietary_tags, excluded_allergens")
          .in("user_id", memberIds),
        serviceClient
          .from("menu_items")
          .select("id, name, price, quantity, is_active, is_available, dietary_tags, allergens, servings")
          .eq("restaurant_id", group.order.restaurant_id),
      ]);
      checkQueryError(preferencesResult.error, "Could not load group food preferences.");
      checkQueryError(menuResult.error, "Could not load menu details for feast planning.");

      const dietaryTags = new Set<string>();
      const excludedAllergens = new Set<string>();
      for (const preference of preferencesResult.data || []) {
        for (const tag of preference.dietary_tags || []) dietaryTags.add(tag);
        for (const allergen of preference.excluded_allergens || []) excludedAllergens.add(allergen);
      }

      let plan: ReturnType<typeof recommendFeast>;
      try {
        plan = recommendFeast({
          menuItems: menuResult.data || [],
          existingItems: group.items,
          groupSize: group.collaborators.length,
          budgetCents: Math.round(body.budget * 100),
          dietaryTags: [...dietaryTags],
          excludedAllergens: [...excludedAllergens],
        });
      } catch (error) {
        if (error instanceof FeastPlanError) {
          throw new RequestError(error.message, 409);
        }
        throw error;
      }
      return respond({ ...plan, currency: group.restaurant?.currency || "USD" });
    }

    if (body.action === "customer_group_apply_feast") {
      const orderId = requireUuid(body.orderId, "Shared order ID");
      const group = await getGroupOrder(orderId);
      if (group.order.status !== "draft") {
        throw new RequestError("This shared cart is no longer open.", 409);
      }
      if (typeof body.budget !== "number" || !Number.isFinite(body.budget) || body.budget <= 0 || body.budget > 100000) {
        throw new RequestError("The total group budget must be between 0.01 and 100,000.", 400);
      }
      const orderItems = parseOrderItems(body.items);
      const { error } = await serviceClient.rpc("add_customer_order_items", {
        p_order_id: orderId,
        p_user_id: authData.user.id,
        p_items: orderItems.map((item) => ({
          item_id: item.itemId,
          quantity: item.quantity,
        })),
        p_max_total: Math.round(body.budget * 100) / 100,
      });
      if (error) {
        console.error("Could not add the feast to the shared cart:", error.message);
        throw new RequestError(
          error.message || "The feast could not be added to the shared cart.",
          error.code === "P0001" ? 409 : 502,
        );
      }
      return respond({ group: await getGroupOrder(orderId) });
    }

    if (body.action === "customer_group_create") {
      const restaurantId = requireUuid(body.restaurantId, "Restaurant ID");
      const orderItems = parseOrderItems(body.items);
      const inviteCode = `${crypto.randomUUID()}${crypto.randomUUID()}`;
      const { data: orderId, error } = await serviceClient.rpc("create_customer_order", {
        p_restaurant_id: restaurantId,
        p_user_id: authData.user.id,
        p_invite_code: inviteCode,
        p_items: orderItems.map((item) => ({
          item_id: item.itemId,
          quantity: item.quantity,
        })),
      });
      if (error) {
        console.error("Could not create shared order:", error.message);
        throw new RequestError(
          error.message || "Could not create the shared order.",
          error.code === "P0001" ? 409 : 502,
        );
      }
      if (typeof orderId !== "string") {
        throw new RequestError("The order service returned an invalid order ID.", 502);
      }

      return respond(await getGroupOrder(orderId), 201);
    }

    if (body.action === "customer_reorder") {
      const previousOrderId = requireUuid(body.orderId, "Order ID");
      const previousOrder = await getGroupOrder(previousOrderId);
      if (!["completed", "cancelled"].includes(previousOrder.order.status)) {
        throw new RequestError("You can order again after an order is completed or cancelled.", 409);
      }
      const orderItems = previousOrder.items
        .filter((item) => item.menu_item_id)
        .map((item) => ({
          itemId: requireUuid(item.menu_item_id, "Menu item ID"),
          quantity: item.quantity,
        }));
      if (orderItems.length !== previousOrder.items.length) {
        throw new RequestError(
          "Some items from that order were removed from the menu. Start a new order to choose available items.",
          409,
        );
      }
      if (orderItems.length === 0) {
        throw new RequestError("None of the items from that order are still on the menu.", 409);
      }

      const inviteCode = `${crypto.randomUUID()}${crypto.randomUUID()}`;
      const { data: newOrderId, error } = await serviceClient.rpc("create_customer_order", {
        p_restaurant_id: previousOrder.order.restaurant_id,
        p_user_id: authData.user.id,
        p_invite_code: inviteCode,
        p_items: orderItems.map((item) => ({
          item_id: item.itemId,
          quantity: item.quantity,
        })),
      });
      if (error) {
        console.error("Could not reorder customer items:", error.message);
        throw new RequestError(
          error.message || "Some items from that order are no longer available.",
          error.code === "P0001" ? 409 : 502,
        );
      }
      if (typeof newOrderId !== "string") {
        throw new RequestError("The order service returned an invalid new order ID.", 502);
      }
      return respond(await getGroupOrder(newOrderId), 201);
    }

    if (body.action === "customer_group_join") {
      const inviteCode = requiredText(body.inviteCode, "Invite code", 100);
      if (!/^[a-f0-9-]{72}$/i.test(inviteCode)) {
        throw new RequestError("This invite link is invalid.", 400);
      }
      const { data: orderId, error } = await serviceClient.rpc("join_customer_order", {
        p_invite_code: inviteCode,
        p_user_id: authData.user.id,
      });
      if (error) {
        console.error("Could not join shared order:", error.message);
        throw new RequestError(error.message || "Could not join this shared order.", 404);
      }
      return respond(await getGroupOrder(orderId));
    }

    if (body.action === "customer_group_read") {
      const orderId = requireUuid(body.orderId, "Order ID");
      return respond(await getGroupOrder(orderId));
    }

    if (body.action === "customer_group_update_item") {
      const orderId = requireUuid(body.orderId, "Order ID");
      const itemId = requireUuid(body.itemId, "Menu item ID");
      const quantity = body.quantity;
      if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 0 || quantity > 1000000) {
        throw new RequestError("Item quantity must be a whole number between zero and 1,000,000.", 400);
      }
      const group = await getGroupOrder(orderId);
      if (group.order.status !== "draft") {
        throw new RequestError("This order is no longer open for changes.", 409);
      }
      const { error } = await serviceClient.rpc("update_customer_order_item", {
        p_order_id: orderId,
        p_user_id: authData.user.id,
        p_menu_item_id: itemId,
        p_quantity: quantity,
      });
      if (error) {
        console.error("Could not update shared order item:", error.message);
        throw new RequestError(error.message || "Could not update the shared cart.", 409);
      }
      return respond(await getGroupOrder(orderId));
    }

    if (body.action === "customer_place_order") {
      const orderId = requireUuid(body.orderId, "Order ID");
      await getGroupOrder(orderId);
      const deliveryAddress = requiredText(body.deliveryAddress, "Delivery address", 500);
      const customerPhone = optionalText(body.customerPhone, "Contact phone", 40) || "";
      const customerNote = optionalText(body.customerNote, "Order note", 1000) || "";
      const { data, error } = await serviceClient.rpc("place_customer_order", {
        p_order_id: orderId,
        p_user_id: authData.user.id,
        p_delivery_address: deliveryAddress,
        p_customer_phone: customerPhone,
        p_customer_note: customerNote,
      });
      if (error) {
        console.error("Could not place customer order:", error.message);
        throw new RequestError(error.message || "Could not place this order.", 409);
      }
      return respond({ result: data, group: await getGroupOrder(orderId) });
    }

    if (body.action === "customer_cancel_order") {
      const orderId = requireUuid(body.orderId, "Order ID");
      const { error } = await serviceClient.rpc("update_customer_order_status", {
        p_order_id: orderId,
        p_user_id: authData.user.id,
        p_status: "cancelled",
        p_actor: "customer",
      });
      if (error) {
        console.error("Could not cancel customer order:", error.message);
        throw new RequestError(
          error.message || "Could not cancel this order.",
          error.code === "P0001" ? 409 : 502,
        );
      }
      return respond({ cancelled: true, orderId });
    }

    if (body.action === "customer_list_orders") {
      const { data: memberships, error: membershipError } = await serviceClient
        .from("customer_order_collaborators")
        .select("order_id")
        .eq("user_id", authData.user.id)
        .order("joined_at", { ascending: false })
        .limit(100);
      checkQueryError(membershipError, "Could not load your order access.");
      const orderIds = (memberships || []).map((membership) => membership.order_id);
      if (orderIds.length === 0) return respond({ orders: [] });

      const { data: orders, error: orderError } = await serviceClient
        .from("customer_orders")
        .select("id, restaurant_id, created_by, status, total, delivery_address, customer_phone, customer_note, created_at, updated_at, placed_at")
        .in("id", orderIds)
        .neq("status", "draft")
        .order("created_at", { ascending: false });
      checkQueryError(orderError, "Could not load your orders.");
      if (!orders?.length) return respond({ orders: [] });

      const listedOrderIds = orders.map((order) => order.id);
      const restaurantIds = [...new Set(orders.map((order) => order.restaurant_id))];
      const [itemsResult, restaurantResult] = await Promise.all([
        serviceClient
          .from("customer_order_items")
          .select("order_id, item_name, unit_price, quantity")
          .in("order_id", listedOrderIds)
          .order("created_at"),
        serviceClient
          .from("restaurants")
          .select("id, name, currency")
          .in("id", restaurantIds),
      ]);
      checkQueryError(itemsResult.error, "Could not load your order items.");
      checkQueryError(restaurantResult.error, "Could not load order restaurants.");
      const restaurantNames = new Map((restaurantResult.data || []).map((restaurant) => [restaurant.id, restaurant]));
      const orderLines = itemsResult.data || [];
      return respond({
        orders: orders.map((order) => ({
          ...order,
          restaurant: restaurantNames.get(order.restaurant_id) || null,
          items: orderLines.filter((item) => item.order_id === order.id),
        })),
      });
    }

    if (body.action === "manager_list_restaurants") {
      const { data: memberships, error } = await serviceClient
        .from("restaurant_memberships")
        .select("restaurant_id")
        .eq("user_id", authData.user.id)
        .eq("role", "manager");
      checkQueryError(error, "Could not load your restaurant access.");
      const restaurantIds = (memberships || []).map((membership) => membership.restaurant_id);
      if (restaurantIds.length === 0) return respond({ restaurants: [] });

      const { data: restaurants, error: restaurantError } = await serviceClient
        .from("restaurants")
        .select("id, name, slug, description, category, address, phone, email, currency, is_active")
        .in("id", restaurantIds)
        .order("name");
      checkQueryError(restaurantError, "Could not load your restaurants.");
      return respond({ restaurants: restaurants || [] });
    }

    if (body.action === "manager_update_restaurant") {
      const restaurantId = requireUuid(body.restaurantId, "Restaurant ID");
      await requireRestaurantManager(restaurantId);
      const updates: Record<string, string> = {};
      const name = optionalText(body.name, "Restaurant name", 120);
      const description = optionalText(body.description, "Description", 2000);
      const category = optionalText(body.category, "Category", 80);
      const address = optionalText(body.address, "Address", 500);
      const phone = optionalText(body.phone, "Phone", 40);
      const email = optionalText(body.email, "Email", 254);
      const currency = optionalText(body.currency, "Currency", 3)?.toUpperCase();
      if (name !== undefined) updates.name = requiredText(name, "Restaurant name", 120);
      if (description !== undefined) updates.description = description;
      if (category !== undefined) updates.category = category;
      if (address !== undefined) updates.address = address;
      if (phone !== undefined) updates.phone = phone;
      if (email !== undefined) updates.email = email;
      if (currency !== undefined) {
        if (!/^[A-Z]{3}$/.test(currency)) {
          throw new RequestError("Currency must be a three-letter code, such as USD.", 400);
        }
        updates.currency = currency;
      }
      if (Object.keys(updates).length === 0) {
        throw new RequestError("There are no restaurant details to update.", 400);
      }

      const { data, error } = await serviceClient
        .from("restaurants")
        .update(updates)
        .eq("id", restaurantId)
        .select("id, name, slug, description, category, address, phone, email, currency, is_active")
        .single();
      checkQueryError(error, "Could not update restaurant details.");
      return respond({ restaurant: data });
    }

    if (body.action === "manager_list_menu") {
      const restaurantId = requireUuid(body.restaurantId, "Restaurant ID");
      await requireRestaurantManager(restaurantId);
      const { data, error } = await serviceClient
        .from("menu_items")
        .select("id, name, description, category, price, quantity, is_available, is_active, image_url, dietary_tags, allergens, servings, updated_at")
        .eq("restaurant_id", restaurantId)
        .order("category")
        .order("name");
      checkQueryError(error, "Could not load menu items.");
      return respond({ items: data || [] });
    }

    if (body.action === "manager_list_orders") {
      const restaurantId = requireUuid(body.restaurantId, "Restaurant ID");
      await requireRestaurantManager(restaurantId);
      const { data: orders, error } = await serviceClient
        .from("customer_orders")
        .select("id, created_by, status, total, delivery_address, customer_phone, customer_note, created_at, updated_at, placed_at")
        .eq("restaurant_id", restaurantId)
        .neq("status", "draft")
        .order("created_at", { ascending: false })
        .limit(100);
      checkQueryError(error, "Could not load restaurant orders.");
      if (!orders?.length) return respond({ orders: [] });

      const orderIds = orders.map((order) => order.id);
      const [itemsResult, collaboratorsResult] = await Promise.all([
        serviceClient
          .from("customer_order_items")
          .select("order_id, item_name, unit_price, quantity")
          .in("order_id", orderIds)
          .order("created_at"),
        serviceClient
          .from("customer_order_collaborators")
          .select("order_id, user_id, role")
          .in("order_id", orderIds),
      ]);
      checkQueryError(itemsResult.error, "Could not load restaurant order items.");
      checkQueryError(collaboratorsResult.error, "Could not load order participants.");
      const orderLines = itemsResult.data || [];
      const participants = collaboratorsResult.data || [];
      return respond({
        orders: orders.map((order) => ({
          ...order,
          items: orderLines.filter((item) => item.order_id === order.id),
          collaborators: participants.filter((member) => member.order_id === order.id),
        })),
      });
    }

    if (body.action === "manager_update_order_status") {
      const orderId = requireUuid(body.orderId, "Order ID");
      const nextStatus = body.status;
      const allowedStatuses = ["accepted", "preparing", "ready", "completed", "cancelled"];
      if (typeof nextStatus !== "string" || !allowedStatuses.includes(nextStatus)) {
        throw new RequestError("The requested order status is invalid.", 400);
      }

      const { data: order, error } = await serviceClient
        .from("customer_orders")
        .select("id, restaurant_id, status")
        .eq("id", orderId)
        .maybeSingle();
      checkQueryError(error, "Could not load this order.");
      if (!order) throw new RequestError("Order not found.", 404);
      await requireRestaurantManager(order.restaurant_id);

      const { error: updateError } = await serviceClient.rpc("update_customer_order_status", {
        p_order_id: orderId,
        p_user_id: authData.user.id,
        p_status: nextStatus,
        p_actor: "manager",
      });
      if (updateError) {
        console.error("Could not update order status:", updateError.message);
        throw new RequestError(
          updateError.message || "Could not update order status.",
          updateError.code === "P0001" ? 409 : 502,
        );
      }

      return respond({ updated: true, orderId, status: nextStatus });
    }

    if (body.action === "manager_save_menu_item") {
      const restaurantId = requireUuid(body.restaurantId, "Restaurant ID");
      await requireRestaurantManager(restaurantId);
      const name = requiredText(body.name, "Item name", 120);
      const description = optionalText(body.description, "Description", 1000) || "";
      const category = optionalText(body.category, "Category", 80) || "";
      const price = body.price;
      const quantity = body.quantity;
      if (typeof price !== "number" || !Number.isFinite(price) || price < 0 || price > 99999999) {
        throw new RequestError("Price must be a valid non-negative amount.", 400);
      }
      if (
        typeof quantity !== "number" ||
        !Number.isInteger(quantity) ||
        quantity < 0 ||
        quantity > 1000000
      ) {
        throw new RequestError("Quantity must be a whole number between 0 and 1,000,000.", 400);
      }
      if (typeof body.isAvailable !== "boolean" || typeof body.isActive !== "boolean") {
        throw new RequestError("Item availability and active status are required.", 400);
      }
      const imageUrl = optionalText(body.imageUrl, "Image URL", 2048) || "";
      if (imageUrl) {
        let parsedUrl: URL;
        try {
          parsedUrl = new URL(imageUrl);
        } catch {
          throw new RequestError("Enter a valid HTTPS image URL.", 400);
        }
        if (parsedUrl.protocol !== "https:") {
          throw new RequestError("Image URLs must use HTTPS.", 400);
        }
      }

      const servings = body.servings === undefined ? undefined : body.servings;
      if (servings !== undefined && (!Number.isInteger(servings) || servings < 1 || servings > 100)) {
        throw new RequestError("Servings per portion must be a whole number between 1 and 100.", 400);
      }
      const item = {
        restaurant_id: restaurantId,
        name,
        description,
        category,
        price: Math.round(price * 100) / 100,
        quantity,
        is_available: body.isAvailable,
        is_active: body.isActive,
        image_url: imageUrl,
        ...(body.dietaryTags === undefined
          ? {}
          : { dietary_tags: parseAllowedTags(body.dietaryTags, "Dietary tags", allowedDietaryTags) }),
        ...(body.allergens === undefined
          ? {}
          : { allergens: parseAllowedTags(body.allergens, "Declared allergens", allowedAllergens) }),
        ...(servings === undefined ? {} : { servings }),
      };
      const itemId = body.itemId
        ? requireUuid(body.itemId, "Menu item ID")
        : undefined;
      const selectFields = "id, name, description, category, price, quantity, is_available, is_active, image_url, dietary_tags, allergens, servings, updated_at";
      const result = itemId
        ? await serviceClient
          .from("menu_items")
          .update(item)
          .eq("id", itemId)
          .eq("restaurant_id", restaurantId)
          .select(selectFields)
          .single()
        : await serviceClient
          .from("menu_items")
          .insert(item)
          .select(selectFields)
          .single();
      const { data, error } = result;
      checkQueryError(error, "Could not save this menu item.");
      return respond({ item: data });
    }

    if (body.action === "manager_archive_menu_item") {
      const restaurantId = requireUuid(body.restaurantId, "Restaurant ID");
      const itemId = requireUuid(body.itemId, "Menu item ID");
      await requireRestaurantManager(restaurantId);
      const { data, error } = await serviceClient
        .from("menu_items")
        .update({ is_active: false })
        .eq("id", itemId)
        .eq("restaurant_id", restaurantId)
        .select("id")
        .maybeSingle();
      checkQueryError(error, "Could not archive this menu item.");
      if (!data) throw new RequestError("Menu item not found.", 404);
      return respond({ archived: true });
    }

    throw new RequestError("Unknown restaurant action.", 400);
  } catch (error) {
    if (error instanceof RequestError) {
      return respond({ error: error.message }, error.status);
    }
    console.error("Restaurant management request failed:", error);
    return respond({ error: "The restaurant request could not be completed." }, 500);
  }
});
