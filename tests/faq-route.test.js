const assert = require("node:assert/strict");
const { test } = require("node:test");
const path = require("node:path");
const express = require("express");
const publicRoutes = require("../routes/public");

const app = express();
app.set("views", path.join(__dirname, "../views"));
app.set("view engine", "ejs");
app.use(publicRoutes);

test("serves the detailed FAQ page with current registration and upload guidance", async (t) => {
  const server = app.listen(0);
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();

  const response = await fetch(`http://127.0.0.1:${address.port}/faq`);
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(html, /WVF-ICSMS-1234/);
  assert.match(html, /stored persistently/);
  assert.match(html, /PDF registration badge attached/);
});
