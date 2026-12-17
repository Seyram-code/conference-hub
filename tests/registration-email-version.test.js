const assert = require("node:assert/strict");
const { test } = require("node:test");
const mysql = require("mysql2/promise");

const calls = [];
let selectedRows = [];
const pool = {
  async execute(sql, values) {
    calls.push({ sql, values });
    if (sql.trimStart().startsWith("SELECT")) return [selectedRows, []];
    return [{ affectedRows: 1 }, []];
  },
};

mysql.createPool = () => pool;
process.env.DB_USER = process.env.DB_USER || "test";

const store = require("../data/store");

test("treats a previously sent older badge as pending", async () => {
  selectedRows = [{
    badgeEmailSentAt: "2026-01-01 12:00:00",
    badgeEmailSendingAt: null,
    badgeEmailVersion: 1,
  }];

  assert.equal(await store.getRegistrationEmailStatus("cs_test_123", "badge", 2), "pending");
});

test("claims and records the current badge version", async () => {
  calls.length = 0;

  assert.equal(await store.claimRegistrationEmail("cs_test_123", "badge", 2), true);
  assert.match(calls[0].sql, /badgeEmailVersion < \?/);
  assert.deepEqual(calls[0].values, ["cs_test_123", 2]);

  await store.markRegistrationEmailSent("cs_test_123", "badge", 2);
  assert.match(calls[1].sql, /badgeEmailVersion = \?/);
  assert.deepEqual(calls[1].values, [2, "cs_test_123"]);
});

test("records the current badge version with the initial confirmation", async () => {
  calls.length = 0;

  await store.markRegistrationConfirmationAndBadgeSent("cs_test_123", 2);

  assert.match(calls[0].sql, /badgeEmailVersion = \?/);
  assert.deepEqual(calls[0].values, [2, "cs_test_123"]);
});
