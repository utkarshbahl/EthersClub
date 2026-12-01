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
      window.location.replace("index.html");
      return;
    }
    currentUserId = data.session.user.id;

    try {
      await invokeAdmin({ action: "check" });
      await loadUsers();
    } catch (requestError) {
      showMessage(requestError.message || "Administrator access could not be verified.", "error");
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
