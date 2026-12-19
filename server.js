const path = require("path");

require("dotenv").config();
require("dotenv").config({
  path: path.join(__dirname, ".env.mysql.local"),
  override: true,
});
const express = require("express");
const session = require("express-session");
const Stripe = require("stripe");
const nodemailer = require("nodemailer");
const { getEmailPassword } = require("./lib/email-credentials");
const { getStripeMode } = require("./lib/stripe-mode");
const {
  createRegistrationBadgePdf,
  BADGE_EMAIL_VERSION,
} = require("./lib/registration-badge");

const store = require("./data/store");
const publicRoutes = require("./routes/public");
const adminRoutes = require("./routes/admin");

const app = express();
app.set("trust proxy", 1);
const PORT = process.env.PORT || 3000;
const baseUrl = process.env.BASE_URL || `http://localhost:${PORT}`;
const registrationNotificationEmail =
  process.env.REGISTRATION_NOTIFICATION_EMAIL || "omanmbaca@gmail.com";

let stripe = null;
if (process.env.STRIPE_SECRET_KEY && !process.env.STRIPE_SECRET_KEY.includes("xxxx")) {
  stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
}

function getStripeOptions() {
  return process.env.STRIPE_ACCOUNT_ID ? { stripeAccount: process.env.STRIPE_ACCOUNT_ID } : undefined;
}

function createEmailTransport() {
  if (process.env.EMAIL_SERVICE) {
    return nodemailer.createTransport({
      service: process.env.EMAIL_SERVICE,
      auth: {
        user: process.env.EMAIL_USER,
        pass: getEmailPassword(),
      },
    });
  }

  if (process.env.EMAIL_HOST) {
    return nodemailer.createTransport({
      host: process.env.EMAIL_HOST,
      port: parseInt(process.env.EMAIL_PORT, 10) || 587,
      secure: process.env.EMAIL_SECURE === "true",
      auth: {
        user: process.env.EMAIL_USER,
        pass: getEmailPassword(),
      },
    });
  }

  return null;
}

function getEmailFrom() {
  const fromAddress = process.env.EMAIL_FROM || "info@worldvisionforum.org";
  return `World Vision Forum <${fromAddress}>`;
}

async function sendConfirmationEmail(registration, badgePdf) {
  const transport = createEmailTransport();
  if (!transport) {
    throw new Error("Email transport is not configured.");
  }

  const message = {
    from: getEmailFrom(),
    to: registration.attendeeEmail,
    subject: `Your registration for ${registration.conferenceTitle}`,
    text: `Hello ${registration.attendeeName},\n\n` +
      `Thank you for registering for ${registration.conferenceTitle}. Your ${registration.ticketType} ticket has been confirmed.\n\n` +
      `Event: ${registration.conferenceTitle}\n` +
      `Venue: ${registration.venue || "TBA"}\n` +
      `Dates: ${registration.startDate || "TBA"} to ${registration.endDate || "TBA"}\n` +
      `Amount paid: ${registration.currency.toUpperCase()} ${registration.amountPaid.toFixed(2)}\n\n` +
      `Your printable registration badge is attached as a PDF.\n\n` +
      `A payment receipt will also be sent to this email address by Stripe.\n\n` +
      `If you have any questions, contact us at ${getEmailFrom()}.\n\n` +
      `Best regards,\nWorld Vision Forum`,
    html: `<p>Hello ${registration.attendeeName},</p>
      <p>Thank you for registering for <strong>${registration.conferenceTitle}</strong>. Your <strong>${registration.ticketType}</strong> ticket has been confirmed.</p>
      <p><strong>Event details</strong><br />${registration.conferenceTitle}<br />${registration.venue || "Venue to be confirmed"}<br />${registration.city ? `${registration.city}, ${registration.country}` : "Location to be confirmed"}<br />${registration.startDate || "Start date to be confirmed"} – ${registration.endDate || "End date to be confirmed"}</p>
      <p><strong>Amount paid:</strong> ${registration.currency.toUpperCase()} ${registration.amountPaid.toFixed(2)}</p>
      <p>Your printable registration badge is attached as a PDF.</p>
      <p>A payment receipt will also be sent to this email address by Stripe.</p>
      <p>If you have any questions, contact us at <a href="mailto:${getEmailFrom()}">${getEmailFrom()}</a>.</p>
      <p>Best regards,<br />World Vision Forum</p>`,
    attachments: [{
      filename: "world-vision-forum-registration-badge.pdf",
      content: badgePdf,
      contentType: "application/pdf",
    }],
  };

  try {
    await transport.sendMail(message);
    console.log(`Confirmation email sent to ${registration.attendeeEmail}`);
  } catch (err) {
    console.error("Failed to send confirmation email:", err.message);
    throw err;
  }
}

async function sendRegistrationBadgeEmail(registration, badgePdf) {
  const transport = createEmailTransport();
  if (!transport) {
    throw new Error("Email transport is not configured.");
  }

  const message = {
    from: getEmailFrom(),
    to: registration.attendeeEmail,
    subject: `Your registration badge for ${registration.conferenceTitle}`,
    text: [
      `Hello ${registration.attendeeName},`,
      "",
      `Your printable registration badge for ${registration.conferenceTitle} is attached as a PDF.`,
      "",
      "Best regards,",
      "World Vision Forum",
    ].join("\n"),
    attachments: [{
      filename: "world-vision-forum-registration-badge.pdf",
      content: badgePdf,
      contentType: "application/pdf",
    }],
  };

  try {
    await transport.sendMail(message);
    console.log("Registration badge email sent to applicant.");
  } catch (err) {
    console.error("Failed to send registration badge email:", err.message);
    throw err;
  }
}

async function sendRegistrationCopyEmail(registration) {
  const transport = createEmailTransport();
  if (!transport) {
    throw new Error("Email transport is not configured.");
  }

  const message = {
    from: getEmailFrom(),
    to: registrationNotificationEmail,
    subject: `New registration: ${registration.conferenceTitle}`,
    text: [
      "A new paid registration was received.",
      "",
      `Attendee name: ${registration.attendeeName}`,
      `Attendee email: ${registration.attendeeEmail}`,
      `Date of birth: ${registration.attendeeDob || "Not provided"}`,
      `Passport number: ${registration.passportNumber || "Not provided"}`,
      `Passport expiry: ${registration.passportExpiry || "Not provided"}`,
      `Phone: ${registration.phoneNumber || "Not provided"}`,
      `Attendee country: ${registration.attendeeCountry || "Not provided"}`,
      `Attendee address: ${registration.attendeeAddress || "Not provided"}`,
      "",
      `Conference: ${registration.conferenceTitle}`,
      `Ticket type: ${registration.ticketType}`,
      `Ticket fee: ${registration.currency.toUpperCase()} ${registration.ticketFee.toFixed(2)}`,
      `Amount paid: ${registration.currency.toUpperCase()} ${registration.amountPaid.toFixed(2)}`,
      `Venue: ${registration.venue || "TBA"}`,
      `Location: ${[registration.city, registration.country].filter(Boolean).join(", ") || "TBA"}`,
      `Dates: ${registration.startDate || "TBA"} to ${registration.endDate || "TBA"}`,
      `Paid at: ${registration.paidAt}`,
      `Stripe session: ${registration.stripeSessionId}`,
    ].join("\n"),
  };

  try {
    await transport.sendMail(message);
    console.log("Registration copy email sent to the configured notification address.");
  } catch (err) {
    console.error("Failed to send registration copy email:", err.message);
    throw err;
  }
}

async function sendPendingRegistrationEmails(registration) {
  const failures = [];
  let badgePdf;
  const getBadgePdf = async () => {
    if (!badgePdf) badgePdf = await createRegistrationBadgePdf(registration);
    return badgePdf;
  };

  if (await store.claimRegistrationEmail(registration.stripeSessionId, "attendee")) {
    try {
      await sendConfirmationEmail(registration, await getBadgePdf());
      await store.markRegistrationConfirmationAndBadgeSent(
        registration.stripeSessionId,
        BADGE_EMAIL_VERSION
      );
    } catch (err) {
      await store.releaseRegistrationEmailClaim(registration.stripeSessionId, "attendee");
      failures.push(err);
    }
  } else {
    const attendeeStatus = await store.getRegistrationEmailStatus(
      registration.stripeSessionId,
      "attendee"
    );
    if (attendeeStatus !== "sent") {
      failures.push(new Error("Attendee email delivery is already in progress."));
    } else {
      const badgeStatus = await store.getRegistrationEmailStatus(
        registration.stripeSessionId,
        "badge",
        BADGE_EMAIL_VERSION
      );
      if (badgeStatus !== "sent") {
        if (
          await store.claimRegistrationEmail(
            registration.stripeSessionId,
            "badge",
            BADGE_EMAIL_VERSION
          )
        ) {
          try {
            await sendRegistrationBadgeEmail(registration, await getBadgePdf());
            await store.markRegistrationEmailSent(
              registration.stripeSessionId,
              "badge",
              BADGE_EMAIL_VERSION
            );
          } catch (err) {
            await store.releaseRegistrationEmailClaim(
              registration.stripeSessionId,
              "badge",
              BADGE_EMAIL_VERSION
            );
            failures.push(err);
          }
        } else if (
          (await store.getRegistrationEmailStatus(
            registration.stripeSessionId,
            "badge",
            BADGE_EMAIL_VERSION
          )) !== "sent"
        ) {
          failures.push(new Error("Registration badge delivery is already in progress."));
        }
      }
    }
  }

  if (await store.claimRegistrationEmail(registration.stripeSessionId, "admin")) {
    try {
      await sendRegistrationCopyEmail(registration);
      await store.markRegistrationEmailSent(registration.stripeSessionId, "admin");
    } catch (err) {
      await store.releaseRegistrationEmailClaim(registration.stripeSessionId, "admin");
      failures.push(err);
    }
  } else if (
    (await store.getRegistrationEmailStatus(registration.stripeSessionId, "admin")) !== "sent"
  ) {
    failures.push(new Error("Admin email delivery is already in progress."));
  }

  if (failures.length) {
    for (const failure of failures) {
      console.error("Registration email delivery failed:", failure.message);
    }
    throw new AggregateError(failures, "One or more registration emails could not be delivered.");
  }
}

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

// The Stripe webhook needs the RAW request body to verify the signature,
// so it must be registered BEFORE express.json()/urlencoded() body parsers.
app.post(
  "/webhook/stripe",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    if (!stripe) {
      return res.status(503).json({ error: "Stripe is not configured" });
    }

    const sig = req.headers["stripe-signature"];
    let event;

    try {
      event = stripe.webhooks.constructEvent(
        req.body,
        sig,
        process.env.STRIPE_WEBHOOK_SECRET
      );
    } catch (err) {
      console.error("Webhook signature verification failed:", err.message);
      return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    if (event.type === "checkout.session.completed") {
      const session = event.data.object;
      let registrationTopic = session.metadata.registrationTopic || "";
      if (!registrationTopic) {
        try {
          const conference = await store.getConferenceById(session.metadata.conferenceId);
          registrationTopic = conference?.topics?.[0] || "";
        } catch (err) {
          console.error("Could not load registration topic:", err.message);
          return res.status(500).json({ error: "Could not load conference topic" });
        }
      }
      const registration = {
        conferenceId: session.metadata.conferenceId,
        conferenceTitle: session.metadata.conferenceTitle,
        registrationTopic,
        attendeeName: session.metadata.attendeeName,
        attendeeEmail: session.metadata.attendeeEmail,
        attendeeDob: session.metadata.attendeeDob || "",
        passportNumber: session.metadata.passportNumber || "",
        passportExpiry: session.metadata.passportExpiry || "",
        phoneNumber: session.metadata.phoneNumber || "",
        attendeeCountry: session.metadata.attendeeCountry || "",
        attendeeAddress: session.metadata.attendeeAddress || "",
        ticketType: session.metadata.ticketType,
        ticketFee: parseFloat(session.metadata.ticketFee) || 0,
        amountPaid: session.amount_total / 100,
        currency: session.currency,
        venue: session.metadata.venue || "",
        city: session.metadata.city || "",
        country: session.metadata.country || "",
        startDate: session.metadata.startDate || "",
        endDate: session.metadata.endDate || "",
        stripeSessionId: session.id,
        paidAt: new Date().toISOString(),
      };

      try {
        const savedRegistration = await store.addRegistration(registration);
        registration.registrationId = savedRegistration.registrationId;
        registration.registrationNumber = savedRegistration.registrationNumber;
        const verificationBaseUrl =
          process.env.BASE_URL || `${req.protocol}://${req.get("host")}`;
        registration.verificationUrl = new URL(
          `/registration/verify/${encodeURIComponent(savedRegistration.verificationToken)}`,
          verificationBaseUrl
        ).toString();
        if (savedRegistration.inserted) {
          console.log(
            `Registration recorded: ${session.metadata.attendeeEmail} -> ${session.metadata.conferenceTitle}`
          );
        } else {
          console.log("Registration already exists; checking for pending email delivery.");
        }
      } catch (err) {
        console.error("Failed to record Stripe registration:", err.message);
        return res.status(500).json({ error: "Could not record registration" });
      }

      try {
        await sendPendingRegistrationEmails(registration);
      } catch (err) {
        return res.status(500).json({ error: "Could not deliver registration emails" });
      }
    }

    res.json({ received: true });
  }
);

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
app.use("/images", express.static(path.join(__dirname, "images")));

app.use(
  session({
    secret: process.env.SESSION_SECRET || "dev-secret-change-me",
    resave: false,
    saveUninitialized: false,
    cookie: {
      maxAge: 1000 * 60 * 60 * 8, // 8 hours
      secure: process.env.NODE_ENV === "production",
    },
  })
);

app.use("/", publicRoutes);
app.use("/admin", adminRoutes);

app.use((err, req, res, next) => {
  console.error("Request failed:", err.message);
  if (res.headersSent) return next(err);
  res.status(500).send("Internal server error");
});

app.use((req, res) => {
  res.status(404).render("404");
});

async function startServer() {
  await store.initialize();

  app.listen(PORT, () => {
    console.log(`Conference Hub running at ${baseUrl}`);
    if (!process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SECRET_KEY.includes("xxxx")) {
      console.warn("⚠️  Stripe is not configured yet — set STRIPE_SECRET_KEY in .env");
    } else {
      const mode = getStripeMode(process.env.STRIPE_SECRET_KEY);
      console.log(`💳 Stripe is configured for ${mode} mode`);
      if (process.env.STRIPE_ACCOUNT_ID) {
        console.log(`🔗 Stripe connected account: ${process.env.STRIPE_ACCOUNT_ID}`);
      }
    }
  });
}

startServer().catch((err) => {
  console.error("MySQL initialization failed:", err.message);
  process.exitCode = 1;
});
