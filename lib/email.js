require("dotenv").config();
const nodemailer = require("nodemailer");

function createEmailTransport() {
  const emailUser = process.env.EMAIL_USER || process.env.EMAIL_USERNAME;
  const emailPass = process.env.EMAIL_PASS || process.env.EMAIL_PASSWORD;
  const serviceName = (process.env.EMAIL_SERVICE || "gmail").toLowerCase();

  if (process.env.EMAIL_HOST) {
    return nodemailer.createTransport({
      host: process.env.EMAIL_HOST,
      port: parseInt(process.env.EMAIL_PORT, 10) || 587,
      secure: process.env.EMAIL_SECURE === "true",
      auth: {
        user: emailUser,
        pass: emailPass,
      },
    });
  }

  if (emailUser && emailPass && serviceName) {
    return nodemailer.createTransport({
      service: serviceName,
      auth: {
        user: emailUser,
        pass: emailPass,
      },
    });
  }

  return null;
}

function getEmailFrom() {
  const fromAddress = process.env.EMAIL_FROM || process.env.EMAIL_USER || "info@worldvisionforum.org";
  if (fromAddress.includes("<") && fromAddress.includes(">")) {
    return fromAddress;
  }
  return `World Vision Forum Inc. <${fromAddress}>`;
}

async function sendConfirmationEmail(registration) {
  const transport = createEmailTransport();
  if (!transport) {
    console.warn(
      "⚠️ Email transport is not configured. Set EMAIL_SERVICE or EMAIL_HOST / EMAIL_USER / EMAIL_PASS in .env to enable registration confirmation emails."
    );
    return false;
  }

  const fullName = String(registration.attendeeName || "Guest").trim();
  const nameParts = fullName.split(/\s+/);
  const lastName = nameParts.length > 1 ? nameParts[nameParts.length - 1] : nameParts[0] || "Guest";
  const referenceNumber = registration.registrationNumber || "Pending";
  const baseUrl = process.env.BASE_URL || "http://localhost:3000";
  const badgeUrl = `${baseUrl}/registration/${referenceNumber}`;

  const message = {
    from: getEmailFrom(),
    to: registration.attendeeEmail,
    subject: `Your registration for ${registration.conferenceTitle}`,
    text: `Dear ${lastName},\n\n` +
      `Thank you for registering for ${registration.conferenceTitle}. Your ${registration.ticketType} ticket has been confirmed.\n\n` +
      `Unique reference number: ${referenceNumber}\n` +
      `Event: ${registration.conferenceTitle}\n` +
      `Venue: ${registration.venue || "TBA"}\n` +
      `Dates: ${registration.startDate || "TBA"} to ${registration.endDate || "TBA"}\n` +
      `Amount paid: ${String(registration.currency || "usd").toUpperCase()} ${Number(registration.amountPaid || 0).toFixed(2)}\n\n` +
      `View and print your registration badge:\n${badgeUrl}\n\n` +
      `A payment receipt will also be sent to this email address by Stripe.\n\n` +
      `If you have any questions, contact us at ${getEmailFrom()}.\n\n` +
      `Best regards,\nWorld Vision Forum Inc.`,
    html: `<p>Dear ${lastName},</p>
      <p>Thank you for registering for <strong>${registration.conferenceTitle}</strong>. Your <strong>${registration.ticketType}</strong> ticket has been confirmed.</p>
      <p><strong>Unique reference number:</strong> ${referenceNumber}</p>
      <p><strong>Event details</strong><br />${registration.conferenceTitle}<br />${registration.venue || "Venue to be confirmed"}<br />${registration.city ? `${registration.city}, ${registration.country}` : "Location to be confirmed"}<br />${registration.startDate || "Start date to be confirmed"} – ${registration.endDate || "End date to be confirmed"}</p>
      <p><strong>Amount paid:</strong> ${String(registration.currency || "usd").toUpperCase()} ${Number(registration.amountPaid || 0).toFixed(2)}</p>
      <p><a href="${badgeUrl}" style="display:inline-block;background:#1f6f63;color:#fff;padding:10px 22px;border-radius:6px;text-decoration:none;font-weight:600;">View &amp; Print Registration Badge</a></p>
      <p>A payment receipt will also be sent to this email address by Stripe.</p>
      <p>If you have any questions, contact us at <a href="mailto:${getEmailFrom()}">${getEmailFrom()}</a>.</p>
      <p>Best regards,<br />World Vision Forum Inc.</p>`,
  };

  try {
    await transport.sendMail(message);
    console.log(`Confirmation email sent to ${registration.attendeeEmail}`);
    return true;
  } catch (err) {
    console.warn(`First confirmation send attempt failed (${err.message}), retrying…`);
    try {
      const retryTransport = createEmailTransport();
      await retryTransport.sendMail(message);
      console.log(`Confirmation email sent to ${registration.attendeeEmail} (retry)`);
      return true;
    } catch (retryErr) {
      console.error("Failed to send confirmation email:", retryErr.message);
      return false;
    }
  }
}

async function sendAdminNotificationEmail(registration) {
  const transport = createEmailTransport();
  if (!transport) return false;

  const adminTo = process.env.ADMIN_NOTIFY_EMAIL || process.env.EMAIL_USER || "info@worldvisionforum.org";
  const currency = String(registration.currency || "usd").toUpperCase();
  const amount = Number(registration.amountPaid || 0).toFixed(2);

  try {
    await transport.sendMail({
      from: getEmailFrom(),
      to: adminTo,
      subject: `New registration: ${registration.conferenceTitle} — ${registration.attendeeName}`,
      text:
        `A new registration has been received.\n\n` +
        `Registration no.: ${registration.registrationNumber || "Pending"}\n` +
        `Conference: ${registration.conferenceTitle}\n` +
        `Ticket type: ${registration.ticketType}\n` +
        `Amount paid: ${currency} ${amount}\n\n` +
        `--- Applicant details ---\n` +
        `Full name:       ${registration.attendeeName}\n` +
        `Email:           ${registration.attendeeEmail}\n` +
        `Phone:           ${registration.phoneNumber || "—"}\n` +
        `Country:         ${registration.attendeeCountry || registration.country || "—"}\n` +
        `Date of birth:   ${registration.attendeeDob || "—"}\n` +
        `Passport no.:    ${registration.passportNumber || "—"}\n` +
        `Passport expiry: ${registration.passportExpiry || "—"}\n` +
        `Address:         ${registration.attendeeAddress || "—"}\n`,
      html:
        `<p>A new registration has been received.</p>` +
        `<table style="border-collapse:collapse;width:100%;font-size:14px;">` +
        `<tr><td style="padding:6px 12px;background:#f4f4f4;font-weight:600;width:180px;">Registration no.</td><td style="padding:6px 12px;border-bottom:1px solid #eee;">${registration.registrationNumber || "Pending"}</td></tr>` +
        `<tr><td style="padding:6px 12px;background:#f4f4f4;font-weight:600;">Conference</td><td style="padding:6px 12px;border-bottom:1px solid #eee;">${registration.conferenceTitle}</td></tr>` +
        `<tr><td style="padding:6px 12px;background:#f4f4f4;font-weight:600;">Ticket type</td><td style="padding:6px 12px;border-bottom:1px solid #eee;">${registration.ticketType}</td></tr>` +
        `<tr><td style="padding:6px 12px;background:#f4f4f4;font-weight:600;">Amount paid</td><td style="padding:6px 12px;border-bottom:1px solid #eee;">${currency} ${amount}</td></tr>` +
        `</table>` +
        `<h3 style="margin-top:24px;">Applicant details</h3>` +
        `<table style="border-collapse:collapse;width:100%;font-size:14px;">` +
        `<tr><td style="padding:6px 12px;background:#f4f4f4;font-weight:600;width:180px;">Full name</td><td style="padding:6px 12px;border-bottom:1px solid #eee;">${registration.attendeeName}</td></tr>` +
        `<tr><td style="padding:6px 12px;background:#f4f4f4;font-weight:600;">Email</td><td style="padding:6px 12px;border-bottom:1px solid #eee;">${registration.attendeeEmail}</td></tr>` +
        `<tr><td style="padding:6px 12px;background:#f4f4f4;font-weight:600;">Phone</td><td style="padding:6px 12px;border-bottom:1px solid #eee;">${registration.phoneNumber || "—"}</td></tr>` +
        `<tr><td style="padding:6px 12px;background:#f4f4f4;font-weight:600;">Country</td><td style="padding:6px 12px;border-bottom:1px solid #eee;">${registration.attendeeCountry || registration.country || "—"}</td></tr>` +
        `<tr><td style="padding:6px 12px;background:#f4f4f4;font-weight:600;">Date of birth</td><td style="padding:6px 12px;border-bottom:1px solid #eee;">${registration.attendeeDob || "—"}</td></tr>` +
        `<tr><td style="padding:6px 12px;background:#f4f4f4;font-weight:600;">Passport no.</td><td style="padding:6px 12px;border-bottom:1px solid #eee;">${registration.passportNumber || "—"}</td></tr>` +
        `<tr><td style="padding:6px 12px;background:#f4f4f4;font-weight:600;">Passport expiry</td><td style="padding:6px 12px;border-bottom:1px solid #eee;">${registration.passportExpiry || "—"}</td></tr>` +
        `<tr><td style="padding:6px 12px;background:#f4f4f4;font-weight:600;">Address</td><td style="padding:6px 12px;border-bottom:1px solid #eee;">${registration.attendeeAddress || "—"}</td></tr>` +
        `</table>`,
    });
    console.log(`Admin notification sent for registration: ${registration.registrationNumber || registration.attendeeEmail}`);
    return true;
  } catch (err) {
    console.error("Failed to send admin notification email:", err.message);
    return false;
  }
}

async function sendContactEmail({ name, email, subject, message }) {
  const transport = createEmailTransport();
  if (!transport) {
    throw new Error("Email transport is not configured");
  }

  await transport.sendMail({
    from: getEmailFrom(),
    to: process.env.EMAIL_TO || "info@worldvisionforum.org",
    replyTo: email,
    subject,
    text: `Name: ${name}\nEmail: ${email}\n\n${message}`,
    html: `<p><strong>Name:</strong> ${name}<br /><strong>Email:</strong> ${email}</p><p>${message.replace(/\n/g, "<br />")}</p>`,
  });
}

module.exports = {
  createEmailTransport,
  getEmailFrom,
  sendConfirmationEmail,
  sendAdminNotificationEmail,
  sendContactEmail,
};
