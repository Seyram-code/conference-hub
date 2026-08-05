require("dotenv").config();
const express = require("express");
const session = require("express-session");
const Stripe = require("stripe");
const path = require("path");

const store = require("./data/store");
const publicRoutes = require("./routes/public");
const adminRoutes = require("./routes/admin");
const { sendConfirmationEmail, sendContactEmail, sendAdminNotificationEmail } = require("./lib/email");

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
      console.error("Stripe is not configured; webhook ignored.");
      return res.status(500).send("Stripe not configured");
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

    try {
      if (event.type === "checkout.session.completed") {
        const checkoutSession = event.data.object;

        if (checkoutSession.payment_status !== "paid") {
          return res.json({ received: true });
        }

        const existing = store.getAllRegistrations().find(
          (r) => r.stripeSessionId === checkoutSession.id
        );

        const registration = {
          conferenceId: checkoutSession.metadata.conferenceId,
          conferenceTitle: checkoutSession.metadata.conferenceTitle,
          attendeeName: checkoutSession.metadata.attendeeName,
          attendeeEmail: checkoutSession.metadata.attendeeEmail,
          ticketType: checkoutSession.metadata.ticketType,
          ticketFee: parseFloat(checkoutSession.metadata.ticketFee) || 0,
          amountPaid: checkoutSession.amount_total / 100,
          currency: checkoutSession.currency,
          venue: checkoutSession.metadata.venue || "",
          city: checkoutSession.metadata.city || "",
          country: checkoutSession.metadata.attendeeCountry || checkoutSession.metadata.country || "",
          attendeeCountry: checkoutSession.metadata.attendeeCountry || "",
          attendeeDob: checkoutSession.metadata.attendeeDob || "",
          passportNumber: checkoutSession.metadata.passportNumber || "",
          passportExpiry: checkoutSession.metadata.passportExpiry || "",
          phoneNumber: checkoutSession.metadata.phoneNumber || "",
          attendeeAddress: checkoutSession.metadata.attendeeAddress || "",
          startDate: checkoutSession.metadata.startDate || "",
          endDate: checkoutSession.metadata.endDate || "",
          stripeSessionId: checkoutSession.id,
          paidAt: new Date().toISOString(),
        };

        const savedRegistration = store.saveRegistration(registration);
        console.log(
          `Registration recorded: ${checkoutSession.metadata.attendeeEmail} -> ${checkoutSession.metadata.conferenceTitle}`
        );

        if (!existing || !existing.emailSent) {
          store.saveRegistration({
            stripeSessionId: checkoutSession.id,
            emailStatus: "pending",
          });

          let applicantSent = false;
          let adminSent = false;
          let emailError = null;

          try {
            await sendConfirmationEmail(savedRegistration);
            applicantSent = true;
          } catch (err) {
            console.error("Failed to send applicant confirmation email:", err.message);
            emailError = `Applicant email failed: ${err.message}`;
          }

          try {
            await sendAdminNotificationEmail(savedRegistration);
            adminSent = true;
          } catch (err) {
            console.error("Failed to send admin notification email:", err.message);
            emailError = emailError
              ? `${emailError}; Admin email failed: ${err.message}`
              : `Admin email failed: ${err.message}`;
          }

          store.saveRegistration({
            stripeSessionId: checkoutSession.id,
            emailSent: applicantSent && adminSent,
            emailStatus: applicantSent && adminSent ? "sent" : "failed",
            emailSentAt: applicantSent && adminSent ? new Date().toISOString() : null,
            emailError: emailError,
          });
        }
      }

      res.json({ received: true });
    } catch (err) {
      console.error("Webhook processing error:", err);
      res.status(200).json({ received: true, error: err.message });
    }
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
