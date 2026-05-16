const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const mysql = require("mysql2/promise");
const nodemailer = require("nodemailer");

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const index = trimmed.indexOf("=");
    const key = trimmed.slice(0, index).trim();
    const rawValue = trimmed.slice(index + 1).trim();
    const value = rawValue.replace(/^["']|["']$/g, "");
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(path.join(__dirname, ".env"));

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const GALLERY_UPLOAD_DIR = path.join(PUBLIC_DIR, "uploads", "gallery");
const MEMBER_UPLOAD_DIR = path.join(PUBLIC_DIR, "uploads", "members");
const SEED_PATH = path.join(ROOT, "data", "db.json");
const ADMIN_USER = process.env.ADMIN_USER || "admin";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "ChangeMe2026!";
const MYSQL_HOST = process.env.MYSQL_HOST || "localhost";
const MYSQL_PORT = Number(process.env.MYSQL_PORT || 3306);
const MYSQL_USER = process.env.MYSQL_USER || "root";
const MYSQL_PASSWORD = process.env.MYSQL_PASSWORD || "";
const MYSQL_DATABASE = process.env.MYSQL_DATABASE || "trent_robins_cc";
const SMTP_HOST = process.env.SMTP_HOST || "";
const SMTP_PORT = Number(process.env.SMTP_PORT || 587);
const SMTP_SECURE = process.env.SMTP_SECURE === "true";
const SMTP_USER = process.env.SMTP_USER || "";
const SMTP_PASSWORD = process.env.SMTP_PASSWORD || "";
const EMAIL_FROM = process.env.EMAIL_FROM || SMTP_USER || "Trent Robins Cricket Club <no-reply@trentrobinscc.co.uk>";
const sessions = new Set();
let pool;
let mailer;

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(payload));
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 80 * 1024 * 1024) {
        reject(new Error("Request body is too large."));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!body) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error("Invalid JSON."));
      }
    });
    req.on("error", reject);
  });
}

function publicMembership(membership) {
  const copy = { ...membership };
  delete copy.adminNotes;
  return copy;
}

function slug(prefix) {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
}

function requireAdmin(req, res) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!sessions.has(token)) {
    sendError(res, 401, "Admin login required.");
    return false;
  }
  return true;
}

function cleanString(value) {
  return String(value || "").trim();
}

function emailEnabled() {
  return Boolean(SMTP_HOST && SMTP_USER && SMTP_PASSWORD);
}

function getMailer() {
  if (!mailer) {
    mailer = nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_SECURE,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 10000,
      auth: {
        user: SMTP_USER,
        pass: SMTP_PASSWORD
      }
    });
  }
  return mailer;
}

async function sendEmail({ to, subject, text }) {
  if (!emailEnabled()) {
    const message = "SMTP settings are not configured.";
    console.log(`Email skipped for ${to}: ${message}`);
    return { sent: false, message };
  }
  try {
    await getMailer().sendMail({
      from: EMAIL_FROM,
      to,
      subject,
      text
    });
    return { sent: true, message: "Email sent successfully." };
  } catch (error) {
    console.error(`Email failed for ${to}: ${error.message}`);
    return { sent: false, message: error.message };
  }
}

function membershipStatusText(status) {
  const labels = {
    completed: "approved",
    approved_pending_receipt: "approved",
    rejected: "rejected",
    cancelled: "cancelled"
  };
  return labels[status] || status.replaceAll("_", " ");
}

async function sendMembershipApplicationEmail(membership) {
  return sendEmail({
    to: membership.email,
    subject: "Membership application received",
    text: `Dear ${membership.name},

Thank you for applying for Trent Robins Cricket Club membership.

We have received your application for ${membership.membershipType}. The admin team will review it and contact you with the next update.

Regards,
Trent Robins Cricket Club`
  });
}

async function sendMembershipStatusEmail(membership) {
  const statusText = membershipStatusText(membership.status);
  const reason = cleanString(membership.adminNotes);
  const reasonText = reason ? `\n\nReason: ${reason}` : "";
  return sendEmail({
    to: membership.email,
    subject: `Membership application ${statusText}`,
    text: `Dear ${membership.name},

Your Trent Robins Cricket Club membership application has been ${statusText}.${reasonText}

Regards,
Trent Robins Cricket Club`
  });
}

function imageExtension(mimeType) {
  const extensions = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif"
  };
  return extensions[mimeType] || "";
}

function storeGalleryImage(id, image) {
  if (!image.startsWith("data:image/")) return image;

  const match = image.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    throw new Error("Gallery image upload must be a base64 image.");
  }

  const extension = imageExtension(match[1]);
  if (!extension) {
    throw new Error("Gallery image must be JPG, PNG, WEBP, or GIF.");
  }

  fs.mkdirSync(GALLERY_UPLOAD_DIR, { recursive: true });
  const fileName = `${id}${extension}`;
  const filePath = path.join(GALLERY_UPLOAD_DIR, fileName);
  fs.writeFileSync(filePath, Buffer.from(match[2], "base64"));
  return `/uploads/gallery/${fileName}`;
}

function storeMemberPhoto(id, image) {
  if (!image.startsWith("data:image/")) return image;

  const match = image.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    throw new Error("Member photo upload must be a base64 image.");
  }

  const extension = imageExtension(match[1]);
  if (!extension) {
    throw new Error("Member photo must be JPG, PNG, WEBP, or GIF.");
  }

  fs.mkdirSync(MEMBER_UPLOAD_DIR, { recursive: true });
  const fileName = `${id}${extension}`;
  const filePath = path.join(MEMBER_UPLOAD_DIR, fileName);
  fs.writeFileSync(filePath, Buffer.from(match[2], "base64"));
  return `/uploads/members/${fileName}`;
}

function eventType(date) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const eventDate = new Date(`${date}T00:00:00`);
  return eventDate >= today ? "upcoming" : "past";
}

function mysqlDateTime(value) {
  if (!value) return null;
  return new Date(value).toISOString().slice(0, 19).replace("T", " ");
}

function isoDateTime(value) {
  if (!value) return "";
  return new Date(value).toISOString();
}

function dateOnly(value) {
  if (!value) return "";
  if (typeof value === "string") return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

function parseGoals(value) {
  try {
    const goals = JSON.parse(value || "[]");
    return Array.isArray(goals) ? goals : [];
  } catch {
    return [];
  }
}

function quoteIdentifier(identifier) {
  if (!/^[A-Za-z0-9_]+$/.test(identifier)) {
    throw new Error("MYSQL_DATABASE can only contain letters, numbers, and underscores.");
  }
  return `\`${identifier}\``;
}

function readSeedData() {
  if (!fs.existsSync(SEED_PATH)) {
    return {
      site: {
        clubName: "Trent Robins Cricket Club",
        tagline: "Built on pride, discipline, and community cricket.",
        email: "info@trentrobinscc.co.uk",
        phone: "+44 7000 000000",
        address: "Trent Robins Cricket Ground, Nottingham, United Kingdom",
        vision: "To become a respected community cricket club where players, families, and supporters grow together through sport.",
        mission: "To provide inclusive coaching, competitive cricket, memorable events, and a strong club culture for every member.",
        goals: [
          "Develop junior and senior players through structured coaching.",
          "Host high-quality fixtures, tournaments, and social events.",
          "Grow membership with a transparent approval and payment process.",
          "Create a welcoming environment for players, volunteers, and families."
        ],
        about: "Trent Robins Cricket Club brings together passionate cricketers and supporters with a shared love of the game."
      },
      events: [],
      gallery: [],
      memberships: [],
      contacts: []
    };
  }
  return JSON.parse(fs.readFileSync(SEED_PATH, "utf8"));
}

async function ensureColumn(table, column, definition) {
  const [rows] = await pool.query(
    `SELECT COUNT(*) AS count
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [MYSQL_DATABASE, table, column]
  );
  if (rows[0].count === 0) {
    await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

async function initializeDatabase() {
  const serverConnection = await mysql.createConnection({
    host: MYSQL_HOST,
    port: MYSQL_PORT,
    user: MYSQL_USER,
    password: MYSQL_PASSWORD,
    multipleStatements: false
  });
  await serverConnection.query(
    `CREATE DATABASE IF NOT EXISTS ${quoteIdentifier(MYSQL_DATABASE)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  );
  await serverConnection.end();

  pool = mysql.createPool({
    host: MYSQL_HOST,
    port: MYSQL_PORT,
    user: MYSQL_USER,
    password: MYSQL_PASSWORD,
    database: MYSQL_DATABASE,
    waitForConnections: true,
    connectionLimit: 10,
    namedPlaceholders: false,
    dateStrings: false
  });

  await ensureSchema();
  await seedIfEmpty();
}

async function ensureSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS site (
      id TINYINT NOT NULL PRIMARY KEY,
      club_name VARCHAR(180) NOT NULL,
      tagline TEXT,
      email VARCHAR(180),
      phone VARCHAR(80),
      address TEXT,
      vision TEXT,
      mission TEXT,
      goals_json LONGTEXT NOT NULL,
      about TEXT,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS events (
      id VARCHAR(80) NOT NULL PRIMARY KEY,
      title VARCHAR(220) NOT NULL,
      event_date DATE NOT NULL,
      event_time VARCHAR(10),
      location VARCHAR(220) NOT NULL,
      summary TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS gallery (
      id VARCHAR(80) NOT NULL PRIMARY KEY,
      title VARCHAR(220) NOT NULL,
      category VARCHAR(80) NOT NULL DEFAULT 'general',
      event_id VARCHAR(80),
      image LONGTEXT NOT NULL,
      uploaded_at DATETIME NOT NULL
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS memberships (
      id VARCHAR(80) NOT NULL PRIMARY KEY,
      name VARCHAR(180) NOT NULL,
      email VARCHAR(180) NOT NULL,
      phone VARCHAR(80) NOT NULL,
      age_group VARCHAR(80),
      membership_type VARCHAR(120) NOT NULL,
      cricket_role VARCHAR(160),
      member_photo LONGTEXT NULL,
      member_photo_name VARCHAR(220) NULL,
      message TEXT,
      status VARCHAR(40) NOT NULL DEFAULT 'pending',
      submitted_at DATETIME NOT NULL,
      approved_at DATETIME NULL,
      receipt_file LONGTEXT NULL,
      receipt_file_name VARCHAR(220) NULL,
      receipt_uploaded_at DATETIME NULL,
      admin_notes TEXT
    )
  `);
  await ensureColumn("memberships", "member_photo", "LONGTEXT NULL");
  await ensureColumn("memberships", "member_photo_name", "VARCHAR(220) NULL");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS contacts (
      id VARCHAR(80) NOT NULL PRIMARY KEY,
      name VARCHAR(180) NOT NULL,
      email VARCHAR(180) NOT NULL,
      phone VARCHAR(80),
      subject VARCHAR(220),
      message TEXT NOT NULL,
      submitted_at DATETIME NOT NULL,
      status VARCHAR(40) NOT NULL DEFAULT 'new'
    )
  `);
}

async function seedIfEmpty() {
  const seed = readSeedData();
  const [[siteCount]] = await pool.query("SELECT COUNT(*) AS count FROM site");
  if (siteCount.count === 0) {
    await upsertSite(seed.site);
  }

  const [[eventCount]] = await pool.query("SELECT COUNT(*) AS count FROM events");
  if (eventCount.count === 0) {
    for (const event of seed.events || []) {
      await insertEvent(event);
    }
  }

  const [[galleryCount]] = await pool.query("SELECT COUNT(*) AS count FROM gallery");
  if (galleryCount.count === 0) {
    for (const item of seed.gallery || []) {
      await insertGallery(item);
    }
  }

  const [[memberCount]] = await pool.query("SELECT COUNT(*) AS count FROM memberships");
  if (memberCount.count === 0) {
    for (const membership of seed.memberships || []) {
      await insertMembership(membership);
    }
  }

  const [[contactCount]] = await pool.query("SELECT COUNT(*) AS count FROM contacts");
  if (contactCount.count === 0) {
    for (const contact of seed.contacts || []) {
      await insertContact(contact);
    }
  }
}

function mapSite(row) {
  return {
    clubName: row.club_name,
    tagline: row.tagline || "",
    email: row.email || "",
    phone: row.phone || "",
    address: row.address || "",
    vision: row.vision || "",
    mission: row.mission || "",
    goals: parseGoals(row.goals_json),
    about: row.about || ""
  };
}

function mapEvent(row) {
  const date = dateOnly(row.event_date);
  return {
    id: row.id,
    title: row.title,
    date,
    time: row.event_time || "",
    location: row.location,
    type: eventType(date),
    summary: row.summary || ""
  };
}

function mapGallery(row) {
  return {
    id: row.id,
    title: row.title,
    category: row.category || "general",
    eventId: row.event_id || "",
    image: row.image,
    uploadedAt: isoDateTime(row.uploaded_at)
  };
}

function mapMembership(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    ageGroup: row.age_group || "",
    membershipType: row.membership_type,
    cricketRole: row.cricket_role || "",
    memberPhoto: row.member_photo
      ? {
          file: row.member_photo,
          fileName: row.member_photo_name || "member-photo"
        }
      : null,
    message: row.message || "",
    status: row.status,
    submittedAt: isoDateTime(row.submitted_at),
    approvedAt: isoDateTime(row.approved_at),
    receipt: row.receipt_file
      ? {
          file: row.receipt_file,
          fileName: row.receipt_file_name || "treasurer-receipt",
          uploadedAt: isoDateTime(row.receipt_uploaded_at)
        }
      : null,
    adminNotes: row.admin_notes || ""
  };
}

function mapContact(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone || "",
    subject: row.subject || "",
    message: row.message,
    submittedAt: isoDateTime(row.submitted_at),
    status: row.status
  };
}

async function getSite() {
  const [rows] = await pool.query("SELECT * FROM site WHERE id = 1");
  return rows[0] ? mapSite(rows[0]) : mapSite({ club_name: "Trent Robins Cricket Club", goals_json: "[]" });
}

async function upsertSite(site) {
  const nextSite = {
    clubName: cleanString(site.clubName) || "Trent Robins Cricket Club",
    tagline: cleanString(site.tagline),
    email: cleanString(site.email),
    phone: cleanString(site.phone),
    address: cleanString(site.address),
    vision: cleanString(site.vision),
    mission: cleanString(site.mission),
    about: cleanString(site.about),
    goals: Array.isArray(site.goals) ? site.goals.map(cleanString).filter(Boolean) : []
  };
  await pool.query(
    `INSERT INTO site (id, club_name, tagline, email, phone, address, vision, mission, goals_json, about)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
      club_name = VALUES(club_name),
      tagline = VALUES(tagline),
      email = VALUES(email),
      phone = VALUES(phone),
      address = VALUES(address),
      vision = VALUES(vision),
      mission = VALUES(mission),
      goals_json = VALUES(goals_json),
      about = VALUES(about)`,
    [
      nextSite.clubName,
      nextSite.tagline,
      nextSite.email,
      nextSite.phone,
      nextSite.address,
      nextSite.vision,
      nextSite.mission,
      JSON.stringify(nextSite.goals),
      nextSite.about
    ]
  );
  return nextSite;
}

async function getEvents(order = "ASC") {
  const direction = order === "DESC" ? "DESC" : "ASC";
  const [rows] = await pool.query(`SELECT * FROM events ORDER BY event_date ${direction}, event_time ${direction}`);
  return rows.map(mapEvent);
}

async function getEventById(id) {
  const [rows] = await pool.query("SELECT * FROM events WHERE id = ?", [id]);
  return rows[0] ? mapEvent(rows[0]) : null;
}

async function insertEvent(event) {
  const item = {
    id: event.id || slug("event"),
    title: cleanString(event.title),
    date: cleanString(event.date),
    time: cleanString(event.time),
    location: cleanString(event.location),
    summary: cleanString(event.summary)
  };
  await pool.query(
    "INSERT INTO events (id, title, event_date, event_time, location, summary) VALUES (?, ?, ?, ?, ?, ?)",
    [item.id, item.title, item.date, item.time, item.location, item.summary]
  );
  return { ...item, type: eventType(item.date) };
}

async function updateEvent(id, body) {
  const current = await getEventById(id);
  if (!current) return null;
  const event = {
    id,
    title: cleanString(body.title) || current.title,
    date: cleanString(body.date) || current.date,
    time: cleanString(body.time),
    location: cleanString(body.location) || current.location,
    summary: cleanString(body.summary)
  };
  await pool.query(
    "UPDATE events SET title = ?, event_date = ?, event_time = ?, location = ?, summary = ? WHERE id = ?",
    [event.title, event.date, event.time, event.location, event.summary, id]
  );
  return { ...event, type: eventType(event.date) };
}

async function deleteEvent(id) {
  const [result] = await pool.query("DELETE FROM events WHERE id = ?", [id]);
  return result.affectedRows > 0;
}

async function getGallery() {
  const [rows] = await pool.query("SELECT * FROM gallery ORDER BY uploaded_at DESC");
  return rows.map(mapGallery);
}

async function insertGallery(item) {
  const id = item.id || slug("gallery");
  const galleryItem = {
    id,
    title: cleanString(item.title),
    category: cleanString(item.category) || "general",
    eventId: cleanString(item.eventId),
    image: storeGalleryImage(id, cleanString(item.image)),
    uploadedAt: item.uploadedAt || new Date().toISOString()
  };
  await pool.query(
    "INSERT INTO gallery (id, title, category, event_id, image, uploaded_at) VALUES (?, ?, ?, ?, ?, ?)",
    [
      galleryItem.id,
      galleryItem.title,
      galleryItem.category,
      galleryItem.eventId || null,
      galleryItem.image,
      mysqlDateTime(galleryItem.uploadedAt)
    ]
  );
  return galleryItem;
}

async function deleteGallery(id) {
  const [result] = await pool.query("DELETE FROM gallery WHERE id = ?", [id]);
  return result.affectedRows > 0;
}

async function getMemberships() {
  const [rows] = await pool.query("SELECT * FROM memberships ORDER BY submitted_at DESC");
  return rows.map(mapMembership);
}

async function getMembershipById(id) {
  const [rows] = await pool.query("SELECT * FROM memberships WHERE id = ?", [id]);
  return rows[0] ? mapMembership(rows[0]) : null;
}

async function insertMembership(membership) {
  const id = membership.id || slug("member");
  const memberPhoto = membership.memberPhoto
    ? {
        file: storeMemberPhoto(id, cleanString(membership.memberPhoto.file)),
        fileName: cleanString(membership.memberPhoto.fileName) || "member-photo"
      }
    : null;
  const item = {
    id,
    name: cleanString(membership.name),
    email: cleanString(membership.email),
    phone: cleanString(membership.phone),
    ageGroup: cleanString(membership.ageGroup),
    membershipType: cleanString(membership.membershipType),
    cricketRole: cleanString(membership.cricketRole),
    memberPhoto,
    message: cleanString(membership.message),
    status: cleanString(membership.status) || "pending",
    submittedAt: membership.submittedAt || new Date().toISOString(),
    approvedAt: membership.approvedAt || "",
    receipt: membership.receipt || null,
    adminNotes: cleanString(membership.adminNotes)
  };
  await pool.query(
    `INSERT INTO memberships
      (id, name, email, phone, age_group, membership_type, cricket_role, member_photo, member_photo_name, message, status, submitted_at, approved_at, receipt_file, receipt_file_name, receipt_uploaded_at, admin_notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      item.id,
      item.name,
      item.email,
      item.phone,
      item.ageGroup,
      item.membershipType,
      item.cricketRole,
      item.memberPhoto ? item.memberPhoto.file : null,
      item.memberPhoto ? item.memberPhoto.fileName : null,
      item.message,
      item.status,
      mysqlDateTime(item.submittedAt),
      item.approvedAt ? mysqlDateTime(item.approvedAt) : null,
      item.receipt ? item.receipt.file : null,
      item.receipt ? item.receipt.fileName : null,
      item.receipt ? mysqlDateTime(item.receipt.uploadedAt || new Date().toISOString()) : null,
      item.adminNotes
    ]
  );
  return item;
}

async function updateMembershipStatus(id, status, adminNotes) {
  const current = await getMembershipById(id);
  if (!current) return null;
  const approvedAt = ["approved_pending_receipt", "completed"].includes(status) && !current.approvedAt
    ? new Date().toISOString()
    : current.approvedAt;
  await pool.query(
    "UPDATE memberships SET status = ?, admin_notes = ?, approved_at = ? WHERE id = ?",
    [status, cleanString(adminNotes), approvedAt ? mysqlDateTime(approvedAt) : null, id]
  );
  return getMembershipById(id);
}

async function updateMembershipReceipt(id, receipt) {
  const current = await getMembershipById(id);
  if (!current) return null;
  await pool.query(
    "UPDATE memberships SET receipt_file = ?, receipt_file_name = ?, receipt_uploaded_at = ? WHERE id = ?",
    [receipt.file, receipt.fileName, mysqlDateTime(receipt.uploadedAt), id]
  );
  return getMembershipById(id);
}

async function getContacts() {
  const [rows] = await pool.query("SELECT * FROM contacts ORDER BY submitted_at DESC");
  return rows.map(mapContact);
}

async function getContactById(id) {
  const [rows] = await pool.query("SELECT * FROM contacts WHERE id = ?", [id]);
  return rows[0] ? mapContact(rows[0]) : null;
}

async function insertContact(contact) {
  const item = {
    id: contact.id || slug("contact"),
    name: cleanString(contact.name),
    email: cleanString(contact.email),
    phone: cleanString(contact.phone),
    subject: cleanString(contact.subject),
    message: cleanString(contact.message),
    submittedAt: contact.submittedAt || new Date().toISOString(),
    status: cleanString(contact.status) || "new"
  };
  await pool.query(
    "INSERT INTO contacts (id, name, email, phone, subject, message, submitted_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [item.id, item.name, item.email, item.phone, item.subject, item.message, mysqlDateTime(item.submittedAt), item.status]
  );
  return item;
}

async function updateContactStatus(id, status) {
  const current = await getContactById(id);
  if (!current) return null;
  await pool.query("UPDATE contacts SET status = ? WHERE id = ?", [cleanString(status) || current.status, id]);
  return getContactById(id);
}

async function handleApi(req, res, pathname) {
  try {
    if (req.method === "GET" && pathname === "/api/site") {
      sendJson(res, 200, { site: await getSite() });
      return;
    }

    if (req.method === "GET" && pathname === "/api/events") {
      sendJson(res, 200, { events: await getEvents("ASC") });
      return;
    }

    if (req.method === "GET" && pathname === "/api/gallery") {
      sendJson(res, 200, { gallery: await getGallery() });
      return;
    }

    if (req.method === "POST" && pathname === "/api/memberships") {
      const body = await readBody(req);
      const membership = {
        id: slug("member"),
        name: cleanString(body.name),
        email: cleanString(body.email),
        phone: cleanString(body.phone),
        ageGroup: cleanString(body.ageGroup),
        membershipType: cleanString(body.membershipType),
        cricketRole: cleanString(body.cricketRole),
        memberPhoto: body.memberPhoto
          ? {
              file: cleanString(body.memberPhoto.file),
              fileName: cleanString(body.memberPhoto.fileName) || "member-photo"
            }
          : null,
        message: cleanString(body.message),
        status: "pending",
        submittedAt: new Date().toISOString(),
        approvedAt: "",
        receipt: null,
        adminNotes: ""
      };
      if (!membership.name || !membership.email || !membership.phone || !membership.membershipType) {
        sendError(res, 400, "Name, email, phone, and membership type are required.");
        return;
      }
      if (membership.memberPhoto && !membership.memberPhoto.file.startsWith("data:image/")) {
        sendError(res, 400, "Member photo must be an image file.");
        return;
      }
      const savedMembership = await insertMembership(membership);
      const email = await sendMembershipApplicationEmail(savedMembership);
      sendJson(res, 201, { membership: publicMembership(savedMembership), email });
      return;
    }

    if (req.method === "POST" && pathname === "/api/contact") {
      const body = await readBody(req);
      const contact = {
        id: slug("contact"),
        name: cleanString(body.name),
        email: cleanString(body.email),
        phone: cleanString(body.phone),
        subject: cleanString(body.subject),
        message: cleanString(body.message),
        submittedAt: new Date().toISOString(),
        status: "new"
      };
      if (!contact.name || !contact.email || !contact.message) {
        sendError(res, 400, "Name, email, and message are required.");
        return;
      }
      await insertContact(contact);
      sendJson(res, 201, { contact });
      return;
    }

    if (req.method === "POST" && pathname === "/api/admin/login") {
      const body = await readBody(req);
      if (body.username === ADMIN_USER && body.password === ADMIN_PASSWORD) {
        const token = crypto.randomBytes(24).toString("hex");
        sessions.add(token);
        sendJson(res, 200, {
          token,
          admin: { username: ADMIN_USER },
          message: "Logged in."
        });
        return;
      }
      sendError(res, 401, "Invalid admin credentials.");
      return;
    }

    if (pathname.startsWith("/api/admin/")) {
      if (!requireAdmin(req, res)) return;

      if (req.method === "GET" && pathname === "/api/admin/dashboard") {
        const [site, events, gallery, memberships, contacts] = await Promise.all([
          getSite(),
          getEvents("DESC"),
          getGallery(),
          getMemberships(),
          getContacts()
        ]);
        sendJson(res, 200, { site, events, gallery, memberships, contacts });
        return;
      }

      if (req.method === "PUT" && pathname === "/api/admin/site") {
        const body = await readBody(req);
        const current = await getSite();
        const site = await upsertSite({
          ...current,
          clubName: cleanString(body.clubName) || current.clubName,
          tagline: cleanString(body.tagline),
          email: cleanString(body.email),
          phone: cleanString(body.phone),
          address: cleanString(body.address),
          vision: cleanString(body.vision),
          mission: cleanString(body.mission),
          about: cleanString(body.about),
          goals: Array.isArray(body.goals) ? body.goals.map(cleanString).filter(Boolean) : current.goals
        });
        sendJson(res, 200, { site });
        return;
      }

      if (req.method === "POST" && pathname === "/api/admin/events") {
        const body = await readBody(req);
        const event = {
          id: slug("event"),
          title: cleanString(body.title),
          date: cleanString(body.date),
          time: cleanString(body.time),
          location: cleanString(body.location),
          summary: cleanString(body.summary)
        };
        if (!event.title || !event.date || !event.location) {
          sendError(res, 400, "Event title, date, and location are required.");
          return;
        }
        await insertEvent(event);
        sendJson(res, 201, { event: { ...event, type: eventType(event.date) } });
        return;
      }

      const eventMatch = pathname.match(/^\/api\/admin\/events\/([^/]+)$/);
      if (eventMatch) {
        const event = await getEventById(eventMatch[1]);
        if (!event) {
          sendError(res, 404, "Event not found.");
          return;
        }
        if (req.method === "PUT") {
          const body = await readBody(req);
          sendJson(res, 200, { event: await updateEvent(event.id, body) });
          return;
        }
        if (req.method === "DELETE") {
          await deleteEvent(event.id);
          sendJson(res, 200, { ok: true });
          return;
        }
      }

      if (req.method === "POST" && pathname === "/api/admin/gallery") {
        const body = await readBody(req);
        const rawItems = Array.isArray(body.items) && body.items.length
          ? body.items
          : [{
              title: body.title,
              category: body.category,
              eventId: body.eventId,
              image: body.image
            }];
        const galleryItems = rawItems.map(item => ({
          id: slug("gallery"),
          title: cleanString(item.title),
          category: cleanString(item.category) || "general",
          eventId: cleanString(item.eventId),
          image: cleanString(item.image),
          uploadedAt: new Date().toISOString()
        }));
        if (!galleryItems.length || galleryItems.some(item => !item.title || !item.image.startsWith("data:image/"))) {
          sendError(res, 400, "Gallery title and image upload are required.");
          return;
        }
        const savedGalleryItems = [];
        for (const galleryItem of galleryItems) {
          savedGalleryItems.push(await insertGallery(galleryItem));
        }
        sendJson(res, 201, { galleryItems: savedGalleryItems, galleryItem: savedGalleryItems[0] });
        return;
      }

      const galleryMatch = pathname.match(/^\/api\/admin\/gallery\/([^/]+)$/);
      if (galleryMatch && req.method === "DELETE") {
        const deleted = await deleteGallery(galleryMatch[1]);
        if (!deleted) {
          sendError(res, 404, "Gallery image not found.");
          return;
        }
        sendJson(res, 200, { ok: true });
        return;
      }

      const memberStatusMatch = pathname.match(/^\/api\/admin\/memberships\/([^/]+)\/status$/);
      if (memberStatusMatch && req.method === "PUT") {
        const body = await readBody(req);
        const allowed = ["pending", "approved_pending_receipt", "completed", "rejected", "cancelled"];
        const status = cleanString(body.status);
        if (!allowed.includes(status)) {
          sendError(res, 400, "Invalid membership status.");
          return;
        }
        const current = await getMembershipById(memberStatusMatch[1]);
        if (!current) {
          sendError(res, 404, "Membership application not found.");
          return;
        }
        if (["approved_pending_receipt", "completed"].includes(status) && !current.receipt) {
          sendError(res, 400, "Upload the treasurer receipt before approving this member.");
          return;
        }
        if (["rejected", "cancelled"].includes(status) && !cleanString(body.adminNotes)) {
          sendError(res, 400, "Reason is required.");
          return;
        }
        const membership = await updateMembershipStatus(memberStatusMatch[1], status, body.adminNotes);
        let email = { sent: false, message: "No membership status email was required." };
        if (["approved_pending_receipt", "completed", "rejected", "cancelled"].includes(status)) {
          email = await sendMembershipStatusEmail(membership);
        }
        sendJson(res, 200, { membership, email });
        return;
      }

      const memberReceiptMatch = pathname.match(/^\/api\/admin\/memberships\/([^/]+)\/receipt$/);
      if (memberReceiptMatch && req.method === "PUT") {
        const body = await readBody(req);
        if (!cleanString(body.file).startsWith("data:")) {
          sendError(res, 400, "Receipt upload is required.");
          return;
        }
        const membership = await updateMembershipReceipt(memberReceiptMatch[1], {
          file: body.file,
          fileName: cleanString(body.fileName) || "treasurer-receipt",
          uploadedAt: new Date().toISOString()
        });
        if (!membership) {
          sendError(res, 404, "Membership application not found.");
          return;
        }
        sendJson(res, 200, { membership });
        return;
      }

      const contactMatch = pathname.match(/^\/api\/admin\/contacts\/([^/]+)$/);
      if (contactMatch && req.method === "PUT") {
        const body = await readBody(req);
        const contact = await updateContactStatus(contactMatch[1], body.status);
        if (!contact) {
          sendError(res, 404, "Contact message not found.");
          return;
        }
        sendJson(res, 200, { contact });
        return;
      }
    }

    sendError(res, 404, "API route not found.");
  } catch (error) {
    sendError(res, 500, error.message || "Server error.");
  }
}

function serveStatic(req, res, pathname) {
  const safePath = pathname === "/" ? "/index.html" : decodeURIComponent(pathname);
  let filePath = path.join(PUBLIC_DIR, safePath);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(PUBLIC_DIR, "index.html");
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    "Content-Type": mimeTypes[ext] || "application/octet-stream"
  });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname.startsWith("/api/")) {
    handleApi(req, res, url.pathname);
    return;
  }
  serveStatic(req, res, url.pathname);
});

initializeDatabase()
  .then(() => {
    server.listen(PORT, () => {
      console.log(`Trent Robins Cricket Club site running at http://localhost:${PORT}`);
      console.log(`MySQL database: ${MYSQL_DATABASE} on ${MYSQL_HOST}:${MYSQL_PORT}`);
      console.log(`Admin login: ${ADMIN_USER} / ${ADMIN_PASSWORD}`);
    });
  })
  .catch(error => {
    console.error("Unable to start because MySQL is not ready.");
    console.error(error.message);
    process.exit(1);
  });
