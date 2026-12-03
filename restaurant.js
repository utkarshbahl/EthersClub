(() => {
  const config = window.ETHERSCLUB_SUPABASE;
  const managerMessage = document.getElementById("managerMessage");
  const managerContent = document.getElementById("managerContent");
  const restaurantSelect = document.getElementById("restaurantSelect");
  const profileForm = document.getElementById("profileForm");
  const menuItemForm = document.getElementById("menuItemForm");
  const menuRows = document.getElementById("menuRows");
  const orderRows = document.getElementById("orderRows");
  const refreshOrdersButton = document.getElementById("refreshManagerOrders");
  const signOutButton = document.getElementById("signOut");
  const newMenuItemButton = document.getElementById("newMenuItem");
  const cancelMenuEditButton = document.getElementById("cancelMenuEdit");

  let client = null;
  let restaurants = [];
  let selectedRestaurant = null;

  const showMessage = (message, kind = "") => {
    managerMessage.textContent = message;
    if (kind) {
      managerMessage.dataset.kind = kind;
    } else {
      delete managerMessage.dataset.kind;
    }
  };

  const invokeRestaurant = async (body) => {
    const { data, error } = await client.functions.invoke("restaurant-management", { body });
    if (error) {
      let message = error.message || "Restaurant request failed.";
      if (error.context instanceof Response) {
        const responseBody = await error.context.clone().json().catch(() => null);
        if (typeof responseBody?.error === "string") {
          message = responseBody.error;
        }
      }
      throw new Error(message);
    }
    if (data?.error) throw new Error(data.error);
    return data;
  };

  const setField = (form, name, value) => {
    form.elements.namedItem(name).value = value ?? "";
  };

  const parseTags = (value) =>
    String(value || "")
      .split(",")
      .map((tag) => tag.trim().toLowerCase())
      .filter(Boolean);

  const fillProfile = (restaurant) => {
    Object.entries({
      name: restaurant.name,
      category: restaurant.category,
      email: restaurant.email,
      phone: restaurant.phone,
      currency: restaurant.currency,
      description: restaurant.description,
      address: restaurant.address,
    }).forEach(([name, value]) => setField(profileForm, name, value));
    const selectedOption = restaurantSelect.selectedOptions[0];
    if (selectedOption) selectedOption.textContent = restaurant.name;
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

  const addCell = (row, value) => {
    const cell = document.createElement("td");
    cell.textContent = value;
    row.append(cell);
    return cell;
  };

  const renderMenu = (items) => {
    menuRows.replaceChildren();
    if (items.length === 0) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.className = "admin-empty";
      cell.colSpan = 6;
      cell.textContent = "No menu items yet. Add your first item above.";
      row.append(cell);
      menuRows.append(row);
      return;
    }

    items.forEach((item) => {
      const row = document.createElement("tr");
      const nameCell = addCell(row, item.name);
      if (item.description) {
        const description = document.createElement("span");
        description.className = "admin-user-id";
        description.textContent = item.description;
        nameCell.append(description);
      }
      const foodDetails = [
        `Serves ${item.servings || 1}`,
        item.dietary_tags?.length ? `Diet: ${item.dietary_tags.join(", ")}` : "",
        item.allergens?.length ? `Allergens: ${item.allergens.join(", ")}` : "",
      ].filter(Boolean);
      const foodInfo = document.createElement("span");
      foodInfo.className = "admin-user-id";
      foodInfo.textContent = foodDetails.join(" · ");
      nameCell.append(foodInfo);
      addCell(row, item.category || "—");
      addCell(row, formatPrice(item.price));
      addCell(row, String(item.quantity));

      const status = !item.is_active
        ? "Archived"
        : item.quantity <= 0
          ? "Out of stock"
          : item.is_available
            ? "Available"
            : "Unavailable";
      addCell(row, status);

      const actions = document.createElement("td");
      const editButton = document.createElement("button");
      editButton.className = "admin-row-action";
      editButton.type = "button";
      editButton.textContent = "Edit";
      editButton.addEventListener("click", () => editMenuItem(item));
      actions.append(editButton);

      if (item.is_active) {
        const archiveButton = document.createElement("button");
        archiveButton.className = "admin-row-action";
        archiveButton.type = "button";
        archiveButton.textContent = "Archive";
        archiveButton.addEventListener("click", () => archiveMenuItem(item, archiveButton));
        actions.append(archiveButton);
      }
      row.append(actions);
      menuRows.append(row);
    });
  };

  const renderOrders = (orders) => {
    orderRows.replaceChildren();
    if (orders.length === 0) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.className = "admin-empty";
      cell.colSpan = 7;
      cell.textContent = "No orders have been placed yet.";
      row.append(cell);
      orderRows.append(row);
      return;
    }

    orders.forEach((order) => {
      const row = document.createElement("tr");
      addCell(row, order.id.slice(0, 8));
      addCell(row, new Date(order.placed_at || order.created_at).toLocaleString());
      addCell(
        row,
        (order.items || []).map((item) => `${item.item_name} × ${item.quantity}`).join(", "),
      );
      addCell(row, formatPrice(order.total));
      const delivery = document.createElement("td");
      const address = document.createElement("span");
      address.textContent = order.delivery_address || "No delivery address";
      delivery.append(address);
      if (order.customer_phone) {
        const phone = document.createElement("span");
        phone.className = "admin-user-id";
        phone.textContent = order.customer_phone;
        delivery.append(phone);
      }
      if (order.customer_note) {
        const note = document.createElement("span");
        note.className = "admin-user-id";
        note.textContent = order.customer_note;
        delivery.append(note);
      }
      if ((order.collaborators || []).length > 1) {
        const collaboration = document.createElement("span");
        collaboration.className = "admin-user-id";
        collaboration.textContent = `Group order · ${order.collaborators.length} people`;
        delivery.append(collaboration);
      }
      row.append(delivery);
      addCell(row, order.status);

      const actionCell = document.createElement("td");
      const transitions = {
        placed: ["accepted", "preparing", "cancelled"],
        accepted: ["preparing", "cancelled"],
        preparing: ["ready", "cancelled"],
        ready: ["completed"],
      };
      const nextStatuses = transitions[order.status] || [];
      if (nextStatuses.length > 0) {
        const select = document.createElement("select");
        select.className = "admin-search";
        select.setAttribute("aria-label", `Update order ${order.id.slice(0, 8)} status`);
        nextStatuses.forEach((status) => {
          const option = document.createElement("option");
          option.value = status;
          option.textContent = status[0].toUpperCase() + status.slice(1);
          select.append(option);
        });
        const saveButton = document.createElement("button");
        saveButton.className = "admin-row-action";
        saveButton.type = "button";
        saveButton.textContent = "Save";
        saveButton.addEventListener("click", () => updateOrderStatus(order.id, select.value, saveButton));
        actionCell.append(select, saveButton);
      } else {
        actionCell.textContent = "—";
      }
      row.append(actionCell);
      orderRows.append(row);
    });
  };

  const resetMenuForm = () => {
    menuItemForm.reset();
    setField(menuItemForm, "itemId", "");
    menuItemForm.elements.namedItem("isAvailable").checked = true;
    menuItemForm.elements.namedItem("isActive").checked = true;
    menuItemForm.hidden = true;
  };

  const editMenuItem = (item) => {
    setField(menuItemForm, "itemId", item.id);
    setField(menuItemForm, "name", item.name);
    setField(menuItemForm, "category", item.category);
    setField(menuItemForm, "description", item.description);
    setField(menuItemForm, "price", item.price);
    setField(menuItemForm, "quantity", item.quantity);
    setField(menuItemForm, "imageUrl", item.image_url);
    setField(menuItemForm, "dietaryTags", (item.dietary_tags || []).join(", "));
    setField(menuItemForm, "allergens", (item.allergens || []).join(", "));
    setField(menuItemForm, "servings", item.servings || 1);
    menuItemForm.elements.namedItem("isAvailable").checked = item.is_available;
    menuItemForm.elements.namedItem("isActive").checked = item.is_active;
    menuItemForm.hidden = false;
    menuItemForm.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const loadRestaurantData = async () => {
    if (!selectedRestaurant) return;
    showMessage("Loading restaurant and menu…");
    const [profileResult, menuResult, ordersResult] = await Promise.all([
      invokeRestaurant({
        action: "manager_list_restaurants",
      }),
      invokeRestaurant({
        action: "manager_list_menu",
        restaurantId: selectedRestaurant.id,
      }),
      invokeRestaurant({
        action: "manager_list_orders",
        restaurantId: selectedRestaurant.id,
      }),
    ]);
    if (
      !Array.isArray(profileResult?.restaurants) ||
      !Array.isArray(menuResult?.items) ||
      !Array.isArray(ordersResult?.orders)
    ) {
      throw new Error("The restaurant service returned incomplete restaurant or menu data.");
    }
    restaurants = profileResult.restaurants;
    selectedRestaurant =
      restaurants.find((restaurant) => restaurant.id === restaurantSelect.value) || null;
    if (!selectedRestaurant) {
      managerContent.hidden = true;
      throw new Error("You no longer have manager access to this restaurant.");
    }
    fillProfile(selectedRestaurant);
    renderMenu(menuResult.items);
    renderOrders(ordersResult.orders);
    managerContent.hidden = false;
    showMessage("");
  };

  const loadRestaurants = async () => {
    showMessage("Loading your restaurants…");
    const result = await invokeRestaurant({ action: "manager_list_restaurants" });
    if (!Array.isArray(result?.restaurants)) {
      throw new Error("The restaurant service returned an invalid restaurant list.");
    }
    restaurants = result.restaurants;
    restaurantSelect.replaceChildren();
    if (restaurants.length === 0) {
      restaurantSelect.disabled = true;
      const option = document.createElement("option");
      option.value = "";
      option.textContent = "No restaurants assigned";
      restaurantSelect.append(option);
      showMessage("No restaurant manager access is assigned to this account. Contact the platform administrator.", "error");
      return;
    }

    restaurants.forEach((restaurant) => {
      const option = document.createElement("option");
      option.value = restaurant.id;
      option.textContent = restaurant.name;
      restaurantSelect.append(option);
    });
    restaurantSelect.disabled = false;
    selectedRestaurant = restaurants[0];
    await loadRestaurantData();
  };

  const updateOrderStatus = async (orderId, status, button) => {
    button.disabled = true;
    showMessage("Updating order status…");
    try {
      await invokeRestaurant({
        action: "manager_update_order_status",
        orderId,
        status,
      });
      await loadRestaurantData();
      showMessage("Order status updated.", "success");
    } catch (error) {
      showMessage(error.message || "Could not update order status.", "error");
      button.disabled = false;
    }
  };

  const start = async () => {
    if (!window.supabase || !config?.url || !config?.publishableKey) {
      showMessage("Supabase is not configured. Check supabase-config.js and reload.", "error");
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

    const { data, error } = await client.auth.getSession();
    if (error) {
      showMessage(error.message, "error");
      return;
    }
    if (!data.session) {
      window.location.replace("/");
      return;
    }
    await loadRestaurants();
  };

  restaurantSelect.addEventListener("change", () => {
    selectedRestaurant = restaurants.find(
      (restaurant) => restaurant.id === restaurantSelect.value,
    );
    resetMenuForm();
    loadRestaurantData().catch((error) => {
      showMessage(error.message || "Could not load restaurant data.", "error");
    });
  });

  refreshOrdersButton.addEventListener("click", () => {
    loadRestaurantData().catch((error) => {
      showMessage(error.message || "Could not refresh restaurant orders.", "error");
    });
  });

  profileForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!selectedRestaurant) return;
    const formData = new FormData(profileForm);
    const submitButton = profileForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    showMessage("Saving restaurant details…");
    try {
      await invokeRestaurant({
        action: "manager_update_restaurant",
        restaurantId: selectedRestaurant.id,
        name: formData.get("name"),
        category: formData.get("category"),
        email: formData.get("email"),
        phone: formData.get("phone"),
        currency: formData.get("currency"),
        description: formData.get("description"),
        address: formData.get("address"),
      });
      await loadRestaurantData();
      showMessage("Restaurant details saved.", "success");
    } catch (error) {
      showMessage(error.message || "Could not save restaurant details.", "error");
    } finally {
      submitButton.disabled = false;
    }
  });

  newMenuItemButton.addEventListener("click", () => {
    resetMenuForm();
    menuItemForm.hidden = false;
    menuItemForm.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  cancelMenuEditButton.addEventListener("click", resetMenuForm);
  menuItemForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!selectedRestaurant) return;
    const formData = new FormData(menuItemForm);
    const submitButton = menuItemForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    showMessage("Saving menu item…");
    try {
      await invokeRestaurant({
        action: "manager_save_menu_item",
        restaurantId: selectedRestaurant.id,
        itemId: formData.get("itemId") || undefined,
        name: formData.get("name"),
        category: formData.get("category"),
        description: formData.get("description"),
        price: Number(formData.get("price")),
        quantity: Number(formData.get("quantity")),
        imageUrl: formData.get("imageUrl"),
        dietaryTags: parseTags(formData.get("dietaryTags")),
        allergens: parseTags(formData.get("allergens")),
        servings: Number(formData.get("servings")),
        isAvailable: menuItemForm.elements.namedItem("isAvailable").checked,
        isActive: menuItemForm.elements.namedItem("isActive").checked,
      });
      resetMenuForm();
      await loadRestaurantData();
      showMessage("Menu item saved.", "success");
    } catch (error) {
      showMessage(error.message || "Could not save this menu item.", "error");
    } finally {
      submitButton.disabled = false;
    }
  });

  const archiveMenuItem = async (item, button) => {
    if (!window.confirm(`Archive ${item.name}? You can restore it by editing the item later.`)) {
      return;
    }
    button.disabled = true;
    showMessage("Archiving menu item…");
    try {
      await invokeRestaurant({
        action: "manager_archive_menu_item",
        restaurantId: selectedRestaurant.id,
        itemId: item.id,
      });
      await loadRestaurantData();
      showMessage("Menu item archived.", "success");
    } catch (error) {
      button.disabled = false;
      showMessage(error.message || "Could not archive this menu item.", "error");
    }
  };

  signOutButton.addEventListener("click", async () => {
    signOutButton.disabled = true;
    try {
      const { error } = await client.auth.signOut();
      if (error) throw error;
    } catch (error) {
      showMessage(error.message || "Could not sign out.", "error");
      signOutButton.disabled = false;
    }
  });

  start().catch((error) => {
    showMessage(error.message || "Could not initialize the restaurant portal.", "error");
  });
})();
