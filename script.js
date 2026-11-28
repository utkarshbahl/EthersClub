(() => {
  const STORAGE_KEY = "ethersclub-waitlist";

  const form = document.getElementById("waitlistForm");
  const doneBox = document.getElementById("waitlistDone");
  const doneText = document.getElementById("doneText");
  const formMessage = document.getElementById("formMessage");
  const nameInput = document.getElementById("nameInput");
  const emailInput = document.getElementById("emailInput");
  const resetBtn = document.getElementById("resetBtn");

  const showDone = (email) => {
    form.hidden = true;
    doneBox.hidden = false;
    doneText.textContent = `You are on the waitlist (${email}).`;
  };

  try {
    const savedEmail = localStorage.getItem(STORAGE_KEY);
    if (savedEmail) {
      showDone(savedEmail);
    }
  } catch {
    // Ignore storage access errors
  }

  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    formMessage.textContent = "";

    const email = emailInput.value.trim();
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailPattern.test(email)) {
      formMessage.textContent = "Enter a valid email address.";
      emailInput.focus();
      return;
    }

    try {
      localStorage.setItem(STORAGE_KEY, email);
    } catch {
      // Ignore storage access errors
    }

    showDone(email);
  });

  resetBtn?.addEventListener("click", () => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
    form.reset();
    formMessage.textContent = "";
    doneBox.hidden = true;
    form.hidden = false;
    nameInput?.focus();
  });
})();
