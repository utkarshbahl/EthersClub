(() => {
  const config = window.ETHERSCLUB_SUPABASE;
  const emailForm = document.getElementById("emailForm");
  const phoneForm = document.getElementById("phoneForm");
  const verifyForm = document.getElementById("verifyForm");
  const emailInput = document.getElementById("emailInput");
  const passwordInput = document.getElementById("passwordInput");
  const phoneInput = document.getElementById("phoneInput");
  const codeInput = document.getElementById("codeInput");
  const rememberMe = document.getElementById("rememberMe");
  const formMessage = document.getElementById("formMessage");
  const formTitle = document.getElementById("form-title");
  const emailSubmit = document.getElementById("emailSubmit");
  const signupToggle = document.getElementById("toggleSignup");
  const phoneTab = document.getElementById("phoneTab");
  const emailTab = document.getElementById("emailTab");
  const tabs = document.querySelectorAll(".method-tab");
  const emailMethod = document.getElementById("emailMethod");
  const phoneMethod = document.getElementById("phoneMethod");
  const rememberPreferenceKey = "ethersclub-remember";

  let supabaseClient = null;
  let isSignup = false;
  let pendingPhone = "";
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
        window.setTimeout(() => window.location.replace("coming-soon.html"), 0);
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

  const setMethod = (method) => {
    const isPhone = method === "phone";
    emailMethod.hidden = isPhone;
    phoneMethod.hidden = !isPhone;
    emailTab.classList.toggle("is-active", !isPhone);
    phoneTab.classList.toggle("is-active", isPhone);
    emailTab.setAttribute("aria-selected", String(!isPhone));
    phoneTab.setAttribute("aria-selected", String(isPhone));
    verifyForm.hidden = true;
    phoneForm.hidden = false;
    pendingPhone = "";
    setMessage("");
  };

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => setMethod(tab.dataset.method));
  });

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

  phoneForm.addEventListener("submit", (event) => {
    event.preventDefault();
    pendingPhone = phoneInput.value.trim();
    const submitButton = phoneForm.querySelector('button[type="submit"]');

    runAuthAction(submitButton, async (client) => {
      const { error } = await client.auth.signInWithOtp({
        phone: pendingPhone,
        options: { shouldCreateUser: isSignup },
      });
      if (!error) {
        phoneForm.hidden = true;
        verifyForm.hidden = false;
        document.getElementById("codeHint").textContent =
          `We sent a code to ${pendingPhone}.`;
        codeInput.focus();
        setMessage("Verification code sent.", "success");
      }
      return { error };
    });
  });

  verifyForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const submitButton = verifyForm.querySelector('button[type="submit"]');

    runAuthAction(submitButton, async (client) => {
      const { error } = await client.auth.verifyOtp({
        phone: pendingPhone,
        token: codeInput.value.trim(),
        type: "sms",
      });
      return { error };
    });
  });

  document.getElementById("resendCode").addEventListener("click", () => {
    const resendButton = document.getElementById("resendCode");
    runAuthAction(resendButton, async (client) => {
      const { error } = await client.auth.signInWithOtp({
        phone: pendingPhone,
        options: { shouldCreateUser: isSignup },
      });
      if (!error) setMessage("A new verification code was sent.", "success");
      return { error };
    });
  });

  document.getElementById("changeNumber").addEventListener("click", () => {
    verifyForm.hidden = true;
    phoneForm.hidden = false;
    codeInput.value = "";
    phoneInput.focus();
    setMessage("");
  });

  document.getElementById("googleSignIn").addEventListener("click", (event) => {
    runAuthAction(event.currentTarget, (client) =>
      client.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: window.location.href },
      }),
    );
  });

  document.getElementById("appleSignIn").addEventListener("click", (event) => {
    runAuthAction(event.currentTarget, (client) =>
      client.auth.signInWithOAuth({
        provider: "apple",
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
