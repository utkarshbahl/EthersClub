(() => {
  const config = window.ETHERSCLUB_SUPABASE;
  const currentUser = document.getElementById("currentUser");
  const pageMessage = document.getElementById("pageMessage");
  const signOutButton = document.getElementById("signOut");
  const pages = Array.from(document.querySelectorAll("[data-page]"));
  const navigationLinks = Array.from(document.querySelectorAll(".app-nav a"));
  const changeRestaurantLink = document.getElementById("changeRestaurant");
  const appBrand = document.getElementById("appBrand");
  const appNav = document.getElementById("appNav");
  const customerRestaurants = document.getElementById("customerRestaurants");
  const customerMenu = document.getElementById("customerMenu");
  const cartEmpty = document.getElementById("cartEmpty");
  const cartItems = document.getElementById("cartItems");
  const cartTotal = document.getElementById("cartTotal");
  const cartTitle = document.getElementById("cart-title");
  const restaurantCategory = document.getElementById("restaurantCategory");
  const restaurantDescription = document.getElementById("restaurantDescription");
  const restaurantAboutDescription = document.getElementById("restaurantAboutDescription");
  const selectedRestaurantKey = "ethersclub-selected-restaurant";
  const pathname = window.location.pathname.replace(/\/+$/, "") || "/";
  const requestedRestaurantSlug = new URLSearchParams(window.location.search).get("restaurant");
  const storedRestaurantId = window.sessionStorage.getItem(selectedRestaurantKey) || "";
  const isRestaurantPicker =
    pathname === "/app" && !requestedRestaurantSlug && !storedRestaurantId;
  const restaurantSlug = pathname === "/app"
    ? requestedRestaurantSlug || ""
    : pathname.slice(1);
  const isValidRestaurantSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(restaurantSlug);
  if (pathname === "/app" && requestedRestaurantSlug) {
    window.history.replaceState(null, "", "/app");
  }

  let client = null;
  let cartStorageKey = null;
  let restaurants = [];
  let selectedRestaurant = null;
  let menuItems = [];
  let cart = { restaurantId: null, items: {} };

  const showPage = () => {
    const requestedPage = window.location.hash.slice(1);
    const activePage = isRestaurantPicker
      ? "restaurant-picker"
      : pages.some((page) => page.id === requestedPage && page.id !== "restaurant-picker")
        ? requestedPage
        : "menu";

    pages.forEach((page) => {
      page.hidden = page.id !== activePage;
    });
    appNav.hidden = isRestaurantPicker;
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

      const footer = document.createElement("div");
      footer.className = "customer-menu-footer";
      const price = document.createElement("strong");
      price.textContent = formatPrice(item.price);
      const addButton = document.createElement("button");
      addButton.className = "portal-button";
      addButton.type = "button";
      addButton.textContent = "Add to cart";
      addButton.disabled = (cart.items[item.id] || 0) >= item.quantity;
      addButton.addEventListener("click", () => addToCart(item));
      footer.append(price, addButton);
      content.append(footer);
      card.append(content);
      customerMenu.append(card);
    });
  };

  const renderRestaurantPicker = () => {
    customerRestaurants.replaceChildren();
    restaurants.forEach((restaurant) => {
      const card = document.createElement("a");
      card.className = "restaurant-picker-card";
      card.href = "/app";
      card.addEventListener("click", (event) => {
        event.preventDefault();
        window.sessionStorage.setItem(selectedRestaurantKey, restaurant.id);
        window.location.assign("/app");
      });

      const name = document.createElement("h2");
      name.textContent = restaurant.name;
      card.append(name);
      if (restaurant.category) {
        const category = document.createElement("p");
        category.className = "restaurant-picker-category";
        category.textContent = restaurant.category;
        card.append(category);
      }
      if (restaurant.description) {
        const description = document.createElement("p");
        description.className = "restaurant-picker-description";
        description.textContent = restaurant.description;
        card.append(description);
      }
      const linkLabel = document.createElement("span");
      linkLabel.className = "restaurant-picker-link";
      linkLabel.textContent = "View menu";
      card.append(linkLabel);
      customerRestaurants.append(card);
    });

    if (restaurants.length === 0) {
      const emptyState = document.createElement("p");
      emptyState.className = "customer-menu-empty";
      emptyState.textContent = "There are no restaurants available right now.";
      customerRestaurants.append(emptyState);
    }
  };

  const renderCart = () => {
    cartItems.replaceChildren();
    cartTitle.textContent = selectedRestaurant ? `Cart · ${selectedRestaurant.name}` : "Cart";
    const entries = Object.entries(cart.items);
    if (entries.length === 0 || !selectedRestaurant) {
      cartEmpty.hidden = false;
      cartEmpty.textContent = "Your cart is empty.";
      cartTotal.hidden = true;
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
      decrement.addEventListener("click", () => changeCartQuantity(item, -1));
      const count = document.createElement("span");
      count.textContent = String(quantity);
      const increment = document.createElement("button");
      increment.className = "admin-row-action";
      increment.type = "button";
      increment.textContent = "+";
      increment.setAttribute("aria-label", `Add one ${item.name}`);
      increment.disabled = !available || quantity >= item.quantity;
      increment.addEventListener("click", () => changeCartQuantity(item, 1));
      const remove = document.createElement("button");
      remove.className = "text-action";
      remove.type = "button";
      remove.textContent = "Remove";
      remove.addEventListener("click", () => removeFromCart(item.id));
      controls.append(decrement, count, increment, remove);
      row.append(itemInfo, controls);
      cartItems.append(row);
    });

    if (cartItems.childElementCount === 0) {
      cartEmpty.hidden = false;
      cartEmpty.textContent = "Items in this cart are no longer on the menu.";
      cartTotal.hidden = true;
      return;
    }
    cartTotal.hidden = false;
    cartTotal.textContent = `Subtotal: ${formatPrice(total)}`;
  };

  const addToCart = (item) => {
    if (!selectedRestaurant || !item.is_available || item.quantity <= 0) return;
    const quantity = cart.items[item.id] || 0;
    if (quantity >= item.quantity) return;
    cart.restaurantId = selectedRestaurant.id;
    cart.items[item.id] = quantity + 1;
    const saved = persistCart();
    renderCustomerMenu();
    renderCart();
    if (saved) setMessage(`${item.name} added to your cart.`, "success");
  };

  const changeCartQuantity = (item, change) => {
    const quantity = (cart.items[item.id] || 0) + change;
    if (quantity <= 0) {
      delete cart.items[item.id];
    } else if (quantity <= item.quantity && item.is_available) {
      cart.items[item.id] = quantity;
    }
    persistCart();
    renderCustomerMenu();
    renderCart();
  };

  const removeFromCart = (itemId) => {
    delete cart.items[itemId];
    persistCart();
    renderCustomerMenu();
    renderCart();
  };

  const loadCustomerMenu = async (slug, restaurantId, restaurantDetails = null) => {
    customerMenu.textContent = "Loading menu…";
    let result;
    try {
      const request = { action: "customer_list_menu" };
      if (slug) {
        request.restaurantSlug = slug;
      } else {
        request.restaurantId = restaurantId;
      }
      result = await invokeRestaurant(request);
    } catch (error) {
      if (error.message !== "Restaurant ID is invalid.") throw error;

      const restaurantList = await invokeRestaurant({
        action: "customer_list_restaurants",
      });
      if (!Array.isArray(restaurantList?.restaurants)) {
        throw new Error("The restaurant service returned an invalid restaurant list.");
      }
      const restaurant = restaurantList.restaurants.find((entry) => entry.slug === slug);
      if (!restaurant) throw new Error("This restaurant is not available.");

      result = await invokeRestaurant({
        action: "customer_list_menu",
        restaurantId: restaurant.id,
      });
      if (result?.restaurant) {
        result.restaurant = { ...restaurant, ...result.restaurant };
      }
    }
    if (!result?.restaurant || !Array.isArray(result.items)) {
      throw new Error("The restaurant service returned an invalid menu.");
    }
    if (restaurantDetails) {
      result.restaurant = { ...restaurantDetails, ...result.restaurant };
    }
    selectedRestaurant = result.restaurant;
    if (pathname === "/app" && requestedRestaurantSlug) {
      window.sessionStorage.setItem(selectedRestaurantKey, selectedRestaurant.id);
    }
    menuItems = result.items;
    appBrand.textContent = selectedRestaurant.name;
    appBrand.href = "/app";
    restaurantCategory.textContent = selectedRestaurant.category || "RESTAURANT MENU";
    restaurantDescription.textContent = selectedRestaurant.description || "";
    restaurantAboutDescription.textContent =
      selectedRestaurant.description || `Welcome to ${selectedRestaurant.name}.`;
    document.title = `${selectedRestaurant.name} · Menu`;

    if (cart.restaurantId && cart.restaurantId !== selectedRestaurant.id) {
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
  };

  const initializeCustomer = async (userId) => {
    cartStorageKey = `ethersclub-cart-v1:${userId}`;
    loadCart();
    if (isRestaurantPicker) {
      document.title = "Choose a restaurant";
      await loadCustomerRestaurants();
      return;
    }

    if (pathname === "/app" && storedRestaurantId && !requestedRestaurantSlug) {
      const result = await invokeRestaurant({ action: "customer_list_restaurants" });
      if (!Array.isArray(result?.restaurants)) {
        throw new Error("The restaurant service returned an invalid restaurant list.");
      }
      const restaurant = result.restaurants.find((entry) => entry.id === storedRestaurantId);
      if (!restaurant) {
        window.sessionStorage.removeItem(selectedRestaurantKey);
        window.location.replace("/app");
        return;
      }
      await loadCustomerMenu("", storedRestaurantId, restaurant);
      return;
    }

    if (!isValidRestaurantSlug) {
      window.location.replace("/app");
      return;
    }
    await loadCustomerMenu(restaurantSlug);
  };

  window.addEventListener("hashchange", showPage);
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

  client.auth.getSession().then(({ data, error }) => {
    if (error) {
      setMessage(error.message, "error");
      return;
    }
    if (!data.session) {
      const loginUrl = isValidRestaurantSlug
        ? `/?restaurant=${encodeURIComponent(restaurantSlug)}`
        : "/";
      window.location.replace(loginUrl);
      return;
    }

    currentUser.textContent =
      data.session.user.email || data.session.user.phone || "Your account";
    initializeCustomer(data.session.user.id).catch((loadError) => {
      setMessage(loadError.message || "Could not load restaurant menus.", "error");
    });
  }).catch((error) => {
    setMessage(error.message || "Could not verify your session.", "error");
  });

  signOutButton.addEventListener("click", async () => {
    signOutButton.disabled = true;
    const { error } = await client.auth.signOut();
    if (error) {
      setMessage(error.message, "error");
      signOutButton.disabled = false;
    } else {
      window.sessionStorage.removeItem(selectedRestaurantKey);
    }
  });

  changeRestaurantLink.addEventListener("click", () => {
    window.sessionStorage.removeItem(selectedRestaurantKey);
  });
})();
