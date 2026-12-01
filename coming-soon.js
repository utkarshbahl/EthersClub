(() => {
  const config = window.ETHERSCLUB_SUPABASE;
  const currentUser = document.getElementById("currentUser");
  const pageMessage = document.getElementById("pageMessage");
  const signOutButton = document.getElementById("signOut");

  const showError = (message) => {
    pageMessage.textContent = message;
    pageMessage.dataset.kind = "error";
  };

  if (!window.supabase || !config?.url || !config?.publishableKey) {
    showError("Supabase is not configured. Check supabase-config.js and reload.");
    return;
  }

  const client = window.supabase.createClient(config.url, config.publishableKey);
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
