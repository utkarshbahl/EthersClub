(() => {
  const config = window.ETHERSCLUB_SUPABASE;
  const emailForm = document.getElementById("emailForm");
  const emailInput = document.getElementById("emailInput");
  const passwordInput = document.getElementById("passwordInput");
  const rememberMe = document.getElementById("rememberMe");
  const formMessage = document.getElementById("formMessage");
  const formTitle = document.getElementById("form-title");
  const emailSubmit = document.getElementById("emailSubmit");
  const signupToggle = document.getElementById("toggleSignup");
  const rememberPreferenceKey = "ethersclub-remember";
  const signInQuery = new URLSearchParams(window.location.search);
  const requestedRestaurant = signInQuery.get("restaurant");
  const requestedJoin = signInQuery.get("join");
  const postAuthPath =
    requestedJoin && /^[a-f0-9-]{72}$/i.test(requestedJoin)
      ? `/app?join=${encodeURIComponent(requestedJoin)}`
      : requestedRestaurant && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(requestedRestaurant)
        ? `/app?restaurant=${encodeURIComponent(requestedRestaurant)}`
        : "/app";

  let supabaseClient = null;
  let isSignup = false;
  const authStorageKeys = new Set();

  rememberMe.checked =
    window.localStorage.getItem(rememberPreferenceKey) !== "false";

  const authStorage = {
    async getItem(key) {
      authStorageKeys.add(key);
      return window.localStorage.getItem(key) ?? window.sessionStorage.getItem(key);
    },
    async setItem(key, value) {
      authStorageKeys.add(key);
      const selectedStorage = rememberMe.checked
        ? window.localStorage
        : window.sessionStorage;
      const otherStorage = rememberMe.checked
        ? window.sessionStorage
        : window.localStorage;
      otherStorage.removeItem(key);
      selectedStorage.setItem(key, value);
    },
    async removeItem(key) {
      window.localStorage.removeItem(key);
      window.sessionStorage.removeItem(key);
    },
  };

  const setMessage = (message, kind = "") => {
    formMessage.textContent = message;
    if (kind) {
      formMessage.dataset.kind = kind;
    } else {
      delete formMessage.dataset.kind;
    }
  };

  const getClient = () => {
    if (supabaseClient) return supabaseClient;
    if (!window.supabase || !config?.url || !config?.publishableKey) {
      setMessage(
        "Connect your Supabase project in supabase-config.js to enable sign in.",
        "error",
      );
      return null;
    }

    supabaseClient = window.supabase.createClient(config.url, config.publishableKey, {
      auth: {
        storage: authStorage,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });

    let redirecting = false;
    supabaseClient.auth.onAuthStateChange((event, session) => {
      if (
        session &&
        !redirecting &&
        (event === "INITIAL_SESSION" || event === "SIGNED_IN")
      ) {
        redirecting = true;
        window.setTimeout(() => window.location.replace(postAuthPath), 0);
      }
    });

    return supabaseClient;
  };

  const runAuthAction = async (button, action) => {
    const client = getClient();
    if (!client) return;

    button.disabled = true;
    setMessage("");
    try {
      const { error } = await action(client);
      if (error) throw error;
    } catch (error) {
      setMessage(error.message || "Sign in could not be completed. Please try again.", "error");
    } finally {
      button.disabled = false;
    }
  };

  emailForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const submitButton = emailForm.querySelector('button[type="submit"]');

    runAuthAction(submitButton, async (client) => {
      if (isSignup) {
        const { data, error } = await client.auth.signUp({
          email: emailInput.value.trim(),
          password: passwordInput.value,
          options: { emailRedirectTo: window.location.href },
        });
        if (error) return { error };
        if (!data.session) {
          setMessage("Check your inbox for a link to confirm your email.", "success");
        } else {
          setMessage("Your account is ready.", "success");
        }
        return { error: null };
      }

      const { error } = await client.auth.signInWithPassword({
        email: emailInput.value.trim(),
        password: passwordInput.value,
      });
      return { error };
    });
  });

  document.getElementById("googleSignIn").addEventListener("click", (event) => {
    runAuthAction(event.currentTarget, (client) =>
      client.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: window.location.href },
      }),
    );
  });

  document.getElementById("forgotPassword").addEventListener("click", (event) => {
    const email = emailInput.value.trim();
    if (!email) {
      setMessage("Enter your email address first, then request a reset link.", "error");
      emailInput.focus();
      return;
    }

    runAuthAction(event.currentTarget, async (client) => {
      const { error } = await client.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.href,
      });
      if (!error) setMessage("If an account exists for that email, a reset link is on its way.", "success");
      return { error };
    });
  });

  document.getElementById("togglePassword").addEventListener("click", (event) => {
    const button = event.currentTarget;
    const showPassword = passwordInput.type === "password";
    passwordInput.type = showPassword ? "text" : "password";
    button.textContent = showPassword ? "Hide" : "Show";
    button.setAttribute("aria-label", `${showPassword ? "Hide" : "Show"} password`);
    button.setAttribute("aria-pressed", String(showPassword));
  });

  signupToggle.addEventListener("click", () => {
    isSignup = !isSignup;
    formTitle.textContent = isSignup ? "Create your account" : "Welcome back";
    document.querySelector(".form-intro").textContent = isSignup
      ? "A good thing starts with a hello."
      : "Sign in to pick up where you left off.";
    emailSubmit.querySelector("span").textContent = isSignup ? "Create account" : "Sign in";
    signupToggle.textContent = isSignup ? "Sign in instead" : "Create an account";
    passwordInput.autocomplete = isSignup ? "new-password" : "current-password";
    passwordInput.minLength = isSignup ? 8 : 0;
    passwordInput.placeholder = isSignup ? "Create a password (8+ characters)" : "Enter your password";
    setMessage("");
  });

  rememberMe.addEventListener("change", () => {
    window.localStorage.setItem(rememberPreferenceKey, String(rememberMe.checked));
    const destination = rememberMe.checked
      ? window.localStorage
      : window.sessionStorage;
    const source = rememberMe.checked
      ? window.sessionStorage
      : window.localStorage;
    authStorageKeys.forEach((key) => {
      const value = source.getItem(key);
      if (value !== null) {
        destination.setItem(key, value);
        source.removeItem(key);
      }
    });
  });

  if (config?.url && config?.publishableKey && window.supabase) {
    getClient();
  }
})();
