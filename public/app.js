const state = {
  events: [],
  gallery: [],
  filter: "all"
};

const $ = selector => document.querySelector(selector);
const $$ = selector => Array.from(document.querySelectorAll(selector));

function formatDate(dateString) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  }).format(new Date(`${dateString}T00:00:00`));
}

function htmlEscape(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#039;");
}

function setText(selector, value) {
  const element = $(selector);
  if (element) element.textContent = value || "";
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}

function renderSite(site) {
  setText("#siteTagline", site.tagline);
  setText("#aboutText", site.about);
  setText("#visionText", site.vision);
  setText("#missionText", site.mission);
  setText("#clubEmail", site.email);
  setText("#clubPhone", site.phone);
  setText("#clubAddress", site.address);

  const goalsList = $("#goalsList");
  if (goalsList) {
    goalsList.innerHTML = site.goals.map(goal => `<li>${htmlEscape(goal)}</li>`).join("");
  }
}

function renderEvents() {
  const list = $("#eventsList");
  if (!list) return;

  const defaultFilter = list.dataset.defaultFilter;
  const limit = Number(list.dataset.limit || 0);
  const activeFilter = defaultFilter || state.filter;
  let events = state.events.filter(event => activeFilter === "all" || event.type === activeFilter);
  if (limit > 0) events = events.slice(0, limit);

  setText("#upcomingCount", state.events.filter(event => event.type === "upcoming").length);

  if (!events.length) {
    list.innerHTML = `<div class="empty-state">No events found for this view.</div>`;
    return;
  }

  list.innerHTML = events.map(event => `
    <article class="event-card">
      <div>
        <div class="event-date">
          <span>${formatDate(event.date)}${event.time ? ` at ${htmlEscape(event.time)}` : ""}</span>
          <span class="badge ${event.type === "past" ? "past" : ""}">${htmlEscape(event.type)}</span>
        </div>
        <h3>${htmlEscape(event.title)}</h3>
        <p>${htmlEscape(event.summary)}</p>
      </div>
      <strong>${htmlEscape(event.location)}</strong>
    </article>
  `).join("");
}

function renderGallery() {
  const grid = $("#galleryGrid");
  if (!grid) return;

  const filterControl = $("#galleryFilter");
  const filter = filterControl ? filterControl.value : "all";
  const limit = Number(grid.dataset.limit || 0);
  let items = state.gallery.filter(item => {
    if (filter === "all") return true;
    if (filter === "event") return Boolean(item.eventId) || item.category === "event";
    return item.category === filter;
  });
  if (limit > 0) items = items.slice(0, limit);

  grid.innerHTML = items.length ? items.map(item => `
    <article class="gallery-card">
      <img src="${item.image}" alt="${htmlEscape(item.title)}">
      <div>
        <h3>${htmlEscape(item.title)}</h3>
        <p>${item.eventId ? "Event photo" : htmlEscape(item.category)}</p>
      </div>
    </article>
  `).join("") : `<div class="empty-state">No gallery images found.</div>`;
}

function bindNavigation() {
  const toggle = $(".nav-toggle");
  const nav = $(".nav-links");
  if (!toggle || !nav) return;

  toggle.addEventListener("click", () => {
    const open = nav.classList.toggle("open");
    toggle.setAttribute("aria-expanded", String(open));
  });

  $$(".nav-links a").forEach(link => {
    link.addEventListener("click", () => nav.classList.remove("open"));
  });

  markActiveNav();
}

function markActiveNav() {
  const path = window.location.pathname === "/index.html" ? "/" : window.location.pathname;
  $$(".nav-links a").forEach(link => {
    const href = link.getAttribute("href");
    link.classList.toggle("active", href === path);
  });
}

function bindForms() {
  const membershipForm = $("#membershipForm");
  if (membershipForm) {
    membershipForm.addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const message = $("#membershipMessage");
      const payload = Object.fromEntries(new FormData(form).entries());
      const photo = form.memberPhoto.files[0];
      delete payload.memberPhoto;
      if (message) message.textContent = "Submitting...";
      try {
        if (photo) {
          payload.memberPhoto = {
            file: await fileToDataUrl(photo),
            fileName: photo.name
          };
        }
        const data = await api("/api/memberships", {
          method: "POST",
          body: JSON.stringify(payload)
        });
        form.reset();
        if (message) {
          message.textContent = data.email?.sent
            ? "Application received. Confirmation email sent successfully."
            : `Application received. Email not sent: ${data.email?.message || "SMTP settings are not configured."}`;
        }
      } catch (error) {
        if (message) message.textContent = error.message;
      }
    });
  }

  const contactForm = $("#contactForm");
  if (contactForm) {
    contactForm.addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const message = $("#contactMessage");
      const payload = Object.fromEntries(new FormData(form).entries());
      if (message) message.textContent = "Sending...";
      try {
        await api("/api/contact", {
          method: "POST",
          body: JSON.stringify(payload)
        });
        form.reset();
        if (message) message.textContent = "Message sent. The club will respond soon.";
      } catch (error) {
        if (message) message.textContent = error.message;
      }
    });
  }
}

function bindPageControls() {
  const galleryFilter = $("#galleryFilter");
  if (galleryFilter) {
    galleryFilter.addEventListener("change", renderGallery);
  }

  $$("[data-event-filter]").forEach(button => {
    button.addEventListener("click", () => {
      state.filter = button.dataset.eventFilter;
      $$("[data-event-filter]").forEach(item => item.classList.toggle("active", item === button));
      renderEvents();
    });
  });
}

async function init() {
  bindNavigation();
  bindForms();
  bindPageControls();

  const [{ site }, { events }, { gallery }] = await Promise.all([
    api("/api/site"),
    api("/api/events"),
    api("/api/gallery")
  ]);

  state.events = events;
  state.gallery = gallery;
  renderSite(site);
  renderEvents();
  renderGallery();
}

init().catch(error => {
  document.body.insertAdjacentHTML("afterbegin", `<div class="empty-state">${htmlEscape(error.message)}</div>`);
});
