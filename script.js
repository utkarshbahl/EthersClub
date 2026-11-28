(() => {
  const THEME_KEY = "ethersclub-theme";
  const WAITLIST_KEY = "ethersclub-waitlist-entry";
  const BASE_COUNT = 1428;

  const root = document.documentElement;
  const themeToggle = document.getElementById("themeToggle");
  const mobileMenuBtn = document.getElementById("mobileMenuBtn");
  const navLinks = document.getElementById("navLinks");
  const waitlistForm = document.getElementById("waitlistForm");
  const waitlistSuccess = document.getElementById("waitlistSuccess");
  const formError = document.getElementById("formError");
  const successMessage = document.getElementById("successMessage");
  const ticketNumber = document.getElementById("ticketNumber");
  const waitlistCounter = document.getElementById("waitlistCounter");
  const resetWaitlistBtn = document.getElementById("resetWaitlistBtn");
  const yearNow = document.getElementById("yearNow");

  if (yearNow) {
    yearNow.textContent = String(new Date().getFullYear());
  }

  // Restore saved light/dark glass theme
  const savedTheme = localStorage.getItem(THEME_KEY);
  if (savedTheme === "light" || savedTheme === "dark") {
    root.setAttribute("data-theme", savedTheme);
  }

  themeToggle?.addEventListener("click", () => {
    const nextTheme = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", nextTheme);
    localStorage.setItem(THEME_KEY, nextTheme);
  });

  // Mobile navigation toggle
  mobileMenuBtn?.addEventListener("click", () => {
    const isOpen = navLinks.classList.toggle("is-open");
    mobileMenuBtn.setAttribute("aria-expanded", String(isOpen));
  });

  navLinks?.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => {
      navLinks.classList.remove("is-open");
      mobileMenuBtn?.setAttribute("aria-expanded", "false");
    });
  });

  // Cursor-responsive specular highlight on Apple glass cards
  document.querySelectorAll(".specular-card").forEach((card) => {
    card.addEventListener("pointermove", (event) => {
      const rect = card.getBoundingClientRect();
      const x = ((event.clientX - rect.left) / rect.width) * 100;
      const y = ((event.clientY - rect.top) / rect.height) * 100;
      card.style.setProperty("--mouse-x", `${x}%`);
      card.style.setProperty("--mouse-y", `${y}%`);
    });
  });

  const renderWaitlistState = (entry) => {
    if (!entry) {
      waitlistForm.hidden = false;
      waitlistSuccess.hidden = true;
      if (waitlistCounter) {
        waitlistCounter.textContent = BASE_COUNT.toLocaleString();
      }
      return;
    }

    waitlistForm.hidden = true;
    waitlistSuccess.hidden = false;
    if (successMessage) {
      successMessage.textContent = `Thanks, ${entry.name}. We've reserved a Cohort 01 spot for ${entry.email} (${entry.role}).`;
    }
    if (ticketNumber) {
      ticketNumber.textContent = `Queue #${entry.queueNumber}`;
    }
    if (waitlistCounter) {
      waitlistCounter.textContent = Number(entry.queueNumber).toLocaleString();
    }
  };

  // Restore saved waitlist reservation if present
  try {
    const savedEntry = localStorage.getItem(WAITLIST_KEY);
    if (savedEntry) {
      renderWaitlistState(JSON.parse(savedEntry));
    }
  } catch {
    localStorage.removeItem(WAITLIST_KEY);
  }

  waitlistForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    formError.textContent = "";

    const name = document.getElementById("fullName").value.trim();
    const email = document.getElementById("email").value.trim();
    const role = document.getElementById("role").value;
    const handle = document.getElementById("handle").value.trim();

    if (name.length < 2) {
      formError.textContent = "Please enter your full name.";
      document.getElementById("fullName").focus();
      return;
    }

    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailPattern.test(email)) {
      formError.textContent = "Please enter a valid email address.";
      document.getElementById("email").focus();
      return;
    }

    const entry = {
      name,
      email,
      role,
      handle,
      queueNumber: BASE_COUNT + 1,
      submittedAt: new Date().toISOString(),
    };

    localStorage.setItem(WAITLIST_KEY, JSON.stringify(entry));
    renderWaitlistState(entry);
  });

  resetWaitlistBtn?.addEventListener("click", () => {
    localStorage.removeItem(WAITLIST_KEY);
    waitlistForm.reset();
    formError.textContent = "";
    renderWaitlistState(null);
  });
})();
