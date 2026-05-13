# Trent Robins Cricket Club Website

Full-stack cricket club website with a public site and admin panel.

## Features

- Home, About, Events, Gallery, Membership, Contact, and Privacy sections
- Admin login
- Admin-managed events with past and upcoming display
- Gallery uploads for general and event-wise photos
- Membership form with approval status workflow
- Treasurer receipt upload from the admin panel
- Contact message inbox
- JSON-backed storage in `data/db.json`

## Run

```bash
npm start
```

Open `http://localhost:3000`.

Public pages:

- `http://localhost:3000/`
- `http://localhost:3000/about.html`
- `http://localhost:3000/events.html`
- `http://localhost:3000/gallery.html`
- `http://localhost:3000/membership.html`
- `http://localhost:3000/contact.html`
- `http://localhost:3000/privacy.html`

Admin panel: `http://localhost:3000/admin.html`

Default admin login:

- Username: `admin`
- Password: `ChangeMe2026!`

For production, set environment variables before starting:

```bash
ADMIN_USER=your-user ADMIN_PASSWORD=your-strong-password npm start
```
