const crypto = require("node:crypto");
const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");
const DEFAULT_HERO_SLIDES = require("./hero-slides");

const CONFERENCES_FILE = path.join(__dirname, "conferences.json");
const REGISTRATIONS_FILE = path.join(__dirname, "registrations.json");
const UPLOADED_IMAGE_EXTENSIONS = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

function getRegistrationTopicCode(topics) {
  const topic = Array.isArray(topics) ? topics[0] : String(topics || "").split(",")[0];
  const code = String(topic || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase();
  if (!code) throw new Error("A registration topic is required to generate a registration number.");
  return code;
}

function generateRegistrationNumber(registrationTopic) {
  const suffix = String(crypto.randomInt(0, 10000)).padStart(4, "0");
  return `WVF-${getRegistrationTopicCode(registrationTopic)}-${suffix}`;
}

function generateVerificationToken() {
  return crypto.randomBytes(32).toString("base64url");
}

let pool;

function getPool() {
  if (!pool) {
    const user = process.env.MYSQL_USER || process.env.DB_USER;
    if (!user) {
      throw new Error("MYSQL_USER or DB_USER is required to connect to the MySQL database.");
    }

    pool = mysql.createPool({
      host: process.env.MYSQL_HOST || process.env.DB_HOST || "127.0.0.1",
      port: Number(process.env.MYSQL_PORT || process.env.DB_PORT) || 3306,
      database: process.env.MYSQL_DATABASE || process.env.DB_NAME || "conference_hub",
      user,
      password: process.env.MYSQL_PASSWORD || process.env.DB_PASSWORD || "",
      waitForConnections: true,
      connectionLimit: 10,
      dateStrings: true,
    });
  }
  return pool;
}

function readJson(file) {
  try {
    const raw = fs.readFileSync(file, "utf-8");
    return JSON.parse(raw || "[]");
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}

function conferenceFromRow(row) {
  return {
    ...row,
    topics: typeof row.topics === "string" ? JSON.parse(row.topics) : row.topics,
    fee: Number(row.fee),
    listenerFee: Number(row.listenerFee),
    speakerFee: Number(row.speakerFee),
    capacity: row.capacity === null ? null : Number(row.capacity),
    registrationOpen: Boolean(row.registrationOpen),
  };
}

function registrationFromRow(row) {
  const { id, ...registration } = row;
  delete registration.verificationToken;
  return {
    ...registration,
    registrationId: String(id),
    ticketFee: Number(row.ticketFee),
    amountPaid: Number(row.amountPaid),
  };
}

async function insertConference(connection, conference) {
  await connection.execute(
    `INSERT INTO conferences
      (id, title, description, topics, startDate, endDate, venue, city, country,
       fee, listenerFee, speakerFee, currency, capacity, registrationOpen, imageUrl)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      conference.id,
      conference.title,
      conference.description,
      JSON.stringify(conference.topics || []),
      conference.startDate,
      conference.endDate,
      conference.venue,
      conference.city,
      conference.country,
      conference.fee,
      conference.listenerFee,
      conference.speakerFee,
      conference.currency,
      conference.capacity,
      conference.registrationOpen,
      conference.imageUrl || "",
    ]
  );
}

async function insertRegistration(connection, registration) {
  const [result] = await connection.execute(
    `INSERT INTO registrations
      (conferenceId, conferenceTitle, attendeeName, attendeeEmail, ticketType,
       ticketFee, amountPaid, currency, venue, city, country, startDate, endDate,
       stripeSessionId, paidAt, registrationNumber, registrationTopic, verificationToken)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      registration.conferenceId,
      registration.conferenceTitle,
      registration.attendeeName,
      registration.attendeeEmail,
      registration.ticketType,
      registration.ticketFee,
      registration.amountPaid,
      registration.currency,
      registration.venue || "",
      registration.city || "",
      registration.country || "",
      registration.startDate || null,
      registration.endDate || null,
      registration.stripeSessionId || null,
      registration.paidAt ? new Date(registration.paidAt) : null,
      registration.registrationNumber || null,
      registration.registrationTopic || null,
      registration.verificationToken || null,
    ]
  );
  return result.insertId;
}

async function migrateJsonData(connection) {
  const [[{ conferenceCount }]] = await connection.query(
    "SELECT COUNT(*) AS conferenceCount FROM conferences"
  );
  if (Number(conferenceCount) === 0) {
    for (const conference of readJson(CONFERENCES_FILE)) {
      await insertConference(connection, conference);
    }
  }

  const [[{ registrationCount }]] = await connection.query(
    "SELECT COUNT(*) AS registrationCount FROM registrations"
  );
  if (Number(registrationCount) === 0) {
    for (const registration of readJson(REGISTRATIONS_FILE)) {
      await insertRegistration(connection, registration);
    }
  }
}

async function ensureHeroSlideColumns(connection) {
  const [columns] = await connection.query("SHOW COLUMNS FROM hero_slides");
  const existing = new Set(columns.map((column) => column.Field));
  const additions = {
    sortOrder: "INT UNSIGNED NOT NULL DEFAULT 0",
    locationCaption: "VARCHAR(120) NOT NULL DEFAULT ''",
    desktopPosition: "VARCHAR(32) NOT NULL DEFAULT ''",
    mobilePosition: "VARCHAR(32) NOT NULL DEFAULT ''",
    customized: "BOOLEAN NOT NULL DEFAULT FALSE",
  };

  for (const [name, definition] of Object.entries(additions)) {
    if (!existing.has(name)) {
      await connection.query(`ALTER TABLE hero_slides ADD COLUMN ${name} ${definition}`);
    }
  }
}

async function ensureRegistrationColumns(connection) {
  const [columns] = await connection.query("SHOW COLUMNS FROM registrations");
  const existing = new Set(columns.map((column) => column.Field));
  const additions = {
    attendeeEmailSentAt: "DATETIME NULL",
    adminEmailSentAt: "DATETIME NULL",
    badgeEmailSentAt: "DATETIME NULL",
    badgeEmailVersion: "INT UNSIGNED NOT NULL DEFAULT 0",
    registrationNumber: "VARCHAR(270) NULL",
    registrationTopic: "VARCHAR(255) NULL",
    verificationToken: "CHAR(43) NULL",
    attendeeEmailSendingAt: "DATETIME NULL",
    adminEmailSendingAt: "DATETIME NULL",
    badgeEmailSendingAt: "DATETIME NULL",
  };

  for (const [name, definition] of Object.entries(additions)) {
    if (!existing.has(name)) {
      await connection.query(`ALTER TABLE registrations ADD COLUMN ${name} ${definition}`);
    }
  }

  const registrationNumberColumn = columns.find((column) => column.Field === "registrationNumber");
  if (registrationNumberColumn && registrationNumberColumn.Type !== "varchar(270)") {
    await connection.query(
      "ALTER TABLE registrations MODIFY COLUMN registrationNumber VARCHAR(270) NULL"
    );
  }

  const [indexes] = await connection.query("SHOW INDEX FROM registrations");
  const existingIndexes = new Set(indexes.map((index) => index.Key_name));
  const uniqueIndexes = {
    registrations_registration_number: "registrationNumber",
    registrations_verification_token: "verificationToken",
  };
  for (const [name, column] of Object.entries(uniqueIndexes)) {
    if (!existingIndexes.has(name)) {
      await connection.query(`ALTER TABLE registrations ADD UNIQUE KEY ${name} (${column})`);
    }
  }
}

async function saveUploadedImage(contentType, imageData) {
  const extension = UPLOADED_IMAGE_EXTENSIONS[contentType];
  if (!extension || !Buffer.isBuffer(imageData) || imageData.length === 0) {
    throw new Error("A supported image type and non-empty image data are required.");
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const filename = `${crypto.randomBytes(16).toString("hex")}${extension}`;
    try {
      await getPool().execute(
        `INSERT INTO uploaded_images (filename, contentType, imageData)
         VALUES (?, ?, ?)`,
        [filename, contentType, imageData]
      );
      return filename;
    } catch (err) {
      if (err.code !== "ER_DUP_ENTRY") throw err;
    }
  }
  throw new Error("Could not allocate a unique uploaded image filename.");
}

async function getUploadedImage(filename) {
  if (typeof filename !== "string" || !/^[a-f0-9]{32}\.(?:jpg|png|webp|gif)$/.test(filename)) {
    return null;
  }
  const [rows] = await getPool().execute(
    "SELECT contentType, imageData FROM uploaded_images WHERE filename = ? LIMIT 1",
    [filename]
  );
  return rows[0] || null;
}

async function syncDefaultHeroSlides(connection) {
  for (const [sortOrder, slide] of DEFAULT_HERO_SLIDES.entries()) {
    const [rows] = await connection.execute(
      "SELECT customized FROM hero_slides WHERE id = ? LIMIT 1",
      [slide.id]
    );
    const values = [
      slide.imagePath,
      slide.altText,
      slide.locationCaption,
      sortOrder,
      slide.desktopFocalPoint,
      slide.mobileFocalPoint,
      slide.id,
    ];

    if (!rows.length) {
      await connection.execute(
        `INSERT INTO hero_slides
          (id, imageUrl, altText, locationCaption, sortOrder, desktopPosition, mobilePosition)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          slide.id,
          slide.imagePath,
          slide.altText,
          slide.locationCaption,
          sortOrder,
          slide.desktopFocalPoint,
          slide.mobileFocalPoint,
        ]
      );
    } else if (!rows[0].customized) {
      await connection.execute(
        `UPDATE hero_slides SET
          imageUrl = ?, altText = ?, locationCaption = ?, sortOrder = ?,
          desktopPosition = ?, mobilePosition = ?
         WHERE id = ?`,
        values
      );
    }
  }
}

async function initialize() {
  const connection = await getPool().getConnection();
  try {
    await connection.query(`
      CREATE TABLE IF NOT EXISTS conferences (
        id VARCHAR(191) PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        description TEXT NOT NULL,
        topics JSON NOT NULL,
        startDate DATE NOT NULL,
        endDate DATE NOT NULL,
        venue VARCHAR(255) NOT NULL,
        city VARCHAR(120) NOT NULL,
        country VARCHAR(120) NOT NULL,
        fee DECIMAL(10, 2) NOT NULL DEFAULT 0,
        listenerFee DECIMAL(10, 2) NOT NULL DEFAULT 0,
        speakerFee DECIMAL(10, 2) NOT NULL DEFAULT 0,
        currency VARCHAR(3) NOT NULL DEFAULT 'usd',
        capacity INT NULL,
        registrationOpen BOOLEAN NOT NULL DEFAULT FALSE,
        imageUrl TEXT NOT NULL
      )
    `);
    await connection.query(`
      CREATE TABLE IF NOT EXISTS registrations (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        conferenceId VARCHAR(191) NOT NULL,
        conferenceTitle VARCHAR(255) NOT NULL,
        attendeeName VARCHAR(255) NOT NULL,
        attendeeEmail VARCHAR(320) NOT NULL,
        ticketType VARCHAR(50) NOT NULL,
        ticketFee DECIMAL(10, 2) NOT NULL DEFAULT 0,
        amountPaid DECIMAL(10, 2) NOT NULL DEFAULT 0,
        currency VARCHAR(3) NOT NULL,
        venue VARCHAR(255) NOT NULL DEFAULT '',
        city VARCHAR(120) NOT NULL DEFAULT '',
        country VARCHAR(120) NOT NULL DEFAULT '',
        startDate DATE NULL,
        endDate DATE NULL,
        stripeSessionId VARCHAR(255) NULL,
        paidAt DATETIME NULL,
        attendeeEmailSentAt DATETIME NULL,
        adminEmailSentAt DATETIME NULL,
        badgeEmailSentAt DATETIME NULL,
        badgeEmailVersion INT UNSIGNED NOT NULL DEFAULT 0,
        registrationNumber VARCHAR(270) NULL,
        registrationTopic VARCHAR(255) NULL,
        verificationToken CHAR(43) NULL,
        attendeeEmailSendingAt DATETIME NULL,
        adminEmailSendingAt DATETIME NULL,
        badgeEmailSendingAt DATETIME NULL,
        INDEX registrations_conference_id (conferenceId),
        UNIQUE KEY registrations_stripe_session_id (stripeSessionId),
        UNIQUE KEY registrations_registration_number (registrationNumber),
        UNIQUE KEY registrations_verification_token (verificationToken)
      )
    `);
    await ensureRegistrationColumns(connection);
    await connection.query(`
      CREATE TABLE IF NOT EXISTS hero_slides (
        id INT UNSIGNED NOT NULL PRIMARY KEY,
        imageUrl TEXT NOT NULL,
        altText VARCHAR(255) NOT NULL,
        locationCaption VARCHAR(120) NOT NULL DEFAULT '',
        sortOrder INT UNSIGNED NOT NULL DEFAULT 0,
        desktopPosition VARCHAR(32) NOT NULL DEFAULT '',
        mobilePosition VARCHAR(32) NOT NULL DEFAULT '',
        customized BOOLEAN NOT NULL DEFAULT FALSE
      )
    `);
    await connection.query(`
      CREATE TABLE IF NOT EXISTS uploaded_images (
        filename VARCHAR(40) NOT NULL PRIMARY KEY,
        contentType VARCHAR(32) NOT NULL,
        imageData MEDIUMBLOB NOT NULL,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await ensureHeroSlideColumns(connection);
    await connection.beginTransaction();
    await migrateJsonData(connection);
    await syncDefaultHeroSlides(connection);
    await connection.commit();
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function getAllConferences() {
  const [rows] = await getPool().query(
    "SELECT * FROM conferences ORDER BY startDate ASC"
  );
  return rows.map(conferenceFromRow);
}

async function getUpcomingConferences() {
  const [rows] = await getPool().execute(
    "SELECT * FROM conferences WHERE endDate >= ? ORDER BY startDate ASC",
    [new Date().toISOString().slice(0, 10)]
  );
  return rows.map(conferenceFromRow);
}

async function getConferenceById(id) {
  const [rows] = await getPool().execute(
    "SELECT * FROM conferences WHERE id = ? LIMIT 1",
    [id]
  );
  return rows.length ? conferenceFromRow(rows[0]) : undefined;
}

async function saveConference(conference) {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute("DELETE FROM conferences WHERE id = ?", [conference.id]);
    await insertConference(connection, conference);
    await connection.commit();
    return conference;
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function deleteConference(id) {
  await getPool().execute("DELETE FROM conferences WHERE id = ?", [id]);
}

async function addRegistration(registration) {
  const pool = getPool();
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const registrationNumber = generateRegistrationNumber(registration.registrationTopic);
    const verificationToken = generateVerificationToken();
    try {
      const registrationId = await insertRegistration(pool, {
        ...registration,
        registrationNumber,
        verificationToken,
      });
      return {
        inserted: true,
        registrationId: String(registrationId),
        registrationNumber,
        verificationToken,
      };
    } catch (err) {
      if (err.code !== "ER_DUP_ENTRY") throw err;
      if (registration.stripeSessionId) {
        const [rows] = await pool.execute(
          `SELECT id, conferenceTitle, registrationTopic, registrationNumber, verificationToken
           FROM registrations WHERE stripeSessionId = ? LIMIT 1`,
          [registration.stripeSessionId]
        );
        if (rows.length) {
          const existing = await ensureRegistrationIdentifiers(
            pool,
            rows[0],
            registration.registrationTopic
          );
          return {
            inserted: false,
            registrationId: String(existing.id),
            registrationNumber: existing.registrationNumber,
            verificationToken: existing.verificationToken,
          };
        }
      }
    }
  }
  throw new Error("Could not allocate a unique registration number after 100 attempts.");
}

async function ensureRegistrationIdentifiers(pool, registration, registrationTopic) {
  if (registration.registrationNumber && registration.verificationToken) return registration;

  for (let attempt = 0; attempt < 100; attempt += 1) {
    const registrationNumber =
      registration.registrationNumber ||
      generateRegistrationNumber(registration.registrationTopic || registrationTopic);
    const verificationToken =
      registration.verificationToken || generateVerificationToken();
    try {
      await pool.execute(
        `UPDATE registrations
         SET registrationNumber = COALESCE(registrationNumber, ?),
             registrationTopic = COALESCE(registrationTopic, ?),
             verificationToken = COALESCE(verificationToken, ?)
         WHERE id = ?`,
        [
          registrationNumber,
          registration.registrationTopic || registrationTopic,
          verificationToken,
          registration.id,
        ]
      );
      const [rows] = await pool.execute(
        `SELECT id, registrationNumber, registrationTopic, verificationToken
         FROM registrations WHERE id = ? LIMIT 1`,
        [registration.id]
      );
      if (rows.length && rows[0].registrationNumber && rows[0].verificationToken) {
        return rows[0];
      }
    } catch (err) {
      if (err.code !== "ER_DUP_ENTRY") throw err;
    }
  }
  throw new Error("Could not allocate unique registration identifiers.");
}

async function getRegistrationByVerificationToken(token) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [rows] = await getPool().execute(
    `SELECT registrationNumber, attendeeName, conferenceTitle, ticketType,
       venue, city, country, startDate, endDate
     FROM registrations WHERE verificationToken = ? LIMIT 1`,
    [token]
  );
  return rows[0] || null;
}

function registrationEmailColumns(recipient) {
  if (recipient === "attendee") {
    return { sentAt: "attendeeEmailSentAt", sendingAt: "attendeeEmailSendingAt" };
  }
  if (recipient === "admin") {
    return { sentAt: "adminEmailSentAt", sendingAt: "adminEmailSendingAt" };
  }
  if (recipient === "badge") {
    return {
      sentAt: "badgeEmailSentAt",
      sendingAt: "badgeEmailSendingAt",
      version: "badgeEmailVersion",
    };
  }
  throw new Error("Unknown registration email recipient.");
}

async function claimRegistrationEmail(stripeSessionId, recipient, version) {
  const columns = registrationEmailColumns(recipient);
  if (columns.version && (!Number.isInteger(version) || version < 1)) {
    throw new Error("A valid badge email version is required.");
  }
  const unsentCondition = columns.version
    ? `(${columns.sentAt} IS NULL OR ${columns.version} < ?)`
    : `${columns.sentAt} IS NULL`;
  const values = columns.version ? [stripeSessionId, version] : [stripeSessionId];
  const [result] = await getPool().execute(
    `UPDATE registrations
     SET ${columns.sendingAt} = CURRENT_TIMESTAMP
     WHERE stripeSessionId = ?
       AND ${unsentCondition}
       AND (
         ${columns.sendingAt} IS NULL
         OR ${columns.sendingAt} < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 15 MINUTE)
       )`,
    values
  );
  return result.affectedRows === 1;
}

async function getRegistrationEmailStatus(stripeSessionId, recipient, version) {
  const columns = registrationEmailColumns(recipient);
  if (columns.version && (!Number.isInteger(version) || version < 1)) {
    throw new Error("A valid badge email version is required.");
  }
  const selectedColumns = [columns.sentAt, columns.sendingAt];
  if (columns.version) selectedColumns.push(columns.version);
  const [rows] = await getPool().execute(
    `SELECT ${selectedColumns.join(", ")}
     FROM registrations WHERE stripeSessionId = ? LIMIT 1`,
    [stripeSessionId]
  );
  if (!rows.length) throw new Error("Registration not found for email delivery.");
  if (
    rows[0][columns.sentAt] &&
    (!columns.version || rows[0][columns.version] >= version)
  ) {
    return "sent";
  }
  return rows[0][columns.sendingAt] ? "sending" : "pending";
}

async function markRegistrationEmailSent(stripeSessionId, recipient, version) {
  const columns = registrationEmailColumns(recipient);
  if (columns.version && (!Number.isInteger(version) || version < 1)) {
    throw new Error("A valid badge email version is required.");
  }
  const versionUpdate = columns.version ? `, ${columns.version} = ?` : "";
  const values = columns.version
    ? [version, stripeSessionId]
    : [stripeSessionId];
  const [result] = await getPool().execute(
    `UPDATE registrations
     SET ${columns.sentAt} = CURRENT_TIMESTAMP${versionUpdate}, ${columns.sendingAt} = NULL
     WHERE stripeSessionId = ?`,
    values
  );
  if (result.affectedRows !== 1) {
    throw new Error("Could not record registration email delivery.");
  }
}

async function markRegistrationConfirmationAndBadgeSent(stripeSessionId, badgeVersion) {
  if (!Number.isInteger(badgeVersion) || badgeVersion < 1) {
    throw new Error("A valid badge email version is required.");
  }
  const [result] = await getPool().execute(
    `UPDATE registrations
     SET attendeeEmailSentAt = CURRENT_TIMESTAMP,
         badgeEmailSentAt = CURRENT_TIMESTAMP,
         badgeEmailVersion = ?,
         attendeeEmailSendingAt = NULL,
         badgeEmailSendingAt = NULL
     WHERE stripeSessionId = ?`,
    [badgeVersion, stripeSessionId]
  );
  if (result.affectedRows !== 1) {
    throw new Error("Could not record registration confirmation and badge delivery.");
  }
}

async function releaseRegistrationEmailClaim(stripeSessionId, recipient, version) {
  const columns = registrationEmailColumns(recipient);
  if (columns.version && (!Number.isInteger(version) || version < 1)) {
    throw new Error("A valid badge email version is required.");
  }
  const unsentCondition = columns.version
    ? `(${columns.sentAt} IS NULL OR ${columns.version} < ?)`
    : `${columns.sentAt} IS NULL`;
  const values = columns.version ? [stripeSessionId, version] : [stripeSessionId];
  await getPool().execute(
    `UPDATE registrations
     SET ${columns.sendingAt} = NULL
     WHERE stripeSessionId = ? AND ${unsentCondition}`,
    values
  );
}

async function getRegistrationsForConference(conferenceId) {
  const [rows] = await getPool().execute(
    "SELECT * FROM registrations WHERE conferenceId = ? ORDER BY id ASC",
    [conferenceId]
  );
  return rows.map(registrationFromRow);
}

async function getAllRegistrations() {
  const [rows] = await getPool().query("SELECT * FROM registrations ORDER BY id ASC");
  return rows.map(registrationFromRow);
}

async function getHeroSlides() {
  const [rows] = await getPool().query(
    `SELECT id, imageUrl, altText, locationCaption, sortOrder,
      desktopPosition AS desktopFocalPoint, mobilePosition AS mobileFocalPoint
     FROM hero_slides ORDER BY sortOrder ASC, id ASC`
  );
  return rows.map((row) => ({ ...row, imagePath: row.imageUrl }));
}

async function saveHeroSlide(id, slide) {
  const [result] = await getPool().execute(
    `UPDATE hero_slides SET imageUrl = ?, altText = ?, locationCaption = ?,
      desktopPosition = ?, mobilePosition = ?, customized = TRUE
     WHERE id = ?`,
    [
      slide.imageUrl,
      slide.altText,
      slide.locationCaption,
      slide.desktopFocalPoint,
      slide.mobileFocalPoint,
      id,
    ]
  );
  if (result.affectedRows === 0) {
    const [rows] = await getPool().execute(
      "SELECT id FROM hero_slides WHERE id = ? LIMIT 1",
      [id]
    );
    if (!rows.length) throw new Error(`Hero slide ${id} does not exist.`);
  }
}

module.exports = {
  initialize,
  getAllConferences,
  getUpcomingConferences,
  getConferenceById,
  saveConference,
  deleteConference,
  saveUploadedImage,
  getUploadedImage,
  addRegistration,
  getRegistrationByVerificationToken,
  claimRegistrationEmail,
  getRegistrationEmailStatus,
  markRegistrationEmailSent,
  markRegistrationConfirmationAndBadgeSent,
  releaseRegistrationEmailClaim,
  getRegistrationsForConference,
  getAllRegistrations,
  getHeroSlides,
  saveHeroSlide,
};
