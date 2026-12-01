// 数据库层：使用 Node 24 内置 node:sqlite，避免 better-sqlite3 原生编译依赖
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const dbPath = process.env.DB_PATH || path.join(__dirname, 'lab.db');
const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');

function initSchema() {
  db.exec(`
  CREATE TABLE IF NOT EXISTS users(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL, roles TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS labs(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL, type TEXT NOT NULL CHECK(type IN ('教学实验室','科研实验室')),
    location TEXT NOT NULL, capacity INTEGER NOT NULL, purpose TEXT DEFAULT '',
    instructions TEXT DEFAULT '', published INTEGER NOT NULL DEFAULT 0,
    source_application_id INTEGER, updated_by INTEGER, updated_at TEXT);
  CREATE TABLE IF NOT EXISTS lab_applications(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    applicant_id INTEGER NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL,
    location TEXT NOT NULL, capacity INTEGER NOT NULL, purpose TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending', reviewer_id INTEGER,
    review_reason TEXT DEFAULT '', created_lab_id INTEGER,
    created_at TEXT NOT NULL, reviewed_at TEXT);
  CREATE TABLE IF NOT EXISTS lab_admins(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL, lab_id INTEGER NOT NULL, granted_by INTEGER,
    UNIQUE(user_id, lab_id));
  CREATE TABLE IF NOT EXISTS open_rules(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lab_id INTEGER NOT NULL, weekday INTEGER NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS date_exceptions(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lab_id INTEGER NOT NULL, date TEXT NOT NULL, closed INTEGER NOT NULL DEFAULT 1,
    start_time TEXT, end_time TEXT, reason TEXT DEFAULT '');
  CREATE TABLE IF NOT EXISTS occupancies(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lab_id INTEGER NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('teaching','maintenance','closure')),
    start_at TEXT NOT NULL, end_at TEXT NOT NULL, reason TEXT DEFAULT '',
    created_by INTEGER, created_at TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE IF NOT EXISTS reservations(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lab_id INTEGER NOT NULL, applicant_id INTEGER NOT NULL,
    contact_name TEXT NOT NULL, contact_phone TEXT NOT NULL,
    purpose_category TEXT NOT NULL, purpose TEXT NOT NULL, class_name TEXT DEFAULT '',
    people INTEGER NOT NULL, start_at TEXT NOT NULL, end_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT '待审核', original_id INTEGER,
    result_reason TEXT DEFAULT '', review_deadline TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS post_use_checks(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reservation_id INTEGER UNIQUE NOT NULL, items TEXT NOT NULL,
    exception_note TEXT DEFAULT '', checked_by INTEGER, checked_at TEXT,
    handled_by INTEGER, handle_result TEXT DEFAULT '', handled_at TEXT);
  CREATE TABLE IF NOT EXISTS equipments(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, lab_id INTEGER NOT NULL,
    location TEXT DEFAULT '', borrowable INTEGER NOT NULL DEFAULT 1,
    occupancy_status TEXT NOT NULL DEFAULT '空闲',
    condition_status TEXT NOT NULL DEFAULT '正常',
    status_reason TEXT DEFAULT '', updated_by INTEGER, updated_at TEXT);
  CREATE TABLE IF NOT EXISTS borrowings(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    borrower_id INTEGER NOT NULL, lab_id INTEGER NOT NULL, purpose TEXT NOT NULL,
    pickup_at TEXT NOT NULL, return_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT '待院长审批',
    reviewer_id INTEGER, review_reason TEXT DEFAULT '', reviewed_at TEXT,
    delivered_by INTEGER, delivered_at TEXT, handover_note TEXT DEFAULT '',
    returned_by INTEGER, returned_at TEXT, return_note TEXT DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS borrowing_items(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    borrowing_id INTEGER NOT NULL, equipment_id INTEGER NOT NULL, quantity INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE IF NOT EXISTS notifications(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL, event_key TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
    ref_type TEXT DEFAULT '', ref_id INTEGER, is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL, UNIQUE(user_id, event_key));
  CREATE TABLE IF NOT EXISTS audit_logs(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id INTEGER, lab_id INTEGER, action TEXT NOT NULL,
    target_type TEXT DEFAULT '', target_id INTEGER,
    detail TEXT DEFAULT '', created_at TEXT NOT NULL);
  `);
}
initSchema();
module.exports = { db, dbPath, initSchema };
