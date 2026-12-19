const assert = require("node:assert/strict");
const { test } = require("node:test");
const mysql = require("mysql2/promise");

const calls = [];
const pool = {
  async execute(sql, values) {
    calls.push({ sql, values });
    if (sql.startsWith("SELECT")) {
      return [storedImage ? [{ ...storedImage }] : [], []];
    }
    return [{ affectedRows: 1 }, []];
  },
};
let storedImage = null;

mysql.createPool = () => pool;
process.env.DB_USER = process.env.DB_USER || "test";
const store = require("../data/store");

test("stores uploaded image bytes in MySQL and returns a safe public filename", async () => {
  calls.length = 0;
  const imageData = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

  const filename = await store.saveUploadedImage("image/png", imageData);

  assert.match(filename, /^[a-f0-9]{32}\.png$/);
  assert.match(calls[0].sql, /INSERT INTO uploaded_images/);
  assert.equal(calls[0].values[0], filename);
  assert.equal(calls[0].values[1], "image/png");
  assert.deepEqual(calls[0].values[2], imageData);
});

test("loads a persisted image by its generated filename", async () => {
  const filename = `${"a".repeat(32)}.webp`;
  const imageData = Buffer.from([1, 2, 3]);
  storedImage = { contentType: "image/webp", imageData };

  const image = await store.getUploadedImage(filename);

  assert.equal(image.contentType, "image/webp");
  assert.deepEqual(image.imageData, imageData);
  assert.deepEqual(calls.at(-1).values, [filename]);
});

test("rejects unsupported image uploads and invalid filenames", async () => {
  await assert.rejects(
    store.saveUploadedImage("text/plain", Buffer.from("not an image")),
    /supported image type/
  );
  assert.equal(await store.getUploadedImage("../secret.png"), null);
});
