const assert = require("node:assert/strict");
const { test } = require("node:test");
const express = require("express");
const mysql = require("mysql2/promise");

const filename = `${"b".repeat(32)}.png`;
const imageData = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const pool = {
  async execute(_sql, values) {
    return [values[0] === filename ? [{ contentType: "image/png", imageData }] : [], []];
  },
};

mysql.createPool = () => pool;
process.env.DB_USER = process.env.DB_USER || "test";
const publicRoutes = require("../routes/public");
const app = express();
app.use(publicRoutes);
app.use((_req, res) => res.sendStatus(404));

test("serves persistent images with the stored MIME type and immutable caching", async (t) => {
  const server = app.listen(0);
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();

  const response = await fetch(`http://127.0.0.1:${address.port}/uploads/${filename}`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/png");
  assert.equal(response.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), imageData);

  const missing = await fetch(`http://127.0.0.1:${address.port}/uploads/${"c".repeat(32)}.png`);
  assert.equal(missing.status, 404);
});
