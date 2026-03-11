const state = {
  token: new URLSearchParams(window.location.search).get("token"),
  reviewRequest: null,
  business: null,
  customer: null,
};

const els = {
  businessName: document.querySelector("#feedback-business-name"),
  customerCopy: document.querySelector("#feedback-customer-copy"),
  status: document.querySelector("#feedback-status"),
  form: document.querySelector("#public-feedback-form"),
  ratingRow: document.querySelector("#public-rating-row"),
  feedbackMessage: document.querySelector("#public-feedback-message"),
};

let selectedRating = 5;

bootstrap();

async function bootstrap() {
  buildRatingControls();
  bindForm();

  if (!state.token) {
    renderUnavailable("Missing review token", "This feedback link is incomplete.");
    disableForm();
    return;
  }

  try {
    const payload = await getJson(`/api/public/review-requests/${encodeURIComponent(state.token)}`);
    state.reviewRequest = payload.reviewRequest;
    state.business = payload.business;
    state.customer = payload.customer;
    renderLoaded();
  } catch (error) {
    renderUnavailable("Feedback link unavailable", error.message || "This feedback link is no longer valid.");
    disableForm();
  }
}

function buildRatingControls() {
  els.ratingRow.innerHTML = "";
  for (let rating = 1; rating <= 5; rating += 1) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `rating-chip${rating === selectedRating ? " active" : ""}`;
    button.textContent = `${rating} star${rating > 1 ? "s" : ""}`;
    button.addEventListener("click", () => {
      selectedRating = rating;
      document.querySelectorAll(".rating-chip").forEach((chip, index) => {
        chip.classList.toggle("active", index + 1 === rating);
      });
    });
    els.ratingRow.appendChild(button);
  }
}

function bindForm() {
  els.form.addEventListener("submit", async (event) => {
    event.preventDefault();

    try {
      const payload = await postJson("/api/public/feedback", {
        token: state.token,
        rating: selectedRating,
        feedback: els.feedbackMessage.value.trim(),
      });
      renderSubmitted(payload.reviewRequest);
      disableForm();
    } catch (error) {
      renderUnavailable("Submission failed", error.message || "Unable to save your feedback.");
    }
  });
}

async function getJson(url) {
  const response = await fetch(url);
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || "Request failed");
  }
  return payload;
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || "Request failed");
  }
  return payload;
}

function renderLoaded() {
  els.businessName.textContent = `How was your visit with ${state.business.name}?`;
  els.customerCopy.textContent = `${state.customer.name}, this private feedback form expires ${formatDate(state.reviewRequest.publicTokenExpiresAt)}.`;
  els.status.innerHTML = `
    <p class="eyebrow">Secure link</p>
    <h3>Verified</h3>
    <p class="subtle">Ratings of 4-5 can be routed to a public review page. Lower ratings stay private.</p>
  `;
}

function renderSubmitted(reviewRequest) {
  if (reviewRequest.route === "public") {
    const reviewUrl = toSafeHttpUrl(state.business.googleReviewUrl);
    if (!reviewUrl) {
      els.status.innerHTML = `
        <span class="result-pill public">Route: Google review</span>
        <h3>Thanks for the strong feedback</h3>
        <p class="subtle">The public review link is not available right now. Please contact the business directly.</p>
      `;
      return;
    }

    els.status.innerHTML = `
      <span class="result-pill public">Route: Google review</span>
      <h3>Thanks for the strong feedback</h3>
      <p class="subtle">Please continue to the public review page to share this publicly.</p>
      <a class="primary-button link-button" href="${escapeAttribute(reviewUrl)}" target="_blank" rel="noreferrer">Continue to Google review</a>
      <p class="subtle">${escapeHtml(reviewUrl)}</p>
    `;
    window.setTimeout(() => {
      window.location.assign(reviewUrl);
    }, 800);
    return;
  }

  els.status.innerHTML = `
    <span class="result-pill private">Route: Private recovery</span>
    <h3>Thanks for the honest feedback</h3>
    <p class="subtle">Your message has been shared privately with the business team for follow-up.</p>
  `;
}

function renderUnavailable(title, message) {
  els.businessName.textContent = title;
  els.customerCopy.textContent = message;
  els.status.innerHTML = `
    <p class="eyebrow">Status</p>
    <h3>${escapeHtml(title)}</h3>
    <p class="subtle">${escapeHtml(message)}</p>
  `;
}

function disableForm() {
  els.form.querySelectorAll("button, textarea").forEach((element) => {
    element.disabled = true;
  });
}

function formatDate(value) {
  return new Date(value).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function toSafeHttpUrl(value) {
  try {
    const url = new URL(String(value || "").trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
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
