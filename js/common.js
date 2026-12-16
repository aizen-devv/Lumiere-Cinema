/*
   R1  Burger menu | R2  Dark / light theme | Watchlist badge sync
*/

const STORAGE_KEYS = {
  theme: "theme",
  savedMovies: "savedMovies"
};

// R1  Burger menu
function initBurgerMenu() {
  const burgerBtn = document.getElementById("burger-btn");
  const navMenu = document.getElementById("nav-menu");

  if (!burgerBtn || !navMenu) {
    return;
  }

  burgerBtn.addEventListener("click", () => {
    const isOpen = navMenu.classList.toggle("open");
    burgerBtn.setAttribute("aria-expanded", String(isOpen));
  });

  const navLinks = navMenu.querySelectorAll(".nav-link");
  navLinks.forEach((link) => {
    link.addEventListener("click", () => {
      navMenu.classList.remove("open");
      burgerBtn.setAttribute("aria-expanded", "false");
    });
  });
}

// R2  Dark / light theme
function initThemeToggle() {
  const themeBtn = document.getElementById("theme-toggle");
  const savedTheme = localStorage.getItem(STORAGE_KEYS.theme);

  if (savedTheme === "dark") {
    document.body.classList.add("dark");
  }

  updateThemeButtonLabel(themeBtn);

  if (!themeBtn) {
    return;
  }

  themeBtn.addEventListener("click", () => {
    const isDark = document.body.classList.toggle("dark");
    localStorage.setItem(STORAGE_KEYS.theme, isDark ? "dark" : "light");
    updateThemeButtonLabel(themeBtn);
  });
}

function updateThemeButtonLabel(themeBtn) {
  if (!themeBtn) {
    return;
  }

  const isDark = document.body.classList.contains("dark");
  themeBtn.textContent = isDark ? "☀ Light" : "☾ Dark";
  themeBtn.setAttribute("aria-pressed", String(isDark));
}

// Reads saved movie IDs from localStorage safely
function getSavedMovieIds() {
  const raw = localStorage.getItem(STORAGE_KEYS.savedMovies);
  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

// Updates the Watchlist counter badge shown in the header on every page
function updateSavedBadge() {
  const countEl = document.getElementById("saved-count");
  if (!countEl) {
    return;
  }

  const savedIds = getSavedMovieIds();
  countEl.textContent = String(savedIds.length);
}

// Formats ticket prices in Kazakhstani Tenge (KZT)
function formatPriceKzt(amount) {
  return `${amount.toLocaleString("en-US")} KZT`;
}

initBurgerMenu();
initThemeToggle();
updateSavedBadge();
