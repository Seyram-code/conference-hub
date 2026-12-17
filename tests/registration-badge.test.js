const test = require("node:test");
const assert = require("node:assert/strict");
const { createRegistrationBadgePdf } = require("../lib/registration-badge");

test("creates a printable PDF registration badge", async () => {
  const pdf = await createRegistrationBadgePdf({
    registrationId: "7",
    attendeeName: "Test Attendee",
    attendeeEmail: "attendee@example.com",
    conferenceTitle: "World Forum",
    ticketType: "listener",
    venue: "Conference Centre",
    city: "Hamilton",
    country: "Canada",
    startDate: "2027-05-10",
    endDate: "2027-05-12",
    amountPaid: 45,
    currency: "usd",
    stripeSessionId: "cs_live_example",
  });

  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(pdf.length > 1000);
});
