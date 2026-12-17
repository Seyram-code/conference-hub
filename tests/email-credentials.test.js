const test = require("node:test");
const assert = require("node:assert/strict");
const { getEmailPassword } = require("../lib/email-credentials");

test("uses EMAIL_PASSWORD when EMAIL_PASS is not set", () => {
  assert.equal(getEmailPassword({ EMAIL_PASSWORD: "fallback-password" }), "fallback-password");
});

test("prefers EMAIL_PASS when both password variables are set", () => {
  assert.equal(
    getEmailPassword({ EMAIL_PASS: "primary-password", EMAIL_PASSWORD: "fallback-password" }),
    "primary-password"
  );
});
