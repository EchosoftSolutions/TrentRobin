const adminState = {
  token: localStorage.getItem("trentRobinsToken") || "",
  data: null
};

const $ = selector => document.querySelector(selector);
const $$ = selector => Array.from(document.querySelectorAll(selector));

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#039;");
}

function formatDate(dateString) {
  if (!dateString) return "Not set";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  }).format(new Date(`${dateString}T00:00:00`));
}

async function adminApi(path, options = {}) {
  const response = await fetch(path, {
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminState.token}`
    },
    ...options
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function showDashboard() {
  $("#loginPanel").hidden = true;
  $("#dashboardPanel").hidden = false;
}

function showLogin() {
  $("#dashboardPanel").hidden = true;
  $("#loginPanel").hidden = false;
}

function setTab(tab) {
  $$(".admin-tabs button").forEach(button => {
    button.classList.toggle("active", button.dataset.tab === tab);
  });
  $$(".admin-tab-panel").forEach(panel => {
    panel.classList.toggle("active", panel.dataset.panel === tab);
  });
  $("#adminTitle").textContent = tab.replace(/^\w/, letter => letter.toUpperCase());
}

function renderSiteForm(site) {
  const form = $("#siteForm");
  form.clubName.value = site.clubName || "";
  form.tagline.value = site.tagline || "";
  form.email.value = site.email || "";
  form.phone.value = site.phone || "";
  form.address.value = site.address || "";
  form.about.value = site.about || "";
  form.vision.value = site.vision || "";
  form.mission.value = site.mission || "";
  form.goals.value = (site.goals || []).join("\n");
}

function renderMetrics() {
  const { events, gallery, memberships, contacts } = adminState.data;
  $("#metricEvents").textContent = events.length;
  $("#metricGallery").textContent = gallery.length;
  $("#metricPending").textContent = memberships.filter(item => item.status === "pending").length;
  $("#metricContacts").textContent = contacts.length;
  const recent = memberships.slice(0, 3).map(item => `
    <article class="admin-item">
      <div>
        <h3>${escapeHtml(item.name)}</h3>
        <p>Membership: ${escapeHtml(item.membershipType)}</p>
        <p>Status: <span class="status ${escapeHtml(item.status)}">${escapeHtml(item.status.replaceAll("_", " "))}</span></p>
      </div>
    </article>
  `).join("");
  $("#recentActivity").innerHTML = recent || `<div class="empty-state">No recent membership applications yet.</div>`;
}

function renderEvents() {
  const events = [...adminState.data.events].sort((a, b) => new Date(b.date) - new Date(a.date));
  $("#galleryEventSelect").innerHTML = `<option value="">No event link</option>` + events.map(event => (
    `<option value="${escapeHtml(event.id)}">${escapeHtml(event.title)}</option>`
  )).join("");
  $("#adminEvents").innerHTML = events.length ? events.map(event => `
    <article class="admin-item">
      <div>
        <h3>${escapeHtml(event.title)}</h3>
        <p>${formatDate(event.date)} ${event.time ? `at ${escapeHtml(event.time)}` : ""}</p>
        <p>${escapeHtml(event.location)}</p>
        <p>${escapeHtml(event.summary)}</p>
      </div>
      <div class="admin-actions">
        <button type="button" data-delete-event="${escapeHtml(event.id)}" class="danger">Delete</button>
      </div>
    </article>
  `).join("") : `<div class="empty-state">No events yet.</div>`;
}

function updateGalleryFields() {
  const category = $("#galleryCategory");
  const generalField = $("#galleryGeneralNameField");
  const eventField = $("#galleryEventField");
  if (!category || !generalField || !eventField) return;

  const isEventWise = category.value === "event";
  generalField.hidden = isEventWise;
  eventField.hidden = !isEventWise;
  generalField.querySelector("input").required = !isEventWise;
  eventField.querySelector("select").required = isEventWise;
}

function renderGallery() {
  $("#adminGallery").innerHTML = adminState.data.gallery.length ? adminState.data.gallery.map(item => `
    <article>
      <img src="${item.image}" alt="${escapeHtml(item.title)}">
      <div>
        <h3>${escapeHtml(item.title)}</h3>
        <div class="admin-actions">
          <button type="button" data-delete-gallery="${escapeHtml(item.id)}" class="danger">Delete</button>
        </div>
      </div>
    </article>
  `).join("") : `<div class="empty-state">No gallery images yet.</div>`;
}

function renderMemberships() {
  const memberships = adminState.data.memberships;
  $("#adminMemberships").innerHTML = memberships.length ? memberships.map(item => {
    const isCompleted = item.status === "completed";
    const isRejected = item.status === "rejected";
    const isCancelled = item.status === "cancelled";
    const isClosed = isCompleted || isRejected || isCancelled;
    const approveDisabled = !item.receipt || isClosed;
    const closeDisabled = isClosed;
    const approveTitle = !item.receipt ? "Upload receipt before approving" : "";
    return `
      <article class="admin-item membership-item">
        <div>
          <h3>${escapeHtml(item.name)}</h3>
          <p>${escapeHtml(item.email)} | ${escapeHtml(item.phone)}</p>
          <p>${escapeHtml(item.membershipType)} | ${escapeHtml(item.ageGroup)}</p>
          ${item.memberPhoto ? `
            <figure class="member-photo-preview">
              <img src="${item.memberPhoto.file}" alt="${escapeHtml(item.name)} member photo">
              <figcaption>${escapeHtml(item.memberPhoto.fileName)}</figcaption>
            </figure>
          ` : ""}
          <p>${escapeHtml(item.message)}</p>
          <p>Status: <span class="status ${escapeHtml(item.status)}">${escapeHtml(item.status.replaceAll("_", " "))}</span></p>
          ${item.adminNotes ? `<p>Reason: ${escapeHtml(item.adminNotes)}</p>` : ""}
          ${item.receipt ? `<p>Receipt: <a href="${item.receipt.file}" download="${escapeHtml(item.receipt.fileName)}">${escapeHtml(item.receipt.fileName)}</a></p>` : `<p>Receipt: not uploaded</p>`}
        </div>
        <div class="admin-actions">
          <button class="approve" type="button" data-member-status="${escapeHtml(item.id)}" data-status="completed" ${approveDisabled ? "disabled" : ""} title="${approveTitle}">Approve</button>
          <button class="danger" type="button" data-member-status="${escapeHtml(item.id)}" data-status="rejected" ${closeDisabled ? "disabled" : ""}>Reject</button>
          <button type="button" data-member-status="${escapeHtml(item.id)}" data-status="cancelled" ${closeDisabled ? "disabled" : ""}>Cancel</button>
          <label class="status-reason">
            <span>Reason</span>
            <textarea rows="3" data-status-reason="${escapeHtml(item.id)}" placeholder="Required for reject or cancel" ${closeDisabled ? "disabled" : ""}></textarea>
          </label>
          <label class="receipt-upload">
            <span>Receipt</span>
            <input type="file" accept="image/*,.pdf" data-receipt="${escapeHtml(item.id)}" ${isClosed ? "disabled" : ""}>
          </label>
        </div>
      </article>
    `;
  }).join("") : `<div class="empty-state">No membership applications yet.</div>`;
}

function renderContacts() {
  const contacts = adminState.data.contacts;
  $("#adminContacts").innerHTML = contacts.length ? contacts.map(item => `
    <article class="admin-item">
      <div>
        <h3>${escapeHtml(item.subject || "Contact message")}</h3>
        <p>${escapeHtml(item.name)} | ${escapeHtml(item.email)} | ${escapeHtml(item.phone)}</p>
        <p>${escapeHtml(item.message)}</p>
        <p>Status: <span class="status">${escapeHtml(item.status)}</span></p>
      </div>
      <div class="admin-actions">
        <button type="button" data-contact="${escapeHtml(item.id)}" data-status="read">Mark read</button>
        <button type="button" data-contact="${escapeHtml(item.id)}" data-status="closed">Close</button>
      </div>
    </article>
  `).join("") : `<div class="empty-state">No contact messages yet.</div>`;
}

function renderAll() {
  renderMetrics();
  renderSiteForm(adminState.data.site);
  renderEvents();
  renderGallery();
  renderMemberships();
  renderContacts();
}

async function loadDashboard() {
  adminState.data = await adminApi("/api/admin/dashboard");
  showDashboard();
  renderAll();
}

function bindForms() {
  $("#loginForm").addEventListener("submit", async event => {
    event.preventDefault();
    const message = $("#loginMessage");
    const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
    message.textContent = "Checking...";
    try {
      const data = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      }).then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Login failed.");
        return body;
      });
      adminState.token = data.token;
      localStorage.setItem("trentRobinsToken", data.token);
      await loadDashboard();
    } catch (error) {
      message.textContent = error.message;
    }
  });

  $("#logoutButton").addEventListener("click", () => {
    adminState.token = "";
    localStorage.removeItem("trentRobinsToken");
    showLogin();
  });

  $("#siteForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const payload = Object.fromEntries(new FormData(form).entries());
    payload.goals = payload.goals.split("\n").map(item => item.trim()).filter(Boolean);
    $("#siteMessage").textContent = "Saving...";
    await adminApi("/api/admin/site", {
      method: "PUT",
      body: JSON.stringify(payload)
    });
    $("#siteMessage").textContent = "Club information saved.";
    await loadDashboard();
  });

  $("#eventForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const payload = Object.fromEntries(new FormData(form).entries());
    $("#eventMessage").textContent = "Adding...";
    await adminApi("/api/admin/events", {
      method: "POST",
      body: JSON.stringify(payload)
    });
    form.reset();
    $("#eventMessage").textContent = "Event added.";
    await loadDashboard();
  });

  $("#galleryForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const files = Array.from(form.image.files);
    if (!files.length) return;
    const payload = Object.fromEntries(new FormData(form).entries());
    const selectedEvent = adminState.data.events.find(item => item.id === payload.eventId);
    payload.title = payload.category === "event" ? selectedEvent?.title : payload.generalName;
    if (!payload.title) {
      $("#galleryMessage").textContent = payload.category === "event" ? "Please select an event." : "Please enter a general gallery name.";
      return;
    }
    for (const [index, file] of files.entries()) {
      $("#galleryMessage").textContent = `Uploading ${index + 1} of ${files.length}...`;
      await adminApi("/api/admin/gallery", {
        method: "POST",
        body: JSON.stringify({
          title: payload.title,
          category: payload.category,
          eventId: payload.category === "event" ? payload.eventId : "",
          image: await fileToDataUrl(file)
        })
      });
    }
    form.reset();
    updateGalleryFields();
    $("#galleryMessage").textContent = `${files.length} image${files.length === 1 ? "" : "s"} uploaded.`;
    await loadDashboard();
  });
}

function bindDelegatedActions() {
  document.addEventListener("click", async event => {
    const deleteEvent = event.target.closest("[data-delete-event]");
    if (deleteEvent) {
      await adminApi(`/api/admin/events/${deleteEvent.dataset.deleteEvent}`, { method: "DELETE" });
      await loadDashboard();
      return;
    }

    const deleteGallery = event.target.closest("[data-delete-gallery]");
    if (deleteGallery) {
      await adminApi(`/api/admin/gallery/${deleteGallery.dataset.deleteGallery}`, { method: "DELETE" });
      await loadDashboard();
      return;
    }

    const memberStatus = event.target.closest("[data-member-status]");
    if (memberStatus) {
      const statusMessage = $("#membershipAdminMessage");
      const payload = { status: memberStatus.dataset.status };
      if (["rejected", "cancelled"].includes(payload.status)) {
        const reasonInput = document.querySelector(`[data-status-reason="${CSS.escape(memberStatus.dataset.memberStatus)}"]`);
        const reason = reasonInput ? reasonInput.value.trim() : "";
        if (!reason) {
          if (reasonInput) {
            reasonInput.setCustomValidity("Reason is required for reject or cancel.");
            reasonInput.reportValidity();
            reasonInput.focus();
          }
          return;
        }
        reasonInput.setCustomValidity("");
        payload.adminNotes = reason.trim();
      }
      if (statusMessage) statusMessage.textContent = "Saving membership status...";
      const data = await adminApi(`/api/admin/memberships/${memberStatus.dataset.memberStatus}/status`, {
        method: "PUT",
        body: JSON.stringify(payload)
      });
      await loadDashboard();
      if (statusMessage) {
        const statusText = data.membership.status.replaceAll("_", " ");
        statusMessage.textContent = data.email?.sent
          ? `Membership ${statusText}. Email sent successfully.`
          : `Membership ${statusText}. Email not sent: ${data.email?.message || "SMTP settings are not configured."}`;
      }
      return;
    }

    const contact = event.target.closest("[data-contact]");
    if (contact) {
      await adminApi(`/api/admin/contacts/${contact.dataset.contact}`, {
        method: "PUT",
        body: JSON.stringify({ status: contact.dataset.status })
      });
      await loadDashboard();
    }
  });

  document.addEventListener("change", async event => {
    if (!event.target.matches("[data-receipt]")) return;
    const file = event.target.files[0];
    if (!file) return;
    const payload = {
      file: await fileToDataUrl(file),
      fileName: file.name
    };
    await adminApi(`/api/admin/memberships/${event.target.dataset.receipt}/receipt`, {
      method: "PUT",
      body: JSON.stringify(payload)
    });
    await loadDashboard();
  });
}

function bindTabs() {
  $$(".admin-tabs button").forEach(button => {
    button.addEventListener("click", () => setTab(button.dataset.tab));
  });
  $("#galleryCategory").addEventListener("change", updateGalleryFields);
}

async function init() {
  bindTabs();
  bindForms();
  bindDelegatedActions();
  updateGalleryFields();
  if (adminState.token) {
    try {
      await loadDashboard();
    } catch {
      localStorage.removeItem("trentRobinsToken");
      showLogin();
    }
  }
}

init();
