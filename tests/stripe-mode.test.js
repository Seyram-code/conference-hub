const test = require("node:test");
const assert = require("node:assert/strict");
const { getStripeMode } = require("../lib/stripe-mode");

test("recognizes restricted live keys as live", () => {
  assert.equal(getStripeMode("rk_live_example"), "live");
});

test("recognizes standard live keys and test keys", () => {
  assert.equal(getStripeMode("sk_live_example"), "live");
  assert.equal(getStripeMode("sk_test_example"), "test");
});
