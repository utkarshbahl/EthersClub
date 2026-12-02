(() => {
  const config = window.ETHERSCLUB_SUPABASE;
  const currentUser = document.getElementById("currentUser");
  const pageMessage = document.getElementById("pageMessage");
  const signOutButton = document.getElementById("signOut");
  const pages = Array.from(document.querySelectorAll("[data-page]"));
  const navigationLinks = Array.from(document.querySelectorAll(".app-nav a"));

  const showPage = () => {
    const requestedPage = window.location.hash.slice(1);
    const activePage = pages.some((page) => page.id === requestedPage)
      ? requestedPage
      : "menu";

    pages.forEach((page) => {
      page.hidden = page.id !== activePage;
    });
    navigationLinks.forEach((link) => {
      if (link.hash === `#${activePage}`) {
        link.setAttribute("aria-current", "page");
      } else {
        link.removeAttribute("aria-current");
      }
    });
  };

  window.addEventListener("hashchange", showPage);
  showPage();

  const showError = (message) => {
    pageMessage.textContent = message;
    pageMessage.dataset.kind = "error";
  };

  if (!window.supabase || !config?.url || !config?.publishableKey) {
    showError("Supabase is not configured. Check supabase-config.js and reload.");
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
  const client = window.supabase.createClient(config.url, config.publishableKey, {
    auth: { storage: authStorage },
  });
  signOutButton.disabled = false;

  client.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") {
      window.setTimeout(() => window.location.replace("index.html"), 0);
    }
  });

  client.auth.getSession().then(({ data, error }) => {
    if (error) {
      showError(error.message);
      return;
    }
    if (!data.session) {
      window.location.replace("index.html");
      return;
    }

    currentUser.textContent =
      data.session.user.email || data.session.user.phone || "Your account";
  }).catch((error) => {
    showError(error.message || "Could not verify your session.");
  });

  signOutButton.addEventListener("click", async () => {
    signOutButton.disabled = true;
    const { error } = await client.auth.signOut();
    if (error) {
      showError(error.message);
      signOutButton.disabled = false;
    }
  });
})();
