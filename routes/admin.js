const express = require("express");
const fs = require("fs");
const path = require("path");
const multer = require("multer");
let sharp;
try {
  sharp = require("sharp");
} catch (error) {
  sharp = null;
  console.warn("sharp image processing disabled:", error.message);
}
const store = require("../data/store");
const { requireAdmin, setAdminCookie, clearAdminCookie } = require("../middleware/auth");

const uploadDir = path.join(__dirname, "../public/uploads");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
});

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

function makeUploadFilename(suffix = "") {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${suffix}.webp`;
}

async function processUploadedConferenceImage(fileBuffer) {
  if (!sharp) {
    throw new Error("Image processing dependency unavailable");
  }

  const fullName = makeUploadFilename();
  const thumbName = makeUploadFilename("-thumb");

  const fullPath = path.join(uploadDir, fullName);
  const thumbPath = path.join(uploadDir, thumbName);

  await sharp(fileBuffer)
    .rotate()
    .resize({ width: 1400, withoutEnlargement: true })
    .webp({ quality: 76 })
    .toFile(fullPath);

  await sharp(fileBuffer)
    .rotate()
    .resize({ width: 640, height: 420, fit: "cover" })
    .webp({ quality: 70 })
    .toFile(thumbPath);

  return {
    imageUrl: `/uploads/${fullName}`,
    imageThumbUrl: `/uploads/${thumbName}`,
  };
}

function buildDraftConference(body, existing = null, imageUrl = "", imageThumbUrl = "") {
  const listenerFee = parseNumberInput(body.listenerFee, existing?.listenerFee || 1);
  const speakerFee = parseNumberInput(body.speakerFee, existing?.speakerFee || 1);
  const fee = parseNumberInput(body.fee, existing?.fee || listenerFee || speakerFee || 1);

  return {
    ...(existing || {}),
    title: body.title || "",
    description: body.description || "",
    topics: (body.topics || "")
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean),
    startDate: body.startDate || "",
    endDate: body.endDate || "",
    venue: body.venue || "",
    city: body.city || "",
    country: body.country || "",
    fee,
    listenerFee,
    speakerFee,
    currency: (body.currency || existing?.currency || "usd").toLowerCase(),
    capacity: body.capacity ? parseIntegerInput(body.capacity, null) : null,
    registrationDeadline: body.registrationDeadline || "",
    registrationOpen: parseCheckboxValue(body.registrationOpen),
    imageUrl: imageUrl || existing?.imageUrl || "",
    imageThumbUrl: imageThumbUrl || existing?.imageThumbUrl || imageUrl || existing?.imageUrl || "",
  };
}

function validateConferenceDates(conference) {
  if (conference.startDate && conference.endDate && conference.endDate < conference.startDate) {
    return "Conference end date cannot be before the start date.";
  }

  if (
    conference.registrationDeadline &&
    conference.startDate &&
    conference.registrationDeadline > conference.startDate
  ) {
    return "Registration deadline cannot be after the conference start date.";
  }

  return "";
}

// --- Login / logout ---

router.get("/login", (req, res) => {
  if (req.session && req.session.isAdmin) return res.redirect("/admin");
  res.render("admin/login", { error: req.query.error });
});

router.post("/login", (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "").trim();
  if (
    username === process.env.ADMIN_USERNAME &&
    password === process.env.ADMIN_PASSWORD
  ) {
    req.session.isAdmin = true;
    setAdminCookie(res);
    return res.redirect("/admin");
  }
  res.redirect("/admin/login?error=1");
});

router.post("/logout", (req, res) => {
  clearAdminCookie(res);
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
  res.render("admin/registrations", {
    registrations,
    message: req.query.message || "",
  });
});

router.post("/registrations/:identifier/delete", requireAdmin, (req, res) => {
  const removed = store.deleteRegistrationBySessionOrNumber(req.params.identifier);
  return res.redirect(`/admin/registrations${removed ? "?message=registration_deleted" : ""}`);
});

// --- Create ---

router.get("/conferences/new", requireAdmin, (req, res) => {
  res.render("admin/form", { conference: null, error: "" });
});

router.post("/conferences", requireAdmin, upload.single("conferenceImage"), async (req, res) => {
  const body = req.body;
  let imageUrl = body.imageUrl || "";
  let imageThumbUrl = body.imageUrl || "";

  if (req.file && req.file.buffer) {
    try {
      const processed = await processUploadedConferenceImage(req.file.buffer);
      imageUrl = processed.imageUrl;
      imageThumbUrl = processed.imageThumbUrl;
    } catch (err) {
      const conference = buildDraftConference(body, null, imageUrl, imageThumbUrl);
      conference.id = slugify(body.title || "conference");
      return res.status(400).render("admin/form", {
        conference,
        error: "Image processing failed. Please upload a valid image file.",
      });
    }
  }

  const conference = buildDraftConference(body, null, imageUrl, imageThumbUrl);
  conference.id = slugify(body.title || "conference");

  const dateError = validateConferenceDates(conference);
  if (dateError) {
    return res.status(400).render("admin/form", { conference, error: dateError });
  }

  store.saveConference(conference);
  res.redirect("/admin?message=conference_created");
});

// --- Edit ---

router.get("/conferences/:id/edit", requireAdmin, (req, res) => {
  const conference = store.getConferenceById(req.params.id);
  if (!conference) return res.status(404).render("404");
  res.render("admin/form", { conference, error: "" });
});

router.post("/conferences/:id", requireAdmin, upload.single("conferenceImage"), async (req, res) => {
  const existing = store.getConferenceById(req.params.id);
  if (!existing) return res.status(404).render("404");

  const body = req.body;
  let imageUrl = body.imageUrl || existing.imageUrl || "";
  let imageThumbUrl = body.imageUrl || existing.imageThumbUrl || existing.imageUrl || "";

  if (req.file && req.file.buffer) {
    try {
      const processed = await processUploadedConferenceImage(req.file.buffer);
      imageUrl = processed.imageUrl;
      imageThumbUrl = processed.imageThumbUrl;
    } catch (err) {
      const conference = buildDraftConference(body, existing, imageUrl, imageThumbUrl);
      return res.status(400).render("admin/form", {
        conference,
        error: "Image processing failed. Please upload a valid image file.",
      });
    }
  }

  const updated = buildDraftConference(body, existing, imageUrl, imageThumbUrl);

  const dateError = validateConferenceDates(updated);
  if (dateError) {
    return res.status(400).render("admin/form", { conference: updated, error: dateError });
  }

  store.saveConference(updated);
  res.redirect("/admin?message=conference_updated");
});

// --- Delete ---

router.post("/conferences/:id/delete", requireAdmin, (req, res) => {
  const removed = store.deleteConference(req.params.id);
  res.redirect(`/admin?message=${removed ? "conference_deleted" : "conference_not_found"}`);
});

router.post("/conferences/clear", requireAdmin, (req, res) => {
  store.clearAllConferences();
  res.redirect("/admin?message=conferences_cleared");
});

module.exports = router;
