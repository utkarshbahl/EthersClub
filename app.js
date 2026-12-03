(() => {
  const config = window.ETHERSCLUB_SUPABASE;
  const currentUser = document.getElementById("currentUser");
  const pageMessage = document.getElementById("pageMessage");
  const signOutButton = document.getElementById("signOut");
  const profileForm = document.getElementById("profileForm");
  const profileMessage = document.getElementById("profileMessage");
  const saveProfileButton = document.getElementById("saveProfile");
  const foodPreferencesForm = document.getElementById("foodPreferencesForm");
  const foodPreferencesMessage = document.getElementById("foodPreferencesMessage");
  const saveFoodPreferencesButton = document.getElementById("saveFoodPreferences");
  const orderAddress = document.getElementById("orderAddress");
  const orderPhone = document.getElementById("orderPhone");
  const orderNote = document.getElementById("orderNote");
  const checkoutForm = document.getElementById("checkoutForm");
  const placeOrderButton = document.getElementById("placeOrder");
  const addFriendButton = document.getElementById("addFriend");
  const groupOrderSummary = document.getElementById("groupOrderSummary");
  const feastPlanner = document.getElementById("feastPlanner");
  const feastPlannerForm = document.getElementById("feastPlannerForm");
  const feastCurrency = document.getElementById("feastCurrency");
  const feastResults = document.getElementById("feastResults");
  const planFeastButton = document.getElementById("planFeast");
  const groupInvite = document.getElementById("groupInvite");
  const groupInviteLink = document.getElementById("groupInviteLink");
  const copyGroupInviteButton = document.getElementById("copyGroupInvite");
  const refreshGroupOrderButton = document.getElementById("refreshGroupOrder");
  const customerOrders = document.getElementById("customerOrders");
  const refreshOrdersButton = document.getElementById("refreshOrders");
  const pages = Array.from(document.querySelectorAll("[data-page]"));
  const navigationLinks = Array.from(document.querySelectorAll(".app-nav a"));
  const appBrand = document.getElementById("appBrand");
  const appNav = document.getElementById("appNav");
  const browseRestaurantsButton = document.getElementById("browseRestaurants");
  const customerRestaurants = document.getElementById("customerRestaurants");
  const menuFavoriteButton = document.getElementById("menuFavorite");
  const customerMenu = document.getElementById("customerMenu");
  const cartEmpty = document.getElementById("cartEmpty");
  const cartItems = document.getElementById("cartItems");
  const cartTotal = document.getElementById("cartTotal");
  const cartTitle = document.getElementById("cart-title");
  const restaurantCategory = document.getElementById("restaurantCategory");
  const restaurantDescription = document.getElementById("restaurantDescription");
  const restaurantAboutDescription = document.getElementById("restaurantAboutDescription");
  const selectedRestaurantKey = "ethersclub-selected-restaurant";
  const query = new URLSearchParams(window.location.search);
  const joinCode = query.get("join") || "";
  const browseRestaurantsRequested = query.get("browse") === "1";
  const storedRestaurantId = window.sessionStorage.getItem(selectedRestaurantKey) || "";
  const pathname = window.location.pathname.replace(/\/+$/, "") || "/";
  const isRestaurantPath =
    /^\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(pathname) &&
    !["/app", "/admin", "/restaurant"].includes(pathname);
  const requestedRestaurantSlug =
    query.get("restaurant") || (isRestaurantPath ? pathname.slice(1) : "");
  const restaurantMenuPath = (slug) =>
    `/app?restaurant=${encodeURIComponent(slug)}`;

  let client = null;
  let cartStorageKey = null;
  let restaurants = [];
  let selectedRestaurant = null;
  let menuItems = [];
  let cart = { restaurantId: null, items: {} };
  let userId = null;
  let orderStorageKey = null;
  let activeGroupOrderId = null;
  let groupOrder = null;
  let profile = {};
  let showRestaurantPicker =
    pathname === "/app" &&
    !requestedRestaurantSlug &&
    !joinCode &&
    (browseRestaurantsRequested || !storedRestaurantId);

  const showPage = () => {
    const requestedPage = window.location.hash.slice(1);
    const activePage = showRestaurantPicker && !requestedPage
      ? "restaurant-picker"
      : pages.some((page) => page.id === requestedPage && page.id !== "restaurant-picker")
        ? requestedPage
        : showRestaurantPicker
          ? "restaurant-picker"
          : "menu";

    pages.forEach((page) => {
      page.hidden = page.id !== activePage;
    });
    appNav.hidden = showRestaurantPicker;
    browseRestaurantsButton.hidden = showRestaurantPicker;
    navigationLinks.forEach((link) => {
      if (link.hash === `#${activePage}`) {
        link.setAttribute("aria-current", "page");
      } else {
        link.removeAttribute("aria-current");
      }
    });
  };

  const setMessage = (message, kind = "") => {
    pageMessage.textContent = message;
    if (kind) {
      pageMessage.dataset.kind = kind;
    } else {
      delete pageMessage.dataset.kind;
    }
  };

  const setProfileMessage = (message, kind = "") => {
    profileMessage.textContent = message;
    if (kind) {
      profileMessage.dataset.kind = kind;
    } else {
      delete profileMessage.dataset.kind;
    }
  };

  const setFoodPreferencesMessage = (message, kind = "") => {
    foodPreferencesMessage.textContent = message;
    if (kind) {
      foodPreferencesMessage.dataset.kind = kind;
    } else {
      delete foodPreferencesMessage.dataset.kind;
    }
  };

  const loadFoodPreferences = async () => {
    const result = await invokeRestaurant({ action: "customer_get_food_preferences" });
    const preferences = result?.preferences;
    if (
      !Array.isArray(preferences?.dietary_tags) ||
      !Array.isArray(preferences?.excluded_allergens)
    ) {
      throw new Error("The food-preferences service returned invalid data.");
    }
    foodPreferencesForm.querySelectorAll('input[name="dietaryTag"]').forEach((input) => {
      input.checked = preferences.dietary_tags.includes(input.value);
    });
    foodPreferencesForm.querySelectorAll('input[name="excludedAllergen"]').forEach((input) => {
      input.checked = preferences.excluded_allergens.includes(input.value);
    });
  };

  const fillProfile = (user) => {
    profile = user.user_metadata?.ethersclub_profile || {};
    currentUser.textContent = profile.display_name || user.email || user.phone || "Your account";
    [
      ["displayName", "display_name"],
      ["phone", "phone"],
      ["address", "address"],
      ["favoriteCuisine", "favorite_cuisine"],
      ["dietaryPreferences", "dietary_preferences"],
      ["allergies", "allergies"],
      ["defaultOrderNote", "default_order_note"],
    ].forEach(([field, key]) => {
      profileForm.elements.namedItem(field).value = profile[key] || "";
    });
    orderAddress.value = profile.address || "";
    orderPhone.value = profile.phone || "";
    orderNote.value = profile.default_order_note || "";
    renderGroupControls();
  };

  const persistCart = () => {
    try {
      window.localStorage.setItem(cartStorageKey, JSON.stringify(cart));
      return true;
    } catch (error) {
      setMessage(error.message || "Your cart could not be saved in this browser.", "error");
      return false;
    }
  };

  const loadCart = () => {
    const savedCart = window.localStorage.getItem(cartStorageKey);
    if (!savedCart) return;

    try {
      const parsedCart = JSON.parse(savedCart);
      if (
        !parsedCart ||
        typeof parsedCart !== "object" ||
        (parsedCart.restaurantId !== null && typeof parsedCart.restaurantId !== "string") ||
        !parsedCart.items ||
        typeof parsedCart.items !== "object" ||
        Array.isArray(parsedCart.items)
      ) {
        throw new Error("Invalid saved cart.");
      }
      cart = {
        restaurantId: parsedCart.restaurantId,
        items: Object.fromEntries(
          Object.entries(parsedCart.items).filter(
            ([id, quantity]) => typeof id === "string" && Number.isInteger(quantity) && quantity > 0,
          ),
        ),
      };
    } catch {
      window.localStorage.removeItem(cartStorageKey);
      setMessage("The saved cart could not be read and has been cleared.", "error");
    }
  };

  const invokeRestaurant = async (body) => {
    const { data, error } = await client.functions.invoke("restaurant-management", { body });
    if (error) {
      let message = error.message || "Restaurant request failed.";
      if (error.context instanceof Response) {
        const responseBody = await error.context.clone().json().catch(() => null);
        if (typeof responseBody?.error === "string") message = responseBody.error;
      }
      throw new Error(message);
    }
    if (data?.error) throw new Error(data.error);
    return data;
  };

  const formatPrice = (price) => {
    try {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: selectedRestaurant.currency,
      }).format(Number(price));
    } catch {
      return `${selectedRestaurant.currency} ${Number(price).toFixed(2)}`;
    }
  };

  const renderCustomerMenu = () => {
    customerMenu.replaceChildren();
    const availableItems = menuItems.filter(
      (item) => item.is_active && item.is_available && item.quantity > 0,
    );
    if (availableItems.length === 0) {
      const emptyState = document.createElement("p");
      emptyState.className = "customer-menu-empty";
      emptyState.textContent = selectedRestaurant
        ? "There are no available menu items at this restaurant right now."
        : "Select a restaurant to see its menu.";
      customerMenu.append(emptyState);
      return;
    }

    availableItems.forEach((item) => {
      const card = document.createElement("article");
      card.className = "customer-menu-card";
      if (item.image_url) {
        const image = document.createElement("img");
        image.className = "customer-menu-image";
        image.src = item.image_url;
        image.alt = item.name;
        image.loading = "lazy";
        image.addEventListener("error", () => image.remove());
        card.append(image);
      }

      const content = document.createElement("div");
      content.className = "customer-menu-content";
      const title = document.createElement("h2");
      title.textContent = item.name;
      content.append(title);
      if (item.category) {
        const category = document.createElement("p");
        category.className = "customer-menu-category";
        category.textContent = item.category;
        content.append(category);
      }
      if (item.description) {
        const description = document.createElement("p");
        description.className = "customer-menu-description";
        description.textContent = item.description;
        content.append(description);
      }
      const foodDetails = document.createElement("p");
      foodDetails.className = "customer-menu-tags";
      const dietaryTags = item.dietary_tags || [];
      const allergens = item.allergens || [];
      foodDetails.textContent = [
        `Serves ${item.servings || 1}`,
        dietaryTags.length
          ? dietaryTags.map((tag) => tag.replace(/_/g, " ")).join(", ")
          : "Dietary tags not provided",
        allergens.length
          ? `Contains: ${allergens.map((allergen) => allergen.replace(/_/g, " ")).join(", ")}`
          : "Allergen details not provided",
      ].join(" · ");
      content.append(foodDetails);

      const footer = document.createElement("div");
      footer.className = "customer-menu-footer";
      const price = document.createElement("strong");
      price.textContent = formatPrice(item.price);
      const addButton = document.createElement("button");
      addButton.className = "portal-button";
      addButton.type = "button";
      addButton.textContent = "Add to cart";
      addButton.disabled =
        (cart.items[item.id] || 0) >= item.quantity ||
        Boolean(groupOrder && groupOrder.order.status !== "draft");
      addButton.addEventListener("click", () => addToCart(item));
      footer.append(price, addButton);
      content.append(footer);
      card.append(content);
      customerMenu.append(card);
    });
  };

  const renderMenuFavorite = () => {
    menuFavoriteButton.hidden = !selectedRestaurant;
    menuFavoriteButton.disabled = false;
    if (!selectedRestaurant) return;
    const isFavorite = Boolean(selectedRestaurant.is_favorite);
    menuFavoriteButton.setAttribute("aria-pressed", String(isFavorite));
    menuFavoriteButton.textContent = isFavorite ? "★ Saved" : "☆ Save restaurant";
  };

  const setRestaurantFavorite = async (restaurant, isFavorite, button) => {
    button.disabled = true;
    try {
      const result = await invokeRestaurant({
        action: "customer_set_favorite",
        restaurantId: restaurant.id,
        isFavorite,
      });
      if (typeof result?.is_favorite !== "boolean") {
        throw new Error("The restaurant service returned an invalid favorite status.");
      }

      restaurants = restaurants.map((entry) =>
        entry.id === restaurant.id
          ? { ...entry, is_favorite: result.is_favorite }
          : entry,
      );
      if (selectedRestaurant?.id === restaurant.id) {
        selectedRestaurant = { ...selectedRestaurant, is_favorite: result.is_favorite };
      }
      renderRestaurantPicker();
      renderMenuFavorite();
      setMessage(
        result.is_favorite ? "Restaurant saved to your favorites." : "Restaurant removed from your favorites.",
        "success",
      );
    } catch (error) {
      setMessage(error.message || "Could not update your favorite restaurants.", "error");
      button.disabled = false;
    }
  };

  const renderRestaurantPicker = () => {
    customerRestaurants.replaceChildren();
    const sortedRestaurants = [...restaurants].sort((left, right) =>
      Number(Boolean(right.is_favorite)) - Number(Boolean(left.is_favorite)) ||
      left.name.localeCompare(right.name),
    );
    sortedRestaurants.forEach((restaurant) => {
      const card = document.createElement("article");
      card.className = "restaurant-picker-card";
      const link = document.createElement("a");
      link.className = "restaurant-picker-card-link";
      link.href = restaurantMenuPath(restaurant.slug);
      link.addEventListener("click", (event) => {
        event.preventDefault();
        window.sessionStorage.setItem(selectedRestaurantKey, restaurant.id);
        window.location.assign(restaurantMenuPath(restaurant.slug));
      });

      const name = document.createElement("h2");
      name.textContent = restaurant.name;
      link.append(name);
      if (restaurant.category) {
        const category = document.createElement("p");
        category.className = "restaurant-picker-category";
        category.textContent = restaurant.category;
        link.append(category);
      }
      if (restaurant.description) {
        const description = document.createElement("p");
        description.className = "restaurant-picker-description";
        description.textContent = restaurant.description;
        link.append(description);
      }
      const linkLabel = document.createElement("span");
      linkLabel.className = "restaurant-picker-link";
      linkLabel.textContent = "View menu";
      link.append(linkLabel);

      const favoriteButton = document.createElement("button");
      favoriteButton.className = "restaurant-favorite-toggle";
      favoriteButton.type = "button";
      favoriteButton.setAttribute("aria-pressed", String(Boolean(restaurant.is_favorite)));
      favoriteButton.setAttribute(
        "aria-label",
        `${restaurant.is_favorite ? "Remove" : "Save"} ${restaurant.name} ${restaurant.is_favorite ? "from" : "to"} favorites`,
      );
      favoriteButton.textContent = restaurant.is_favorite ? "★ Saved" : "☆ Save";
      favoriteButton.addEventListener("click", () =>
        setRestaurantFavorite(restaurant, !restaurant.is_favorite, favoriteButton),
      );
      card.append(link, favoriteButton);
      customerRestaurants.append(card);
    });

    if (restaurants.length === 0) {
      const emptyState = document.createElement("p");
      emptyState.className = "customer-menu-empty";
      emptyState.textContent = "There are no restaurants available right now.";
      customerRestaurants.append(emptyState);
    }
  };

  const renderGroupControls = () => {
    const members = groupOrder?.collaborators?.length || 0;
    const orderStatus = groupOrder?.order?.status;
    const isLocked = Boolean(activeGroupOrderId && orderStatus !== "draft");
    const hasItems = Object.keys(cart.items).length > 0;
    groupOrderSummary.hidden = !groupOrder;
    groupOrderSummary.textContent = groupOrder
      ? `${members} ${members === 1 ? "person" : "people"} in this shared order · ${orderStatus}`
      : "";
    feastPlanner.hidden = !activeGroupOrderId || orderStatus !== "draft";
    feastCurrency.textContent = selectedRestaurant?.currency || "restaurant currency";
    addFriendButton.textContent = activeGroupOrderId ? "Invite another friend" : "Add friend";
    addFriendButton.disabled = !hasItems || isLocked;
    refreshGroupOrderButton.hidden = !activeGroupOrderId;
    groupInvite.hidden = !groupOrder?.order?.invite_code;
    if (groupOrder?.order?.invite_code) {
      const invite = new URL("/app", window.location.origin);
      invite.searchParams.set("join", groupOrder.order.invite_code);
      groupInviteLink.value = invite.href;
    }
    placeOrderButton.disabled =
      !selectedRestaurant || !hasItems || !orderAddress.value.trim() || isLocked;
  };

  const applyGroupOrder = (result) => {
    if (!result?.order || !Array.isArray(result.items) || !result.restaurant) {
      throw new Error("The shared order service returned incomplete data.");
    }
    groupOrder = result;
    activeGroupOrderId = result.order.id;
    window.localStorage.setItem(orderStorageKey, activeGroupOrderId);
    window.sessionStorage.setItem(selectedRestaurantKey, result.order.restaurant_id);
    cart = {
      restaurantId: result.order.restaurant_id,
      items: Object.fromEntries(
        result.items
          .filter((item) => item.menu_item_id)
          .map((item) => [item.menu_item_id, item.quantity]),
      ),
    };
    persistCart();
    renderCustomerMenu();
    renderCart();
  };

  const clearActiveGroupOrder = (clearCart = false) => {
    if (orderStorageKey) window.localStorage.removeItem(orderStorageKey);
    activeGroupOrderId = null;
    groupOrder = null;
    if (clearCart) {
      cart = { restaurantId: selectedRestaurant?.id || cart.restaurantId, items: {} };
      persistCart();
    }
    renderCart();
  };

  const renderCart = () => {
    cartItems.replaceChildren();
    cartTitle.textContent = selectedRestaurant ? `Cart · ${selectedRestaurant.name}` : "Cart";
    const entries = Object.entries(cart.items);
    if (entries.length === 0 || !selectedRestaurant) {
      cartEmpty.hidden = false;
      cartEmpty.textContent = "Your cart is empty.";
      cartTotal.hidden = true;
      renderGroupControls();
      return;
    }

    cartEmpty.hidden = true;
    let total = 0;
    entries.forEach(([itemId, quantity]) => {
      const item = menuItems.find((menuItem) => menuItem.id === itemId);
      if (!item) return;

      const row = document.createElement("article");
      row.className = "cart-item";
      const itemInfo = document.createElement("div");
      const name = document.createElement("h2");
      name.textContent = item.name;
      const detail = document.createElement("p");
      const available = item.is_available && item.quantity > 0;
      if (available) total += Number(item.price) * quantity;
      detail.textContent = `${formatPrice(item.price)} each · ${
        available ? `${item.quantity} in stock` : "currently unavailable"
      }`;
      itemInfo.append(name, detail);

      const controls = document.createElement("div");
      controls.className = "cart-item-controls";
      const decrement = document.createElement("button");
      decrement.className = "admin-row-action";
      decrement.type = "button";
      decrement.textContent = "−";
      decrement.setAttribute("aria-label", `Remove one ${item.name}`);
      decrement.disabled = Boolean(groupOrder && groupOrder.order.status !== "draft");
      decrement.addEventListener("click", () => changeCartQuantity(item, -1));
      const count = document.createElement("span");
      count.textContent = String(quantity);
      const increment = document.createElement("button");
      increment.className = "admin-row-action";
      increment.type = "button";
      increment.textContent = "+";
      increment.setAttribute("aria-label", `Add one ${item.name}`);
      increment.disabled =
        !available ||
        quantity >= item.quantity ||
        Boolean(groupOrder && groupOrder.order.status !== "draft");
      increment.addEventListener("click", () => changeCartQuantity(item, 1));
      const remove = document.createElement("button");
      remove.className = "text-action";
      remove.type = "button";
      remove.textContent = "Remove";
      remove.disabled = Boolean(groupOrder && groupOrder.order.status !== "draft");
      remove.addEventListener("click", () => removeFromCart(item.id));
      controls.append(decrement, count, increment, remove);
      row.append(itemInfo, controls);
      cartItems.append(row);
    });

    if (cartItems.childElementCount === 0) {
      cartEmpty.hidden = false;
      cartEmpty.textContent = "Items in this cart are no longer on the menu.";
      cartTotal.hidden = true;
      renderGroupControls();
      return;
    }
    cartTotal.hidden = false;
    cartTotal.textContent = `Subtotal: ${formatPrice(total)}`;
    renderGroupControls();
  };

  const updateGroupItem = async (itemId, quantity) => {
    if (!activeGroupOrderId) return false;
    const result = await invokeRestaurant({
      action: "customer_group_update_item",
      orderId: activeGroupOrderId,
      itemId,
      quantity,
    });
    applyGroupOrder(result);
    return true;
  };

  const addToCart = async (item) => {
    if (!selectedRestaurant || !item.is_available || item.quantity <= 0) return;
    const quantity = cart.items[item.id] || 0;
    if (quantity >= item.quantity) return;
    try {
      if (activeGroupOrderId) {
        await updateGroupItem(item.id, quantity + 1);
        setMessage(`${item.name} added to the shared cart.`, "success");
        return;
      }
      cart.restaurantId = selectedRestaurant.id;
      cart.items[item.id] = quantity + 1;
      const saved = persistCart();
      renderCustomerMenu();
      renderCart();
      if (saved) setMessage(`${item.name} added to your cart.`, "success");
    } catch (error) {
      setMessage(error.message || "Could not add this item.", "error");
    }
  };

  const changeCartQuantity = async (item, change) => {
    const quantity = (cart.items[item.id] || 0) + change;
    if (quantity < 0 || quantity > item.quantity) return;
    try {
      if (activeGroupOrderId) {
        await updateGroupItem(item.id, quantity);
        return;
      }
      if (quantity === 0) {
        delete cart.items[item.id];
      } else if (item.is_available) {
        cart.items[item.id] = quantity;
      }
      persistCart();
      renderCustomerMenu();
      renderCart();
    } catch (error) {
      setMessage(error.message || "Could not update the cart.", "error");
    }
  };

  const removeFromCart = async (itemId) => {
    try {
      if (activeGroupOrderId) {
        await updateGroupItem(itemId, 0);
        return;
      }
      delete cart.items[itemId];
      persistCart();
      renderCustomerMenu();
      renderCart();
    } catch (error) {
      setMessage(error.message || "Could not remove this item.", "error");
    }
  };

  const loadCustomerMenu = async (restaurantId) => {
    customerMenu.textContent = "Loading menu…";
    const result = await invokeRestaurant({
      action: "customer_list_menu",
      restaurantId,
    });
    if (!result?.restaurant || !Array.isArray(result.items)) {
      throw new Error("The restaurant service returned an invalid menu.");
    }
    selectedRestaurant = result.restaurant;
    menuItems = result.items;
    renderMenuFavorite();
    appBrand.textContent = selectedRestaurant.name;
    appBrand.href = restaurantMenuPath(selectedRestaurant.slug);
    restaurantCategory.textContent = selectedRestaurant.category || "RESTAURANT MENU";
    restaurantDescription.textContent = selectedRestaurant.description || "";
    restaurantAboutDescription.textContent =
      selectedRestaurant.description || `Welcome to ${selectedRestaurant.name}.`;
    document.title = `${selectedRestaurant.name} · Menu`;
    window.sessionStorage.setItem(selectedRestaurantKey, selectedRestaurant.id);
    showRestaurantPicker = false;
    showPage();

    if (cart.restaurantId && cart.restaurantId !== selectedRestaurant.id && !activeGroupOrderId) {
      cart = { restaurantId: null, items: {} };
      persistCart();
      setMessage("Your cart was cleared because it belongs to a different restaurant.", "success");
    } else {
      const listedIds = new Set(menuItems.map((item) => item.id));
      const removedItems = Object.keys(cart.items).filter((itemId) => !listedIds.has(itemId));
      if (removedItems.length) {
        removedItems.forEach((itemId) => delete cart.items[itemId]);
        persistCart();
        setMessage("Items removed from your cart because they are no longer on the menu.", "success");
      }
    }
    renderCustomerMenu();
    renderCart();
  };

  const loadCustomerRestaurants = async () => {
    const result = await invokeRestaurant({ action: "customer_list_restaurants" });
    if (!Array.isArray(result?.restaurants)) {
      throw new Error("The restaurant service returned an invalid restaurant list.");
    }
    restaurants = result.restaurants;
    renderRestaurantPicker();
    return restaurants;
  };

  const loadGroupOrder = async (result) => {
    if (!result?.order?.id || !result.order.restaurant_id) {
      throw new Error("The shared order service returned an invalid order.");
    }
    if (activeGroupOrderId !== result.order.id) feastResults.replaceChildren();
    activeGroupOrderId = result.order.id;
    groupOrder = result;
    await loadCustomerMenu(result.order.restaurant_id);
    applyGroupOrder(result);
  };

  const refreshGroupOrder = async () => {
    if (!activeGroupOrderId) return;
    const result = await invokeRestaurant({
      action: "customer_group_read",
      orderId: activeGroupOrderId,
    });
    if (result?.order?.status !== "draft") {
      clearActiveGroupOrder();
      setMessage("This shared order is closed. You can start a new order from the menu.", "success");
      return;
    }
    applyGroupOrder(result);
  };

  const refreshCustomerOrders = async () => {
    const result = await invokeRestaurant({ action: "customer_list_orders" });
    if (!Array.isArray(result?.orders)) {
      throw new Error("The order service returned an invalid order list.");
    }
    customerOrders.replaceChildren();
    if (result.orders.length === 0) {
      const emptyState = document.createElement("p");
      emptyState.className = "customer-menu-empty";
      emptyState.textContent = "No placed orders yet. Orders you join will appear here too.";
      customerOrders.append(emptyState);
      return;
    }

    result.orders.forEach((order) => {
      const card = document.createElement("article");
      card.className = "customer-order-card";
      const heading = document.createElement("div");
      heading.className = "customer-order-heading";
      const title = document.createElement("h2");
      title.textContent = order.restaurant?.name || "Restaurant order";
      const status = document.createElement("span");
      status.className = "customer-order-status";
      status.textContent = order.status;
      heading.append(title, status);
      const meta = document.createElement("p");
      meta.className = "customer-order-meta";
      meta.textContent = `Order ${order.id.slice(0, 8)} · ${new Date(
        order.placed_at || order.created_at,
      ).toLocaleString()}`;
      const address = document.createElement("p");
      address.className = "customer-order-address";
      address.textContent = `Deliver to: ${order.delivery_address}`;
      card.append(heading, meta, address);
      if (order.customer_note) {
        const note = document.createElement("p");
        note.className = "customer-order-meta";
        note.textContent = `Note: ${order.customer_note}`;
        card.append(note);
      }

      const itemList = document.createElement("ul");
      itemList.className = "customer-order-items";
      (order.items || []).forEach((item) => {
        const line = document.createElement("li");
        line.textContent = `${item.item_name} × ${item.quantity}`;
        itemList.append(line);
      });
      card.append(itemList);
      const total = document.createElement("p");
      total.className = "customer-order-total";
      total.textContent = `Total: ${new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: order.restaurant?.currency || "USD",
      }).format(Number(order.total))}`;
      card.append(total);
      if (order.status === "placed" && order.created_by === userId) {
        const cancelButton = document.createElement("button");
        cancelButton.className = "admin-row-action admin-row-action-danger";
        cancelButton.type = "button";
        cancelButton.textContent = "Cancel order";
        cancelButton.addEventListener("click", () =>
          cancelCustomerOrder(order.id, cancelButton),
        );
        card.append(cancelButton);
      }
      if (order.status === "completed" || order.status === "cancelled") {
        const reorderButton = document.createElement("button");
        reorderButton.className = "admin-row-action";
        reorderButton.type = "button";
        reorderButton.textContent = "Order again";
        reorderButton.disabled = Boolean(activeGroupOrderId);
        reorderButton.title = activeGroupOrderId
          ? "Finish your open shared cart before ordering again."
          : "Create a new editable cart with these items.";
        reorderButton.addEventListener("click", () =>
          reorderCustomerOrder(order.id, reorderButton),
        );
        card.append(reorderButton);
      }
      customerOrders.append(card);
    });
  };

  const reorderCustomerOrder = async (orderId, button) => {
    if (activeGroupOrderId) {
      setMessage("Finish your open shared cart before ordering again.", "error");
      return;
    }
    if (
      Object.keys(cart.items).length > 0 &&
      !window.confirm("Replace your current cart with a new cart based on this order?")
    ) {
      return;
    }

    button.disabled = true;
    setMessage("Preparing your previous order…");
    try {
      const result = await invokeRestaurant({
        action: "customer_reorder",
        orderId,
      });
      if (!result?.order?.id || !Array.isArray(result.items)) {
        throw new Error("The order service returned an invalid reordered cart.");
      }
      await loadGroupOrder(result);
      window.location.hash = "cart";
      setMessage(
        "Your items are back in the cart at current prices. Review availability and details before placing the order.",
        "success",
      );
    } catch (error) {
      setMessage(error.message || "Could not create a cart from that order.", "error");
      button.disabled = false;
    }
  };

  const renderFeastPlan = (plan, budget) => {
    feastResults.replaceChildren();
    const status = document.createElement("p");
    status.className = "customer-menu-empty";

    if (!plan.budget_met) {
      status.textContent =
        `Your current cart total is ${formatPrice(plan.current_total_cents / 100)}, above the ${formatPrice(budget)} budget. Remove items or increase the budget.`;
      feastResults.append(status);
      return;
    }
    if (plan.target_servings === 0) {
      status.textContent = "Your current cart already covers the group. No extra dishes are needed.";
      feastResults.append(status);
      return;
    }
    if (!plan.items.length) {
      status.textContent = "No compatible menu items are currently available within this budget.";
      feastResults.append(status);
      return;
    }

    status.textContent =
      `The bundle adds ${plan.matched_servings} of ${plan.target_servings} needed servings for ${formatPrice(plan.suggested_total_cents / 100)}. Current cart: ${formatPrice(plan.current_total_cents / 100)} of ${formatPrice(budget)}.`;
    feastResults.append(status);

    const itemList = document.createElement("ul");
    itemList.className = "feast-plan-list";
    plan.items.forEach((item) => {
      const line = document.createElement("li");
      line.textContent =
        `${item.name} × ${item.quantity} · ${formatPrice(item.unit_price)} each · ${item.servings * item.quantity} servings`;
      itemList.append(line);
    });
    feastResults.append(itemList);

    if (!plan.complete) {
      const partial = document.createElement("p");
      partial.className = "customer-order-meta";
      partial.textContent = "This is the best stock- and budget-limited partial bundle. Increase the budget or review the menu for more coverage.";
      feastResults.append(partial);
    }

    const addButton = document.createElement("button");
    addButton.className = "portal-button";
    addButton.type = "button";
    addButton.textContent = "Add bundle to shared cart";
    addButton.addEventListener("click", () => addFeastToSharedCart(plan, budget, addButton));
    feastResults.append(addButton);
  };

  const addFeastToSharedCart = async (plan, budget, button) => {
    if (!activeGroupOrderId) {
      setMessage("Open a shared cart before adding a feast.", "error");
      return;
    }
    button.disabled = true;
    setMessage("Adding the feast to your shared cart…");
    try {
      const result = await invokeRestaurant({
        action: "customer_group_apply_feast",
        orderId: activeGroupOrderId,
        budget,
        items: plan.items.map((item) => ({
          itemId: item.item_id,
          quantity: item.quantity,
        })),
      });
      if (!result?.group?.order?.id) {
        throw new Error("The shared-cart service returned an invalid update.");
      }
      await loadGroupOrder(result.group);
      feastResults.replaceChildren();
      setMessage("The full bundle was added within the shared budget. Review the cart before checkout.", "success");
    } catch (error) {
      setMessage(error.message || "Could not add the feast to the shared cart.", "error");
      button.disabled = false;
    }
  };

  const planSharedFeast = async () => {
    if (!activeGroupOrderId || groupOrder?.order?.status !== "draft") {
      setMessage("Create or reopen an editable shared cart before planning a feast.", "error");
      return;
    }
    const budget = Number(new FormData(feastPlannerForm).get("budget"));
    if (!Number.isFinite(budget) || budget <= 0 || budget > 100000) {
      setMessage("Enter a total group budget between 0.01 and 100,000.", "error");
      return;
    }

    planFeastButton.disabled = true;
    setMessage("Finding a bundle for the whole group…");
    try {
      const result = await invokeRestaurant({
        action: "customer_group_recommendations",
        orderId: activeGroupOrderId,
        budget,
      });
      if (!Array.isArray(result?.items) || typeof result.complete !== "boolean") {
        throw new Error("The feast-planning service returned an invalid plan.");
      }
      renderFeastPlan(result, budget);
      setMessage("Feast plan ready. Check the bundle and restaurant-provided food tags before adding it.", "success");
    } catch (error) {
      feastResults.replaceChildren();
      const message = document.createElement("p");
      message.className = "portal-message";
      message.textContent = error.message || "Could not plan a feast for this group.";
      feastResults.append(message);
      setMessage(error.message || "Could not plan a feast for this group.", "error");
    } finally {
      planFeastButton.disabled = false;
    }
  };

  const cancelCustomerOrder = async (orderId, button) => {
    if (!window.confirm("Cancel this order? You can cancel only before the restaurant accepts it.")) {
      return;
    }

    button.disabled = true;
    setMessage("Cancelling order…");
    try {
      await invokeRestaurant({ action: "customer_cancel_order", orderId });
      if (activeGroupOrderId === orderId) clearActiveGroupOrder();
      await refreshCustomerOrders();
      setMessage("Order cancelled. Its items are back in stock.", "success");
    } catch (error) {
      setMessage(error.message || "Could not cancel this order.", "error");
      button.disabled = false;
    }
  };

  const initializeCustomer = async (user) => {
    userId = user.id;
    cartStorageKey = `ethersclub-cart-v1:${userId}`;
    orderStorageKey = `ethersclub-active-group-v1:${userId}`;
    loadCart();
    fillProfile(user);
    loadFoodPreferences().catch((error) => {
      setFoodPreferencesMessage(error.message || "Could not load your group-planning food needs.", "error");
    });
    if (joinCode) {
      const result = await invokeRestaurant({
        action: "customer_group_join",
        inviteCode: joinCode,
      });
      window.history.replaceState(null, "", "/app");
      await loadGroupOrder(result);
      window.location.hash = "cart";
      return;
    }

    const savedOrderId = window.localStorage.getItem(orderStorageKey);
    if (savedOrderId) {
      const result = await invokeRestaurant({
        action: "customer_group_read",
        orderId: savedOrderId,
      });
      await loadGroupOrder(result);
      if (result?.order?.status !== "draft") {
        clearActiveGroupOrder();
      }
      return;
    }

    if (requestedRestaurantSlug) {
      const availableRestaurants = await loadCustomerRestaurants();
      const restaurant = availableRestaurants.find(
        (entry) => entry.slug === requestedRestaurantSlug,
      );
      if (!restaurant) {
        showRestaurantPicker = true;
        window.history.replaceState(null, "", "/app");
        showPage();
        setMessage(
          availableRestaurants.length
            ? "That restaurant link is no longer available. Choose an active restaurant below."
            : "There are no restaurants available right now.",
          "error",
        );
        return;
      }
      window.history.replaceState(null, "", restaurantMenuPath(restaurant.slug));
      await loadCustomerMenu(restaurant.id);
      return;
    }

    if (storedRestaurantId && !showRestaurantPicker) {
      await loadCustomerMenu(storedRestaurantId);
      return;
    }

    if (showRestaurantPicker) {
      document.title = "Choose a restaurant";
      await loadCustomerRestaurants();
      return;
    }

    await loadCustomerRestaurants();
  };

  window.addEventListener("hashchange", () => {
    showPage();
    if (window.location.hash === "#tracking" && client) {
      refreshCustomerOrders().catch((error) => {
        setMessage(error.message || "Could not refresh order tracking.", "error");
      });
    }
  });
  showPage();

  if (!window.supabase || !config?.url || !config?.publishableKey) {
    setMessage("Supabase is not configured. Check supabase-config.js and reload.", "error");
    return;
  }

  const authStorage = {
    async getItem(key) {
      return window.localStorage.getItem(key) ?? window.sessionStorage.getItem(key);
    },
    async setItem(key, value) {
      const useLocalStorage =
        window.localStorage.getItem("ethersclub-remember") !== "false";
      const destination = useLocalStorage ? window.localStorage : window.sessionStorage;
      const other = useLocalStorage ? window.sessionStorage : window.localStorage;
      other.removeItem(key);
      destination.setItem(key, value);
    },
    async removeItem(key) {
      window.localStorage.removeItem(key);
      window.sessionStorage.removeItem(key);
    },
  };
  client = window.supabase.createClient(config.url, config.publishableKey, {
    auth: { storage: authStorage },
  });
  signOutButton.disabled = false;

  client.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") {
      window.setTimeout(() => window.location.replace("/"), 0);
    }
  });

  profileForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formData = new FormData(profileForm);
    const nextProfile = {
      display_name: String(formData.get("displayName") || "").trim(),
      phone: String(formData.get("phone") || "").trim(),
      address: String(formData.get("address") || "").trim(),
      favorite_cuisine: String(formData.get("favoriteCuisine") || "").trim(),
      dietary_preferences: String(formData.get("dietaryPreferences") || "").trim(),
      allergies: String(formData.get("allergies") || "").trim(),
      default_order_note: String(formData.get("defaultOrderNote") || "").trim(),
    };
    saveProfileButton.disabled = true;
    setProfileMessage("Saving your profile…");
    try {
      const { data, error } = await client.auth.updateUser({
        data: { ethersclub_profile: nextProfile },
      });
      if (error) throw error;
      fillProfile(data.user);
      setProfileMessage("Profile saved for all restaurants.", "success");
    } catch (error) {
      setProfileMessage(error.message || "Could not save your profile.", "error");
    } finally {
      saveProfileButton.disabled = false;
    }
  });

  foodPreferencesForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const dietaryTags = Array.from(
      foodPreferencesForm.querySelectorAll('input[name="dietaryTag"]:checked'),
      (input) => input.value,
    );
    const excludedAllergens = Array.from(
      foodPreferencesForm.querySelectorAll('input[name="excludedAllergen"]:checked'),
      (input) => input.value,
    );
    saveFoodPreferencesButton.disabled = true;
    setFoodPreferencesMessage("Saving your group-planning food needs…");
    try {
      const result = await invokeRestaurant({
        action: "customer_save_food_preferences",
        dietaryTags,
        excludedAllergens,
      });
      if (!Array.isArray(result?.preferences?.dietary_tags) ||
          !Array.isArray(result?.preferences?.excluded_allergens)) {
        throw new Error("The food-preferences service returned invalid data.");
      }
      setFoodPreferencesMessage("Food needs saved. They will be applied to future shared feast plans.", "success");
    } catch (error) {
      setFoodPreferencesMessage(error.message || "Could not save your group-planning food needs.", "error");
    } finally {
      saveFoodPreferencesButton.disabled = false;
    }
  });

  client.auth.getSession().then(({ data, error }) => {
    if (error) {
      setMessage(error.message, "error");
      return;
    }
    if (!data.session) {
      const loginUrl = joinCode
        ? `/?join=${encodeURIComponent(joinCode)}`
        : requestedRestaurantSlug
          ? `/?restaurant=${encodeURIComponent(requestedRestaurantSlug)}`
          : "/";
      window.location.replace(loginUrl);
      return;
    }

    initializeCustomer(data.session.user).catch((loadError) => {
      setMessage(loadError.message || "Could not load restaurant menus.", "error");
    });
  }).catch((error) => {
    setMessage(error.message || "Could not verify your session.", "error");
  });

  const createSharedOrder = async () => {
    if (activeGroupOrderId) {
      await refreshGroupOrder();
      return groupOrder;
    }
    if (!selectedRestaurant || Object.keys(cart.items).length === 0) {
      throw new Error("Add at least one item before inviting a friend.");
    }
    const result = await invokeRestaurant({
      action: "customer_group_create",
      restaurantId: selectedRestaurant.id,
      items: Object.entries(cart.items).map(([itemId, quantity]) => ({
        itemId,
        quantity,
      })),
    });
    await loadGroupOrder(result);
    return result;
  };

  addFriendButton.addEventListener("click", async () => {
    addFriendButton.disabled = true;
    try {
      const result = await createSharedOrder();
      if (!result?.order?.invite_code) {
        throw new Error("This order is already placed and no longer accepts new collaborators.");
      }
      renderGroupControls();
      try {
        await window.navigator.clipboard.writeText(groupInviteLink.value);
        setMessage("Invite link copied. Send it to your friend to join the shared cart.", "success");
      } catch {
        groupInviteLink.focus();
        groupInviteLink.select();
        setMessage("Invite link is ready below. Copy and send it to your friend.", "success");
      }
    } catch (error) {
      setMessage(error.message || "Could not create an invite link.", "error");
    } finally {
      renderGroupControls();
    }
  });

  copyGroupInviteButton.addEventListener("click", async () => {
    try {
      await window.navigator.clipboard.writeText(groupInviteLink.value);
      setMessage("Invite link copied.", "success");
    } catch {
      groupInviteLink.focus();
      groupInviteLink.select();
      setMessage("Copy is unavailable here. The invite link is selected for you.", "error");
    }
  });

  refreshGroupOrderButton.addEventListener("click", async () => {
    refreshGroupOrderButton.disabled = true;
    try {
      await refreshGroupOrder();
      setMessage("Shared cart refreshed.", "success");
    } catch (error) {
      setMessage(error.message || "Could not refresh the shared cart.", "error");
    } finally {
      refreshGroupOrderButton.disabled = false;
    }
  });

  checkoutForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!checkoutForm.reportValidity()) return;
    placeOrderButton.disabled = true;
    setMessage("Placing your order…");
    try {
      await createSharedOrder();
      const result = await invokeRestaurant({
        action: "customer_place_order",
        orderId: activeGroupOrderId,
        deliveryAddress: orderAddress.value.trim(),
        customerPhone: orderPhone.value.trim(),
        customerNote: orderNote.value.trim(),
      });
      if (!result?.group?.order?.id) {
        throw new Error("The order service returned an invalid placed order.");
      }
      clearActiveGroupOrder(true);
      window.location.hash = "tracking";
      await refreshCustomerOrders();
      setMessage("Order placed. You and your collaborators can track it here.", "success");
    } catch (error) {
      setMessage(error.message || "Could not place this order.", "error");
    } finally {
      renderGroupControls();
    }
  });

  orderAddress.addEventListener("input", renderGroupControls);
  feastPlannerForm.addEventListener("submit", (event) => {
    event.preventDefault();
    planSharedFeast();
  });
  refreshOrdersButton.addEventListener("click", () => {
    refreshCustomerOrders().catch((error) => {
      setMessage(error.message || "Could not refresh order tracking.", "error");
    });
  });
  menuFavoriteButton.addEventListener("click", () => {
    if (!selectedRestaurant) return;
    setRestaurantFavorite(
      selectedRestaurant,
      !selectedRestaurant.is_favorite,
      menuFavoriteButton,
    );
  });

  window.setInterval(() => {
    if (window.location.hash === "#cart" && activeGroupOrderId) {
      refreshGroupOrder().catch((error) => {
        setMessage(error.message || "Could not refresh the shared cart.", "error");
      });
    } else if (window.location.hash === "#tracking") {
      refreshCustomerOrders().catch((error) => {
        setMessage(error.message || "Could not refresh order tracking.", "error");
      });
    }
  }, 15000);

  signOutButton.addEventListener("click", async () => {
    signOutButton.disabled = true;
    const { error } = await client.auth.signOut();
    if (error) {
      setMessage(error.message, "error");
      signOutButton.disabled = false;
    }
  });
})();
