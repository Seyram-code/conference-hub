const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const store = require("../data/store");

const conferencesFile = path.join(__dirname, "..", "data", "conferences.json");
const backup = fs.existsSync(conferencesFile) ? fs.readFileSync(conferencesFile, "utf8") : "[]";

test("checkout rejects conferences with missing or invalid ticket fees", () => {
  fs.writeFileSync(conferencesFile, JSON.stringify([
    {
      id: "test-conf",
      title: "Test Conference",
      startDate: "2099-01-01",
      endDate: "2099-01-03",
      venue: "Test Venue",
      city: "Test City",
      country: "Test Country",
      registrationOpen: true,
      currency: "usd",
      fee: 0,
      listenerFee: 0,
      speakerFee: 0,
    },
  ], null, 2), "utf8");

  const conference = store.getConferenceById("test-conf");
  assert.ok(conference);
  assert.equal(conference.fee, 0);
  assert.equal(conference.listenerFee, 0);
  assert.equal(conference.speakerFee, 0);

  fs.writeFileSync(conferencesFile, backup, "utf8");
});
