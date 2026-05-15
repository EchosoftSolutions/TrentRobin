CREATE DATABASE IF NOT EXISTS trent_robins_cc
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE trent_robins_cc;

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
);

CREATE TABLE IF NOT EXISTS events (
  id VARCHAR(80) NOT NULL PRIMARY KEY,
  title VARCHAR(220) NOT NULL,
  event_date DATE NOT NULL,
  event_time VARCHAR(10),
  location VARCHAR(220) NOT NULL,
  summary TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS gallery (
  id VARCHAR(80) NOT NULL PRIMARY KEY,
  title VARCHAR(220) NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT 'general',
  event_id VARCHAR(80),
  image LONGTEXT NOT NULL,
  uploaded_at DATETIME NOT NULL
);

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
);

CREATE TABLE IF NOT EXISTS contacts (
  id VARCHAR(80) NOT NULL PRIMARY KEY,
  name VARCHAR(180) NOT NULL,
  email VARCHAR(180) NOT NULL,
  phone VARCHAR(80),
  subject VARCHAR(220),
  message TEXT NOT NULL,
  submitted_at DATETIME NOT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'new'
);
