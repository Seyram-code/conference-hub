const path = require("node:path");
const PDFDocument = require("pdfkit");
const QRCode = require("qrcode");

const BADGE_EMAIL_VERSION = 4;

const LOGO_PATH = path.join(__dirname, "..", "public", "favicon-48x48.png");
const NAVY = "#10243D";
const BLUE = "#183B5B";
const TEAL = "#0FA3A5";
const INK = "#16314F";
const MUTED = "#8393A3";

function parseDate(value) {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatShortDate(date) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    timeZone: "UTC",
  }).format(date).replace(",", "").toUpperCase();
}

function formatDateRange(startValue, endValue) {
  const start = parseDate(startValue);
  const end = parseDate(endValue);
  if (!start && !end) return "DATES TO BE ANNOUNCED";
  if (!start) return `TBA - ${formatShortDate(end)}, ${end.getUTCFullYear()}`;
  if (!end) return `${formatShortDate(start)}, ${start.getUTCFullYear()} - TBA`;
  if (start.getUTCFullYear() === end.getUTCFullYear()) {
    return `${formatShortDate(start)} - ${formatShortDate(end)}, ${end.getUTCFullYear()}`;
  }
  return `${formatShortDate(start)}, ${start.getUTCFullYear()} - ${formatShortDate(end)}, ${end.getUTCFullYear()}`;
}

function fitFontSize(document, value, font, maxFontSize, maxWidth) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  document.font(font).fontSize(maxFontSize);
  const textWidth = document.widthOfString(text);
  if (textWidth <= maxWidth) return { text, fontSize: maxFontSize };
  return { text, fontSize: maxFontSize * maxWidth / textWidth };
}

function drawField(document, label, value, x, y, width) {
  const fitted = fitFontSize(document, value, "Helvetica-Bold", 8.5, width);
  document.fillColor(MUTED).font("Helvetica-Bold").fontSize(6.7)
    .text(label.toUpperCase(), x, y, { characterSpacing: 0.9 });
  document.fillColor(INK).font("Helvetica-Bold").fontSize(fitted.fontSize)
    .text(fitted.text, x, y + 12, { width, lineBreak: false });
}

function fitVenueText(document, value, width) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  const wrapAtSize = (fontSize) => {
    document.font("Helvetica-Bold").fontSize(fontSize);
    const lines = [];
    let line = "";
    for (const word of text.split(" ")) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && document.widthOfString(candidate) > width) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
    return lines;
  };

  for (const fontSize of [8.5, 8, 7.5, 7]) {
    const lines = wrapAtSize(fontSize);
    if (lines.length <= 2) return { lines, fontSize };
  }
  return { lines: wrapAtSize(7), fontSize: 7 };
}

function drawVenueField(document, venue, x, y, width) {
  document.fillColor(MUTED).font("Helvetica-Bold").fontSize(6.7)
    .text("VENUE", x, y, { characterSpacing: 0.9 });
  document.fillColor(INK).font("Helvetica-Bold").fontSize(venue.fontSize)
    .text(venue.lines.join("\n"), x, y + 12, { width, lineGap: 0 });
}

async function createRegistrationBadgePdf(registration) {
  if (!/^WVF-[A-Z0-9]+-\d{4}$/.test(registration.registrationNumber || "")) {
    throw new Error("Registration badge requires a formatted registration number.");
  }
  if (typeof registration.verificationUrl !== "string" || !registration.verificationUrl) {
    throw new Error("Registration badge requires a verification URL.");
  }
  const verificationUrl = new URL(registration.verificationUrl);
  if (!["http:", "https:"].includes(verificationUrl.protocol)) {
    throw new Error("Registration verification URL must use HTTP or HTTPS.");
  }
  const qrCode = await QRCode.toBuffer(verificationUrl.toString(), {
    errorCorrectionLevel: "M",
    margin: 1,
    type: "png",
    width: 320,
  });
  const document = new PDFDocument({ layout: "landscape", margin: 0, size: "A6" });
  const chunks = [];

  return new Promise((resolve, reject) => {
    document.on("data", (chunk) => chunks.push(chunk));
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);

    const { width, height } = document.page;
    const panelX = width - 142;
    const title = fitFontSize(
      document,
      registration.conferenceTitle || "Conference",
      "Helvetica-Bold",
      18,
      panelX - 54
    );
    const name = fitFontSize(
      document,
      registration.attendeeName || "Guest",
      "Helvetica-Bold",
      23,
      panelX - 54
    );
    const passLabel = fitFontSize(
      document,
      `${registration.ticketType || "Attendee"} pass`.toUpperCase(),
      "Helvetica-Bold",
      8,
      91
    );
    const venue = fitVenueText(
      document,
      registration.venue || "Venue to be confirmed",
      226
    );
    const location = fitFontSize(
      document,
      [registration.city, registration.country].filter(Boolean).join(", ") || "To be confirmed",
      "Helvetica",
      8,
      105
    );
    const payment = fitFontSize(
      document,
      `${String(registration.currency || "USD").toUpperCase()} ${Number(registration.amountPaid || 0).toFixed(2)} / PAID`,
      "Helvetica-Bold",
      8,
      96
    );

    document.rect(0, 0, width, height).fill("#FFFFFF");
    document.rect(0, 0, width, 102).fill(NAVY);
    document.moveTo(width - 94, 0).lineTo(width, 0).lineTo(width, 102)
      .lineTo(width - 42, 102).closePath().fill(BLUE);
    document.moveTo(width - 25, 0).lineTo(width, 0).lineTo(width, 102)
      .lineTo(width - 4, 102).closePath().fill(TEAL);
    document.circle(width - 61, 27, 34).fill("#1D4966");
    document.circle(width - 18, 73, 13).fill("#0C7F8B");

    document.roundedRect(27, 16, 25, 25, 6).fill("#FFFFFF");
    document.image(LOGO_PATH, 29, 18, { fit: [21, 21] });
    document.fillColor("#D6E4EA").font("Helvetica-Bold").fontSize(8)
      .text("WORLD VISION FORUM", 61, 22, { characterSpacing: 1.15 });
    document.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(title.fontSize)
      .text(title.text, 27, 49, { width: panelX - 54, lineBreak: false });
    document.fillColor("#AFC6D2").font("Helvetica").fontSize(7)
      .text("CONFERENCE ACCESS  /  EVENT PASS", 28, 74, { characterSpacing: 1.15 });

    document.roundedRect(20, 88, width - 40, height - 103, 13).fill("#D9E2E8");
    document.roundedRect(18, 84, width - 36, height - 105, 13).fill("#FFFFFF");
    document.roundedRect(panelX, 99, 112, 166, 10).fill(NAVY);
    document.fillColor("#D6E4EA").font("Helvetica-Bold").fontSize(7)
      .text("CHECK-IN", panelX + 6, 108, { width: 100, align: "center", characterSpacing: 1.1 });

    document.fillColor(MUTED).font("Helvetica-Bold").fontSize(7)
      .text("ATTENDEE NAME", 34, 101, { characterSpacing: 1.15 });
    document.fillColor(INK).font("Helvetica-Bold").fontSize(name.fontSize)
      .text(name.text, 34, 115, { width: panelX - 54, lineBreak: false });

    document.roundedRect(34, 147, 91, 23, 7).fill("#E4F5F4");
    document.fillColor("#087C83").font("Helvetica-Bold").fontSize(passLabel.fontSize)
      .text(passLabel.text, 34, 154, { width: 91, align: "center", lineBreak: false });
    document.roundedRect(194, 147, 66, 23, 7).fill("#F1F5F7");
    document.fillColor("#5B6E80").font("Helvetica-Bold").fontSize(6.6)
      .text("ADMIT ONE", 194, 155, { width: 66, align: "center", lineBreak: false });

    document.moveTo(34, 182).lineTo(260, 182).lineWidth(0.8)
      .strokeColor("#DCE5EA").stroke();
    drawVenueField(document, venue, 34, 193, 226);
    const detailsRowY = Math.max(228, 205 + venue.lines.length * 9);
    drawField(
      document,
      "Event dates",
      formatDateRange(registration.startDate, registration.endDate),
      34,
      detailsRowY,
      105
    );
    drawField(document, "Location", location.text, 157, detailsRowY, 103);

    document.moveTo(panelX - 8, 99).lineTo(panelX - 8, 265).dash(2, { space: 3 })
      .lineWidth(0.8).strokeColor("#B8C7D0").stroke();
    document.undash();
    document.circle(panelX - 8, 99, 5).fill("#F2F6F8");
    document.circle(panelX - 8, 265, 5).fill("#F2F6F8");
    document.roundedRect(panelX + 8, 122, 96, 96, 5).fill("#FFFFFF");
    document.image(qrCode, panelX + 13, 127, { fit: [86, 86] });
    document.fillColor("#70D7D1").font("Helvetica-Bold").fontSize(6.4)
      .text("SCAN TO VERIFY", panelX + 6, 227, {
        width: 100,
        align: "center",
        characterSpacing: 0.5,
      });
    document.fillColor("#D6E4EA").font("Helvetica").fontSize(6.2)
      .text("View confirmed details", panelX + 6, 239, {
        width: 100,
        align: "center",
        lineBreak: false,
      });

    document.moveTo(34, 255).lineTo(260, 255).lineWidth(0.6)
      .strokeColor("#E6ECEF").stroke();
    document.fillColor(MUTED).font("Helvetica-Bold").fontSize(5.8)
      .text("REGISTRATION NUMBER", 34, 258, { characterSpacing: 0.5 });
    document.fillColor(INK).font("Helvetica-Bold").fontSize(8)
      .text(registration.registrationNumber, 34, 266, { width: 120, lineBreak: false });
    document.fillColor(MUTED).font("Helvetica-Bold").fontSize(5.8)
      .text("PAYMENT", 164, 258, { characterSpacing: 0.5 });
    document.fillColor(TEAL).font("Helvetica-Bold").fontSize(payment.fontSize)
      .text(payment.text, 164, 266, { width: 96, lineBreak: false });
    document.end();
  });
}

module.exports = { createRegistrationBadgePdf, BADGE_EMAIL_VERSION, fitVenueText };
