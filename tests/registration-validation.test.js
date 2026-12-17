const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const ejs = require("ejs");
const {
  countries,
  getDateAfter,
  getDateYearsBefore,
  isAfterDate,
  isAtLeastAgeOn,
  isSupportedCountry,
} = require("../lib/registration-validation");

test("date bounds handle year and leap-day boundaries", () => {
  assert.equal(getDateYearsBefore("2026-05-10", 18), "2008-05-10");
  assert.equal(getDateYearsBefore("2024-02-29", 18), "2006-02-28");
  assert.equal(getDateAfter("2026-12-31"), "2027-01-01");
  assert.equal(getDateAfter("2026-02-30"), null);
});

test("requires attendees to be at least 18 on registration day", () => {
  assert.equal(isAtLeastAgeOn("2008-05-10", "2026-05-10"), true);
  assert.equal(isAtLeastAgeOn("2008-05-11", "2026-05-10"), false);
  assert.equal(isAtLeastAgeOn("2008-02-30", "2026-05-10"), false);
  assert.equal(isAtLeastAgeOn("2027-01-01", "2026-05-10"), false);
});

test("requires passport expiry to be after registration day", () => {
  assert.equal(isAfterDate("2026-05-11", "2026-05-10"), true);
  assert.equal(isAfterDate("2026-05-10", "2026-05-10"), false);
  assert.equal(isAfterDate("2026-05-09", "2026-05-10"), false);
  assert.equal(isAfterDate("2026-02-30", "2026-05-10"), false);
});

test("supports a complete country and territory selection list", () => {
  assert.ok(countries.length >= 240);
  assert.ok(countries.includes("Canada"));
  assert.ok(countries.includes("Puerto Rico"));
  assert.equal(isSupportedCountry("Canada"), true);
  assert.equal(isSupportedCountry("Atlantis"), false);
});

test("renders date constraints and the full country selector", async () => {
  const html = await ejs.renderFile(
    path.join(__dirname, "../views/conference.ejs"),
    {
      conference: {
        id: "sample",
        title: "Sample conference",
        topics: [],
        imageUrl: null,
        description: "",
        startDate: "2026-08-19",
        endDate: "2026-08-20",
        currency: "usd",
        fee: 100,
        venue: "Sample venue",
        city: "Toronto",
        country: "Canada",
        registrationOpen: true,
      },
      countries,
      dobMax: "2008-05-10",
      error: null,
      passportExpiryMin: "2026-05-11",
      stripeConfigured: true,
    }
  );
  const countrySelect = html.match(/<select id="country"[\s\S]*?<\/select>/)?.[0];

  assert.match(html, /id="dob" name="dob" max="2008-05-10"/);
  assert.match(html, /id="passportExpiry" name="passportExpiry" min="2026-05-11"/);
  assert.ok(countrySelect);
  assert.equal((countrySelect.match(/<option\b/g) || []).length, countries.length + 1);
  assert.match(countrySelect, /<option value="Canada">Canada<\/option>/);
  assert.match(countrySelect, /<option value="Puerto Rico">Puerto Rico<\/option>/);
});
