const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");
const store = require("../data/store");
const { requireAdmin } = require("../middleware/auth");

const uploadDir = path.join(__dirname, "../public/uploads");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}
const imageExtensions = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
};
const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, callback) => {
      callback(null, `${crypto.randomBytes(16).toString("hex")}${imageExtensions[file.mimetype] || ""}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    if (!imageExtensions[file.mimetype]) {
      return callback(new Error("Upload a JPEG, PNG, WebP, or GIF image."));
    }
    callback(null, true);
  },
});

const router = express.Router();

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function slugify(title) {
  return (
    title
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") +
    "-" +
    Math.random().toString(36).slice(2, 6)
  );
}

function parseCheckboxValue(value) {
  if (Array.isArray(value)) {
    return value.includes("on");
  }
  return value === "on";
}

function parseNumberInput(value, fallback) {
  const parsed = parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseIntegerInput(value, fallback) {
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseFocalPoint(value, fallback) {
  const match = /^(\d{1,3})%\s+(\d{1,3})%$/.exec((value || "").trim());
  if (!match || Number(match[1]) > 100 || Number(match[2]) > 100) return fallback;
  return `${Number(match[1])}% ${Number(match[2])}%`;
}

// --- Login / logout ---

router.get("/login", (req, res) => {
  if (req.session && req.session.isAdmin) return res.redirect("/admin");
  res.render("admin/login", { error: req.query.error });
});

router.post("/login", (req, res) => {
  const { username, password } = req.body;
  if (
    username === process.env.ADMIN_USERNAME &&
    password === process.env.ADMIN_PASSWORD
  ) {
    req.session.isAdmin = true;
    return res.redirect("/admin");
  }
  res.redirect("/admin/login?error=1");
});

router.post("/logout", (req, res) => {
  req.session.destroy(() => res.redirect("/admin/login"));
});

// --- Dashboard ---

router.get("/", requireAdmin, asyncRoute(async (req, res) => {
  const [conferences, registrations] = await Promise.all([
    store.getAllConferences(),
    store.getAllRegistrations(),
  ]);
  const heroSlides = await store.getHeroSlides();
  const stripeConfigured =
    !!process.env.STRIPE_SECRET_KEY &&
    !process.env.STRIPE_SECRET_KEY.includes("xxxx");

  res.render("admin/dashboard", {
    conferences,
    registrations,
    heroSlides,
    registrationCount: (id) => registrations.filter((r) => r.conferenceId === id).length,
    stripeConfigured,
    message: req.query.message || "",
    adminPage: "dashboard",
  });
}));

router.get("/conferences", requireAdmin, asyncRoute(async (req, res) => {
  const [conferences, registrations] = await Promise.all([
    store.getAllConferences(),
    store.getAllRegistrations(),
  ]);
  res.render("admin/conferences", {
    conferences,
    registrationCount: (id) => registrations.filter((registration) => registration.conferenceId === id).length,
    adminPage: "conferences",
  });
}));

router.get("/hero-slides", requireAdmin, asyncRoute(async (req, res) => {
  const heroSlides = await store.getHeroSlides();
  res.render("admin/hero-slides", {
    heroSlides,
    message: req.query.message || "",
    adminPage: "hero-slides",
  });
}));

router.post("/hero-slides/:id", requireAdmin, upload.single("heroImage"), asyncRoute(async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const slides = await store.getHeroSlides();
  const currentSlide = slides.find((slide) => slide.id === id);
  if (!currentSlide) return res.status(404).render("404");

  const imageUrl = req.file ? `/uploads/${req.file.filename}` : currentSlide.imageUrl;
  const altText = (req.body.altText || "").trim() || currentSlide.altText;
  const locationCaption = (req.body.locationCaption || "").trim() || currentSlide.locationCaption;
  const desktopFocalPoint = parseFocalPoint(
    req.body.desktopFocalPoint,
    currentSlide.desktopFocalPoint
  );
  const mobileFocalPoint = parseFocalPoint(
    req.body.mobileFocalPoint,
    currentSlide.mobileFocalPoint
  );

  await store.saveHeroSlide(id, {
    imageUrl,
    altText,
    locationCaption,
    desktopFocalPoint,
    mobileFocalPoint,
  });
  res.redirect("/admin/hero-slides?message=hero_slide_updated");
}));

router.get("/registrations", requireAdmin, asyncRoute(async (req, res) => {
  const registrations = await store.getAllRegistrations();
  res.render("admin/registrations", { registrations, adminPage: "registrations" });
}));

// --- Create ---

router.get("/conferences/new", requireAdmin, (req, res) => {
  res.render("admin/form", { conference: null, adminPage: "conferences" });
});

router.post("/conferences", requireAdmin, upload.single("conferenceImage"), asyncRoute(async (req, res) => {
  const body = req.body;
  const imageUrl = req.file ? `/uploads/${req.file.filename}` : body.imageUrl || "";
  const listenerFee = parseNumberInput(body.listenerFee, 1);
  const speakerFee = parseNumberInput(body.speakerFee, 1);
  const fee = parseNumberInput(body.fee, listenerFee || speakerFee || 1);

  const conference = {
    id: slugify(body.title || "conference"),
    title: body.title,
    description: body.description,
    topics: (body.topics || "")
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean),
    startDate: body.startDate,
    endDate: body.endDate,
    venue: body.venue,
    city: body.city,
    country: body.country,
    fee,
    listenerFee,
    speakerFee,
    currency: (body.currency || "usd").toLowerCase(),
    capacity: body.capacity ? parseIntegerInput(body.capacity, null) : null,
    registrationOpen: parseCheckboxValue(body.registrationOpen),
    imageUrl,
  };
  await store.saveConference(conference);
  res.redirect("/admin?message=conference_created");
}));

// --- Edit ---

router.get("/conferences/:id/edit", requireAdmin, asyncRoute(async (req, res) => {
  const conference = await store.getConferenceById(req.params.id);
  if (!conference) return res.status(404).render("404");
  res.render("admin/form", { conference, adminPage: "conferences" });
}));

router.post("/conferences/:id", requireAdmin, upload.single("conferenceImage"), asyncRoute(async (req, res) => {
  const existing = await store.getConferenceById(req.params.id);
  if (!existing) return res.status(404).render("404");

  const body = req.body;
  const imageUrl = req.file ? `/uploads/${req.file.filename}` : body.imageUrl || existing.imageUrl || "";
  const listenerFee = parseNumberInput(body.listenerFee, existing.listenerFee || 1);
  const speakerFee = parseNumberInput(body.speakerFee, existing.speakerFee || 1);
  const fee = parseNumberInput(body.fee, existing.fee || listenerFee || speakerFee || 1);

  const updated = {
    ...existing,
    title: body.title,
    description: body.description,
    topics: (body.topics || "")
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean),
    startDate: body.startDate,
    endDate: body.endDate,
    venue: body.venue,
    city: body.city,
    country: body.country,
    fee,
    listenerFee,
    speakerFee,
    currency: (body.currency || "usd").toLowerCase(),
    capacity: body.capacity ? parseIntegerInput(body.capacity, null) : null,
    registrationOpen: parseCheckboxValue(body.registrationOpen),
    imageUrl,
  };
  await store.saveConference(updated);
  res.redirect("/admin?message=conference_updated");
}));

// --- Delete ---

router.post("/conferences/:id/delete", requireAdmin, asyncRoute(async (req, res) => {
  await store.deleteConference(req.params.id);
  res.redirect("/admin");
}));

module.exports = router;
