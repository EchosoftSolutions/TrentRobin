const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const DB_PATH = path.join(ROOT, "data", "db.json");
const ADMIN_USER = process.env.ADMIN_USER || "admin";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "ChangeMe2026!";
const sessions = new Set();

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

function readDb() {
  return JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
}

function writeDb(db) {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}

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
      if (body.length > 20 * 1024 * 1024) {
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

function eventType(date) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const eventDate = new Date(`${date}T00:00:00`);
  return eventDate >= today ? "upcoming" : "past";
}

async function handleApi(req, res, pathname) {
  try {
    if (req.method === "GET" && pathname === "/api/site") {
      const db = readDb();
      sendJson(res, 200, { site: db.site });
      return;
    }

    if (req.method === "GET" && pathname === "/api/events") {
      const db = readDb();
      const events = db.events
        .map(event => ({ ...event, type: eventType(event.date) }))
        .sort((a, b) => new Date(a.date) - new Date(b.date));
      sendJson(res, 200, { events });
      return;
    }

    if (req.method === "GET" && pathname === "/api/gallery") {
      const db = readDb();
      const gallery = [...db.gallery].sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));
      sendJson(res, 200, { gallery });
      return;
    }

    if (req.method === "POST" && pathname === "/api/memberships") {
      const body = await readBody(req);
      const db = readDb();
      const membership = {
        id: slug("member"),
        name: cleanString(body.name),
        email: cleanString(body.email),
        phone: cleanString(body.phone),
        ageGroup: cleanString(body.ageGroup),
        membershipType: cleanString(body.membershipType),
        cricketRole: cleanString(body.cricketRole),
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
      db.memberships.unshift(membership);
      writeDb(db);
      sendJson(res, 201, { membership: publicMembership(membership) });
      return;
    }

    if (req.method === "POST" && pathname === "/api/contact") {
      const body = await readBody(req);
      const db = readDb();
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
      db.contacts.unshift(contact);
      writeDb(db);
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
      const db = readDb();

      if (req.method === "GET" && pathname === "/api/admin/dashboard") {
        sendJson(res, 200, {
          site: db.site,
          events: db.events,
          gallery: db.gallery,
          memberships: db.memberships,
          contacts: db.contacts
        });
        return;
      }

      if (req.method === "PUT" && pathname === "/api/admin/site") {
        const body = await readBody(req);
        db.site = {
          ...db.site,
          clubName: cleanString(body.clubName) || db.site.clubName,
          tagline: cleanString(body.tagline),
          email: cleanString(body.email),
          phone: cleanString(body.phone),
          address: cleanString(body.address),
          vision: cleanString(body.vision),
          mission: cleanString(body.mission),
          about: cleanString(body.about),
          goals: Array.isArray(body.goals) ? body.goals.map(cleanString).filter(Boolean) : db.site.goals
        };
        writeDb(db);
        sendJson(res, 200, { site: db.site });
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
          type: eventType(body.date),
          summary: cleanString(body.summary)
        };
        if (!event.title || !event.date || !event.location) {
          sendError(res, 400, "Event title, date, and location are required.");
          return;
        }
        db.events.unshift(event);
        writeDb(db);
        sendJson(res, 201, { event });
        return;
      }

      const eventMatch = pathname.match(/^\/api\/admin\/events\/([^/]+)$/);
      if (eventMatch) {
        const event = db.events.find(item => item.id === eventMatch[1]);
        if (!event) {
          sendError(res, 404, "Event not found.");
          return;
        }
        if (req.method === "PUT") {
          const body = await readBody(req);
          event.title = cleanString(body.title) || event.title;
          event.date = cleanString(body.date) || event.date;
          event.time = cleanString(body.time);
          event.location = cleanString(body.location) || event.location;
          event.summary = cleanString(body.summary);
          event.type = eventType(event.date);
          writeDb(db);
          sendJson(res, 200, { event });
          return;
        }
        if (req.method === "DELETE") {
          db.events = db.events.filter(item => item.id !== event.id);
          writeDb(db);
          sendJson(res, 200, { ok: true });
          return;
        }
      }

      if (req.method === "POST" && pathname === "/api/admin/gallery") {
        const body = await readBody(req);
        const image = cleanString(body.image);
        const galleryItem = {
          id: slug("gallery"),
          title: cleanString(body.title),
          category: cleanString(body.category) || "general",
          eventId: cleanString(body.eventId),
          image,
          uploadedAt: new Date().toISOString()
        };
        if (!galleryItem.title || !image.startsWith("data:image/")) {
          sendError(res, 400, "Gallery title and image upload are required.");
          return;
        }
        db.gallery.unshift(galleryItem);
        writeDb(db);
        sendJson(res, 201, { galleryItem });
        return;
      }

      const galleryMatch = pathname.match(/^\/api\/admin\/gallery\/([^/]+)$/);
      if (galleryMatch && req.method === "DELETE") {
        const before = db.gallery.length;
        db.gallery = db.gallery.filter(item => item.id !== galleryMatch[1]);
        if (before === db.gallery.length) {
          sendError(res, 404, "Gallery image not found.");
          return;
        }
        writeDb(db);
        sendJson(res, 200, { ok: true });
        return;
      }

      const memberStatusMatch = pathname.match(/^\/api\/admin\/memberships\/([^/]+)\/status$/);
      if (memberStatusMatch && req.method === "PUT") {
        const body = await readBody(req);
        const membership = db.memberships.find(item => item.id === memberStatusMatch[1]);
        if (!membership) {
          sendError(res, 404, "Membership application not found.");
          return;
        }
        const allowed = ["pending", "approved_pending_receipt", "completed", "rejected"];
        const status = cleanString(body.status);
        if (!allowed.includes(status)) {
          sendError(res, 400, "Invalid membership status.");
          return;
        }
        membership.status = status;
        membership.adminNotes = cleanString(body.adminNotes);
        if (status === "approved_pending_receipt" && !membership.approvedAt) {
          membership.approvedAt = new Date().toISOString();
        }
        writeDb(db);
        sendJson(res, 200, { membership });
        return;
      }

      const memberReceiptMatch = pathname.match(/^\/api\/admin\/memberships\/([^/]+)\/receipt$/);
      if (memberReceiptMatch && req.method === "PUT") {
        const body = await readBody(req);
        const membership = db.memberships.find(item => item.id === memberReceiptMatch[1]);
        if (!membership) {
          sendError(res, 404, "Membership application not found.");
          return;
        }
        if (!cleanString(body.file).startsWith("data:")) {
          sendError(res, 400, "Receipt upload is required.");
          return;
        }
        membership.receipt = {
          file: body.file,
          fileName: cleanString(body.fileName) || "treasurer-receipt",
          uploadedAt: new Date().toISOString()
        };
        membership.status = "completed";
        writeDb(db);
        sendJson(res, 200, { membership });
        return;
      }

      const contactMatch = pathname.match(/^\/api\/admin\/contacts\/([^/]+)$/);
      if (contactMatch && req.method === "PUT") {
        const body = await readBody(req);
        const contact = db.contacts.find(item => item.id === contactMatch[1]);
        if (!contact) {
          sendError(res, 404, "Contact message not found.");
          return;
        }
        contact.status = cleanString(body.status) || contact.status;
        writeDb(db);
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

server.listen(PORT, () => {
  console.log(`Trent Robins Cricket Club site running at http://localhost:${PORT}`);
  console.log(`Admin login: ${ADMIN_USER} / ${ADMIN_PASSWORD}`);
});
