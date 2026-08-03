require("dotenv").config();
const express = require("express");
const session = require("express-session");
const Stripe = require("stripe");
const path = require("path");

const store = require("./data/store");
const publicRoutes = require("./routes/public");
const adminRoutes = require("./routes/admin");
const { sendConfirmationEmail, sendContactEmail } = require("./lib/email");

const app = express();
const PORT = process.env.PORT || 3000;
const isProduction = process.env.NODE_ENV === "production";
const baseUrl = isProduction
  ? process.env.BASE_URL || `http://localhost:${PORT}`
  : process.env.BASE_URL_LOCAL || `http://localhost:${PORT}`;

// Required behind reverse proxies so secure session cookies are issued correctly.
app.set("trust proxy", 1);

let stripe = null;
if (process.env.STRIPE_SECRET_KEY && !process.env.STRIPE_SECRET_KEY.includes("xxxx")) {
  stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
}

function getStripeOptions() {
  return process.env.STRIPE_ACCOUNT_ID ? { stripeAccount: process.env.STRIPE_ACCOUNT_ID } : undefined;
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

      if (session.payment_status !== "paid") {
        return res.json({ received: true });
      }

      const existing = store.getAllRegistrations().find((r) => r.stripeSessionId === session.id);
      const registration = {
        conferenceId: session.metadata.conferenceId,
        conferenceTitle: session.metadata.conferenceTitle,
        attendeeName: session.metadata.attendeeName,
        attendeeEmail: session.metadata.attendeeEmail,
        ticketType: session.metadata.ticketType,
        ticketFee: parseFloat(session.metadata.ticketFee) || 0,
        amountPaid: session.amount_total / 100,
        currency: session.currency,
        venue: session.metadata.venue || "",
        city: session.metadata.city || "",
        country: session.metadata.attendeeCountry || session.metadata.country || "",
        attendeeCountry: session.metadata.attendeeCountry || "",
        attendeeDob: session.metadata.attendeeDob || "",
        passportNumber: session.metadata.passportNumber || "",
        passportExpiry: session.metadata.passportExpiry || "",
        phoneNumber: session.metadata.phoneNumber || "",
        attendeeAddress: session.metadata.attendeeAddress || "",
        startDate: session.metadata.startDate || "",
        endDate: session.metadata.endDate || "",
        stripeSessionId: session.id,
        paidAt: new Date().toISOString(),
      };

      const savedRegistration = store.saveRegistration(registration);
      console.log(
        `Registration recorded: ${session.metadata.attendeeEmail} -> ${session.metadata.conferenceTitle}`
      );

      if (!existing || !existing.emailSent) {
        const { sendAdminNotificationEmail } = require("./lib/email");
        const [applicantSent, adminSent] = await Promise.all([
          sendConfirmationEmail(savedRegistration),
          sendAdminNotificationEmail(savedRegistration),
        ]);
        if (applicantSent && adminSent) {
          store.saveRegistration({
            stripeSessionId: session.id,
            emailSent: true,
            emailSentAt: new Date().toISOString(),
          });
        }
      }
    }

    res.json({ received: true });
  }
);

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.use((req, res, next) => {
  const acceptsHtml = req.method === "GET" && (req.headers.accept || "").includes("text/html");

  if (acceptsHtml) {
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.set("Pragma", "no-cache");
    res.set("Expires", "0");
    res.set("Surrogate-Control", "no-store");
  }

  next();
});

app.post("/contact", async (req, res) => {
  const name = (req.body.name || "").trim();
  const email = (req.body.email || "").trim();
  const subject = (req.body.subject || "").trim();
  const message = (req.body.message || "").trim();

  if (!name || !email || !subject || !message) {
    return res.status(400).render("contact", { error: "Please complete all fields before sending your message." });
  }

  try {
    await sendContactEmail({ name, email, subject, message });
    res.render("contact", { success: true });
  } catch (err) {
    console.error("Failed to send contact message:", err.message);
    res.status(500).render("contact", { error: "We could not send your message right now. Please try again later." });
  }
});

app.use(
  session({
    secret: process.env.SESSION_SECRET || "dev-secret-change-me",
    resave: false,
    saveUninitialized: false,
    cookie: {
      maxAge: 1000 * 60 * 60 * 8, // 8 hours
      secure: process.env.NODE_ENV === "production" ? "auto" : false,
      sameSite: "lax",
      httpOnly: true,
    },
  })
);

app.use("/", publicRoutes);
app.use("/admin", adminRoutes);

app.use((req, res) => {
  res.status(404).render("404");
});

app.listen(PORT, () => {
  console.log(`Conference Hub running at ${baseUrl}`);
  if (!process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SECRET_KEY.includes("xxxx")) {
    console.warn("⚠️  Stripe is not configured yet — set STRIPE_SECRET_KEY in .env");
  } else {
    const mode = process.env.STRIPE_SECRET_KEY.startsWith("sk_live_") ? "live" : "test";
    console.log(`💳 Stripe is configured for ${mode} mode`);
    if (process.env.STRIPE_ACCOUNT_ID) {
      console.log(`🔗 Stripe connected account: ${process.env.STRIPE_ACCOUNT_ID}`);
    }
  }
});
