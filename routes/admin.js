const express = require("express");
const fs = require("fs");
const path = require("path");
const multer = require("multer");
const store = require("../data/store");
const { requireAdmin } = require("../middleware/auth");

const uploadDir = path.join(__dirname, "../public/uploads");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}
const upload = multer({ dest: uploadDir });

const router = express.Router();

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

router.get("/", requireAdmin, (req, res) => {
  const conferences = store.getAllConferences();
  const registrations = store.getAllRegistrations();
  const stripeConfigured =
    !!process.env.STRIPE_SECRET_KEY &&
    !process.env.STRIPE_SECRET_KEY.includes("xxxx");

  res.render("admin/dashboard", {
    conferences,
    registrations,
    registrationCount: (id) => registrations.filter((r) => r.conferenceId === id).length,
    stripeConfigured,
    message: req.query.message || "",
  });
});

router.get("/registrations", requireAdmin, (req, res) => {
  const registrations = store.getAllRegistrations();
  res.render("admin/registrations", { registrations });
});

// --- Create ---

router.get("/conferences/new", requireAdmin, (req, res) => {
  res.render("admin/form", { conference: null });
});

router.post("/conferences", requireAdmin, upload.single("conferenceImage"), (req, res) => {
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
  store.saveConference(conference);
  res.redirect("/admin?message=conference_created");
});

// --- Edit ---

router.get("/conferences/:id/edit", requireAdmin, (req, res) => {
  const conference = store.getConferenceById(req.params.id);
  if (!conference) return res.status(404).render("404");
  res.render("admin/form", { conference });
});

router.post("/conferences/:id", requireAdmin, upload.single("conferenceImage"), (req, res) => {
  const existing = store.getConferenceById(req.params.id);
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
  store.saveConference(updated);
  res.redirect("/admin?message=conference_updated");
});

// --- Delete ---

router.post("/conferences/:id/delete", requireAdmin, (req, res) => {
  store.deleteConference(req.params.id);
  res.redirect("/admin");
});

module.exports = router;
