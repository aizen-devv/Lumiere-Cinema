const LumiereAPI = {
  async request(path, options = {}) {
    const response = await fetch(path, {
      ...options,
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...(options.headers || {}) }
    });
    if (response.status === 204) return null;
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || `Request failed (${response.status})`);
    return body;
  },
  get(path) { return this.request(path); },
  post(path, value) { return this.request(path, { method: "POST", body: JSON.stringify(value) }); },
  put(path, value) { return this.request(path, { method: "PUT", body: JSON.stringify(value) }); },
  delete(path) { return this.request(path, { method: "DELETE" }); }
};
window.LumiereAPI = LumiereAPI;
window.lumiereUser = null;
window.lumiereApiAvailable = false;

function makeAuthDialog() {
  const host = document.createElement("div");
  host.innerHTML = `
    <button type="button" class="auth-action btn btn-secondary" id="auth-open">Log in</button>
    <dialog class="auth-dialog" id="auth-dialog" aria-labelledby="auth-title">
      <div class="auth-dialog-inner">
        <button type="button" class="auth-close" id="auth-close" aria-label="Close">×</button>
        <span class="eyebrow">Lumière Cinema account</span>
        <h2 id="auth-title">Welcome back</h2>
        <div class="auth-tabs">
          <button type="button" class="auth-tab is-active" data-mode="login">Log in</button>
          <button type="button" class="auth-tab" data-mode="signup">Create account</button>
        </div>
        <form id="auth-form" class="auth-form">
          <label class="auth-signup-only is-hidden" for="auth-username">Username</label>
          <input class="input-field auth-signup-only is-hidden" id="auth-username" name="username" autocomplete="username" minlength="3" maxlength="32" placeholder="Username">
          <label for="auth-email">Email</label>
          <input class="input-field" id="auth-email" name="email" type="email" autocomplete="email" required maxlength="254" placeholder="you@example.com">
          <label class="auth-signup-only is-hidden" for="auth-display-name">Display name</label>
          <input class="input-field auth-signup-only is-hidden" id="auth-display-name" name="displayName" maxlength="100" placeholder="Your name">
          <label for="auth-password">Password</label>
          <input class="input-field" id="auth-password" name="password" type="password" autocomplete="current-password" required minlength="10" maxlength="200" placeholder="At least 10 characters">
          <p class="auth-message" id="auth-message" role="status"></p>
          <button class="btn btn-primary" id="auth-submit" type="submit">Log in</button>
        </form>
      </div>
    </dialog>`;
  const actions = document.querySelector(".header-actions");
  if (!actions) return;
  actions.prepend(host.firstElementChild);
  document.body.append(host.querySelector("dialog"));
  const dialog = document.getElementById("auth-dialog");
  const form = document.getElementById("auth-form");
  let mode = "login";

  function setMode(value) {
    mode = value;
    const signingUp = mode === "signup";
    document.querySelectorAll(".auth-signup-only").forEach((element) => element.classList.toggle("is-hidden", !signingUp));
    document.getElementById("auth-title").textContent = signingUp ? "Create your account" : "Welcome back";
    document.getElementById("auth-submit").textContent = signingUp ? "Create account" : "Log in";
    document.getElementById("auth-password").autocomplete = signingUp ? "new-password" : "current-password";
    document.getElementById("auth-message").textContent = "";
    document.querySelectorAll(".auth-tab").forEach((button) => button.classList.toggle("is-active", button.dataset.mode === mode));
  }

  document.getElementById("auth-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
  document.querySelectorAll(".auth-tab").forEach((button) => button.addEventListener("click", () => setMode(button.dataset.mode)));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    const message = document.getElementById("auth-message");
    try {
      const body = mode === "signup"
        ? await LumiereAPI.post("/api/auth/signup", values)
        : await LumiereAPI.post("/api/auth/login", values);
      window.lumiereUser = body.user;
      dialog.close();
      renderAuthAction();
      window.dispatchEvent(new CustomEvent("lumiere:auth-changed", { detail: body.user }));
    } catch (error) { message.textContent = error.message; }
  });
}

function renderAuthAction() {
  const button = document.getElementById("auth-open");
  if (!button) return;
  if (window.lumiereUser) {
    button.textContent = window.lumiereUser.displayName || window.lumiereUser.username;
    button.title = "Open account";
    button.onclick = () => { window.location.href = "account.html"; };
    let logout = document.getElementById("auth-logout");
    if (!logout) {
      logout = document.createElement("button");
      logout.type = "button";
      logout.id = "auth-logout";
      logout.className = "theme-toggle auth-logout";
      logout.textContent = "Log out";
      button.after(logout);
      logout.addEventListener("click", async () => {
        try { await LumiereAPI.post("/api/auth/logout", {}); } catch (error) { console.error(error); }
        window.lumiereUser = null;
        renderAuthAction();
        window.dispatchEvent(new CustomEvent("lumiere:auth-changed", { detail: null }));
      });
    }
  } else {
    button.textContent = "Log in";
    button.title = "Log in or create an account";
    button.onclick = () => {
      document.querySelector('.auth-tab[data-mode="login"]')?.click();
      if (!window.lumiereApiAvailable) {
        document.getElementById("auth-message").textContent = "The database server is offline. Start the project server to log in or create an account.";
      }
      document.getElementById("auth-dialog")?.showModal();
    };
    document.getElementById("auth-logout")?.remove();
  }
}

async function initializeAuth() {
  makeAuthDialog();
  try {
    await LumiereAPI.get("/api/health");
    window.lumiereApiAvailable = true;
    const result = await LumiereAPI.get("/api/auth/me");
    window.lumiereUser = result.user;
  } catch (error) {
    window.lumiereApiAvailable = false;
    console.info("Account API is unavailable; the static site is running without login.", error.message);
  }
  renderAuthAction();
  window.dispatchEvent(new CustomEvent("lumiere:auth-ready", { detail: window.lumiereUser }));
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initializeAuth, { once: true });
else initializeAuth();
