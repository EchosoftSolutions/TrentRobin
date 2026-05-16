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
- MySQL-backed storage

## MySQL Setup

Install dependencies:

```bash
npm install
```

Create a MySQL database user/database, or let the app create the default database if your MySQL user has permission.

Default database settings:

- Host: `localhost`
- Port: `3306`
- User: `root`
- Password: blank
- Database: `trent_robins_cc`

You can also run the SQL manually:

```bash
mysql -u root -p < database.sql
```

Set custom connection details before starting:

```bash
set MYSQL_HOST=localhost
set MYSQL_PORT=3306
set MYSQL_USER=root
set MYSQL_PASSWORD=your-password
set MYSQL_DATABASE=trent_robins_cc
```

## Email Setup

Membership emails are sent to the member when:

- A member submits a membership application
- Admin approves the application
- Admin rejects the application
- Admin cancels the application

Create a `.env` file in the project root using `.env.example` as a guide:

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-email@gmail.com
SMTP_PASSWORD=your-gmail-app-password
EMAIL_FROM=Trent Robins Cricket Club <your-email@gmail.com>
```

For Gmail, use a Gmail app password, not the normal account password.

If SMTP settings are not configured, the website still works and logs that email sending was skipped.

On first startup, the app creates the tables and seeds initial club/event/gallery data from `data/db.json` if the MySQL tables are empty.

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
set ADMIN_USER=your-user
set ADMIN_PASSWORD=your-strong-password
npm start
```
