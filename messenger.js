const twilio = require("twilio");
const { Resend } = require("resend");

function createMessenger() {
  const twilioReady =
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_FROM_NUMBER;
  const resendReady = process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL;

  const twilioClient = twilioReady
    ? twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN)
    : null;
  const resend = resendReady ? new Resend(process.env.RESEND_API_KEY) : null;

  return {
    async sendReviewRequest({ customer, business, requestPath, message }) {
      const reviewLink = `${process.env.APP_BASE_URL || "http://localhost:3000"}${requestPath}`;
      const smsBody = buildReviewRequestSms({ business, customer, message, reviewLink });
      const email = buildReviewRequestEmail({ business, customer, message, reviewLink });

      if (customer.channel === "sms") {
        if (!twilioClient) {
          return {
            deliveryStatus: "mock",
            deliveryError: null,
            deliveryExternalId: null,
          };
        }

        const response = await twilioClient.messages.create({
          body: smsBody,
          from: process.env.TWILIO_FROM_NUMBER,
          to: customer.contact,
        });

        return {
          deliveryStatus: "sent",
          deliveryError: null,
          deliveryExternalId: response.sid,
        };
      }

      if (customer.channel === "email") {
        if (!resend) {
          return {
            deliveryStatus: "mock",
            deliveryError: null,
            deliveryExternalId: null,
          };
        }

        const response = await resend.emails.send({
          from: process.env.RESEND_FROM_EMAIL,
          to: customer.contact,
          subject: email.subject,
          text: email.text,
          html: email.html,
        });

        return {
          deliveryStatus: "sent",
          deliveryError: null,
          deliveryExternalId: response.data?.id || null,
        };
      }

      return {
        deliveryStatus: "unsupported",
        deliveryError: `Unsupported channel: ${customer.channel}`,
        deliveryExternalId: null,
      };
    },

    async sendOwnerAlert({ business, owner, customer, reviewRequest, rating, feedback }) {
      const alertPhone = process.env.OWNER_ALERT_SMS_TO;
      const alertSmsBody = buildOwnerAlertSms({ business, customer, rating, feedback });
      const alertEmail = buildOwnerAlertEmail({ business, owner, customer, reviewRequest, rating, feedback });

      const deliveries = [];

      if (owner?.email) {
        if (!resend) {
          deliveries.push({ channel: "email", status: "mock", target: owner.email });
        } else {
          const response = await resend.emails.send({
            from: process.env.RESEND_FROM_EMAIL,
            to: owner.email,
            subject: alertEmail.subject,
            text: alertEmail.text,
            html: alertEmail.html,
          });
          deliveries.push({
            channel: "email",
            status: "sent",
            target: owner.email,
            externalId: response.data?.id || null,
          });
        }
      }

      if (alertPhone) {
        if (!twilioClient) {
          deliveries.push({ channel: "sms", status: "mock", target: alertPhone });
        } else {
          const response = await twilioClient.messages.create({
            body: alertSmsBody,
            from: process.env.TWILIO_FROM_NUMBER,
            to: alertPhone,
          });
          deliveries.push({
            channel: "sms",
            status: "sent",
            target: alertPhone,
            externalId: response.sid,
          });
        }
      }

      return deliveries;
    },
  };
}

function buildReviewRequestSms({ business, customer, message, reviewLink }) {
  return [
    `Hi ${customer.name},`,
    message.trim(),
    `Share your feedback for ${business.name}: ${reviewLink}`,
  ].join(" ");
}

function buildReviewRequestEmail({ business, customer, message, reviewLink }) {
  const subject = `${business.name} would value your feedback`;
  const text = [
    `Hi ${customer.name},`,
    "",
    message.trim(),
    "",
    `Use this secure link to share your feedback: ${reviewLink}`,
    "",
    `${business.name}`,
  ].join("\n");
  const html = `
    <div style="font-family: DM Sans, Arial, sans-serif; background:#f7f0e6; padding:32px;">
      <div style="max-width:640px; margin:0 auto; background:#fffaf1; border-radius:24px; padding:32px; border:1px solid rgba(26,23,18,0.08);">
        <p style="text-transform:uppercase; letter-spacing:.14em; font-size:12px; color:#675d4e; margin:0 0 12px;">${business.name}</p>
        <h1 style="font-family: Space Grotesk, Arial, sans-serif; font-size:32px; line-height:1; margin:0 0 16px; color:#1a1712;">How was your recent visit?</h1>
        <p style="color:#675d4e; font-size:16px; line-height:1.6; margin:0 0 24px;">Hi ${customer.name}, ${message.trim()}</p>
        <a href="${reviewLink}" style="display:inline-block; padding:14px 22px; border-radius:999px; background:linear-gradient(135deg,#bb4d00,#8d3700); color:#fff; text-decoration:none; font-weight:700;">Share feedback</a>
        <p style="color:#675d4e; font-size:14px; line-height:1.6; margin:24px 0 0;">If the button does not open, use this link:<br />${reviewLink}</p>
      </div>
    </div>
  `;
  return { subject, text, html };
}

function buildOwnerAlertSms({ business, customer, rating, feedback }) {
  return [
    `${business.name} alert: ${customer.name} left a ${rating}/5 rating.`,
    feedback ? `Feedback: ${feedback}` : "No written feedback included.",
  ].join(" ");
}

function buildOwnerAlertEmail({ business, owner, customer, reviewRequest, rating, feedback }) {
  const subject = `Low-rating alert for ${business.name}: ${rating}/5 from ${customer.name}`;
  const text = [
    `Hi ${owner?.fullName || "team"},`,
    "",
    `${customer.name} submitted a ${rating}/5 rating for ${business.name}.`,
    `Review request: ${reviewRequest.id}`,
    feedback ? `Feedback: ${feedback}` : "Feedback: none provided",
    "",
    "This was routed to private recovery.",
  ].join("\n");
  const html = `
    <div style="font-family: DM Sans, Arial, sans-serif; background:#f7f0e6; padding:32px;">
      <div style="max-width:640px; margin:0 auto; background:#fffaf1; border-radius:24px; padding:32px; border:1px solid rgba(26,23,18,0.08);">
        <p style="text-transform:uppercase; letter-spacing:.14em; font-size:12px; color:#675d4e; margin:0 0 12px;">Private recovery alert</p>
        <h1 style="font-family: Space Grotesk, Arial, sans-serif; font-size:32px; line-height:1; margin:0 0 16px; color:#1a1712;">${rating}/5 rating from ${customer.name}</h1>
        <p style="color:#675d4e; font-size:16px; line-height:1.6; margin:0 0 12px;">Business: ${business.name}</p>
        <p style="color:#675d4e; font-size:16px; line-height:1.6; margin:0 0 12px;">Review request: ${reviewRequest.id}</p>
        <div style="padding:18px; border-radius:18px; background:rgba(180,35,24,0.08); color:#1a1712;">
          ${feedback ? feedback : "No written feedback provided."}
        </div>
      </div>
    </div>
  `;
  return { subject, text, html };
}

module.exports = {
  createMessenger,
};
