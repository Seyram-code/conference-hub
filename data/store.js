const fs = require("fs");
const path = require("path");

const CONFERENCES_FILE = path.join(__dirname, "conferences.json");
const REGISTRATIONS_FILE = path.join(__dirname, "registrations.json");

function readJson(file) {
  try {
    const raw = fs.readFileSync(file, "utf-8");
    return JSON.parse(raw || "[]");
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}

function writeJson(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf-8");
}

// --- Conferences ---

function getAllConferences() {
  return readJson(CONFERENCES_FILE).sort(
    (a, b) => new Date(a.startDate) - new Date(b.startDate)
  );
}

function getUpcomingConferences() {
  const today = new Date().toISOString().slice(0, 10);
  return getAllConferences().filter((c) => c.endDate >= today);
}

function getConferenceById(id) {
  return getAllConferences().find((c) => c.id === id);
}

function saveConference(conference) {
  const all = readJson(CONFERENCES_FILE);
  const idx = all.findIndex((c) => c.id === conference.id);
  if (idx === -1) {
    all.push(conference);
  } else {
    all[idx] = conference;
  }
  writeJson(CONFERENCES_FILE, all);
  return conference;
}

function deleteConference(id) {
  const all = readJson(CONFERENCES_FILE);
  const next = all.filter((c) => c.id !== id);
  if (next.length === all.length) return false;
  writeJson(CONFERENCES_FILE, next);
  return true;
}

function clearAllConferences() {
  writeJson(CONFERENCES_FILE, []);
  return true;
}

// --- Registrations (a simple append-only log, not a full database) ---

function addRegistration(registration) {
  const all = readJson(REGISTRATIONS_FILE);
  const withNumber = {
    ...registration,
    registrationNumber: registration.registrationNumber || generateRegistrationNumber(),
  };
  all.push(withNumber);
  writeJson(REGISTRATIONS_FILE, all);
  return withNumber;
}

function generateRegistrationNumber() {
  const prefix = "WVF";
  const randomPart = Math.random().toString(36).slice(2, 8).toUpperCase();
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return `${prefix}-${datePart}-${randomPart}`;
}

function mergeRegistration(existing, incoming) {
  const merged = { ...existing };
  const clearableFields = ["emailError", "emailSentAt"];

  Object.entries(incoming || {}).forEach(([key, value]) => {
    if (clearableFields.includes(key)) {
      merged[key] = value === undefined ? merged[key] : value;
      return;
    }
    if (value !== undefined && value !== null && value !== "") {
      merged[key] = value;
    }
  });
  return merged;
}

function saveRegistration(registration) {
  const all = readJson(REGISTRATIONS_FILE);
  const idx = all.findIndex(
    (item) => item.stripeSessionId && registration.stripeSessionId && item.stripeSessionId === registration.stripeSessionId
  );

  if (idx === -1) {
    const registrationWithNumber = {
      ...registration,
      registrationNumber: registration.registrationNumber || generateRegistrationNumber(),
    };
    all.push(registrationWithNumber);
    writeJson(REGISTRATIONS_FILE, all);
    return registrationWithNumber;
  }

  const existing = all[idx] || {};
  const updated = mergeRegistration(existing, registration);
  updated.registrationNumber = registration.registrationNumber || existing.registrationNumber || generateRegistrationNumber();

  all[idx] = updated;
  writeJson(REGISTRATIONS_FILE, all);
  return updated;
}

function getRegistrationsForConference(conferenceId) {
  return readJson(REGISTRATIONS_FILE).filter(
    (r) => r.conferenceId === conferenceId
  );
}

function getAllRegistrations() {
  return readJson(REGISTRATIONS_FILE);
}

function deleteRegistrationBySessionOrNumber(identifier) {
  const all = readJson(REGISTRATIONS_FILE);
  const next = all.filter(
    (r) => r.stripeSessionId !== identifier && r.registrationNumber !== identifier
  );
  if (next.length === all.length) return false;
  writeJson(REGISTRATIONS_FILE, next);
  return true;
}

function clearAllRegistrations() {
  writeJson(REGISTRATIONS_FILE, []);
  return true;
}

module.exports = {
  getAllConferences,
  getUpcomingConferences,
  getConferenceById,
  saveConference,
  deleteConference,
  addRegistration,
  saveRegistration,
  getRegistrationsForConference,
  getAllRegistrations,
  deleteRegistrationBySessionOrNumber,
  clearAllConferences,
  clearAllRegistrations,
};
