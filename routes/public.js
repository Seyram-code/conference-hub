const express = require("express");
const Stripe = require("stripe");
const store = require("../data/store");
const {
  countries,
  getDateAfter,
  getDateYearsBefore,
  isAfterDate,
  isAtLeastAgeOn,
  isSupportedCountry,
} = require("../lib/registration-validation");

const router = express.Router();

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}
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

router.get("/", asyncRoute(async (req, res) => {
  const [conferences, heroSlides] = await Promise.all([
    store.getUpcomingConferences(),
    store.getHeroSlides(),
  ]);
  res.render("index", { conferences, heroSlides });
}));

router.get("/faq", (req, res) => {
  res.render("faq");
});

router.get("/registration/verify/:token", asyncRoute(async (req, res) => {
  const registration = await store.getRegistrationByVerificationToken(req.params.token);
  if (!registration) return res.status(404).render("404");
  res.set({
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
  });
  res.render("registration-verified", { registration });
}));

router.get("/uploads/:filename", asyncRoute(async (req, res, next) => {
  const image = await store.getUploadedImage(req.params.filename);
  if (!image) return next();
  res.set({
    "Content-Type": image.contentType,
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  });
  res.send(image.imageData);
}));

router.get("/conferences/:id", asyncRoute(async (req, res) => {
  const conference = await store.getConferenceById(req.params.id);
  if (!conference) return res.status(404).render("404");
  const registrationDate = new Date().toISOString().slice(0, 10);
  res.render("conference", {
    conference,
    error: req.query.error,
    countries,
    dobMax: getDateYearsBefore(registrationDate, 18),
    passportExpiryMin: getDateAfter(registrationDate),
  });
}));

// Kick off a Stripe Checkout session for a conference registration
router.post("/conferences/:id/register", asyncRoute(async (req, res) => {
  const conference = await store.getConferenceById(req.params.id);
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
  const registrationTopic = Array.isArray(conference.topics)
    ? conference.topics[0]
    : String(conference.topics || "").split(",")[0];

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

  const registrationDate = new Date().toISOString().slice(0, 10);
  if (!isAtLeastAgeOn(attendeeDob, registrationDate)) {
    return res.redirect(`/conferences/${conference.id}?error=invalid_dob`);
  }
  if (!isAfterDate(passportExpiry, registrationDate)) {
    return res.redirect(`/conferences/${conference.id}?error=invalid_passport_expiry`);
  }
  if (!isSupportedCountry(attendeeCountry)) {
    return res.redirect(`/conferences/${conference.id}?error=invalid_country`);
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
          registrationTopic,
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

    res.redirect(303, session.url);
  } catch (err) {
    console.error("Stripe checkout session error:", err.message);
    res.redirect(`/conferences/${conference.id}?error=payment_failed`);
  }
}));

router.get("/success", asyncRoute(async (req, res) => {
  const sessionId = req.query.session_id;
  let session = null;
  try {
    if (sessionId && process.env.STRIPE_SECRET_KEY && !process.env.STRIPE_SECRET_KEY.includes("xxxx")) {
      session = await stripe.checkout.sessions.retrieve(sessionId, getStripeOptions());
    }
  } catch (err) {
    console.error("Could not retrieve checkout session:", err.message);
  }
  res.render("success", { session });
}));

router.get("/cancel", (req, res) => {
  res.render("cancel");
});

module.exports = router;
