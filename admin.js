(() => {
  const config = window.ETHERSCLUB_SUPABASE;
  const adminMessage = document.getElementById("adminMessage");
  const adminContent = document.getElementById("adminContent");
  const userRows = document.getElementById("userRows");
  const userSearch = document.getElementById("userSearch");
  const pageCount = document.getElementById("pageCount");
  const resultCount = document.getElementById("resultCount");
  const previousPageButton = document.getElementById("previousPage");
  const nextPageButton = document.getElementById("nextPage");
  const refreshButton = document.getElementById("refreshUsers");
  const signOutButton = document.getElementById("signOut");
  const restaurantCreateForm = document.getElementById("restaurantCreateForm");
  const managerAssignForm = document.getElementById("managerAssignForm");
  const managerRestaurant = document.getElementById("managerRestaurant");
  const restaurantRows = document.getElementById("restaurantRows");
  const restaurantMessage = document.getElementById("restaurantMessage");
  const pageSize = 25;

  let client = null;
  let currentUserId = null;
  let currentPage = 1;
  let hasMore = false;
  let users = [];

  const showMessage = (message, kind = "") => {
    adminMessage.textContent = message;
    if (kind) {
      adminMessage.dataset.kind = kind;
    } else {
      delete adminMessage.dataset.kind;
    }
  };

  const showRestaurantMessage = (message, kind = "") => {
    restaurantMessage.textContent = message;
    if (kind) {
      restaurantMessage.dataset.kind = kind;
    } else {
      delete restaurantMessage.dataset.kind;
    }
  };

  const invokeAdmin = async (body) => {
    const { data, error } = await client.functions.invoke("admin-users", { body });
    if (error) {
      let message = error.message || "Admin request failed.";
      if (error.context instanceof Response) {
        const responseBody = await error.context.clone().json().catch(() => null);
        if (typeof responseBody?.error === "string") {
          message = responseBody.error;
        }
      }
      throw new Error(message);
    }
    if (data?.error) {
      throw new Error(data.error);
    }
    return data;
  };

  const invokeRestaurantAdmin = async (body) => {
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

  const formatDate = (value) => {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? "—"
      : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
  };

  const isSuspended = (user) =>
    Boolean(user.bannedUntil && new Date(user.bannedUntil).getTime() > Date.now());

  const addCell = (row, value) => {
    const cell = document.createElement("td");
    cell.textContent = value;
    row.append(cell);
    return cell;
  };

  const renderUsers = () => {
    const query = userSearch.value.trim().toLowerCase();
    const filteredUsers = users.filter((user) =>
      `${user.email || ""} ${user.phone || ""}`.toLowerCase().includes(query),
    );
    userRows.replaceChildren();

    if (filteredUsers.length === 0) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.className = "admin-empty";
      cell.colSpan = 5;
      cell.textContent = users.length ? "No matching users on this page." : "No users found.";
      row.append(cell);
      userRows.append(row);
    }

    filteredUsers.forEach((user) => {
      const row = document.createElement("tr");
      const accountCell = addCell(row, user.email || user.phone || "No email or phone");
      const userId = document.createElement("span");
      userId.className = "admin-user-id";
      userId.textContent = user.id;
      accountCell.append(userId);

      addCell(row, formatDate(user.createdAt));
      addCell(row, formatDate(user.lastSignInAt));

      const suspended = isSuspended(user);
      const statusCell = document.createElement("td");
      const status = document.createElement("span");
      status.className = `admin-status${suspended ? " is-suspended" : ""}`;
      status.textContent = suspended ? "Sign-in blocked" : "Active";
      statusCell.append(status);
      row.append(statusCell);

      const actionCell = document.createElement("td");
      const actionButton = document.createElement("button");
      actionButton.className = "admin-row-action";
      actionButton.type = "button";
      actionButton.textContent = suspended ? "Lift ban" : "Ban sign-in 30 days";
      actionButton.disabled = user.id === currentUserId;
      actionButton.addEventListener("click", () => updateUserAccess(user, !suspended, actionButton));
      actionCell.append(actionButton);
      row.append(actionCell);
      userRows.append(row);
    });

    pageCount.textContent = `Page ${currentPage}`;
    resultCount.textContent = `${filteredUsers.length} of ${users.length} users shown`;
    previousPageButton.disabled = currentPage <= 1;
    nextPageButton.disabled = !hasMore;
  };

  const renderRestaurants = (restaurants) => {
    if (!Array.isArray(restaurants)) {
      throw new Error("The restaurant service returned an invalid restaurant list.");
    }
    restaurantRows.replaceChildren();
    managerRestaurant.replaceChildren();

    if (restaurants.length === 0) {
      const emptyRow = document.createElement("tr");
      const emptyCell = document.createElement("td");
      emptyCell.className = "admin-empty";
      emptyCell.colSpan = 5;
      emptyCell.textContent = "No restaurants yet. Create one above to get started.";
      emptyRow.append(emptyCell);
      restaurantRows.append(emptyRow);
      const option = document.createElement("option");
      option.value = "";
      option.textContent = "Create a restaurant first";
      managerRestaurant.append(option);
      return;
    }

    restaurants.forEach((restaurant) => {
      if (!Array.isArray(restaurant.managers)) {
        throw new Error(`The restaurant service did not return managers for ${restaurant.name}.`);
      }
      const option = document.createElement("option");
      option.value = restaurant.id;
      option.textContent = restaurant.name;
      managerRestaurant.append(option);

      const row = document.createElement("tr");
      const nameCell = addCell(row, restaurant.name);
      const slug = document.createElement("span");
      slug.className = "admin-user-id";
      const menuLink = document.createElement("a");
      menuLink.href = `/app?restaurant=${encodeURIComponent(restaurant.slug)}`;
      menuLink.textContent = restaurant.slug;
      menuLink.setAttribute("aria-label", `Open the customer menu for ${restaurant.name}`);
      slug.append(menuLink);
      nameCell.append(slug);
      addCell(row, restaurant.category || "—");

      const managerCell = document.createElement("td");
      managerCell.className = "admin-manager-list";
      if (restaurant.managers.length) {
        restaurant.managers.forEach((manager) => {
          const entry = document.createElement("div");
          entry.className = "admin-manager-entry";
          const email = document.createElement("span");
          email.textContent = manager.email;
          const removeButton = document.createElement("button");
          removeButton.className = "admin-row-action";
          removeButton.type = "button";
          removeButton.textContent = "Remove";
          removeButton.addEventListener("click", () =>
            removeRestaurantManager(restaurant, manager, removeButton),
          );
          entry.append(email, removeButton);
          managerCell.append(entry);
        });
      } else {
        managerCell.textContent = "No managers assigned";
      }
      row.append(managerCell);
      addCell(row, restaurant.is_active ? "Active" : "Paused");

      const actionCell = document.createElement("td");
      const actionButton = document.createElement("button");
      actionButton.className = "admin-row-action";
      actionButton.type = "button";
      actionButton.textContent = restaurant.is_active ? "Pause" : "Activate";
      actionButton.addEventListener("click", () => setRestaurantActive(restaurant, actionButton));
      const deleteButton = document.createElement("button");
      deleteButton.className = "admin-row-action admin-row-action-danger";
      deleteButton.type = "button";
      deleteButton.textContent = "Delete";
      deleteButton.addEventListener("click", () => deleteRestaurant(restaurant, deleteButton));
      actionCell.append(actionButton, deleteButton);
      row.append(actionCell);
      restaurantRows.append(row);
    });
  };

  const deleteRestaurant = async (restaurant, button) => {
    if (
      !window.confirm(
        `Permanently delete ${restaurant.name}? Its menu and manager assignments will also be deleted. Restaurants with order history cannot be deleted.`,
      )
    ) {
      return;
    }

    button.disabled = true;
    showRestaurantMessage("Deleting restaurant…");
    try {
      await invokeRestaurantAdmin({
        action: "admin_delete_restaurant",
        restaurantId: restaurant.id,
      });
      await loadRestaurants();
      showRestaurantMessage("Restaurant deleted.", "success");
    } catch (error) {
      button.disabled = false;
      showRestaurantMessage(error.message || "Could not delete the restaurant.", "error");
    }
  };

  const removeRestaurantManager = async (restaurant, manager, button) => {
    if (!window.confirm(`Remove ${manager.email} from ${restaurant.name}?`)) return;
    button.disabled = true;
    showRestaurantMessage("Removing restaurant manager…");
    try {
      await invokeRestaurantAdmin({
        action: "admin_remove_manager",
        restaurantId: restaurant.id,
        userId: manager.userId,
      });
      await loadRestaurants();
      showRestaurantMessage("Restaurant manager removed.", "success");
    } catch (error) {
      button.disabled = false;
      showRestaurantMessage(error.message || "Could not remove the restaurant manager.", "error");
    }
  };

  const loadRestaurants = async () => {
    showRestaurantMessage("Loading restaurants…");
    try {
      const result = await invokeRestaurantAdmin({ action: "admin_list_restaurants" });
      if (!Array.isArray(result?.restaurants)) {
        throw new Error("The restaurant service returned an invalid restaurant list.");
      }
      renderRestaurants(result.restaurants);
      showRestaurantMessage("");
    } catch (error) {
      showRestaurantMessage(error.message || "Could not load restaurants.", "error");
      throw error;
    }
  };

  const setRestaurantActive = async (restaurant, button) => {
    const isActive = !restaurant.is_active;
    if (
      !isActive &&
      !window.confirm(`Pause ${restaurant.name}? Managers can still edit it, but it will be marked inactive.`)
    ) {
      return;
    }

    button.disabled = true;
    showRestaurantMessage(isActive ? "Activating restaurant…" : "Pausing restaurant…");
    try {
      await invokeRestaurantAdmin({
        action: "admin_set_restaurant_active",
        restaurantId: restaurant.id,
        isActive,
      });
      await loadRestaurants();
      showRestaurantMessage(
        isActive ? "Restaurant activated." : "Restaurant paused.",
        "success",
      );
    } catch (error) {
      button.disabled = false;
      showRestaurantMessage(error.message || "Could not update restaurant status.", "error");
    }
  };

  const loadUsers = async () => {
    refreshButton.disabled = true;
    previousPageButton.disabled = true;
    nextPageButton.disabled = true;
    showMessage("Loading users…");
    try {
      const result = await invokeAdmin({
        action: "list",
        page: currentPage,
        perPage: pageSize,
      });
      users = result.users;
      hasMore = result.hasMore;
      adminContent.hidden = false;
      showMessage("");
      renderUsers();
    } catch (error) {
      showMessage(error.message || "Could not load users.", "error");
    } finally {
      refreshButton.disabled = false;
    }
  };

  const updateUserAccess = async (user, shouldSuspend, button) => {
    if (
      shouldSuspend &&
      !window.confirm(`Block sign-in for ${user.email || user.phone || "this account"} for 30 days?`)
    ) {
      return;
    }

    button.disabled = true;
    showMessage(shouldSuspend ? "Suspending account…" : "Restoring account…");
    try {
      await invokeAdmin({
        action: "set_ban",
        userId: user.id,
        banned: shouldSuspend,
      });
      showMessage("Account access updated.", "success");
      await loadUsers();
    } catch (error) {
      button.disabled = false;
      showMessage(error.message || "Could not update account access.", "error");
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
    const { data, error } = await client.auth.getSession();
    if (error) {
      showMessage(error.message, "error");
      return;
    }
    if (!data.session) {
      window.location.replace("/");
      return;
    }
    currentUserId = data.session.user.id;

    try {
      await invokeAdmin({ action: "check" });
      await loadUsers();
      await loadRestaurants();
    } catch (requestError) {
      if (restaurantMessage.textContent !== requestError.message) {
        showMessage(requestError.message || "Administrator access could not be verified.", "error");
      }
    }
  };

  userSearch.addEventListener("input", renderUsers);
  previousPageButton.addEventListener("click", () => {
    if (currentPage > 1) {
      currentPage -= 1;
      loadUsers();
    }
  });
  nextPageButton.addEventListener("click", () => {
    if (hasMore) {
      currentPage += 1;
      loadUsers();
    }
  });
  refreshButton.addEventListener("click", loadUsers);
  restaurantCreateForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitButton = restaurantCreateForm.querySelector('button[type="submit"]');
    const formData = new FormData(restaurantCreateForm);
    submitButton.disabled = true;
    showRestaurantMessage("Creating restaurant…");
    try {
      await invokeRestaurantAdmin({
        action: "admin_create_restaurant",
        name: formData.get("name"),
        category: formData.get("category"),
        currency: formData.get("currency"),
        description: formData.get("description"),
        address: formData.get("address"),
        email: formData.get("email"),
        phone: formData.get("phone"),
      });
      restaurantCreateForm.reset();
      restaurantCreateForm.elements.namedItem("currency").value = "USD";
      await loadRestaurants();
      showRestaurantMessage("Restaurant created.", "success");
    } catch (error) {
      showRestaurantMessage(error.message || "Could not create the restaurant.", "error");
    } finally {
      submitButton.disabled = false;
    }
  });
  managerAssignForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formData = new FormData(managerAssignForm);
    const submitButton = managerAssignForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    showRestaurantMessage("Assigning manager…");
    try {
      await invokeRestaurantAdmin({
        action: "admin_add_manager",
        restaurantId: formData.get("restaurantId"),
        managerEmail: formData.get("managerEmail"),
      });
      managerAssignForm.elements.namedItem("managerEmail").value = "";
      await loadRestaurants();
      showRestaurantMessage("Restaurant manager assigned.", "success");
    } catch (error) {
      showRestaurantMessage(error.message || "Could not assign the manager.", "error");
    } finally {
      submitButton.disabled = false;
    }
  });
  signOutButton.addEventListener("click", async () => {
    signOutButton.disabled = true;
    const { error } = await client.auth.signOut();
    if (error) {
      showMessage(error.message, "error");
      signOutButton.disabled = false;
    }
  });

  start().catch((error) => {
    showMessage(error.message || "Could not initialize the admin page.", "error");
  });
})();
