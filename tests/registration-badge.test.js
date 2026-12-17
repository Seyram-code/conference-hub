const test = require("node:test");
const assert = require("node:assert/strict");
const PDFDocument = require("pdfkit");
const {
  createRegistrationBadgePdf,
  fitVenueText,
} = require("../lib/registration-badge");

test("wraps a long venue at a readable font size", () => {
  const document = new PDFDocument({ layout: "landscape", size: "A6", margin: 0 });
  const venue = "Sheraton Hotel, Terminal 3, Toronto International Airport, Mississauga, ON L5P 1C4";
  const layout = fitVenueText(document, venue, 226);

  assert.equal(layout.fontSize, 8.5);
  assert.equal(layout.lines.length, 2);
  assert.equal(layout.lines.join(" "), venue);
  document.font("Helvetica-Bold").fontSize(layout.fontSize);
  assert.ok(layout.lines.every((line) => document.widthOfString(line) <= 226));
  document.end();
});

test("creates a printable PDF registration badge", async () => {
  const pdf = await createRegistrationBadgePdf({
    registrationNumber: "WVF-ICSMS-0012",
    verificationUrl: "https://worldvisionforum.org/registration/verify/test-token",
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
