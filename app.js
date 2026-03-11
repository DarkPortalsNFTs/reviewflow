const authStorageKey = "reviewflow-owner-session";
const checkoutStatus = new URLSearchParams(window.location.search).get("checkout");

const state = {
  config: null,
  auth: loadAuth(),
  session: null,
  business: null,
  customers: [],
  reviewRequests: [],
  feedbackEvents: [],
};

const els = {
  metricsGrid: document.querySelector("#metrics-grid"),
  customersTable: document.querySelector("#customers-table"),
  requestsTable: document.querySelector("#requests-table"),
  notificationsTable: document.querySelector("#notifications-table"),
  deliveryHealth: document.querySelector("#delivery-health"),
  testDeliveryForm: document.querySelector("#test-delivery-form"),
  testDeliveryResult: document.querySelector("#test-delivery-result"),
  customerForm: document.querySelector("#customer-form"),
  requestForm: document.querySelector("#request-form"),
  requestCustomerSelect: document.querySelector("#request-customer-select"),
  requestPreview: document.querySelector("#request-preview"),
  heroSendRate: document.querySelector("#hero-send-rate"),
  heroReviewRate: document.querySelector("#hero-review-rate"),
  metricCardTemplate: document.querySelector("#metric-card-template"),
  registerForm: document.querySelector("#register-form"),
  loginForm: document.querySelector("#login-form"),
  demoButton: document.querySelector("#demo-button"),
  logoutButton: document.querySelector("#logout-button"),
  authStatus: document.querySelector("#auth-status"),
  billingStatus: document.querySelector("#billing-status"),
  billingPortalButton: document.querySelector("#billing-portal-button"),
  startTrialButton: document.querySelector("#start-trial-button"),
  runtimeMode: document.querySelector("#runtime-mode"),
  setupReadiness: document.querySelector("#setup-readiness"),
};

bootstrap();

async function bootstrap() {
  bindScrollButtons();
  bindPlanButtons();
  bindForms();
  await loadConfig();
  await restoreSession();
}

function loadAuth() {
  try {
    return JSON.parse(localStorage.getItem(authStorageKey) || "null");
  } catch {
    return null;
  }
}

function saveAuth(auth) {
  state.auth = auth;
  if (!auth) {
    localStorage.removeItem(authStorageKey);
    return;
  }
  localStorage.setItem(authStorageKey, JSON.stringify(auth));
}

async function loadConfig() {
  const response = await fetch("/api/config");
  state.config = await response.json();
  const deliveryLabels = [
    `DB: ${state.config.databaseMode}`,
    `Auth: ${state.config.authMode}`,
    `Tokens: ${state.config.tokenHours}h`,
    `Supabase: ${state.config.supabaseConfigured ? "ready" : "pending"}`,
    `Billing: ${state.config.billing?.enabled ? state.config.billing?.provider || "on" : "off"}`,
  ];
  els.runtimeMode.textContent = deliveryLabels.join(" • ");
}

async function restoreSession() {
  if (!state.auth?.accessToken) {
    state.session = null;
    state.business = null;
    renderSession();
    renderSignedOutState();
    return;
  }

  try {
    const payload = await getJson("/api/auth/me", { auth: true });
    state.session = payload.user;
    state.business = payload.business;
    renderSession();
    await refreshState();
  } catch {
    saveAuth(null);
    state.session = null;
    state.business = null;
    renderSession();
    renderSignedOutState();
  }
}

async function refreshState() {
  const payload = await getJson("/api/bootstrap", { auth: true });
  state.business = payload.business;
  state.customers = payload.customers;
  state.reviewRequests = payload.reviewRequests;
  state.feedbackEvents = payload.feedbackEvents;
  render();
}

function bindScrollButtons() {
  document.querySelectorAll("[data-scroll-target]").forEach((button) => {
    button.addEventListener("click", () => {
      document.getElementById(button.dataset.scrollTarget)?.scrollIntoView({ behavior: "smooth" });
    });
  });
}

function bindPlanButtons() {
  els.startTrialButton?.addEventListener("click", async () => {
    if (!state.session) {
      document.getElementById("auth")?.scrollIntoView({ behavior: "smooth" });
      renderBillingStatus("Sign in first to start your 14-day free trial.");
      return;
    }

    try {
      els.startTrialButton.disabled = true;
      const payload = await postJson("/api/billing/start-trial", {}, { auth: true });
      state.business = {
        ...state.business,
        billing: payload.billing,
      };
      renderSession();
      renderBillingStatus("Your 14-day free trial is active.");
    } catch (error) {
      renderBillingStatus(error.message || "Unable to start free trial.");
    } finally {
      els.startTrialButton.disabled = hasUsedTrial(state.business?.billing);
    }
  });

  document.querySelectorAll("[data-plan]").forEach((button) => {
    button.addEventListener("click", async () => {
      const planCode = button.dataset.plan;
      if (!state.session) {
        document.getElementById("auth")?.scrollIntoView({ behavior: "smooth" });
        renderBillingStatus("Sign in first to start checkout.");
        return;
      }

      try {
        button.disabled = true;
        const payload = await postJson(
          "/api/billing/checkout-session",
          { plan: planCode },
          { auth: true }
        );
        window.location.assign(payload.checkoutUrl);
      } catch (error) {
        renderBillingStatus(error.message || "Unable to start checkout.");
      } finally {
        button.disabled = false;
      }
    });
  });
}

function bindForms() {
  els.registerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      renderAuthMessage("Working on your registration...");
      const form = new FormData(event.currentTarget);
      const payload = await postJson("/api/auth/register", {
        businessName: form.get("businessName").toString().trim(),
        niche: form.get("niche").toString().trim(),
        googleReviewUrl: form.get("googleReviewUrl").toString().trim(),
        fullName: form.get("fullName").toString().trim(),
        email: form.get("email").toString().trim(),
        password: form.get("password").toString(),
      });

      saveAuth({ accessToken: payload.accessToken, refreshToken: payload.refreshToken, isDemo: false });
      state.session = payload.user;
      state.business = payload.business;
      renderSession();
      await refreshState();
      event.currentTarget.reset();
    } catch (error) {
      renderAuthMessage(error.message || "Unable to create account.");
    }
  });

  els.loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      renderAuthMessage("Signing you in...");
      const form = new FormData(event.currentTarget);
      const payload = await postJson("/api/auth/login", {
        email: form.get("email").toString().trim(),
        password: form.get("password").toString(),
      });

      saveAuth({ accessToken: payload.accessToken, refreshToken: payload.refreshToken, isDemo: false });
      state.session = payload.user;
      state.business = payload.business;
      renderSession();
      await refreshState();
    } catch (error) {
      renderAuthMessage(error.message || "Unable to sign in.");
    }
  });

  els.demoButton?.addEventListener("click", async () => {
    try {
      renderAuthMessage("Opening the demo workspace...");
      els.demoButton.disabled = true;
      const payload = await postJson("/api/auth/demo", {});
      saveAuth({ accessToken: payload.accessToken, refreshToken: payload.refreshToken, isDemo: true });
      state.session = payload.user;
      state.business = payload.business;
      renderSession();
      await refreshState();
    } catch (error) {
      renderAuthMessage(error.message || "Unable to open the demo.");
    } finally {
      els.demoButton.disabled = false;
    }
  });

  els.logoutButton.addEventListener("click", async () => {
    try {
      await postJson("/api/auth/logout", {}, { auth: true, allowEmpty: true });
    } finally {
      saveAuth(null);
      state.session = null;
      state.business = null;
      renderSession();
      renderSignedOutState();
    }
  });

  els.billingPortalButton.addEventListener("click", async () => {
    try {
      const payload = await postJson("/api/billing/portal-session", {}, { auth: true });
      window.location.assign(payload.portalUrl);
    } catch (error) {
      renderBillingStatus(error.message || "Unable to open billing portal.");
    }
  });

  els.customerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await postJson(
      "/api/customers",
      {
        name: form.get("name").toString().trim(),
        channel: form.get("channel").toString(),
        contact: form.get("contact").toString().trim(),
        service: form.get("service").toString().trim(),
      },
      { auth: true }
    );
    event.currentTarget.reset();
    await refreshState();
  });

  els.requestForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = await postJson(
      "/api/review-requests",
      {
        customerId: form.get("customerId").toString(),
        message: form.get("message").toString().trim(),
      },
      { auth: true }
    );

    els.requestPreview.innerHTML = requestPreviewMarkup(payload.reviewRequest, payload.publicReviewUrl);
    await refreshState();
  });

  els.testDeliveryForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = await postJson(
      "/api/test-delivery",
      {
        mode: form.get("mode").toString(),
        channel: form.get("channel").toString(),
        target: form.get("target").toString().trim(),
      },
      { auth: true }
    );
    renderTestDeliveryResult(payload);
  });
}

async function revokeLink(requestId) {
  await postJson(`/api/review-requests/${requestId}/revoke`, {}, { auth: true });
  await refreshState();
}

async function refreshLink(requestId) {
  const payload = await postJson(`/api/review-requests/${requestId}/refresh-token`, {}, { auth: true });
  els.requestPreview.innerHTML = requestPreviewMarkup(payload.reviewRequest, payload.publicReviewUrl);
  await refreshState();
}

async function getJson(url, options = {}) {
  const response = await fetch(url, { headers: buildHeaders(options) });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || "Request failed");
  }
  return payload;
}

async function postJson(url, body, options = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...buildHeaders(options),
    },
    body: JSON.stringify(body),
  });
  if (options.allowEmpty && response.status === 204) {
    return {};
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || "Request failed");
  }
  return payload;
}

function buildHeaders(options) {
  if (!options.auth || !state.auth?.accessToken) {
    return {};
  }
  return { Authorization: `Bearer ${state.auth.accessToken}` };
}

function render() {
  renderSession();
  renderBillingStatus();
  renderMetrics();
  renderCustomers();
  renderRequests();
  renderNotifications();
  renderDeliveryHealth();
  renderRequestSelects();
  renderPreview();
}

function renderSession() {
  if (!state.session || !state.business) {
    els.authStatus.innerHTML = `
      <p class="eyebrow">Session</p>
      <h3>Signed out</h3>
      <p class="subtle">Register a business or sign in to unlock the dashboard APIs.</p>
    `;
    els.billingPortalButton.disabled = true;
    return;
  }

  els.authStatus.innerHTML = `
    <p class="eyebrow">Session</p>
    <h3>${escapeHtml(state.session.fullName)}${state.auth?.isDemo ? ' <span class="demo-badge">Demo mode</span>' : ""}</h3>
    <p class="subtle">${escapeHtml(state.session.email)} • ${escapeHtml(state.business.name)} • ${escapeHtml(state.business.niche)}</p>
  `;
  els.billingPortalButton.disabled = !state.business.billing?.billingCustomerId;
  if (els.startTrialButton) {
    els.startTrialButton.disabled = hasUsedTrial(state.business.billing);
  }
}

function renderBillingStatus(message) {
  const billingConfig = state.config?.billing;
  const billing = state.business?.billing;

  if (!state.session || !state.business) {
    els.billingStatus.innerHTML = `
      <p class="eyebrow">Billing</p>
      <h3>No active plan</h3>
      <p class="subtle">${message || "Sign in and choose a plan to start Stripe checkout."}</p>
    `;
    return;
  }

  if (!billingConfig?.enabled) {
    els.billingStatus.innerHTML = `
      <p class="eyebrow">Billing</p>
      <h3>Stripe not configured</h3>
      <p class="subtle">${message || "Add Stripe keys and price IDs on the server to activate paid plans."}</p>
    `;
    return;
  }

  const status = billing?.subscriptionStatus || "inactive";
  const plan = billing?.subscriptionPlan ? formatPlanName(billing.subscriptionPlan) : "No subscription linked yet";
  const periodEnd = billing?.subscriptionCurrentPeriodEnd
    ? status === "trialing"
      ? `Trial ends ${formatDate(billing.subscriptionCurrentPeriodEnd)}`
      : `Renews or ends ${formatDate(billing.subscriptionCurrentPeriodEnd)}`
    : "No renewal date available yet";
  const checkoutCopy =
    checkoutStatus === "success"
      ? "Checkout completed. Stripe will confirm the subscription by webhook."
      : checkoutStatus === "cancelled"
        ? "Checkout was cancelled. You can try again from any pricing card."
        : message || periodEnd;

  els.billingStatus.innerHTML = `
    <p class="eyebrow">Billing</p>
    <h3>${capitalize(status)}</h3>
    <p class="subtle">${escapeHtml(plan)}</p>
    <p class="subtle">${escapeHtml(checkoutCopy)}</p>
  `;
}

function hasUsedTrial(billing) {
  return Boolean(billing?.trialStartedAt);
}

function renderSignedOutState() {
  state.customers = [];
  state.reviewRequests = [];
  state.feedbackEvents = [];
  renderMetrics();
  els.customersTable.innerHTML = '<p class="empty-state">Sign in to load customers.</p>';
  els.requestsTable.innerHTML = '<p class="empty-state">Sign in to load review requests.</p>';
  els.notificationsTable.innerHTML = '<p class="empty-state">Sign in to load alerts.</p>';
  els.deliveryHealth.innerHTML = '<p class="empty-state">Sign in to inspect delivery health.</p>';
  els.testDeliveryResult.innerHTML =
    '<p class="eyebrow">Idle</p><h3>No test sent yet</h3><p class="subtle">Sign in to exercise integrations.</p>';
  els.requestCustomerSelect.innerHTML = "";
  els.requestPreview.innerHTML = "<p>Sign in to preview outbound review requests.</p>";
  renderSetupReadiness();
  renderBillingStatus();
}

function renderAuthMessage(message) {
  els.authStatus.innerHTML = `
    <p class="eyebrow">Session</p>
    <h3>Authentication</h3>
    <p class="subtle">${escapeHtml(message)}</p>
  `;
}

function renderMetrics() {
  const sentRequests = state.reviewRequests.filter((request) => request.status === "sent").length;
  const completed = state.reviewRequests.filter((request) => Number.isInteger(request.rating));
  const publicReviews = completed.filter((request) => request.route === "public").length;
  const privateRecoveries = completed.filter((request) => request.route === "private").length;
  const conversionRate = completed.length ? Math.round((publicReviews / completed.length) * 100) : 0;

  const cards = [
    { label: "Customers", value: String(state.customers.length), footnote: "Tenant-scoped customer records" },
    { label: "Requests sent", value: String(sentRequests), footnote: "Bearer-authenticated owner APIs" },
    { label: "Public review route", value: `${conversionRate}%`, footnote: `${publicReviews} customers routed to Google` },
    { label: "Private recoveries", value: String(privateRecoveries), footnote: `${state.feedbackEvents.length} feedback event${state.feedbackEvents.length === 1 ? "" : "s"} stored` },
  ];

  els.metricsGrid.innerHTML = "";
  cards.forEach((card) => {
    const fragment = els.metricCardTemplate.content.cloneNode(true);
    fragment.querySelector(".metric-label").textContent = card.label;
    fragment.querySelector(".metric-value").textContent = card.value;
    fragment.querySelector(".metric-footnote").textContent = card.footnote;
    els.metricsGrid.appendChild(fragment);
  });

  els.heroSendRate.textContent = String(sentRequests);
  els.heroReviewRate.textContent = `${conversionRate}%`;
  renderSetupReadiness();
}

function renderCustomers() {
  if (!state.customers.length) {
    els.customersTable.innerHTML = '<p class="empty-state">No customers added yet.</p>';
    return;
  }

  const rows = state.customers.map((customer) => `
    <article class="table-row">
      <div>
        <strong>${escapeHtml(customer.name)}</strong>
        <p class="subtle">${escapeHtml(customer.service)}</p>
      </div>
      <div>
        <span class="status-chip ${customer.channel === "sms" ? "sent" : "pending"}">${escapeHtml(customer.channel.toUpperCase())}</span>
      </div>
      <div class="subtle">${escapeHtml(customer.contact)}</div>
    </article>
  `).join("");

  els.customersTable.innerHTML = `<div class="table-card">${rows}</div>`;
}

function renderRequests() {
  if (!state.reviewRequests.length) {
    els.requestsTable.innerHTML = '<p class="empty-state">No requests created yet.</p>';
    return;
  }

  const rows = state.reviewRequests.map((request) => {
    const customer = findCustomer(request.customerId);
    const routeLabel = request.route === "public"
      ? '<span class="result-pill public">Public</span>'
      : request.route === "private"
        ? '<span class="result-pill private">Private</span>'
        : '<span class="status-chip pending">Awaiting rating</span>';
    const revoked = request.publicTokenRevokedAt ? "Revoked" : "Active";

    return `
      <article class="table-row table-row-wide">
        <div>
          <strong>${escapeHtml(customer?.name || "Unknown customer")}</strong>
          <p class="subtle">${formatDate(request.createdAt)}</p>
          <p class="subtle">Expires ${formatDate(request.publicTokenExpiresAt)}</p>
        </div>
        <div>
          <span class="status-chip ${request.deliveryStatus === "sent" ? "sent" : "pending"}">${escapeHtml(request.deliveryStatus)}</span>
          <p class="subtle">${revoked}</p>
        </div>
        <div>
          ${routeLabel}
          <p class="subtle token-wrap">Token: ${escapeHtml(request.publicToken)}</p>
        </div>
        <div class="action-row">
          <button class="ghost-button small-button" type="button" data-action="refresh-link" data-request-id="${escapeAttribute(request.id)}">Refresh link</button>
          <button class="ghost-button small-button" type="button" data-action="revoke-link" data-request-id="${escapeAttribute(request.id)}">Revoke link</button>
        </div>
      </article>
    `;
  }).join("");

  els.requestsTable.innerHTML = `<div class="table-card">${rows}</div>`;
  els.requestsTable.querySelectorAll("[data-action='refresh-link']").forEach((button) => {
    button.addEventListener("click", () => refreshLink(button.dataset.requestId));
  });
  els.requestsTable.querySelectorAll("[data-action='revoke-link']").forEach((button) => {
    button.addEventListener("click", () => revokeLink(button.dataset.requestId));
  });
}

function renderNotifications() {
  const privateRecoveries = [...state.feedbackEvents]
    .filter((event) => event.route === "private")
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  if (!privateRecoveries.length) {
    els.notificationsTable.innerHTML =
      '<p class="empty-state">No low-rating alerts yet. Private recovery events will appear here.</p>';
    return;
  }

  const rows = privateRecoveries
    .map((event) => {
      const customer = findCustomer(event.customerId);
      return `
        <article class="table-row">
          <div>
            <strong>${escapeHtml(customer?.name || "Unknown customer")}</strong>
            <p class="subtle">${formatDate(event.createdAt)}</p>
          </div>
          <div>
            <span class="result-pill private">${event.rating}/5</span>
          </div>
          <div class="subtle">${escapeHtml(event.feedback || "No written feedback provided.")}</div>
        </article>
      `;
    })
    .join("");

  els.notificationsTable.innerHTML = `<div class="table-card">${rows}</div>`;
}

function renderDeliveryHealth() {
  const sentCount = state.reviewRequests.filter((request) => request.deliveryStatus === "sent").length;
  const mockCount = state.reviewRequests.filter((request) => request.deliveryStatus === "mock").length;
  const queuedCount = state.reviewRequests.filter((request) => request.deliveryStatus === "queued").length;
  const runtimeRows = [
    ["Supabase", state.config?.supabaseConfigured ? "Ready" : "Pending env vars"],
    ["Stripe billing", state.config?.billing?.enabled ? "Configured" : "Off"],
    ["Customer email", state.config?.emailEnabled ? "Configured" : "Mock mode"],
    ["Customer SMS", state.config?.smsEnabled ? "Configured" : "Mock mode"],
    ["Owner alert SMS", state.config?.ownerAlertSmsEnabled ? "Configured" : "Off"],
    ["Sent deliveries", String(sentCount)],
    ["Mock deliveries", String(mockCount + queuedCount)],
  ];

  const rows = runtimeRows
    .map(
      ([label, value]) => `
        <article class="table-row table-row-health">
          <div><strong>${label}</strong></div>
          <div class="subtle">${value}</div>
        </article>
      `
    )
    .join("");

  els.deliveryHealth.innerHTML = `<div class="table-card">${rows}</div>`;
}

function renderSetupReadiness() {
  if (!els.setupReadiness) {
    return;
  }

  const missing = state.config?.missingRequiredEnv || [];
  if (!missing.length) {
    els.setupReadiness.innerHTML = `
      <p class="eyebrow">Readiness</p>
      <h3>Supabase configuration complete</h3>
      <p class="subtle">Required environment variables are present. Restart the app after changing secrets.</p>
    `;
    return;
  }

  els.setupReadiness.innerHTML = `
    <p class="eyebrow">Readiness</p>
    <h3>Missing required environment variables</h3>
    <p class="subtle token-wrap">${missing.join(", ")}</p>
  `;
}

function renderTestDeliveryResult(payload) {
  const details = JSON.stringify(payload.delivery || payload.deliveries || payload, null, 2);
  els.testDeliveryResult.innerHTML = `
    <p class="eyebrow">Latest test</p>
    <h3>${escapeHtml(payload.mode)} via ${escapeHtml(payload.channel)}</h3>
    <p class="subtle">Target: ${escapeHtml(payload.target)}</p>
    <pre class="json-preview">${escapeHtml(details)}</pre>
  `;
}

function renderRequestSelects() {
  const customerOptions = state.customers
    .map(
      (customer) =>
        `<option value="${escapeAttribute(customer.id)}">${escapeHtml(customer.name)} • ${escapeHtml(customer.channel.toUpperCase())}</option>`
    )
    .join("");
  els.requestCustomerSelect.innerHTML = customerOptions;
}

function renderPreview() {
  const customerId = els.requestCustomerSelect.value || state.customers[0]?.id;
  const customer = findCustomer(customerId);
  if (!customer) {
    els.requestPreview.innerHTML = "<p>No customer selected.</p>";
    return;
  }

  els.requestPreview.innerHTML = `
    <p class="eyebrow">Preview</p>
    <h3>${escapeHtml(customer.name)}</h3>
    <p class="subtle">Review request will be sent by ${escapeHtml(customer.channel.toUpperCase())} after their ${escapeHtml(customer.service.toLowerCase())}.</p>
  `;
}

function requestPreviewMarkup(reviewRequest, publicReviewUrl) {
  return `
    <p class="eyebrow">Shareable link</p>
    <h3>Request ready</h3>
    <p class="subtle token-wrap">${publicReviewUrl}</p>
    <p class="subtle">Expires ${formatDate(reviewRequest.publicTokenExpiresAt)}</p>
  `;
}

function findCustomer(customerId) {
  return state.customers.find((customer) => customer.id === customerId);
}

function formatDate(value) {
  if (!value) {
    return "-";
  }
  return new Date(value).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapeAttribute(value) {
  return escapeHtml(value);
}

function capitalize(value) {
  if (!value) {
    return "";
  }
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function formatPlanName(value) {
  if (value === "starter_trial") {
    return "Starter free trial";
  }
  return value
    .split(/[_-]+/)
    .map((part) => capitalize(part))
    .join(" ");
}

els.requestCustomerSelect?.addEventListener("change", renderPreview);
