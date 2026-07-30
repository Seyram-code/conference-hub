const express = require("express");
const Stripe = require("stripe");
const QRCode = require("qrcode");
const store = require("../data/store");

const router = express.Router();
let stripe = null;
if (process.env.STRIPE_SECRET_KEY && !process.env.STRIPE_SECRET_KEY.includes("xxxx")) {
  stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
}

function getStripeOptions() {
  const accountId = process.env.STRIPE_ACCOUNT_ID;
  if (!accountId || accountId === "acct_...") {
    return undefined;
  }
  return { stripeAccount: accountId };
}

router.get("/", (req, res) => {
  const conferences = store.getUpcomingConferences();
  res.render("index", { conferences });
});

router.get("/conferences/:id", (req, res) => {
  const conference = store.getConferenceById(req.params.id);
  if (!conference) return res.status(404).render("404");
  res.render("conference", { conference, error: req.query.error });
});

router.get("/contact", (req, res) => {
  res.render("contact");
});

// Kick off a Stripe Checkout session for a conference registration
router.post("/conferences/:id/register", async (req, res) => {
  const conference = store.getConferenceById(req.params.id);
  if (!conference) return res.status(404).render("404");

  if (!conference.registrationOpen) {
    return res.redirect(`/conferences/${conference.id}?error=closed`);
  }

  if (!stripe) {
    return res.redirect(`/conferences/${conference.id}?error=stripe_not_configured`);
  }

  const attendeeName = (req.body.name || "").trim();
  const attendeeEmail = (req.body.email || "").trim();
  const ticketType = (req.body.ticketType || "listener").trim().toLowerCase();
  const attendeeDob = (req.body.dob || "").trim();
  const passportNumber = (req.body.passportNumber || "").trim();
  const passportExpiry = (req.body.passportExpiry || "").trim();
  const phoneNumber = (req.body.phoneNumber || "").trim();
  const attendeeCountry = (req.body.country || "").trim();
  const attendeeAddress = (req.body.address || "").trim();

  const ticketFee =
    ticketType === "speaker"
      ? conference.speakerFee || conference.fee
      : conference.listenerFee || conference.fee;

  if (
    !attendeeName ||
    !attendeeEmail ||
    !attendeeDob ||
    !passportNumber ||
    !passportExpiry ||
    !phoneNumber ||
    !attendeeCountry ||
    !attendeeAddress
  ) {
    return res.redirect(`/conferences/${conference.id}?error=missing_details`);
  }

  if (!ticketFee || ticketFee <= 0) {
    return res.redirect(`/conferences/${conference.id}?error=payment_failed`);
  }

  try {
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        payment_method_types: ["card"],
        customer_email: attendeeEmail,
        payment_intent_data: {
          receipt_email: attendeeEmail,
        },
        line_items: [
          {
            price_data: {
              currency: conference.currency || "usd",
              unit_amount: Math.round(ticketFee * 100),
              product_data: {
                name: `Registration: ${conference.title} (${ticketType})`,
                description: `${ticketType.charAt(0).toUpperCase() + ticketType.slice(1)} pass for ${conference.venue}, ${conference.city}`,
              },
            },
            quantity: 1,
          },
        ],
        metadata: {
          conferenceId: conference.id,
          conferenceTitle: conference.title,
          ticketType,
          ticketFee: ticketFee.toString(),
          attendeeName,
          attendeeEmail,
          attendeeDob,
          passportNumber,
          passportExpiry,
          phoneNumber,
          attendeeCountry,
          attendeeAddress,
          venue: conference.venue,
          city: conference.city,
          country: conference.country,
          startDate: conference.startDate,
          endDate: conference.endDate,
        },
        success_url: `${process.env.BASE_URL || "http://localhost:3000"}/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${process.env.BASE_URL || "http://localhost:3000"}/conferences/${conference.id}?error=cancelled`,
      },
      getStripeOptions()
    );

    const registrationRecord = {
      conferenceId: conference.id,
      conferenceTitle: conference.title,
      attendeeName,
      attendeeEmail,
      ticketType,
      ticketFee,
      amountPaid: ticketFee,
      currency: conference.currency || "usd",
      venue: conference.venue,
      city: conference.city,
      country: attendeeCountry || conference.country,
      attendeeCountry,
      attendeeDob,
      passportNumber,
      passportExpiry,
      phoneNumber,
      attendeeAddress,
      startDate: conference.startDate,
      endDate: conference.endDate,
      stripeSessionId: session.id,
      paidAt: new Date().toISOString(),
    };

    store.saveRegistration(registrationRecord);
    res.redirect(303, session.url);
  } catch (err) {
    console.error("Stripe checkout session error:", err.message);
    res.redirect(`/conferences/${conference.id}?error=payment_failed`);
  }
});

router.get("/success", async (req, res) => {
  const sessionId = req.query.session_id;
  let session = null;
  try {
    if (sessionId && process.env.STRIPE_SECRET_KEY && !process.env.STRIPE_SECRET_KEY.includes("xxxx")) {
      session = await stripe.checkout.sessions.retrieve(sessionId, getStripeOptions());
    }
  } catch (err) {
    console.error("Could not retrieve checkout session:", err.message);
  }
  const registration = sessionId ? store.getAllRegistrations().find((r) => r.stripeSessionId === sessionId) : null;
  const baseUrl = process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
  const badgeUrl = registration ? `${baseUrl}/registration/${registration.registrationNumber}` : null;
  res.render("success", { session, registration, badgeUrl });
});

router.get("/cancel", (req, res) => {
  res.render("cancel");
});

router.get("/registration/:number", async (req, res) => {
  const all = store.getAllRegistrations();
  const reg = all.find((r) => r.registrationNumber === req.params.number);
  if (!reg) return res.status(404).render("404");

  const baseUrl = process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
  const badgeUrl = `${baseUrl}/registration/${reg.registrationNumber}`;
  const qrDataUrl = await QRCode.toDataURL(badgeUrl, { width: 200, margin: 2 });

  res.render("badge", { reg, qrDataUrl });
});

module.exports = router;
