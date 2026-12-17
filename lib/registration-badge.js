const crypto = require("node:crypto");
const PDFDocument = require("pdfkit");

function formatDate(value) {
  if (!value) return "To be announced";
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return "To be announced";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function fitFontSize(document, value, font, maxFontSize, maxWidth) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  document.font(font).fontSize(maxFontSize);
  const textWidth = document.widthOfString(text);
  if (textWidth <= maxWidth) return { text, fontSize: maxFontSize };
  return { text, fontSize: maxFontSize * maxWidth / textWidth };
}

function drawField(document, label, value, x, y, width) {
  const fitted = fitFontSize(document, value, "Helvetica-Bold", 9, width);
  document.fillColor("#6B7E8C").font("Helvetica-Bold").fontSize(6.5)
    .text(label.toUpperCase(), x, y, { characterSpacing: 0.8 });
  document.fillColor("#16314F").font("Helvetica-Bold").fontSize(fitted.fontSize)
    .text(fitted.text, x, y + 12, { width, lineBreak: false });
}

function createRegistrationBadgePdf(registration) {
  const document = new PDFDocument({ layout: "landscape", margin: 0, size: "A6" });
  const chunks = [];

  return new Promise((resolve, reject) => {
    document.on("data", (chunk) => chunks.push(chunk));
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);

    const { width, height } = document.page;
    const reference = `WVF-${crypto
      .createHash("sha256")
      .update(String(registration.stripeSessionId || registration.attendeeEmail || ""))
      .digest("hex")
      .slice(0, 16)
      .toUpperCase()}`;
    const conferenceTitle = registration.conferenceTitle || "Conference";
    const attendeeName = registration.attendeeName || "Guest";
    const title = fitFontSize(document, conferenceTitle, "Helvetica-Bold", 17, width - 48);
    const name = fitFontSize(document, attendeeName, "Helvetica-Bold", 24, width - 48);
    const dateRange = `${formatDate(registration.startDate)} - ${formatDate(registration.endDate)}`;

    document.rect(0, 0, width, height).fill("#FFFFFF");
    document.rect(0, 0, width, 80).fill("#10243D");
    document.fillColor("#D6E4EA").font("Helvetica-Bold").fontSize(8)
      .text("WORLD VISION FORUM INC.", 24, 17, { characterSpacing: 1 });
    document.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(title.fontSize)
      .text(title.text, 24, 40, { width: width - 48, lineBreak: false });

    document.fillColor("#6B7E8C").font("Helvetica-Bold").fontSize(7)
      .text("ATTENDEE", 24, 101, { characterSpacing: 1 });
    document.fillColor("#16314F").font("Helvetica-Bold").fontSize(name.fontSize)
      .text(name.text, 24, 116, { width: width - 48, lineBreak: false });

    document.roundedRect(24, 153, 112, 23, 7).fill("#E4F5F4");
    const ticketType = fitFontSize(
      document,
      `${registration.ticketType || "Attendee"} pass`.toUpperCase(),
      "Helvetica-Bold",
      8,
      100
    );
    document.fillColor("#087C83").font("Helvetica-Bold").fontSize(ticketType.fontSize)
      .text(ticketType.text, 30, 160, { width: 100, align: "center", lineBreak: false });

    document.moveTo(24, 190).lineTo(width - 24, 190).lineWidth(0.7)
      .strokeColor("#DCE5EA").stroke();
    drawField(document, "Venue", registration.venue || "To be confirmed", 24, 201, 168);
    drawField(document, "Dates", dateRange, 218, 201, width - 242);
    drawField(
      document,
      "Location",
      [registration.city, registration.country].filter(Boolean).join(", ") || "To be confirmed",
      24,
      231,
      168
    );
    drawField(
      document,
      "Paid",
      `${String(registration.currency || "USD").toUpperCase()} ${Number(registration.amountPaid || 0).toFixed(2)}`,
      218,
      231,
      width - 242
    );

    document.rect(0, height - 31, width, 31).fill("#F3F6F7");
    document.fillColor("#087C83").font("Helvetica-Bold").fontSize(8)
      .text(`REGISTRATION REFERENCE  ${reference}`, 24, height - 20);
    document.end();
  });
}

module.exports = { createRegistrationBadgePdf };
