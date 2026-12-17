function getStripeMode(secretKey) {
  return secretKey.startsWith("sk_live_") || secretKey.startsWith("rk_live_") ? "live" : "test";
}

module.exports = { getStripeMode };
