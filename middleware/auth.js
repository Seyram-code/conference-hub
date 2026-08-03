const crypto = require("crypto");

const ADMIN_COOKIE_NAME = "wvf_admin";
const ADMIN_COOKIE_MAX_AGE_MS = 1000 * 60 * 60 * 8;

function getSigningSecret() {
  return process.env.SESSION_SECRET || "dev-secret-change-me";
}

function sign(value) {
  return crypto.createHmac("sha256", getSigningSecret()).update(value).digest("hex");
}

function parseCookieHeader(cookieHeader) {
  if (!cookieHeader) return {};
  return cookieHeader.split(";").reduce((acc, part) => {
    const [rawKey, ...rest] = part.trim().split("=");
    if (!rawKey) return acc;
    acc[rawKey] = decodeURIComponent(rest.join("="));
    return acc;
  }, {});
}

function createAdminCookieValue() {
  const expiresAt = Date.now() + ADMIN_COOKIE_MAX_AGE_MS;
  const payload = String(expiresAt);
  const signature = sign(payload);
  return `${payload}.${signature}`;
}

function isValidAdminCookie(value) {
  if (!value || typeof value !== "string") return false;
  const [payload, signature] = value.split(".");
  if (!payload || !signature) return false;
  if (!/^\d+$/.test(payload)) return false;
  if (Number(payload) < Date.now()) return false;
  const expected = sign(payload);
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

function setAdminCookie(res) {
  res.cookie(ADMIN_COOKIE_NAME, createAdminCookieValue(), {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    maxAge: ADMIN_COOKIE_MAX_AGE_MS,
    path: "/",
  });
}

function clearAdminCookie(res) {
  res.clearCookie(ADMIN_COOKIE_NAME, { path: "/" });
}

function requireAdmin(req, res, next) {
  if (req.session && req.session.isAdmin) {
    return next();
  }

  const cookies = parseCookieHeader(req.headers.cookie || "");
  if (isValidAdminCookie(cookies[ADMIN_COOKIE_NAME])) {
    if (req.session) req.session.isAdmin = true;
    return next();
  }

  return res.redirect("/admin/login");
}

module.exports = {
  requireAdmin,
  setAdminCookie,
  clearAdminCookie,
};
