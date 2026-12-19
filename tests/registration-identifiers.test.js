const assert = require("node:assert/strict");
const { test } = require("node:test");
const mysql = require("mysql2/promise");

const calls = [];
let insertId = 42;
let forceDuplicateInsert = false;
let legacyRegistration = null;
let verificationResult = [];

const pool = {
  async execute(sql, values) {
    calls.push({ sql, values });
    const query = sql.trimStart();

    if (query.startsWith("INSERT")) {
      if (forceDuplicateInsert) {
        const error = new Error("Duplicate registration");
        error.code = "ER_DUP_ENTRY";
        throw error;
      }
      return [{ insertId, affectedRows: 1 }, []];
    }

    if (query.startsWith("SELECT") && query.includes("WHERE stripeSessionId")) {
      return [legacyRegistration ? [{ ...legacyRegistration }] : [], []];
    }
    if (query.startsWith("SELECT") && query.includes("WHERE id =")) {
      return [legacyRegistration ? [{ ...legacyRegistration }] : [], []];
    }
    if (query.startsWith("SELECT") && query.includes("WHERE verificationToken")) {
      return [verificationResult, []];
    }
    if (query.startsWith("UPDATE") && legacyRegistration) {
      legacyRegistration.registrationNumber ||= values[0];
      legacyRegistration.registrationTopic ||= values[1];
      legacyRegistration.verificationToken ||= values[2];
      return [{ affectedRows: 1 }, []];
    }
    return [{ affectedRows: 1 }, []];
  },
};

mysql.createPool = () => pool;
process.env.DB_USER = process.env.DB_USER || "test";

const store = require("../data/store");

test("creates a conference-coded registration number and verification token", async () => {
  calls.length = 0;
  forceDuplicateInsert = false;

  const saved = await store.addRegistration({
    conferenceId: "icsms-2027",
    conferenceTitle: "International Conference on Social Media and Society",
    registrationTopic: "ICSMS",
    attendeeName: "Sample Attendee",
    attendeeEmail: "sample@example.com",
    ticketType: "listener",
    ticketFee: 45,
    amountPaid: 45,
    currency: "usd",
    stripeSessionId: "cs_live_new",
  });

  assert.equal(saved.inserted, true);
  assert.equal(saved.registrationId, String(insertId));
  assert.match(saved.registrationNumber, /^WVF-ICSMS-\d{4}$/);
  assert.match(saved.verificationToken, /^[A-Za-z0-9_-]{43}$/);
  assert.match(calls[0].sql, /registrationNumber, registrationTopic, verificationToken/);
  assert.equal(calls[0].values[16], "ICSMS");
});

test("uses the first entered topic rather than deriving a code from the conference title", async () => {
  forceDuplicateInsert = false;

  const saved = await store.addRegistration({
    conferenceTitle: "World Vision Forum (WVFI)",
    registrationTopic: "ICSMS, Climate Change",
    attendeeName: "Sample Attendee",
    attendeeEmail: "sample@example.com",
    ticketType: "listener",
    stripeSessionId: "cs_live_initials",
  });

  assert.match(saved.registrationNumber, /^WVF-ICSMS-\d{4}$/);
});

test("assigns identifiers to an older registration when its event is replayed", async () => {
  calls.length = 0;
  forceDuplicateInsert = true;
  legacyRegistration = {
    id: 7,
    conferenceTitle: "International Conference on Social Media and Society",
    registrationNumber: null,
    registrationTopic: null,
    verificationToken: null,
  };

  const saved = await store.addRegistration({
    conferenceTitle: legacyRegistration.conferenceTitle,
    registrationTopic: "ICSMS",
    stripeSessionId: "cs_live_existing",
  });

  assert.equal(saved.inserted, false);
  assert.equal(saved.registrationId, "7");
  assert.match(saved.registrationNumber, /^WVF-ICSMS-\d{4}$/);
  assert.match(saved.verificationToken, /^[A-Za-z0-9_-]{43}$/);
});

test("verification lookup returns only the approved public fields", async () => {
  calls.length = 0;
  const token = "A".repeat(43);
  verificationResult = [{
    registrationNumber: "WVF-ICSMS-1234",
    attendeeName: "Sample Attendee",
    conferenceTitle: "International Conference on Social Media and Society (ICSMS)",
    ticketType: "listener",
    venue: "Conference Centre",
    city: "Toronto",
    country: "Canada",
    startDate: "2027-05-10",
    endDate: "2027-05-12",
  }];

  const registration = await store.getRegistrationByVerificationToken(token);

  assert.equal(registration.registrationNumber, "WVF-ICSMS-1234");
  assert.deepEqual(calls[0].values, [token]);
  assert.doesNotMatch(calls[0].sql, /email|dob|passport|phone|address/i);
  assert.equal(await store.getRegistrationByVerificationToken("invalid"), null);
});
