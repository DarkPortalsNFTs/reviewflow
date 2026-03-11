const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { createClient } = require("@supabase/supabase-js");

const storePath = path.join(__dirname, "data", "store.json");

function createId(prefix) {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function createPublicToken() {
  return crypto.randomBytes(18).toString("base64url");
}

function createExpiryIso() {
  const hours = Number(process.env.PUBLIC_REVIEW_TOKEN_HOURS || 72);
  return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
}

function readLocalStore() {
  return JSON.parse(fs.readFileSync(storePath, "utf8"));
}

function writeLocalStore(store) {
  fs.writeFileSync(storePath, `${JSON.stringify(store, null, 2)}\n`);
}

function withLocalStore(mutator) {
  const store = readLocalStore();
  const result = mutator(store);
  writeLocalStore(store);
  return result;
}

function createDatabase() {
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.SUPABASE_ANON_KEY;

  if (supabaseUrl && serviceRoleKey && anonKey) {
    return createSupabaseAdapter({
      admin: createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      }),
      publicClient: createClient(supabaseUrl, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      }),
    });
  }

  return createLocalAdapter();
}

function createLocalAdapter() {
  return {
    mode: "local",

    async registerOwner({ businessName, niche, googleReviewUrl, fullName, email, password }) {
      return withLocalStore((store) => {
        const normalizedEmail = email.trim().toLowerCase();
        const existingUser = store.users.find((entry) => entry.email.toLowerCase() === normalizedEmail);
        if (existingUser) {
          throw new Error("user_exists");
        }

        const business = {
          id: createId("biz"),
          name: businessName.trim(),
          niche: niche.trim(),
          googleReviewUrl: googleReviewUrl.trim(),
          billingCustomerId: null,
          billingSubscriptionId: null,
          billingEmail: normalizedEmail,
          subscriptionStatus: "inactive",
          subscriptionPlan: null,
          subscriptionCurrentPeriodEnd: null,
          trialStartedAt: null,
          createdAt: new Date().toISOString(),
        };

        const user = {
          id: createId("usr"),
          businessId: business.id,
          authUserId: createId("auth"),
          email: normalizedEmail,
          password,
          fullName: fullName.trim(),
          createdAt: new Date().toISOString(),
        };

        const accessToken = createPublicToken();
        store.businesses.unshift(business);
        store.users.unshift(user);
        store.sessions.unshift({
          token: accessToken,
          userId: user.id,
          businessId: business.id,
          createdAt: new Date().toISOString(),
        });

        return {
          accessToken,
          refreshToken: null,
          user: sanitizeLocalUser(user),
          business: mapBusiness(business),
        };
      });
    },

    async loginOwner({ email, password }) {
      return withLocalStore((store) => {
        const normalizedEmail = email.trim().toLowerCase();
        const user = store.users.find((entry) => entry.email.toLowerCase() === normalizedEmail);
        if (!user || user.password !== password) {
          throw new Error("invalid_credentials");
        }

        const business = store.businesses.find((entry) => entry.id === user.businessId);
        const accessToken = createPublicToken();
        store.sessions.unshift({
          token: accessToken,
          userId: user.id,
          businessId: user.businessId,
          createdAt: new Date().toISOString(),
        });

        return {
          accessToken,
          refreshToken: null,
          user: sanitizeLocalUser(user),
          business: mapBusiness(business),
        };
      });
    },

    async getOwnerSession(accessToken) {
      const store = readLocalStore();
      const session = store.sessions.find((entry) => entry.token === accessToken);
      if (!session) {
        return null;
      }

      const user = store.users.find((entry) => entry.id === session.userId);
      const business = store.businesses.find((entry) => entry.id === session.businessId);
      if (!user || !business) {
        return null;
      }

      return {
        user: sanitizeLocalUser(user),
        business: mapBusiness(business),
      };
    },

    async getBusinessById(businessId) {
      const store = readLocalStore();
      const business = store.businesses.find((entry) => entry.id === businessId) || null;
      return business ? mapBusiness(business) : null;
    },

    async revokeOwnerSession(accessToken) {
      return withLocalStore((store) => {
        store.sessions = store.sessions.filter((entry) => entry.token !== accessToken);
      });
    },

    async getBootstrap(businessId) {
      const store = readLocalStore();
      return {
        business: mapBusiness(store.businesses.find((entry) => entry.id === businessId) || null),
        customers: store.customers.filter((entry) => entry.businessId === businessId),
        reviewRequests: store.reviewRequests.filter((entry) => entry.businessId === businessId),
        feedbackEvents: store.feedbackEvents.filter((entry) => entry.businessId === businessId),
      };
    },

    async listBusinessUsers(businessId) {
      const store = readLocalStore();
      return store.users
        .filter((entry) => entry.businessId === businessId)
        .map(sanitizeLocalUser);
    },

    async getBusinessByBillingCustomerId(billingCustomerId) {
      const store = readLocalStore();
      const business =
        store.businesses.find(
          (entry) => (entry.billingCustomerId ?? entry.stripeCustomerId ?? null) === billingCustomerId
        ) || null;
      return business ? mapBusiness(business) : null;
    },

    async getBusinessByBillingSubscriptionId(billingSubscriptionId) {
      const store = readLocalStore();
      const business =
        store.businesses.find(
          (entry) => (entry.billingSubscriptionId ?? entry.stripeSubscriptionId ?? null) === billingSubscriptionId
        ) || null;
      return business ? mapBusiness(business) : null;
    },

    async updateBusinessBilling(businessId, payload) {
      return withLocalStore((store) => {
        const business = store.businesses.find((entry) => entry.id === businessId);
        if (!business) {
          throw new Error("business_not_found");
        }
        business.billingCustomerId =
          payload.billingCustomerId ?? business.billingCustomerId ?? business.stripeCustomerId ?? null;
        business.billingSubscriptionId = payload.billingSubscriptionId ?? null;
        business.billingEmail = payload.billingEmail ?? business.billingEmail ?? null;
        business.subscriptionStatus = payload.subscriptionStatus ?? business.subscriptionStatus ?? "inactive";
        business.subscriptionPlan = payload.subscriptionPlan ?? null;
        business.subscriptionCurrentPeriodEnd = payload.subscriptionCurrentPeriodEnd ?? null;
        business.trialStartedAt = payload.trialStartedAt ?? business.trialStartedAt ?? null;
        delete business.stripeCustomerId;
        delete business.stripeSubscriptionId;
        return mapBusiness(business);
      });
    },

    async createCustomer(businessId, payload) {
      return withLocalStore((store) => {
        const customer = {
          id: createId("cus"),
          businessId,
          name: payload.name.trim(),
          channel: payload.channel.trim(),
          contact: payload.contact.trim(),
          service: payload.service.trim(),
          createdAt: new Date().toISOString(),
        };
        store.customers.unshift(customer);
        return customer;
      });
    },

    async createReviewRequest(businessId, payload) {
      return withLocalStore((store) => {
        const customer = store.customers.find((entry) => entry.id === payload.customerId && entry.businessId === businessId);
        if (!customer) {
          throw new Error("customer_not_found");
        }

        const reviewRequest = {
          id: createId("req"),
          businessId,
          customerId: customer.id,
          publicToken: createPublicToken(),
          publicTokenExpiresAt: createExpiryIso(),
          publicTokenRevokedAt: null,
          message: payload.message.trim(),
          status: "sent",
          deliveryStatus: payload.deliveryStatus,
          deliveryError: payload.deliveryError || null,
          deliveryExternalId: payload.deliveryExternalId || null,
          createdAt: new Date().toISOString(),
          rating: null,
          feedback: "",
          route: null,
          submittedAt: null,
        };
        store.reviewRequests.unshift(reviewRequest);
        return reviewRequest;
      });
    },

    async getPublicReviewRequest(publicToken) {
      const store = readLocalStore();
      const reviewRequest = store.reviewRequests.find((entry) => entry.publicToken === publicToken);
      if (!reviewRequest) {
        return null;
      }
      if (reviewRequest.publicTokenRevokedAt) {
        throw new Error("request_revoked");
      }
      if (new Date(reviewRequest.publicTokenExpiresAt).getTime() < Date.now()) {
        throw new Error("request_expired");
      }
      const business = store.businesses.find((entry) => entry.id === reviewRequest.businessId) || null;
      const customer = store.customers.find((entry) => entry.id === reviewRequest.customerId) || null;
      return { reviewRequest, business, customer };
    },

    async updateReviewRequestDelivery(reviewRequestId, payload) {
      return withLocalStore((store) => {
        const reviewRequest = store.reviewRequests.find((entry) => entry.id === reviewRequestId);
        if (!reviewRequest) {
          throw new Error("request_not_found");
        }
        reviewRequest.deliveryStatus = payload.deliveryStatus;
        reviewRequest.deliveryError = payload.deliveryError || null;
        reviewRequest.deliveryExternalId = payload.deliveryExternalId || null;
        return reviewRequest;
      });
    },

    async revokePublicReviewRequest(businessId, reviewRequestId) {
      return withLocalStore((store) => {
        const reviewRequest = store.reviewRequests.find(
          (entry) => entry.id === reviewRequestId && entry.businessId === businessId
        );
        if (!reviewRequest) {
          throw new Error("request_not_found");
        }
        reviewRequest.publicTokenRevokedAt = new Date().toISOString();
        return reviewRequest;
      });
    },

    async refreshPublicReviewToken(businessId, reviewRequestId) {
      return withLocalStore((store) => {
        const reviewRequest = store.reviewRequests.find(
          (entry) => entry.id === reviewRequestId && entry.businessId === businessId
        );
        if (!reviewRequest) {
          throw new Error("request_not_found");
        }
        reviewRequest.publicToken = createPublicToken();
        reviewRequest.publicTokenExpiresAt = createExpiryIso();
        reviewRequest.publicTokenRevokedAt = null;
        return reviewRequest;
      });
    },

    async submitFeedbackByPublicToken(publicToken, payload) {
      return withLocalStore((store) => {
        const reviewRequest = store.reviewRequests.find((entry) => entry.publicToken === publicToken);
        if (!reviewRequest) {
          throw new Error("request_not_found");
        }
        if (reviewRequest.publicTokenRevokedAt) {
          throw new Error("request_revoked");
        }
        if (new Date(reviewRequest.publicTokenExpiresAt).getTime() < Date.now()) {
          throw new Error("request_expired");
        }

        const route = payload.rating >= 4 ? "public" : "private";
        const submittedAt = new Date().toISOString();

        reviewRequest.rating = payload.rating;
        reviewRequest.feedback = payload.feedback.trim();
        reviewRequest.route = route;
        reviewRequest.status = "sent";
        reviewRequest.submittedAt = submittedAt;

        const feedbackEvent = {
          id: createId("fb"),
          reviewRequestId: reviewRequest.id,
          businessId: reviewRequest.businessId,
          customerId: reviewRequest.customerId,
          rating: payload.rating,
          feedback: reviewRequest.feedback,
          route,
          createdAt: submittedAt,
        };

        store.feedbackEvents.unshift(feedbackEvent);
        return { reviewRequest, feedbackEvent };
      });
    },
  };
}

function createSupabaseAdapter(clients) {
  const { admin, publicClient } = clients;
  const businessSelect =
    "id, name, niche, google_review_url, billing_customer_id, billing_subscription_id, stripe_customer_id, stripe_subscription_id, billing_email, subscription_status, subscription_plan, subscription_current_period_end, trial_started_at, created_at";

  async function selectOne(query) {
    const { data, error } = await query.single();
    if (error) {
      if (error.code === "PGRST116") {
        return null;
      }
      throw error;
    }
    return data;
  }

  return {
    mode: "supabase",

    async registerOwner({ businessName, niche, googleReviewUrl, fullName, email, password }) {
      const normalizedEmail = email.trim().toLowerCase();
      const existingUser = await selectOne(admin.from("users").select("id").eq("email", normalizedEmail));
      if (existingUser) {
        throw new Error("user_exists");
      }

      const signUpResult = await publicClient.auth.signUp({
        email: normalizedEmail,
        password,
        options: {
          data: {
            full_name: fullName.trim(),
            business_name: businessName.trim(),
          },
        },
      });
      if (signUpResult.error) {
        throw signUpResult.error;
      }
      if (!signUpResult.data.user) {
        throw new Error("Unable to create auth user");
      }

      const createdAt = new Date().toISOString();
      const { data: businessRow, error: businessError } = await admin
        .from("businesses")
        .insert({
          name: businessName.trim(),
          niche: niche.trim(),
          google_review_url: googleReviewUrl.trim(),
          billing_email: normalizedEmail,
          subscription_status: "inactive",
          trial_started_at: null,
          created_at: createdAt,
        })
        .select(businessSelect)
        .single();
      if (businessError) {
        throw businessError;
      }

      const { data: userRow, error: userError } = await admin
        .from("users")
        .insert({
          business_id: businessRow.id,
          auth_user_id: signUpResult.data.user.id,
          email: normalizedEmail,
          full_name: fullName.trim(),
          created_at: createdAt,
        })
        .select("id, business_id, auth_user_id, email, full_name, created_at")
        .single();
      if (userError) {
        throw userError;
      }

      return {
        accessToken: signUpResult.data.session?.access_token || null,
        refreshToken: signUpResult.data.session?.refresh_token || null,
        user: mapUser(userRow),
        business: mapBusiness(businessRow),
      };
    },

    async loginOwner({ email, password }) {
      const signInResult = await publicClient.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (signInResult.error) {
        throw new Error("invalid_credentials");
      }

      const authUserId = signInResult.data.user?.id;
      const userRow = await selectOne(
        admin
          .from("users")
          .select("id, business_id, auth_user_id, email, full_name, created_at")
          .eq("auth_user_id", authUserId)
      );
      if (!userRow) {
        throw new Error("invalid_credentials");
      }

      const business = await this.getBusinessById(userRow.business_id);
      return {
        accessToken: signInResult.data.session?.access_token || null,
        refreshToken: signInResult.data.session?.refresh_token || null,
        user: mapUser(userRow),
        business,
      };
    },

    async getOwnerSession(accessToken) {
      const authResult = await admin.auth.getUser(accessToken);
      if (authResult.error || !authResult.data.user) {
        return null;
      }

      const userRow = await selectOne(
        admin
          .from("users")
          .select("id, business_id, auth_user_id, email, full_name, created_at")
          .eq("auth_user_id", authResult.data.user.id)
      );
      if (!userRow) {
        return null;
      }

      const business = await this.getBusinessById(userRow.business_id);
      return {
        user: mapUser(userRow),
        business,
      };
    },

    async revokeOwnerSession() {
      return;
    },

    async getBusinessById(businessId) {
      const row = await selectOne(
        admin.from("businesses").select(businessSelect).eq("id", businessId)
      );
      return row ? mapBusiness(row) : null;
    },

    async getBusinessByBillingCustomerId(billingCustomerId) {
      const row =
        (await selectOne(admin.from("businesses").select(businessSelect).eq("billing_customer_id", billingCustomerId))) ||
        (await selectOne(admin.from("businesses").select(businessSelect).eq("stripe_customer_id", billingCustomerId)));
      return row ? mapBusiness(row) : null;
    },

    async getBusinessByBillingSubscriptionId(billingSubscriptionId) {
      const row = await selectOne(
        admin.from("businesses").select(businessSelect).eq("billing_subscription_id", billingSubscriptionId)
      );
      if (row) {
        return mapBusiness(row);
      }
      const legacyRow = await selectOne(
        admin.from("businesses").select(businessSelect).eq("stripe_subscription_id", billingSubscriptionId)
      );
      return legacyRow ? mapBusiness(legacyRow) : null;
    },

    async updateBusinessBilling(businessId, payload) {
      const { data, error } = await admin
        .from("businesses")
        .update({
          billing_customer_id: payload.billingCustomerId ?? null,
          billing_subscription_id: payload.billingSubscriptionId ?? null,
          stripe_customer_id: payload.billingCustomerId ?? null,
          stripe_subscription_id: payload.billingSubscriptionId ?? null,
          billing_email: payload.billingEmail ?? null,
          subscription_status: payload.subscriptionStatus ?? "inactive",
          subscription_plan: payload.subscriptionPlan ?? null,
          subscription_current_period_end: payload.subscriptionCurrentPeriodEnd ?? null,
          trial_started_at: payload.trialStartedAt ?? null,
        })
        .eq("id", businessId)
        .select(businessSelect)
        .single();
      if (error) {
        throw error;
      }
      return mapBusiness(data);
    },

    async getBootstrap(businessId) {
      const [{ data: businessRows, error: businessError }, { data: customerRows, error: customerError }, { data: reviewRequestRows, error: requestError }, { data: feedbackRows, error: feedbackError }] = await Promise.all([
        admin.from("businesses").select(businessSelect).eq("id", businessId),
        admin.from("customers").select("id, business_id, name, channel, contact, service, created_at").eq("business_id", businessId).order("created_at", { ascending: false }),
        admin.from("review_requests").select("id, business_id, customer_id, public_token, public_token_expires_at, public_token_revoked_at, message, status, delivery_status, delivery_error, delivery_external_id, created_at, rating, feedback, route, submitted_at").eq("business_id", businessId).order("created_at", { ascending: false }),
        admin.from("feedback_events").select("id, review_request_id, business_id, customer_id, rating, feedback, route, created_at").eq("business_id", businessId).order("created_at", { ascending: false }),
      ]);

      if (businessError || customerError || requestError || feedbackError) {
        throw businessError || customerError || requestError || feedbackError;
      }

      return {
        business: businessRows[0] ? mapBusiness(businessRows[0]) : null,
        customers: customerRows.map(mapCustomer),
        reviewRequests: reviewRequestRows.map(mapReviewRequest),
        feedbackEvents: feedbackRows.map(mapFeedbackEvent),
      };
    },

    async listBusinessUsers(businessId) {
      const { data, error } = await admin
        .from("users")
        .select("id, business_id, auth_user_id, email, full_name, created_at")
        .eq("business_id", businessId)
        .order("created_at", { ascending: true });
      if (error) {
        throw error;
      }
      return data.map(mapUser);
    },

    async createCustomer(businessId, payload) {
      const { data, error } = await admin
        .from("customers")
        .insert({
          business_id: businessId,
          name: payload.name.trim(),
          channel: payload.channel.trim(),
          contact: payload.contact.trim(),
          service: payload.service.trim(),
          created_at: new Date().toISOString(),
        })
        .select("id, business_id, name, channel, contact, service, created_at")
        .single();
      if (error) {
        throw error;
      }
      return mapCustomer(data);
    },

    async createReviewRequest(businessId, payload) {
      const { data: customerRow, error: customerError } = await admin
        .from("customers")
        .select("id")
        .eq("id", payload.customerId)
        .eq("business_id", businessId)
        .single();
      if (customerError) {
        if (customerError.code === "PGRST116") {
          throw new Error("customer_not_found");
        }
        throw customerError;
      }

      const { data, error } = await admin
        .from("review_requests")
        .insert({
          business_id: businessId,
          customer_id: customerRow.id,
          public_token: createPublicToken(),
          public_token_expires_at: createExpiryIso(),
          public_token_revoked_at: null,
          message: payload.message.trim(),
          status: "sent",
          delivery_status: payload.deliveryStatus,
          delivery_error: payload.deliveryError || null,
          delivery_external_id: payload.deliveryExternalId || null,
          created_at: new Date().toISOString(),
        })
        .select("id, business_id, customer_id, public_token, public_token_expires_at, public_token_revoked_at, message, status, delivery_status, delivery_error, delivery_external_id, created_at, rating, feedback, route, submitted_at")
        .single();
      if (error) {
        throw error;
      }
      return mapReviewRequest(data);
    },

    async getPublicReviewRequest(publicToken) {
      const row = await selectOne(
        admin
          .from("review_requests")
          .select("id, business_id, customer_id, public_token, public_token_expires_at, public_token_revoked_at, message, status, delivery_status, delivery_error, delivery_external_id, created_at, rating, feedback, route, submitted_at")
          .eq("public_token", publicToken)
      );
      if (!row) {
        return null;
      }
      if (row.public_token_revoked_at) {
        throw new Error("request_revoked");
      }
      if (new Date(row.public_token_expires_at).getTime() < Date.now()) {
        throw new Error("request_expired");
      }
      const [business, customer] = await Promise.all([
        this.getBusinessById(row.business_id),
        selectOne(admin.from("customers").select("id, business_id, name, channel, contact, service, created_at").eq("id", row.customer_id)),
      ]);
      return {
        reviewRequest: mapReviewRequest(row),
        business,
        customer: customer ? mapCustomer(customer) : null,
      };
    },

    async updateReviewRequestDelivery(reviewRequestId, payload) {
      const { data, error } = await admin
        .from("review_requests")
        .update({
          delivery_status: payload.deliveryStatus,
          delivery_error: payload.deliveryError || null,
          delivery_external_id: payload.deliveryExternalId || null,
        })
        .eq("id", reviewRequestId)
        .select("id, business_id, customer_id, public_token, public_token_expires_at, public_token_revoked_at, message, status, delivery_status, delivery_error, delivery_external_id, created_at, rating, feedback, route, submitted_at")
        .single();
      if (error) {
        throw error;
      }
      return mapReviewRequest(data);
    },

    async revokePublicReviewRequest(businessId, reviewRequestId) {
      const { data, error } = await admin
        .from("review_requests")
        .update({ public_token_revoked_at: new Date().toISOString() })
        .eq("id", reviewRequestId)
        .eq("business_id", businessId)
        .select("id, business_id, customer_id, public_token, public_token_expires_at, public_token_revoked_at, message, status, delivery_status, delivery_error, delivery_external_id, created_at, rating, feedback, route, submitted_at")
        .single();
      if (error) {
        if (error.code === "PGRST116") {
          throw new Error("request_not_found");
        }
        throw error;
      }
      return mapReviewRequest(data);
    },

    async refreshPublicReviewToken(businessId, reviewRequestId) {
      const { data, error } = await admin
        .from("review_requests")
        .update({
          public_token: createPublicToken(),
          public_token_expires_at: createExpiryIso(),
          public_token_revoked_at: null,
        })
        .eq("id", reviewRequestId)
        .eq("business_id", businessId)
        .select("id, business_id, customer_id, public_token, public_token_expires_at, public_token_revoked_at, message, status, delivery_status, delivery_error, delivery_external_id, created_at, rating, feedback, route, submitted_at")
        .single();
      if (error) {
        if (error.code === "PGRST116") {
          throw new Error("request_not_found");
        }
        throw error;
      }
      return mapReviewRequest(data);
    },

    async submitFeedbackByPublicToken(publicToken, payload) {
      const current = await this.getPublicReviewRequest(publicToken);
      if (!current) {
        throw new Error("request_not_found");
      }

      const route = payload.rating >= 4 ? "public" : "private";
      const submittedAt = new Date().toISOString();

      const { data: updatedRequest, error: requestError } = await admin
        .from("review_requests")
        .update({
          rating: payload.rating,
          feedback: payload.feedback.trim(),
          route,
          status: "sent",
          submitted_at: submittedAt,
        })
        .eq("public_token", publicToken)
        .select("id, business_id, customer_id, public_token, public_token_expires_at, public_token_revoked_at, message, status, delivery_status, delivery_error, delivery_external_id, created_at, rating, feedback, route, submitted_at")
        .single();
      if (requestError) {
        throw requestError;
      }

      const { data: feedbackEvent, error: feedbackError } = await admin
        .from("feedback_events")
        .insert({
          review_request_id: updatedRequest.id,
          business_id: updatedRequest.business_id,
          customer_id: updatedRequest.customer_id,
          rating: payload.rating,
          feedback: payload.feedback.trim(),
          route,
          created_at: submittedAt,
        })
        .select("id, review_request_id, business_id, customer_id, rating, feedback, route, created_at")
        .single();
      if (feedbackError) {
        throw feedbackError;
      }

      return {
        reviewRequest: mapReviewRequest(updatedRequest),
        feedbackEvent: mapFeedbackEvent(feedbackEvent),
      };
    },
  };
}

function sanitizeLocalUser(user) {
  return {
    id: user.id,
    businessId: user.businessId,
    authUserId: user.authUserId || null,
    email: user.email,
    fullName: user.fullName,
    createdAt: user.createdAt,
  };
}

function mapBusiness(row) {
  return {
    id: row.id,
    name: row.name,
    niche: row.niche,
    googleReviewUrl: row.google_review_url ?? row.googleReviewUrl,
    billing: {
      billingCustomerId:
        row.billing_customer_id ?? row.billingCustomerId ?? row.stripe_customer_id ?? row.stripeCustomerId ?? null,
      billingSubscriptionId:
        row.billing_subscription_id ??
        row.billingSubscriptionId ??
        row.stripe_subscription_id ??
        row.stripeSubscriptionId ??
        null,
      stripeCustomerId:
        row.billing_customer_id ?? row.billingCustomerId ?? row.stripe_customer_id ?? row.stripeCustomerId ?? null,
      stripeSubscriptionId:
        row.billing_subscription_id ??
        row.billingSubscriptionId ??
        row.stripe_subscription_id ??
        row.stripeSubscriptionId ??
        null,
      billingEmail: row.billing_email ?? row.billingEmail ?? null,
      subscriptionStatus: row.subscription_status ?? row.subscriptionStatus ?? "inactive",
      subscriptionPlan: row.subscription_plan ?? row.subscriptionPlan ?? null,
      subscriptionCurrentPeriodEnd:
        row.subscription_current_period_end ?? row.subscriptionCurrentPeriodEnd ?? null,
      trialStartedAt: row.trial_started_at ?? row.trialStartedAt ?? null,
    },
    createdAt: row.created_at ?? row.createdAt,
  };
}

function mapUser(row) {
  return {
    id: row.id,
    businessId: row.business_id ?? row.businessId,
    authUserId: row.auth_user_id ?? row.authUserId ?? null,
    email: row.email,
    fullName: row.full_name ?? row.fullName,
    createdAt: row.created_at ?? row.createdAt,
  };
}

function mapCustomer(row) {
  return {
    id: row.id,
    businessId: row.business_id ?? row.businessId,
    name: row.name,
    channel: row.channel,
    contact: row.contact,
    service: row.service,
    createdAt: row.created_at ?? row.createdAt,
  };
}

function mapReviewRequest(row) {
  return {
    id: row.id,
    businessId: row.business_id ?? row.businessId,
    customerId: row.customer_id ?? row.customerId,
    publicToken: row.public_token ?? row.publicToken,
    publicTokenExpiresAt: row.public_token_expires_at ?? row.publicTokenExpiresAt,
    publicTokenRevokedAt: row.public_token_revoked_at ?? row.publicTokenRevokedAt ?? null,
    message: row.message,
    status: row.status,
    deliveryStatus: row.delivery_status ?? row.deliveryStatus ?? "mock",
    deliveryError: row.delivery_error ?? row.deliveryError ?? null,
    deliveryExternalId: row.delivery_external_id ?? row.deliveryExternalId ?? null,
    createdAt: row.created_at ?? row.createdAt,
    rating: row.rating,
    feedback: row.feedback ?? "",
    route: row.route,
    submittedAt: row.submitted_at ?? row.submittedAt,
  };
}

function mapFeedbackEvent(row) {
  return {
    id: row.id,
    reviewRequestId: row.review_request_id ?? row.reviewRequestId,
    businessId: row.business_id ?? row.businessId,
    customerId: row.customer_id ?? row.customerId,
    rating: row.rating,
    feedback: row.feedback,
    route: row.route,
    createdAt: row.created_at ?? row.createdAt,
  };
}

module.exports = {
  createDatabase,
};
