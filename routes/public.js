const express = require("express");
const Stripe = require("stripe");
const QRCode = require("qrcode");
const store = require("../data/store");
const { sendConfirmationEmail, sendAdminNotificationEmail } = require("../lib/email");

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

function siteUrl(pathname = "") {
  const isProduction = process.env.NODE_ENV === "production";
  const localBase = `http://localhost:${process.env.PORT || 3000}`;
  const base = isProduction
    ? process.env.BASE_URL || localBase
    : process.env.BASE_URL_LOCAL || localBase;
  return new URL(pathname, base).toString();
}

function buildWebsiteStructuredData() {
  return {
    "@context": "https://schema.org",
    "@type": ["Organization", "WebSite"],
    name: "World Vision Forum Inc.",
    url: siteUrl("/"),
    logo: siteUrl("/images/world-vision-forum-logo.svg"),
    image: siteUrl("/images/world-vision-forum-logo.svg"),
    description:
      "World Vision Forum Inc. hosts global conferences, registrations, FAQs, and contact information.",
  };
}

function buildConferenceSearchDescription(conference) {
  const topics = Array.isArray(conference.topics) && conference.topics.length > 0
    ? conference.topics.join(", ")
    : "leadership, innovation, and professional networking";

  return `${conference.title} is a World Vision Forum Inc. conference in ${conference.city}, ${conference.country} taking place from ${conference.startDate} to ${conference.endDate}. View the agenda, venue, registration details, ticket fees, and attendee information for this ${topics} event.`;
}

function buildEventStructuredData(conference) {
  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name: conference.title,
    description: buildConferenceSearchDescription(conference),
    startDate: `${conference.startDate}T09:00:00Z`,
    endDate: `${conference.endDate}T18:00:00Z`,
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    eventStatus: "https://schema.org/EventScheduled",
    location: {
      "@type": "Place",
      name: conference.venue,
      address: {
        "@type": "PostalAddress",
        addressLocality: conference.city,
        addressCountry: conference.country,
      },
    },
    organizer: {
      "@type": "Organization",
      name: "World Vision Forum Inc.",
      url: siteUrl("/"),
    },
    offers: {
      "@type": "Offer",
      url: siteUrl(`/conferences/${conference.id}`),
      priceCurrency: (conference.currency || "usd").toUpperCase(),
      price: conference.fee,
      availability: conference.registrationOpen
        ? "https://schema.org/InStock"
        : "https://schema.org/SoldOut",
    },
  };
}

function isRegistrationDeadlinePassed(conference, now = new Date()) {
  if (!conference.registrationDeadline) return false;
  const deadline = new Date(`${conference.registrationDeadline}T23:59:59`);
  return now > deadline;
}

function isConferenceRegistrationAvailable(conference, now = new Date()) {
  return Boolean(conference.registrationOpen) && !isRegistrationDeadlinePassed(conference, now);
}

function withRegistrationState(conference, now = new Date()) {
  const deadlinePassed = isRegistrationDeadlinePassed(conference, now);
  return {
    ...conference,
    registrationOpen: isConferenceRegistrationAvailable(conference, now),
    registrationClosedReason: deadlinePassed ? "deadline" : conference.registrationOpen ? "" : "manual",
  };
}

function buildRegistrationFromStripeSession(session) {
  return {
    conferenceId: session.metadata.conferenceId,
    conferenceTitle: session.metadata.conferenceTitle,
    attendeeName: session.metadata.attendeeName,
    attendeeEmail: session.metadata.attendeeEmail,
    ticketType: session.metadata.ticketType,
    ticketFee: parseFloat(session.metadata.ticketFee) || 0,
    amountPaid: (session.amount_total || 0) / 100,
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
}

function getUpcomingConferencesWithState() {
  return store.getUpcomingConferences().map((conference) => withRegistrationState(conference));
}

router.get("/", (req, res) => {
  const conferences = getUpcomingConferencesWithState();
  res.render("index", {
    conferences,
    pageTitle: "World Vision Forum Inc. — Upcoming conferences & events",
    pageDescription:
      "World Vision Forum Inc. hosts global conferences on leadership, advocacy, innovation, and impact. Explore upcoming events, dates, fees, and registration.",
    pageCanonical: siteUrl("/"),
    pageType: "website",
    pageImage: siteUrl("/images/world-vision-forum-logo.svg"),
    structuredData: buildWebsiteStructuredData(),
  });
});

router.get("/conferences", (req, res) => {
  const conferences = getUpcomingConferencesWithState();
  res.render("conferences", {
    conferences,
    pageTitle: "Conferences — World Vision Forum Inc.",
    pageDescription:
      "Browse all upcoming World Vision Forum Inc. conferences with dates, venues, registration status, and ticket fees.",
    pageCanonical: siteUrl("/conferences"),
    pageType: "website",
  });
});

router.get("/conferences/:id", (req, res) => {
  const conferenceRaw = store.getConferenceById(req.params.id);
  if (!conferenceRaw) return res.status(404).render("404");
  const conference = withRegistrationState(conferenceRaw);
  res.render("conference", {
    conference,
    error: req.query.error,
    pageTitle: `${conference.title} — World Vision Forum Inc.`,
    pageDescription: buildConferenceSearchDescription(conference),
    pageCanonical: siteUrl(`/conferences/${conference.id}`),
    pageType: "event",
    pageImage: conference.imageUrl || undefined,
    structuredData: buildEventStructuredData(conference),
  });
});

router.get("/contact", (req, res) => {
  res.render("contact", {
    pageTitle: "Contact Us — World Vision Forum Inc.",
    pageDescription:
      "Contact World Vision Forum Inc. for attendee support, speaking opportunities, partnerships, and conference inquiries.",
    pageCanonical: siteUrl("/contact"),
    pageType: "website",
  });
});

router.get("/faq", (req, res) => {
  res.render("faq", {
    pageTitle: "FAQ — World Vision Forum Inc.",
    pageDescription:
      "Find answers about conference registration, payments, badges, invitation letters, and attendee support.",
    pageCanonical: siteUrl("/faq"),
    pageType: "website",
  });
});

router.get("/robots.txt", (req, res) => {
  res.type("text/plain").send(`User-agent: *
Allow: /
Disallow: /admin
Disallow: /webhook

Sitemap: ${siteUrl("/sitemap.xml")}
`);
});

router.get("/sitemap.xml", (req, res) => {
  const conferences = store.getAllConferences();
  const urls = [
    siteUrl("/"),
    siteUrl("/conferences"),
    siteUrl("/faq"),
    siteUrl("/contact"),
    ...conferences.map((conference) => siteUrl(`/conferences/${conference.id}`)),
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((url) => `  <url><loc>${url}</loc><changefreq>weekly</changefreq><priority>${url.endsWith("/") ? "1.0" : "0.8"}</priority></url>`).join("\n")}
</urlset>`;

  res.type("application/xml").send(xml);
});

// Kick off a Stripe Checkout session for a conference registration
router.post("/conferences/:id/register", async (req, res) => {
  const conferenceRaw = store.getConferenceById(req.params.id);
  if (!conferenceRaw) return res.status(404).render("404");
  const conference = withRegistrationState(conferenceRaw);

  if (!conference.registrationOpen) {
    if (conference.registrationClosedReason === "deadline") {
      return res.redirect(`/conferences/${conference.id}?error=deadline`);
    }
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

  const rawTicketFee =
    ticketType === "speaker"
      ? conference.speakerFee ?? conference.fee
      : conference.listenerFee ?? conference.fee;
  const ticketFee = Number(rawTicketFee);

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

  if (!Number.isFinite(ticketFee) || ticketFee <= 0) {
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
        success_url: siteUrl(`/success?session_id={CHECKOUT_SESSION_ID}`),
        cancel_url: siteUrl(`/conferences/${conference.id}?error=cancelled`),
      },
      getStripeOptions()
    );

    res.redirect(303, session.url);
  } catch (err) {
    console.error("Stripe checkout session error:", err.message);
    res.redirect(`/conferences/${conference.id}?error=payment_failed`);
  }
});

router.get("/success", async (req, res) => {
  const sessionId = req.query.session_id;
  let session = null;
  let emailStatus = "pending";
  let emailError = null;

  try {
    if (sessionId && process.env.STRIPE_SECRET_KEY && !process.env.STRIPE_SECRET_KEY.includes("xxxx")) {
      session = await stripe.checkout.sessions.retrieve(sessionId, getStripeOptions());
    }
  } catch (err) {
    console.error("Could not retrieve checkout session:", err.message);
  }
  let registration = sessionId ? store.getAllRegistrations().find((r) => r.stripeSessionId === sessionId) : null;

  if (session && session.payment_status === "paid" && !registration) {
    registration = store.saveRegistration(buildRegistrationFromStripeSession(session));
  }

  if (registration) {
    // Prefer explicit status from store
    if (registration.emailStatus) {
      emailStatus = registration.emailStatus; // pending | sent | failed
    } else if (registration.emailSent) {
      emailStatus = "sent";
    }

    if (emailStatus === "failed") {
      emailError = registration.emailError || "Email delivery failed.";
    }
  }

  if (
    session &&
    session.payment_status === "paid" &&
    registration &&
    !registration.emailSent &&
    emailStatus === "pending"
  ) {
    let applicantSent = false;
    let adminSent = false;
    let combinedError = null;

    try {
      await sendConfirmationEmail(registration);
      applicantSent = true;
    } catch (err) {
      console.error("Success page: applicant email failed:", err.message);
      combinedError = `Applicant email failed: ${err.message}`;
    }

    try {
      await sendAdminNotificationEmail(registration);
      adminSent = true;
    } catch (err) {
      console.error("Success page: admin email failed:", err.message);
      combinedError = combinedError
        ? `${combinedError}; Admin email failed: ${err.message}`
        : `Admin email failed: ${err.message}`;
    }

    registration = store.saveRegistration({
      stripeSessionId: registration.stripeSessionId,
      emailSent: applicantSent && adminSent,
      emailStatus: applicantSent && adminSent ? "sent" : "failed",
      emailSentAt: applicantSent && adminSent ? new Date().toISOString() : null,
      emailError: combinedError,
    });

    emailStatus = registration.emailStatus || "pending";
    emailError = registration.emailError || null;
  }

  const badgeUrl = registration ? siteUrl(`/registration/${registration.registrationNumber}`) : null;

  res.render("success", {
    session,
    registration,
    badgeUrl,
    emailStatus,
    emailError,
    shouldAutoRefresh: emailStatus === "pending",
    pageTitle: "Registration confirmed — World Vision Forum Inc.",
    pageDescription: "Your conference registration is confirmed.",
    pageCanonical: siteUrl("/success"),
    pageRobots: "noindex,nofollow",
  });
});

router.get("/cancel", (req, res) => {
  res.render("cancel", {
    pageTitle: "Checkout cancelled — World Vision Forum Inc.",
    pageDescription:
      "Your conference checkout was cancelled and no charge was made.",
    pageCanonical: siteUrl("/cancel"),
    pageRobots: "noindex,nofollow",
  });
});

router.get("/registration/:number", async (req, res) => {
  const all = store.getAllRegistrations();
  const reg = all.find((r) => r.registrationNumber === req.params.number);
  if (!reg) return res.status(404).render("404");

  const baseUrl = process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
  const badgeUrl = `${baseUrl}/registration/${reg.registrationNumber}`;
  const qrDataUrl = await QRCode.toDataURL(badgeUrl, { width: 200, margin: 2 });

  res.render("badge", {
    reg,
    qrDataUrl,
    pageTitle: `Badge ${reg.registrationNumber} — World Vision Forum Inc.`,
    pageDescription: "Conference registration badge and QR code.",
    pageCanonical: siteUrl(`/registration/${reg.registrationNumber}`),
    pageRobots: "noindex,nofollow",
  });
});

module.exports = router;
