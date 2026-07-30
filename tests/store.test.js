const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const store = require("../data/store");

const registrationsFile = path.join(__dirname, "..", "data", "registrations.json");
const backup = fs.existsSync(registrationsFile) ? fs.readFileSync(registrationsFile, "utf8") : "[]";

test("saveRegistration stores a new registration and updates duplicates by stripe session", () => {
  fs.writeFileSync(registrationsFile, "[]", "utf8");

  const first = {
    conferenceId: "conf-1",
    conferenceTitle: "Global Summit",
    attendeeName: "Ada",
    attendeeEmail: "ada@example.com",
    ticketType: "listener",
    stripeSessionId: "cs_123",
    amountPaid: 25,
    currency: "usd",
  };

  const saved = store.saveRegistration(first);
  assert.equal(saved.attendeeName, first.attendeeName);
  assert.equal(saved.attendeeEmail, first.attendeeEmail);
  assert.equal(saved.amountPaid, first.amountPaid);
  assert.ok(saved.registrationNumber);

  const updated = store.saveRegistration({
    ...first,
    amountPaid: 30,
    currency: "usd",
  });

  const all = store.getAllRegistrations();
  assert.equal(all.length, 1);
  assert.equal(updated.amountPaid, 30);
  assert.ok(updated.registrationNumber);
  assert.equal(updated.attendeeName, "Ada");
  assert.equal(updated.registrationNumber, all[0].registrationNumber);

  fs.writeFileSync(registrationsFile, backup, "utf8");
});

test("saveRegistration preserves existing applicant details when later updates omit them", () => {
  fs.writeFileSync(registrationsFile, "[]", "utf8");

  const initial = {
    conferenceId: "conf-2",
    conferenceTitle: "Future Summit",
    attendeeName: "Grace",
    attendeeEmail: "grace@example.com",
    ticketType: "speaker",
    attendeeDob: "1992-03-04",
    passportNumber: "P123456",
    passportExpiry: "2030-01-01",
    phoneNumber: "+233501234567",
    attendeeCountry: "Ghana",
    attendeeAddress: "123 Accra Road",
    stripeSessionId: "cs_456",
    amountPaid: 50,
    currency: "usd",
  };

  store.saveRegistration(initial);

  const updated = store.saveRegistration({
    stripeSessionId: "cs_456",
    attendeeDob: "",
    passportNumber: "",
    phoneNumber: "",
    attendeeCountry: "",
    attendeeAddress: "",
    amountPaid: 55,
    currency: "usd",
  });

  assert.equal(updated.attendeeName, "Grace");
  assert.equal(updated.attendeeDob, "1992-03-04");
  assert.equal(updated.passportNumber, "P123456");
  assert.equal(updated.phoneNumber, "+233501234567");
  assert.equal(updated.attendeeCountry, "Ghana");
  assert.equal(updated.attendeeAddress, "123 Accra Road");
  assert.ok(updated.registrationNumber);

  fs.writeFileSync(registrationsFile, backup, "utf8");
});
