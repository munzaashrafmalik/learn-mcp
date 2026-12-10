function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function layout(title: string, body: string): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} - Stockroom Notes MCP</title>
  <style>
    :root { color-scheme: light dark; font-family: system-ui, -apple-system, sans-serif; }
    body { margin: 0; padding: 2rem 1rem; display: grid; place-items: center; min-height: 100vh; background: #0f172a; color: #e2e8f0; }
    .card { width: 100%; max-width: 420px; background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 1.5rem; box-shadow: 0 12px 32px rgba(0,0,0,0.35); }
    h1 { margin: 0 0 0.5rem; font-size: 1.25rem; }
    p { margin: 0 0 1rem; color: #94a3b8; font-size: 0.92rem; line-height: 1.45; }
    label { display: block; font-size: 0.85rem; margin-bottom: 0.35rem; color: #cbd5e1; }
    input, select { width: 100%; box-sizing: border-box; padding: 0.6rem 0.75rem; margin-bottom: 0.9rem; border-radius: 8px; border: 1px solid #475569; background: #0f172a; color: #f8fafc; font-size: 0.95rem; }
    button { width: 100%; padding: 0.7rem 1rem; border: 0; border-radius: 8px; background: #3b82f6; color: white; font-weight: 600; font-size: 0.95rem; cursor: pointer; }
    button.secondary { background: #334155; margin-top: 0.5rem; }
    button:disabled { opacity: 0.6; cursor: wait; }
    .tabs { display: flex; gap: 0.5rem; margin-bottom: 1rem; }
    .tabs button { flex: 1; background: #334155; }
    .tabs button.active { background: #3b82f6; }
    .error { background: #7f1d1d; color: #fecaca; padding: 0.6rem 0.75rem; border-radius: 8px; margin-bottom: 0.9rem; font-size: 0.85rem; display: none; }
    .badge { display: inline-block; padding: 0.2rem 0.5rem; border-radius: 6px; background: #334155; font-size: 0.8rem; margin: 0.15rem 0.25rem 0.15rem 0; }
    code { background: #0f172a; padding: 0.15rem 0.35rem; border-radius: 4px; font-size: 0.85rem; }
  </style>
</head>
<body>
  <main class="card">${body}</main>
</body>
</html>`;
  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

export function renderHomePage(origin: string): Response {
  return layout(
    "Home",
    `<h1>Stockroom Notes MCP (Step 04)</h1>
    <p>OAuth-protected remote MCP server backed by Better Auth, Cloudflare D1, and Workers KV.</p>
    <p><strong>MCP Endpoint:</strong><br /><code>${escapeHtml(origin)}/mcp</code></p>
    <p><strong>Protected Resource Metadata:</strong><br /><code>${escapeHtml(origin)}/.well-known/oauth-protected-resource/mcp</code></p>`
  );
}

export function renderLoginPage(): Response {
  return layout(
    "Sign In",
    `<h1>Sign in to Stockroom Notes</h1>
    <p>Authenticate to connect your company's notes workspace to Claude or ChatGPT.</p>
    <div class="tabs">
      <button type="button" id="tab-signin" class="active">Sign In</button>
      <button type="button" id="tab-signup">Create Account</button>
    </div>
    <div id="err" class="error"></div>
    <form id="auth-form">
      <div id="name-wrap" style="display:none;">
        <label for="name">Full Name</label>
        <input id="name" type="text" placeholder="Munza Ashraf" />
      </div>
      <label for="email">Email</label>
      <input id="email" type="email" required placeholder="you@company.com" />
      <label for="password">Password</label>
      <input id="password" type="password" required minlength="8" placeholder="At least 8 characters" />
      <button type="submit" id="submit-btn">Sign In</button>
    </form>
    <script>
      let mode = "signin";
      const tabIn = document.getElementById("tab-signin");
      const tabUp = document.getElementById("tab-signup");
      const nameWrap = document.getElementById("name-wrap");
      const submitBtn = document.getElementById("submit-btn");
      const errBox = document.getElementById("err");

      function setMode(next) {
        mode = next;
        tabIn.classList.toggle("active", mode === "signin");
        tabUp.classList.toggle("active", mode === "signup");
        nameWrap.style.display = mode === "signup" ? "block" : "none";
        submitBtn.textContent = mode === "signup" ? "Create Account & Continue" : "Sign In";
        errBox.style.display = "none";
      }
      tabIn.onclick = () => setMode("signin");
      tabUp.onclick = () => setMode("signup");

      document.getElementById("auth-form").onsubmit = async (e) => {
        e.preventDefault();
        errBox.style.display = "none";
        submitBtn.disabled = true;
        try {
          const email = document.getElementById("email").value.trim();
          const password = document.getElementById("password").value;
          const name = document.getElementById("name").value.trim() || email.split("@")[0];
          const endpoint = mode === "signup" ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email";
          const payload = mode === "signup" ? { name, email, password } : { email, password };
          const res = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
            credentials: "include",
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data.message || data.error_description || "Authentication failed");
          }
          if (window.location.search) {
            window.location.href = "/api/auth/oauth2/authorize" + window.location.search;
          } else {
            window.location.href = "/";
          }
        } catch (err) {
          errBox.textContent = err.message || "Authentication failed";
          errBox.style.display = "block";
          submitBtn.disabled = false;
        }
      };
    </script>`
  );
}

export function renderSelectOrgPage(
  orgs: Array<{ id: string; name: string; role: string }>,
  activeOrgId?: string
): Response {
  const optionsHtml = orgs
    .map(
      (org) =>
        `<option value="${escapeHtml(org.id)}" ${org.id === activeOrgId ? "selected" : ""}>${escapeHtml(org.name)} (${escapeHtml(org.role)})</option>`
    )
    .join("");

  return layout(
    "Choose Company",
    `<h1>Choose Company</h1>
    <p>Select which company workspace this MCP connection should access.</p>
    <div id="err" class="error"></div>
    <form id="org-form">
      <label for="org-select">Company</label>
      <select id="org-select">${optionsHtml}</select>
      <button type="submit" id="continue-btn">Continue</button>
    </form>
    <script>
      const errBox = document.getElementById("err");
      const btn = document.getElementById("continue-btn");
      document.getElementById("org-form").onsubmit = async (e) => {
        e.preventDefault();
        errBox.style.display = "none";
        btn.disabled = true;
        try {
          const organizationId = document.getElementById("org-select").value;
          const setRes = await fetch("/api/auth/organization/set-active", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ organizationId }),
            credentials: "include",
          });
          if (!setRes.ok) {
            const d = await setRes.json().catch(() => ({}));
            throw new Error(d.message || "Could not select company");
          }
          const contRes = await fetch("/api/auth/oauth2/continue", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              postLogin: true,
              oauth_query: window.location.search.slice(1),
            }),
            credentials: "include",
          });
          const data = await contRes.json().catch(() => ({}));
          if (!contRes.ok || !data.url) {
            throw new Error(data.message || data.error_description || "Failed to continue OAuth flow");
          }
          window.location.href = data.url;
        } catch (err) {
          errBox.textContent = err.message || "Something went wrong";
          errBox.style.display = "block";
          btn.disabled = false;
        }
      };
    </script>`
  );
}

export function renderConsentPage(
  clientId: string,
  scopes: string[],
  companyName?: string
): Response {
  const scopeBadges = scopes
    .map((s) => `<span class="badge">${escapeHtml(s)}</span>`)
    .join("");

  return layout(
    "Authorize MCP Access",
    `<h1>Authorize Access</h1>
    <p>An AI client wants to connect to your Stockroom Notes workspace${companyName ? ` for <strong>${escapeHtml(companyName)}</strong>` : ""}.</p>
    <p><strong>Client:</strong> <code>${escapeHtml(clientId)}</code></p>
    <p><strong>Requested scopes:</strong><br />${scopeBadges || '<span class="badge">default</span>'}</p>
    <div id="err" class="error"></div>
    <button type="button" id="approve-btn">Approve Access</button>
    <button type="button" id="deny-btn" class="secondary">Deny</button>
    <script>
      const errBox = document.getElementById("err");
      const approveBtn = document.getElementById("approve-btn");
      const denyBtn = document.getElementById("deny-btn");

      async function sendConsent(accept) {
        errBox.style.display = "none";
        approveBtn.disabled = true;
        denyBtn.disabled = true;
        try {
          const res = await fetch("/api/auth/oauth2/consent", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              accept,
              oauth_query: window.location.search.slice(1),
            }),
            credentials: "include",
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.url) {
            throw new Error(data.message || data.error_description || "Consent request failed");
          }
          window.location.href = data.url;
        } catch (err) {
          errBox.textContent = err.message || "Consent request failed";
          errBox.style.display = "block";
          approveBtn.disabled = false;
          denyBtn.disabled = false;
        }
      }
      approveBtn.onclick = () => sendConsent(true);
      denyBtn.onclick = () => sendConsent(false);
    </script>`
  );
}
