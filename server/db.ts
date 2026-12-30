import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth.ts';
import {
  CAMPUS_BLOCKS,
  formatDisplayNameInitial,
  LEADERBOARD_ELIGIBLE_NAMES,
  type AuthUser,
  type BaseRole,
  type RosterStudent,
  type StaffClassification,
  type UserDesignation,
} from '../src/shared/types.ts';
import {
  CAMPUS_HALL_SEEDS,
  CAMPUS_ROOM_AND_LAB_SEEDS,
  DEFAULT_PROVISIONAL_ROOM_FACILITIES,
  getDeterministicProvisionalCapacity,
  LEGACY_PLACEHOLDER_ROOM_IDS,
} from '../src/shared/venues.ts';
import {
  DEFAULT_PROGRAMME_CONFIGS,
  makeProgrammeConfigKey,
  type AcademicConfigMap,
} from '../src/shared/academicConfig.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'deptsync_v2.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      login_id TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      base_role TEXT NOT NULL,
      staff_classification TEXT,
      job_title TEXT,
      institutional_id TEXT,
      department TEXT,
      academic_year TEXT,
      class_section TEXT,
      is_hostel_resident INTEGER NOT NULL DEFAULT 0,
      is_fictional_legacy INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      assigned_classes TEXT NOT NULL DEFAULT '[]',
      assigned_subjects TEXT NOT NULL DEFAULT '[]',
      permissions TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS designations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES users(id),
      designation TEXT NOT NULL,
      event_name TEXT,
      expires_at TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      assigned_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL,
      revoked_at TEXT,
      revoked_by TEXT REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS approved_student_roster (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      linked_user_id TEXT UNIQUE REFERENCES users(id),
      roll_number TEXT UNIQUE,
      department TEXT,
      academic_year TEXT,
      class_section TEXT,
      is_hostel_resident INTEGER NOT NULL DEFAULT 0,
      leaderboard_eligible INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS legacy_attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES users(id),
      subject TEXT NOT NULL,
      paper_type TEXT NOT NULL,
      record_date TEXT NOT NULL,
      status TEXT NOT NULL,
      is_legacy INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS attendance_sessions (
      id TEXT PRIMARY KEY,
      department TEXT NOT NULL,
      academic_year TEXT NOT NULL,
      class_section TEXT NOT NULL,
      subject TEXT NOT NULL,
      session_date TEXT NOT NULL,
      session_type TEXT NOT NULL,
      paper_type TEXT NOT NULL,
      period_info TEXT NOT NULL,
      target_audience TEXT,
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS attendance_entries (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES attendance_sessions(id),
      roster_id TEXT NOT NULL REFERENCES approved_student_roster(id),
      user_id TEXT REFERENCES users(id),
      status TEXT NOT NULL,
      leave_request_id TEXT,
      updated_by TEXT NOT NULL REFERENCES users(id),
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS attendance_entry_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_id TEXT NOT NULL REFERENCES attendance_entries(id),
      previous_status TEXT,
      new_status TEXT NOT NULL,
      changed_by TEXT NOT NULL REFERENCES users(id),
      reason TEXT,
      changed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS attendance_correction_requests (
      id TEXT PRIMARY KEY,
      student_user_id TEXT NOT NULL REFERENCES users(id),
      entry_id TEXT NOT NULL REFERENCES attendance_entries(id),
      session_id TEXT NOT NULL REFERENCES attendance_sessions(id),
      original_status TEXT NOT NULL,
      requested_status TEXT NOT NULL,
      reason TEXT NOT NULL,
      evidence_url TEXT,
      evidence_name TEXT,
      status TEXT NOT NULL DEFAULT 'Pending',
      reviewed_by TEXT REFERENCES users(id),
      reviewer_note TEXT,
      reviewed_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS timetable_records (
      id TEXT PRIMARY KEY,
      department TEXT NOT NULL,
      academic_year TEXT NOT NULL,
      class_section TEXT NOT NULL,
      activity_type TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      category TEXT NOT NULL,
      faculty_id TEXT REFERENCES users(id),
      faculty_name TEXT NOT NULL,
      substitution_faculty_id TEXT REFERENCES users(id),
      substitution_faculty_name TEXT,
      substitution_note TEXT,
      event_date TEXT NOT NULL,
      day_order TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      venue TEXT NOT NULL,
      lab_details TEXT,
      created_by TEXT NOT NULL REFERENCES users(id),
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS timetable_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timetable_id TEXT NOT NULL REFERENCES timetable_records(id),
      action TEXT NOT NULL,
      snapshot TEXT NOT NULL,
      changed_by TEXT NOT NULL REFERENCES users(id),
      changed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS latecomer_records (
      id TEXT PRIMARY KEY,
      roster_id TEXT REFERENCES approved_student_roster(id),
      student_user_id TEXT REFERENCES users(id),
      student_name TEXT NOT NULL,
      roll_number TEXT NOT NULL,
      record_date TEXT NOT NULL,
      entry_time TEXT NOT NULL,
      shift TEXT NOT NULL,
      department TEXT NOT NULL,
      class_section TEXT NOT NULL,
      reason TEXT,
      recorder_id TEXT NOT NULL REFERENCES users(id),
      recorder_name TEXT NOT NULL,
      recorder_role_label TEXT NOT NULL,
      id_confiscated INTEGER NOT NULL DEFAULT 0,
      punishment_type TEXT,
      punishment_completed INTEGER NOT NULL DEFAULT 0,
      completed_by TEXT REFERENCES users(id),
      completed_by_name TEXT,
      completed_at TEXT,
      id_returned INTEGER NOT NULL DEFAULT 0,
      returned_by TEXT REFERENCES users(id),
      returned_by_name TEXT,
      returned_at TEXT,
      overall_status TEXT NOT NULL DEFAULT 'Active',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS od_requests (
      id TEXT PRIMARY KEY,
      applicant_id TEXT NOT NULL REFERENCES users(id),
      applicant_type TEXT NOT NULL,
      applicant_name TEXT NOT NULL,
      applicant_code TEXT NOT NULL,
      department TEXT NOT NULL,
      academic_year TEXT,
      class_section TEXT,
      event_name TEXT NOT NULL,
      event_description TEXT,
      reason TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT,
      start_time TEXT,
      end_time TEXT,
      overall_status TEXT NOT NULL DEFAULT 'Pending',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS od_recipients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      od_id TEXT NOT NULL REFERENCES od_requests(id),
      recipient_id TEXT NOT NULL REFERENCES users(id),
      recipient_name TEXT NOT NULL,
      recipient_role TEXT NOT NULL,
      decision TEXT NOT NULL DEFAULT 'Pending',
      note TEXT,
      decided_at TEXT
    );

    CREATE TABLE IF NOT EXISTS od_decision_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      od_id TEXT NOT NULL REFERENCES od_requests(id),
      recipient_id TEXT NOT NULL REFERENCES users(id),
      recipient_name TEXT NOT NULL,
      previous_decision TEXT NOT NULL,
      new_decision TEXT NOT NULL,
      note TEXT,
      changed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS leave_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      applies_to TEXT NOT NULL DEFAULT 'Both',
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS leave_requests (
      id TEXT PRIMARY KEY,
      applicant_id TEXT NOT NULL REFERENCES users(id),
      applicant_type TEXT NOT NULL,
      applicant_name TEXT NOT NULL,
      applicant_code TEXT NOT NULL,
      department TEXT NOT NULL,
      academic_year TEXT,
      class_section TEXT,
      category_name TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      num_days INTEGER NOT NULL,
      reason TEXT NOT NULL,
      overall_status TEXT NOT NULL DEFAULT 'Pending',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS leave_recipients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      leave_id TEXT NOT NULL REFERENCES leave_requests(id),
      recipient_id TEXT NOT NULL REFERENCES users(id),
      recipient_name TEXT NOT NULL,
      recipient_role TEXT NOT NULL,
      decision TEXT NOT NULL DEFAULT 'Pending',
      note TEXT,
      decided_at TEXT
    );

    CREATE TABLE IF NOT EXISTS leave_decision_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      leave_id TEXT NOT NULL REFERENCES leave_requests(id),
      recipient_id TEXT NOT NULL REFERENCES users(id),
      recipient_name TEXT NOT NULL,
      previous_decision TEXT NOT NULL,
      new_decision TEXT NOT NULL,
      note TEXT,
      changed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS department_updates (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      department TEXT NOT NULL,
      academic_year TEXT,
      target_classes TEXT NOT NULL DEFAULT '[]',
      update_date TEXT NOT NULL,
      start_time TEXT,
      end_time TEXT,
      attachments TEXT NOT NULL DEFAULT '[]',
      links TEXT NOT NULL DEFAULT '[]',
      publisher_id TEXT NOT NULL REFERENCES users(id),
      publisher_name TEXT NOT NULL,
      publisher_role TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS department_update_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      update_id TEXT NOT NULL REFERENCES department_updates(id),
      editor_id TEXT NOT NULL REFERENCES users(id),
      editor_name TEXT NOT NULL,
      previous_snapshot TEXT NOT NULL,
      edited_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS assignments (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      department TEXT NOT NULL,
      academic_year TEXT NOT NULL,
      target_classes TEXT NOT NULL DEFAULT '[]',
      due_date TEXT NOT NULL,
      due_time TEXT NOT NULL,
      attachments TEXT NOT NULL DEFAULT '[]',
      links TEXT NOT NULL DEFAULT '[]',
      creator_id TEXT NOT NULL REFERENCES users(id),
      creator_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS assignment_submissions (
      id TEXT PRIMARY KEY,
      assignment_id TEXT NOT NULL REFERENCES assignments(id),
      student_user_id TEXT NOT NULL REFERENCES users(id),
      student_name TEXT NOT NULL,
      roll_number TEXT NOT NULL,
      class_section TEXT NOT NULL,
      status TEXT NOT NULL,
      latest_note TEXT,
      latest_link TEXT,
      latest_attachments TEXT NOT NULL DEFAULT '[]',
      submitted_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS assignment_submission_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      submission_id TEXT NOT NULL REFERENCES assignment_submissions(id),
      version_number INTEGER NOT NULL,
      note TEXT,
      link TEXT,
      attachments TEXT NOT NULL DEFAULT '[]',
      submitted_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS study_materials (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      subject TEXT NOT NULL,
      unit TEXT NOT NULL,
      description TEXT,
      department TEXT NOT NULL,
      academic_year TEXT NOT NULL,
      target_classes TEXT NOT NULL DEFAULT '[]',
      attachments TEXT NOT NULL DEFAULT '[]',
      links TEXT NOT NULL DEFAULT '[]',
      uploader_id TEXT NOT NULL REFERENCES users(id),
      uploader_name TEXT NOT NULL,
      upload_date TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS campus_rooms (
      id TEXT PRIMARY KEY,
      room_name TEXT NOT NULL,
      room_type TEXT NOT NULL,
      block TEXT NOT NULL,
      floor TEXT,
      capacity INTEGER,
      description TEXT,
      is_available INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS campus_halls (
      id TEXT PRIMARY KEY,
      hall_name TEXT UNIQUE NOT NULL,
      hall_type TEXT NOT NULL DEFAULT 'Hall',
      block TEXT,
      floor TEXT,
      capacity INTEGER,
      description TEXT,
      is_available INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS facility_bookings (
      id TEXT PRIMARY KEY,
      facility_kind TEXT NOT NULL,
      facility_id TEXT NOT NULL,
      facility_name TEXT NOT NULL,
      booking_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      shift TEXT,
      purpose TEXT NOT NULL,
      department TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending',
      requested_by TEXT NOT NULL REFERENCES users(id),
      requested_by_name TEXT NOT NULL,
      approved_by TEXT REFERENCES users(id),
      approved_by_name TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS facility_booking_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id TEXT NOT NULL REFERENCES facility_bookings(id),
      action TEXT NOT NULL,
      details TEXT NOT NULL,
      actor_id TEXT NOT NULL REFERENCES users(id),
      actor_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS gate_passes (
      id TEXT PRIMARY KEY,
      student_user_id TEXT NOT NULL REFERENCES users(id),
      student_name TEXT NOT NULL,
      roll_number TEXT NOT NULL,
      department TEXT NOT NULL,
      academic_year TEXT NOT NULL,
      class_section TEXT NOT NULL,
      reason TEXT NOT NULL,
      recipient_id TEXT NOT NULL REFERENCES users(id),
      recipient_name TEXT NOT NULL,
      requested_leaving_time TEXT NOT NULL,
      actual_departure_time TEXT,
      departure_recorded_by TEXT REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'Pending',
      reviewed_by TEXT REFERENCES users(id),
      reviewer_note TEXT,
      reviewed_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      target_module TEXT NOT NULL,
      target_record_id TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      previous_value TEXT,
      new_value TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      department TEXT,
      action TEXT NOT NULL,
      module TEXT NOT NULL,
      record_id TEXT,
      details TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS campus_events_info (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      announcement_type TEXT NOT NULL,
      title TEXT NOT NULL,
      event_name TEXT,
      description TEXT NOT NULL,
      start_date TEXT,
      end_date TEXT,
      start_time TEXT,
      end_time TEXT,
      eligibility TEXT,
      target_audience TEXT,
      attachments TEXT NOT NULL DEFAULT '[]',
      links TEXT NOT NULL DEFAULT '[]',
      publisher_id TEXT NOT NULL REFERENCES users(id),
      publisher_name TEXT NOT NULL,
      publisher_role TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS complaints_feedback (
      id TEXT PRIMARY KEY,
      reference_id TEXT UNIQUE NOT NULL,
      submission_type TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      privacy TEXT NOT NULL,
      submitter_id TEXT NOT NULL REFERENCES users(id),
      submitter_name TEXT NOT NULL,
      submitter_role TEXT NOT NULL,
      department TEXT,
      photo_url TEXT,
      photo_name TEXT,
      status TEXT NOT NULL DEFAULT 'Submitted',
      history TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lost_found_items (
      id TEXT PRIMARY KEY,
      record_code TEXT UNIQUE NOT NULL,
      item_name TEXT NOT NULL,
      item_description TEXT NOT NULL,
      classification TEXT NOT NULL,
      photo_url TEXT,
      photo_name TEXT,
      event_date TEXT NOT NULL,
      approx_time TEXT,
      location TEXT NOT NULL,
      contact_info TEXT NOT NULL,
      submitter_id TEXT NOT NULL REFERENCES users(id),
      submitter_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Open',
      history TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS library_books (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      author TEXT NOT NULL,
      category TEXT NOT NULL,
      isbn TEXT,
      total_copies INTEGER NOT NULL DEFAULT 1,
      available_copies INTEGER NOT NULL DEFAULT 1,
      created_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS library_transactions (
      id TEXT PRIMARY KEY,
      book_id TEXT NOT NULL REFERENCES library_books(id),
      borrower_user_id TEXT NOT NULL REFERENCES users(id),
      borrower_name TEXT NOT NULL,
      borrower_code TEXT,
      issue_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      return_date TEXT,
      status TEXT NOT NULL DEFAULT 'Issued',
      issued_by TEXT NOT NULL REFERENCES users(id),
      issued_by_name TEXT NOT NULL,
      returned_to TEXT REFERENCES users(id),
      returned_to_name TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS library_reservations (
      id TEXT PRIMARY KEY,
      book_id TEXT NOT NULL REFERENCES library_books(id),
      requester_user_id TEXT NOT NULL REFERENCES users(id),
      requester_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS hostel_rooms (
      id TEXT PRIMARY KEY,
      room_number TEXT UNIQUE NOT NULL,
      block_or_wing TEXT,
      capacity INTEGER,
      is_available INTEGER NOT NULL DEFAULT 1,
      notes TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS hostel_allocations (
      id TEXT PRIMARY KEY,
      roster_id TEXT NOT NULL REFERENCES approved_student_roster(id),
      student_user_id TEXT REFERENCES users(id),
      room_id TEXT REFERENCES hostel_rooms(id),
      room_number TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      assigned_by TEXT REFERENCES users(id),
      assigned_at TEXT NOT NULL,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS hostel_entry_exit (
      id TEXT PRIMARY KEY,
      student_user_id TEXT NOT NULL REFERENCES users(id),
      student_name TEXT NOT NULL,
      roll_number TEXT,
      leaving_date TEXT NOT NULL,
      leaving_time TEXT NOT NULL,
      purpose TEXT NOT NULL,
      going_with_family INTEGER NOT NULL DEFAULT 0,
      expected_return_date TEXT NOT NULL,
      expected_return_time TEXT NOT NULL,
      actual_return_date TEXT,
      actual_return_time TEXT,
      status TEXT NOT NULL DEFAULT 'Out',
      recorded_by TEXT NOT NULL REFERENCES users(id),
      recorded_by_name TEXT NOT NULL,
      return_recorded_by TEXT REFERENCES users(id),
      return_recorded_by_name TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Safe non-destructive additive column migrations
  const ensureColumn = (table: string, column: string, definition: string) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  };

  ensureColumn('gate_passes', 'student_signature', 'TEXT');
  ensureColumn('gate_passes', 'leaving_date', 'TEXT');
  ensureColumn('gate_passes', 'actual_return_time', 'TEXT');
  ensureColumn('gate_passes', 'return_recorded_by', 'TEXT REFERENCES users(id)');

  ensureColumn('audit_logs', 'user_role', 'TEXT');
  ensureColumn('audit_logs', 'module', 'TEXT');
  ensureColumn('audit_logs', 'department', 'TEXT');

  // Profile, contact, and academic hierarchy additive columns (non-destructive)
  ensureColumn('users', 'email', 'TEXT');
  ensureColumn('users', 'phone', 'TEXT');
  ensureColumn('users', 'address', 'TEXT');
  ensureColumn('users', 'emergency_contact', 'TEXT');
  ensureColumn('users', 'profile_photo', 'TEXT');
  ensureColumn('users', 'official_designation', 'TEXT');
  ensureColumn('users', 'programme', 'TEXT');
  ensureColumn('users', 'academic_category', 'TEXT');
  ensureColumn('users', 'semester', 'TEXT');
  ensureColumn('users', 'qualification', 'TEXT');
  ensureColumn('users', 'is_phd_verified', 'INTEGER NOT NULL DEFAULT 0');

  ensureColumn('approved_student_roster', 'programme', 'TEXT');
  ensureColumn('approved_student_roster', 'academic_category', 'TEXT');
  ensureColumn('approved_student_roster', 'semester', 'TEXT');
  ensureColumn('approved_student_roster', 'is_fictional_sample', 'INTEGER NOT NULL DEFAULT 0');

  ensureColumn('attendance_sessions', 'academic_category', 'TEXT');
  ensureColumn('attendance_sessions', 'programme', 'TEXT');
  ensureColumn('attendance_sessions', 'semester', 'TEXT');

  ensureColumn('campus_rooms', 'original_name', 'TEXT');
  ensureColumn('campus_rooms', 'display_name', 'TEXT');
  ensureColumn('campus_rooms', 'location', 'TEXT');
  ensureColumn('campus_rooms', 'capacity_verified', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('campus_rooms', 'is_provisional_capacity', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('campus_rooms', 'wifi_status', "TEXT NOT NULL DEFAULT 'Available'");
  ensureColumn('campus_rooms', 'projector_status', "TEXT NOT NULL DEFAULT 'Available'");
  ensureColumn('campus_rooms', 'smart_board_status', "TEXT NOT NULL DEFAULT 'Not Available'");

  ensureColumn('campus_halls', 'original_name', 'TEXT');
  ensureColumn('campus_halls', 'display_name', 'TEXT');
  ensureColumn('campus_halls', 'location', 'TEXT');
  ensureColumn('campus_halls', 'capacity_verified', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('campus_halls', 'capacity_label', 'TEXT');
  ensureColumn('campus_halls', 'capacity_min', 'INTEGER');
  ensureColumn('campus_halls', 'capacity_max', 'INTEGER');
  ensureColumn('campus_halls', 'is_active', 'INTEGER NOT NULL DEFAULT 1');

  ensureColumn('gate_passes', 'qr_token', 'TEXT');
  ensureColumn('gate_passes', 'qr_issued_at', 'TEXT');
  ensureColumn('gate_passes', 'expected_return_date', 'TEXT');
  ensureColumn('gate_passes', 'expected_return_time', 'TEXT');
  ensureColumn('gate_passes', 'actual_departure_date', 'TEXT');
  ensureColumn('gate_passes', 'actual_return_date', 'TEXT');
  ensureColumn('gate_passes', 'departure_geo_status', 'TEXT');
  ensureColumn('gate_passes', 'departure_geo_distance_m', 'REAL');
  ensureColumn('gate_passes', 'return_geo_status', 'TEXT');
  ensureColumn('gate_passes', 'return_geo_distance_m', 'REAL');
  ensureColumn('gate_passes', 'cancelled_at', 'TEXT');
  ensureColumn('gate_passes', 'cancelled_by', 'TEXT REFERENCES users(id)');
  ensureColumn('gate_passes', 'cancel_reason', 'TEXT');
  ensureColumn('gate_passes', 'expired_at', 'TEXT');

  ensureColumn('campus_events_info', 'approval_status', "TEXT NOT NULL DEFAULT 'Approved'");
  ensureColumn('campus_events_info', 'approved_by', 'TEXT');
  ensureColumn('campus_events_info', 'approved_by_name', 'TEXT');
  ensureColumn('campus_events_info', 'approved_at', 'TEXT');
  ensureColumn('campus_events_info', 'approval_note', 'TEXT');
  ensureColumn('campus_events_info', 'approval_history', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('campus_events_info', 'hall_id', 'TEXT');
  ensureColumn('campus_events_info', 'hall_booking_id', 'TEXT');
  ensureColumn('campus_events_info', 'registration_mode', "TEXT NOT NULL DEFAULT 'Both'");
  ensureColumn('campus_events_info', 'max_team_size', 'INTEGER NOT NULL DEFAULT 4');
  ensureColumn('campus_events_info', 'registration_deadline', 'TEXT');
  ensureColumn('campus_events_info', 'schedule_notes', 'TEXT');
  ensureColumn('campus_events_info', 'updated_at', 'TEXT');
  ensureColumn('campus_events_info', 'publication_status', "TEXT NOT NULL DEFAULT 'Published'");
  ensureColumn('campus_events_info', 'published_at', 'TEXT');
  ensureColumn('campus_events_info', 'unpublished_at', 'TEXT');
  ensureColumn('campus_events_info', 'unpublished_by', 'TEXT');
  ensureColumn('campus_events_info', 'unpublished_by_name', 'TEXT');
  ensureColumn('campus_events_info', 'event_status', "TEXT NOT NULL DEFAULT 'Active'");
  ensureColumn('campus_events_info', 'cancelled_at', 'TEXT');
  ensureColumn('campus_events_info', 'cancelled_by', 'TEXT');
  ensureColumn('campus_events_info', 'cancelled_by_name', 'TEXT');
  ensureColumn('campus_events_info', 'cancel_reason', 'TEXT');

  ensureColumn('complaints_feedback', 'priority', "TEXT NOT NULL DEFAULT 'Medium'");
  ensureColumn('complaints_feedback', 'assigned_department', 'TEXT');
  ensureColumn('complaints_feedback', 'assigned_to', 'TEXT REFERENCES users(id)');
  ensureColumn('complaints_feedback', 'assigned_to_name', 'TEXT');
  ensureColumn('complaints_feedback', 'assigned_by', 'TEXT REFERENCES users(id)');
  ensureColumn('complaints_feedback', 'assigned_by_name', 'TEXT');
  ensureColumn('complaints_feedback', 'assigned_at', 'TEXT');
  ensureColumn('complaints_feedback', 'resolution_summary', 'TEXT');
  ensureColumn('complaints_feedback', 'resolved_at', 'TEXT');
  ensureColumn('complaints_feedback', 'resolved_by', 'TEXT REFERENCES users(id)');
  ensureColumn('complaints_feedback', 'resolved_by_name', 'TEXT');
  ensureColumn('complaints_feedback', 'resolution_updates', "TEXT NOT NULL DEFAULT '[]'");

  // Library Catalogue & Physical Copy Management additive migrations (non-destructive)
  ensureColumn('library_books', 'language', "TEXT NOT NULL DEFAULT 'English'");
  ensureColumn('library_books', 'subject', 'TEXT');
  ensureColumn('library_books', 'department', 'TEXT');
  ensureColumn('library_books', 'programme_type', "TEXT NOT NULL DEFAULT 'General'");
  ensureColumn('library_books', 'keywords', 'TEXT');
  ensureColumn('library_books', 'description', 'TEXT');
  ensureColumn('library_books', 'is_demo', 'INTEGER NOT NULL DEFAULT 0');

  ensureColumn('library_transactions', 'copy_id', 'TEXT');
  ensureColumn('library_transactions', 'copy_code', 'TEXT');
  ensureColumn('library_transactions', 'renew_count', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('library_transactions', 'last_renewed_at', 'TEXT');
  ensureColumn('library_transactions', 'return_condition', 'TEXT');
  ensureColumn('library_transactions', 'condition_notes', 'TEXT');

  db.exec(`
    CREATE TABLE IF NOT EXISTS library_copies (
      id TEXT PRIMARY KEY,
      book_id TEXT NOT NULL REFERENCES library_books(id),
      copy_code TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'Available',
      shelf_location TEXT,
      condition_notes TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS programme_academic_configs (
      config_key TEXT PRIMARY KEY,
      academic_category TEXT NOT NULL,
      programme TEXT NOT NULL,
      sections TEXT NOT NULL DEFAULT '[]',
      subjects TEXT NOT NULL DEFAULT '[]',
      updated_by TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS gate_pass_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      gate_pass_id TEXT NOT NULL REFERENCES gate_passes(id),
      action TEXT NOT NULL,
      recorded_date TEXT NOT NULL,
      recorded_time TEXT NOT NULL,
      recorded_by TEXT NOT NULL REFERENCES users(id),
      recorded_by_name TEXT NOT NULL,
      verification_method TEXT NOT NULL DEFAULT 'QR',
      geo_status TEXT,
      latitude REAL,
      longitude REAL,
      distance_meters REAL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS event_registrations (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES campus_events_info(id),
      registration_type TEXT NOT NULL DEFAULT 'Individual',
      team_name TEXT,
      participant_user_id TEXT REFERENCES users(id),
      participant_name TEXT NOT NULL,
      participant_code TEXT,
      department TEXT,
      class_section TEXT,
      team_members_json TEXT NOT NULL DEFAULT '[]',
      qr_token TEXT UNIQUE NOT NULL,
      status TEXT NOT NULL DEFAULT 'Registered',
      attended_at TEXT,
      attendance_recorded_by TEXT REFERENCES users(id),
      attendance_recorded_by_name TEXT,
      certificate_code TEXT UNIQUE,
      certificate_issued_at TEXT,
      added_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS event_registration_forms (
      id TEXT PRIMARY KEY,
      event_id TEXT UNIQUE NOT NULL REFERENCES campus_events_info(id),
      form_title TEXT NOT NULL,
      form_description TEXT,
      form_instructions TEXT,
      form_status TEXT NOT NULL DEFAULT 'Draft',
      open_date TEXT,
      close_date TEXT,
      questions_json TEXT NOT NULL DEFAULT '[]',
      created_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS event_feedback (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES campus_events_info(id),
      participant_user_id TEXT NOT NULL REFERENCES users(id),
      participant_name TEXT NOT NULL,
      rating INTEGER NOT NULL,
      comments TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(event_id, participant_user_id)
    );
  `);

  ensureColumn('event_registrations', 'form_id', 'TEXT');
  ensureColumn('event_registrations', 'responses_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('gate_pass_transactions', 'details', 'TEXT');
  ensureColumn('users', 'student_qr_token', 'TEXT');
  ensureColumn('users', 'student_qr_issued_at', 'TEXT');

  db.exec(`
    CREATE TABLE IF NOT EXISTS campus_entry_logs (
      id TEXT PRIMARY KEY,
      student_user_id TEXT NOT NULL REFERENCES users(id),
      roster_id TEXT REFERENCES approved_student_roster(id),
      student_name TEXT NOT NULL,
      roll_number TEXT NOT NULL,
      department TEXT NOT NULL,
      academic_year TEXT,
      class_section TEXT,
      operation_type TEXT NOT NULL DEFAULT 'Entry',
      entry_date TEXT NOT NULL,
      entry_time TEXT NOT NULL,
      verification_result TEXT NOT NULL DEFAULT 'Verified',
      verification_method TEXT NOT NULL DEFAULT 'Student ID QR',
      geo_state TEXT,
      geo_verified INTEGER NOT NULL DEFAULT 0,
      geo_status TEXT,
      latitude REAL,
      longitude REAL,
      distance_meters REAL,
      recorded_by TEXT NOT NULL REFERENCES users(id),
      recorded_by_name TEXT NOT NULL,
      notes TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_campus_entry_logs_student_date
    ON campus_entry_logs(student_user_id, entry_date, created_at);

    CREATE UNIQUE INDEX IF NOT EXISTS idx_gate_passes_qr_token_unique
    ON gate_passes(qr_token)
    WHERE qr_token IS NOT NULL AND qr_token != '';

    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_student_qr_token_unique
    ON users(student_qr_token)
    WHERE student_qr_token IS NOT NULL AND student_qr_token != '';
  `);

  ensureColumn('approved_student_roster', 'academic_status', "TEXT NOT NULL DEFAULT 'Active'");
  ensureColumn('approved_student_roster', 'is_demo_expansion', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('approved_student_roster', 'record_origin', "TEXT NOT NULL DEFAULT 'configured_demo'");

  ensureColumn('timetable_records', 'academic_category', 'TEXT');
  ensureColumn('timetable_records', 'programme', 'TEXT');
  ensureColumn('timetable_records', 'semester', 'TEXT');
  ensureColumn('timetable_records', 'shift', 'TEXT');
  ensureColumn('timetable_records', 'subject_id', 'TEXT');
  ensureColumn('timetable_records', 'is_demo', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('timetable_records', 'curriculum_source', "TEXT NOT NULL DEFAULT 'Configured'");

  db.exec(`
    CREATE TABLE IF NOT EXISTS programme_subjects (
      id TEXT PRIMARY KEY,
      academic_category TEXT NOT NULL,
      programme TEXT NOT NULL,
      academic_year TEXT NOT NULL,
      semester TEXT NOT NULL,
      subject_name TEXT NOT NULL,
      subject_code TEXT,
      subject_type TEXT NOT NULL DEFAULT 'Theory',
      paper_classification TEXT NOT NULL DEFAULT 'Theory',
      credits INTEGER NOT NULL DEFAULT 4,
      is_demo_curriculum INTEGER NOT NULL DEFAULT 1,
      curriculum_source TEXT NOT NULL DEFAULT 'Demonstration',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(academic_category, programme, semester, subject_name)
    );

    CREATE INDEX IF NOT EXISTS idx_roster_cohort
      ON approved_student_roster (academic_category, programme, academic_year, semester, class_section);
    CREATE INDEX IF NOT EXISTS idx_roster_origin
      ON approved_student_roster (is_demo_expansion, is_fictional_sample);
    CREATE INDEX IF NOT EXISTS idx_subjects_lookup
      ON programme_subjects (academic_category, programme, academic_year, semester);
    CREATE INDEX IF NOT EXISTS idx_timetable_cohort
      ON timetable_records (academic_category, programme, academic_year, semester, class_section);
    CREATE INDEX IF NOT EXISTS idx_timetable_day_time
      ON timetable_records (day_order, start_time, end_time);
  `);

  // Idempotent, non-destructive backfill of persistent opaque Student ID QR tokens for existing students
  const missingStudentQrRows = db
    .prepare(`SELECT id FROM users WHERE base_role = 'Student' AND (student_qr_token IS NULL OR student_qr_token = '')`)
    .all() as Array<{ id: string }>;
  if (missingStudentQrRows.length > 0) {
    const issuedNow = new Date().toISOString();
    const updStuQr = db.prepare(
      `UPDATE users SET student_qr_token = ?, student_qr_issued_at = ? WHERE id = ? AND (student_qr_token IS NULL OR student_qr_token = '')`
    );
    for (const sRow of missingStudentQrRows) {
      updStuQr.run(generateStudentIdQrToken(), issuedNow, sRow.id);
    }
  }

  const bcaKey = makeProgrammeConfigKey('UG Self-Finance', 'B.C.A');
  const bcaSeed = DEFAULT_PROGRAMME_CONFIGS[bcaKey];
  if (bcaSeed) {
    db.prepare(`
      INSERT OR IGNORE INTO programme_academic_configs (
        config_key, academic_category, programme, sections, subjects, updated_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'SYSTEM', ?)
    `).run(
      bcaKey,
      'UG Self-Finance',
      'B.C.A',
      JSON.stringify(bcaSeed.sections),
      JSON.stringify(bcaSeed.subjects),
      new Date().toISOString()
    );
  }
}

export function getProgrammeAcademicConfigs(): AcademicConfigMap {
  const result: AcademicConfigMap = {};
  for (const [k, v] of Object.entries(DEFAULT_PROGRAMME_CONFIGS)) {
    result[k] = { sections: [...v.sections], subjects: [...v.subjects] };
  }
  const rows = db
    .prepare(`SELECT config_key, academic_category, programme, sections, subjects FROM programme_academic_configs`)
    .all() as Array<{ config_key: string; academic_category: string; programme: string; sections: string; subjects: string }>;
  for (const r of rows) {
    const key = makeProgrammeConfigKey(r.academic_category, r.programme);
    try {
      const parsedSections = JSON.parse(r.sections || '[]');
      const parsedSubjects = JSON.parse(r.subjects || '[]');
      result[key] = {
        sections: Array.isArray(parsedSections) ? parsedSections.map(String) : [],
        subjects: Array.isArray(parsedSubjects) ? parsedSubjects.map(String) : [],
      };
    } catch {
      // Keep default if malformed
    }
  }
  return result;
}

export function seedDatabaseIfEmpty(): void {
  const row = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (row.cnt > 0) return;

  const now = new Date().toISOString();
  const demoPassHash = hashPassword('DeptSync@2026');

  const insertUser = db.prepare(`
    INSERT INTO users (
      id, login_id, password_hash, full_name, base_role, staff_classification, job_title,
      institutional_id, department, academic_year, class_section, is_hostel_resident,
      is_fictional_legacy, is_demo, is_active, assigned_classes, assigned_subjects, permissions, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?)
  `);

  const insertDesig = db.prepare(`
    INSERT INTO designations (user_id, designation, event_name, expires_at, is_active, assigned_by, created_at)
    VALUES (?, ?, ?, ?, 1, ?, ?)
  `);

  // 14 Non-Student Accounts
  const staffAccounts: Array<{
    id: string;
    name: string;
    role: BaseRole;
    classification: StaffClassification | null;
    title: string | null;
    instId: string | null;
    dept: string | null;
    classes?: string[];
    subjects?: string[];
    perms?: string[];
  }> = [
    {
      id: 'DEMO-SA-001',
      name: 'Super Admin',
      role: 'Super Admin',
      classification: null,
      title: 'System Administrator',
      instId: null,
      dept: null,
      perms: ['*'],
    },
    {
      id: 'DEMO-CA-001',
      name: 'Campus Administrator',
      role: 'Campus Administrator',
      classification: null,
      title: 'Campus Operations Administrator',
      instId: null,
      dept: null,
      perms: ['campus.oversee', 'requests.review_staff', 'booking.approve'],
    },
    {
      id: 'DEMO-HOD-001',
      name: 'Nandita Srinivasan',
      role: 'HOD',
      classification: null,
      title: 'Head of Department — BCA',
      instId: 'STF-HOD-001',
      dept: 'BCA',
      classes: ['BCA/A', 'BCA/B'],
      subjects: ['Software Engineering', 'Cloud Computing'],
      perms: ['attendance.take', 'latecomer.record', 'booking.create', 'booking.approve', 'updates.publish', 'gatepass.record_departure'],
    },
    {
      id: 'DEMO-FAC-001',
      name: 'Meera Krishnamurthy',
      role: 'Faculty/Staff',
      classification: 'Faculty Member',
      title: 'Assistant Professor',
      instId: 'STF-FAC-001',
      dept: 'BCA',
      classes: ['BCA/A', 'BCA/B'],
      subjects: ['Cloud Computing', 'Web Technology Lab'],
      perms: ['attendance.take', 'booking.create', 'updates.publish'],
    },
    {
      id: 'DEMO-FAC-002',
      name: 'Anandhi Venkatesh',
      role: 'Faculty/Staff',
      classification: 'Faculty Member',
      title: 'Assistant Professor',
      instId: 'STF-FAC-002',
      dept: 'BCA',
      classes: ['BCA/A', 'BCA/B'],
      subjects: ['Data Structures', 'Database Management Systems', 'DBMS Lab'],
      perms: ['attendance.take', 'latecomer.record', 'booking.create', 'updates.publish'],
    },
    {
      id: 'DEMO-FAC-003',
      name: 'Lakshmi Narasimhan',
      role: 'Faculty/Staff',
      classification: 'Faculty Member',
      title: 'Associate Professor',
      instId: 'STF-FAC-003',
      dept: 'Computer Science',
      classes: [],
      subjects: ['Operating Systems'],
      perms: ['attendance.take', 'booking.create', 'updates.publish'],
    },
    {
      id: 'DEMO-FAC-004',
      name: 'Sangeetha Balasubramanian',
      role: 'Faculty/Staff',
      classification: 'Faculty Member',
      title: 'Assistant Professor',
      instId: 'STF-FAC-004',
      dept: 'Commerce',
      classes: [],
      subjects: ['Financial Accounting'],
      perms: ['attendance.take', 'booking.create', 'updates.publish'],
    },
    {
      id: 'DEMO-STF-001',
      name: 'Divya Narayanan',
      role: 'Faculty/Staff',
      classification: 'Regular Staff',
      title: 'Office Superintendent',
      instId: 'STF-REG-001',
      dept: 'Administration',
      perms: ['booking.create'],
    },
    {
      id: 'DEMO-STF-002',
      name: 'Kavitha Sundaram',
      role: 'Faculty/Staff',
      classification: 'Regular Staff',
      title: 'Administrative Assistant',
      instId: 'STF-REG-002',
      dept: 'Administration',
      perms: [],
    },
    {
      id: 'DEMO-LAB-001',
      name: 'Revathi Subramanian',
      role: 'Lab Incharge',
      classification: null,
      title: 'Senior Lab Incharge',
      instId: 'STF-LAB-001',
      dept: 'BCA',
      classes: ['BCA/A', 'BCA/B'],
      subjects: ['Web Technology Lab', 'DBMS Lab'],
      perms: ['booking.create', 'booking.approve_lab'],
    },
    {
      id: 'DEMO-SEC-001',
      name: 'Kalpana Devi',
      role: 'Security Personnel',
      classification: null,
      title: 'Campus Gate Security Officer',
      instId: 'STF-SEC-001',
      dept: null,
      perms: ['gatepass.record_departure'],
    },
    {
      id: 'DEMO-MNT-001',
      name: 'Shanthi Rajan',
      role: 'Maintenance Staff',
      classification: null,
      title: 'Facilities Supervisor',
      instId: 'STF-MNT-001',
      dept: null,
      perms: ['facility.maintain'],
    },
    {
      id: 'DEMO-HST-001',
      name: 'Preethi Balasubramanian',
      role: 'Hostel Warden',
      classification: null,
      title: 'Hostel Warden',
      instId: 'STF-HST-001',
      dept: null,
      perms: ['hostel.manage'],
    },
    {
      id: 'DEMO-LIB-001',
      name: 'Gayathri Raman',
      role: 'Librarian',
      classification: null,
      title: 'Chief Librarian',
      instId: 'STF-LIB-001',
      dept: null,
      perms: ['library.manage'],
    },
  ];

  for (const s of staffAccounts) {
    insertUser.run(
      s.id,
      s.id,
      demoPassHash,
      s.name,
      s.role,
      s.classification,
      s.title,
      s.instId,
      s.dept,
      null,
      null,
      0,
      0,
      JSON.stringify(s.classes ?? []),
      JSON.stringify(s.subjects ?? []),
      JSON.stringify(s.perms ?? []),
      now
    );
  }

  // Assign temporary Event Coordinator designation to Meera Krishnamurthy
  const futureExpiry = new Date(Date.now() + 14 * 86400 * 1000).toISOString();
  insertDesig.run('DEMO-FAC-001', 'Event Coordinator', 'TechNova Symposium 2026', futureExpiry, 'DEMO-SA-001', now);
  // Assign Union designation to Regular Staff Divya Narayanan to show staff Union support
  insertDesig.run('DEMO-STF-001', 'Union', null, null, 'DEMO-SA-001', now);

  // 8 Demo Student Accounts (exact §5.2 mappings)
  const demoStudents = [
    {
      id: 'DEMO-STU-001',
      name: 'Ananya Krishnan',
      roll: 'BCA-001',
      year: 'First Year',
      cls: 'BCA/A',
      hostel: 0,
      desigs: [] as string[],
      perms: [] as string[],
    },
    {
      id: 'DEMO-STU-002',
      name: 'Aisha Rahman',
      roll: 'BCA-002',
      year: 'First Year',
      cls: 'BCA/B',
      hostel: 1,
      desigs: [] as string[],
      perms: [] as string[],
    },
    {
      id: 'DEMO-STU-003',
      name: 'Diya Reddy',
      roll: 'BCA-003',
      year: 'First Year',
      cls: 'BCA/A',
      hostel: 0,
      desigs: ['Union'],
      perms: ['latecomer.record'],
    },
    {
      id: 'DEMO-STU-004',
      name: 'Hailey Sinclair',
      roll: 'BCA-004',
      year: 'Second Year',
      cls: 'BCA/B',
      hostel: 0,
      desigs: ['Association Secretary'],
      perms: ['updates.publish', 'booking.create'],
    },
    {
      id: 'DEMO-STU-005',
      name: 'Hannah Whitmore',
      roll: 'BCA-005',
      year: 'Second Year',
      cls: 'BCA/A',
      hostel: 0,
      desigs: ['Fine Arts Group'],
      perms: ['booking.create'],
    },
    {
      id: 'DEMO-STU-006',
      name: 'Hina Qureshi',
      roll: 'BCA-006',
      year: 'Second Year',
      cls: 'BCA/B',
      hostel: 0,
      desigs: ['Class Representative'],
      perms: ['attendance.take'],
    },
    {
      id: 'DEMO-STU-007',
      name: 'Shreya Iyer',
      roll: 'BCA-007',
      year: 'Second Year',
      cls: 'BCA/A',
      hostel: 0,
      desigs: ['Assistant Representative'],
      perms: ['attendance.take'],
    },
    {
      id: 'DEMO-STU-008',
      name: 'Pooja Menon',
      roll: 'BCA-008',
      year: 'Second Year',
      cls: 'BCA/B',
      hostel: 0,
      desigs: ['Union', 'Fine Arts Group'],
      perms: ['latecomer.record', 'updates.publish'],
    },
  ];

  for (const st of demoStudents) {
    insertUser.run(
      st.id,
      st.id,
      demoPassHash,
      st.name,
      'Student',
      null,
      null,
      st.roll,
      'BCA',
      st.year,
      st.cls,
      st.hostel,
      0,
      JSON.stringify(st.perms.includes('attendance.take') ? [st.cls] : []),
      '[]',
      JSON.stringify(st.perms),
      now
    );
    for (const d of st.desigs) {
      insertDesig.run(st.id, d, null, null, 'DEMO-SA-001', now);
    }
  }

  // 7 Fictional Legacy Student Accounts (preserved separately from approved roster!)
  for (let i = 1; i <= 7; i++) {
    const fid = `FICTIONAL-00${i}`;
    insertUser.run(
      fid,
      fid,
      demoPassHash,
      `Legacy Demo Student ${i}`,
      'Student',
      null,
      null,
      null,
      null,
      null,
      null,
      0,
      1,
      '[]',
      '[]',
      '[]',
      now
    );
  }

  // Exact 15 Approved Student Roster (Alphabetical)
  const approvedRosterList: Array<{
    rosterId: string;
    name: string;
    userId: string | null;
    roll: string | null;
    year: string | null;
    cls: string | null;
    hostel: number;
  }> = [
    { rosterId: 'ROSTER-001', name: 'Aisha Rahman', userId: 'DEMO-STU-002', roll: 'BCA-002', year: 'First Year', cls: 'BCA/B', hostel: 1 },
    { rosterId: 'ROSTER-002', name: 'Ananya Krishnan', userId: 'DEMO-STU-001', roll: 'BCA-001', year: 'First Year', cls: 'BCA/A', hostel: 0 },
    { rosterId: 'ROSTER-003', name: 'Diya Reddy', userId: 'DEMO-STU-003', roll: 'BCA-003', year: 'First Year', cls: 'BCA/A', hostel: 0 },
    { rosterId: 'ROSTER-004', name: 'Hailey Sinclair', userId: 'DEMO-STU-004', roll: 'BCA-004', year: 'Second Year', cls: 'BCA/B', hostel: 0 },
    { rosterId: 'ROSTER-005', name: 'Hannah Whitmore', userId: 'DEMO-STU-005', roll: 'BCA-005', year: 'Second Year', cls: 'BCA/A', hostel: 0 },
    { rosterId: 'ROSTER-006', name: 'Hina Qureshi', userId: 'DEMO-STU-006', roll: 'BCA-006', year: 'Second Year', cls: 'BCA/B', hostel: 0 },
    { rosterId: 'ROSTER-007', name: 'Kavya Raman', userId: null, roll: null, year: null, cls: null, hostel: 0 },
    { rosterId: 'ROSTER-008', name: 'Lily Anderson', userId: null, roll: null, year: null, cls: null, hostel: 0 },
    { rosterId: 'ROSTER-009', name: 'Neha Sharma', userId: null, roll: null, year: null, cls: null, hostel: 0 },
    { rosterId: 'ROSTER-010', name: 'Pooja Menon', userId: 'DEMO-STU-008', roll: 'BCA-008', year: 'Second Year', cls: 'BCA/B', hostel: 0 },
    { rosterId: 'ROSTER-011', name: 'Resha Kapoor', userId: null, roll: null, year: null, cls: null, hostel: 0 },
    { rosterId: 'ROSTER-012', name: 'Roshini Varma', userId: null, roll: null, year: null, cls: null, hostel: 0 },
    { rosterId: 'ROSTER-013', name: 'Sarah Bennett', userId: null, roll: null, year: null, cls: null, hostel: 0 },
    { rosterId: 'ROSTER-014', name: 'Shreya Iyer', userId: 'DEMO-STU-007', roll: 'BCA-007', year: 'Second Year', cls: 'BCA/A', hostel: 0 },
    { rosterId: 'ROSTER-015', name: 'Shruthi Nair', userId: null, roll: null, year: null, cls: null, hostel: 0 },
  ];

  const insertRoster = db.prepare(`
    INSERT INTO approved_student_roster (
      id, full_name, linked_user_id, roll_number, department, academic_year, class_section,
      is_hostel_resident, leaderboard_eligible, is_demo, updated_at
    ) VALUES (?, ?, ?, ?, 'BCA', ?, ?, ?, ?, 1, ?)
  `);

  for (const r of approvedRosterList) {
    const eligible = (LEADERBOARD_ELIGIBLE_NAMES as readonly string[]).includes(r.name) ? 1 : 0;
    insertRoster.run(r.rosterId, r.name, r.userId, r.roll, r.year, r.cls, r.hostel, eligible, now);
  }

  // Legacy Attendance: 880 preserved historical rows (40 each for 8 demo students, 80 each for 7 fictional students)
  const insertLegacyAtt = db.prepare(`
    INSERT INTO legacy_attendance (user_id, subject, paper_type, record_date, status, is_legacy)
    VALUES (?, ?, ?, ?, ?, 1)
  `);
  db.exec('BEGIN');
  for (const st of demoStudents) {
    for (let i = 0; i < 40; i++) {
      const d = new Date(2026, 7, 1 + i).toISOString().slice(0, 10);
      insertLegacyAtt.run(st.id, i % 2 === 0 ? 'Legacy Core Theory' : 'Legacy Lab', i % 2 === 0 ? 'Theory' : 'Practical', d, i % 5 === 0 ? 'Absent' : 'Present');
    }
  }
  for (let f = 1; f <= 7; f++) {
    const fid = `FICTIONAL-00${f}`;
    for (let i = 0; i < 80; i++) {
      const d = new Date(2026, 6, 1 + i).toISOString().slice(0, 10);
      insertLegacyAtt.run(fid, 'Legacy Archive', i % 2 === 0 ? 'Theory' : 'Practical', d, i % 4 === 0 ? 'Absent' : 'Present');
    }
  }
  db.exec('COMMIT');

  // Leave Categories (configurable, no unverified institutional limits)
  const insertCat = db.prepare('INSERT INTO leave_categories (name, applies_to, is_active) VALUES (?, ?, 1)');
  for (const cat of ['Medical Leave', 'Personal / Family Leave', 'Academic / Conference Leave', 'Hostel Emergency Leave']) {
    insertCat.run(cat, 'Both');
  }

  // Authoritative 9 Campus Halls (capacities nullable / unverified until set by authorised admin)
  const insertHall = db.prepare(`
    INSERT INTO campus_halls (id, hall_name, original_name, display_name, hall_type, block, floor, location, capacity, capacity_verified, description, is_available, is_active, updated_at)
    VALUES (?, ?, ?, ?, 'Hall', ?, ?, ?, NULL, 0, ?, 1, 1, ?)
  `);
  for (const h of CAMPUS_HALL_SEEDS) {
    insertHall.run(h.id, h.displayName, h.originalName, h.displayName, h.block, h.floor, h.location, h.description, now);
  }

  // Authoritative 134 Classrooms & Labs across all 8 Campus Blocks
  const insertRoom = db.prepare(`
    INSERT INTO campus_rooms (id, room_name, original_name, display_name, room_type, block, floor, location, capacity, capacity_verified, description, is_available, is_active, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, 1, 1, ?)
  `);
  for (const r of CAMPUS_ROOM_AND_LAB_SEEDS) {
    insertRoom.run(r.id, r.displayName, r.originalName, r.displayName, r.category, r.block, r.floor, r.location, r.description, now);
  }

  void CAMPUS_BLOCKS;

  // Demo Timetable Entries (using today & upcoming dates so Upcoming/Ongoing/Completed states work naturally)
  const todayStr = new Date().toISOString().slice(0, 10);
  const tomorrowStr = new Date(Date.now() + 86400 * 1000).toISOString().slice(0, 10);
  const nextWeekStr = new Date(Date.now() + 5 * 86400 * 1000).toISOString().slice(0, 10);

  const insertTT = db.prepare(`
    INSERT INTO timetable_records (
      id, department, academic_year, class_section, activity_type, title, description, category,
      faculty_id, faculty_name, event_date, day_order, start_time, end_time, venue, lab_details, created_by, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertTTHist = db.prepare(`
    INSERT INTO timetable_history (timetable_id, action, snapshot, changed_by, changed_at)
    VALUES (?, 'Created', ?, ?, ?)
  `);

  const ttSamples = [
    ['TT-001', 'BCA', 'Second Year', 'BCA/A', 'Class', 'Cloud Computing', 'Distributed architecture and cloud deployment models (Demo record)', 'Regular Class', 'DEMO-FAC-001', 'Meera Krishnamurthy', todayStr, 'Day 1', '09:00', '09:50', 'IT 1', null, 'DEMO-HOD-001'],
    ['TT-002', 'BCA', 'Second Year', 'BCA/B', 'Class', 'Web Technology Lab', 'Second Shift practical session in Evening Block Laboratory 2 (Demo record)', 'Laboratory', 'DEMO-FAC-001', 'Meera Krishnamurthy', todayStr, 'Day 1', '14:42', '15:30', 'Laboratory 2', 'Evening Block · Second Shift', 'DEMO-HOD-001'],
    ['TT-003', 'BCA', 'First Year', 'BCA/A', 'Class', 'Data Structures', 'Linked lists and stack implementations (Demo record)', 'Regular Class', 'DEMO-FAC-002', 'Anandhi Venkatesh', tomorrowStr, 'Day 2', '10:00', '10:50', 'IT 2', null, 'DEMO-HOD-001'],
    ['TT-004', 'BCA', 'Second Year', 'BCA/A', 'Event', 'TechNova Symposium 2026', 'Department technical symposium & coding showcase (Demo event)', 'Department Event', 'DEMO-FAC-001', 'Meera Krishnamurthy', nextWeekStr, 'Day 4', '10:00', '13:00', 'Main Auditorium', null, 'DEMO-HOD-001'],
    ['TT-005', 'BCA', 'Second Year', 'BCA/B', 'Event', 'CAT I Examination — DBMS', 'Continuous Assessment Test I (Demo schedule)', 'CAT Examination', 'DEMO-FAC-002', 'Anandhi Venkatesh', nextWeekStr, 'Day 4', '14:00', '15:30', 'EB 1', null, 'DEMO-HOD-001'],
  ];

  for (const t of ttSamples) {
    insertTT.run(t[0], t[1], t[2], t[3], t[4], t[5], t[6], t[7], t[8], t[9], t[10], t[11], t[12], t[13], t[14], t[15], t[16], now);
    insertTTHist.run(t[0], JSON.stringify({ title: t[5], date: t[10], venue: t[14] }), 'DEMO-HOD-001', now);
  }

  // Demo Latecomer Records (1 Active, 1 Completed)
  const insertLC = db.prepare(`
    INSERT INTO latecomer_records (
      id, roster_id, student_user_id, student_name, roll_number, record_date, entry_time, shift,
      department, class_section, reason, recorder_id, recorder_name, recorder_role_label,
      id_confiscated, punishment_type, punishment_completed, completed_by, completed_by_name, completed_at,
      id_returned, returned_by, returned_by_name, returned_at, overall_status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertLC.run(
    'LC-DEMO-001', 'ROSTER-005', 'DEMO-STU-005', 'Hannah Whitmore', 'BCA-005', todayStr, '08:42', 'First Shift',
    'BCA', 'BCA/A', 'Suburban train delay (Demo record)', 'DEMO-FAC-002', 'Anandhi Venkatesh', 'Faculty Member',
    1, 'Thirukkural writing', 0, null, null, null, 0, null, null, null, 'Active', now
  );
  insertLC.run(
    'LC-DEMO-002', 'ROSTER-004', 'DEMO-STU-004', 'Hailey Sinclair', 'BCA-004', todayStr, '13:55', 'Second Shift',
    'BCA', 'BCA/B', 'Traffic delay (Demo record)', 'DEMO-STU-003', 'Diya Reddy', 'Student · Union',
    1, 'Paper bag making', 1, 'DEMO-HOD-001', 'Nandita Srinivasan', now, 1, 'DEMO-HOD-001', 'Nandita Srinivasan', now, 'Completed', now
  );

  // Demo OD Request (multi-recipient independent approval demo)
  db.prepare(`
    INSERT INTO od_requests (
      id, applicant_id, applicant_type, applicant_name, applicant_code, department, academic_year, class_section,
      event_name, event_description, reason, start_date, end_date, start_time, end_time, overall_status, created_at, updated_at
    ) VALUES (?, ?, 'Student', ?, ?, 'BCA', 'Second Year', 'BCA/A', ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?)
  `).run(
    'OD-DEMO-001', 'DEMO-STU-005', 'Hannah Whitmore', 'BCA-005',
    'Inter-Collegiate Fine Arts Fest', 'Representing SDNB Fine Arts Group (Demo request)',
    'Fine Arts rehearsal & performance', tomorrowStr, tomorrowStr, '09:30', '15:00', now, now
  );
  db.prepare(`INSERT INTO od_recipients (od_id, recipient_id, recipient_name, recipient_role, decision) VALUES (?, ?, ?, ?, 'Pending')`)
    .run('OD-DEMO-001', 'DEMO-HOD-001', 'Nandita Srinivasan', 'HOD');
  db.prepare(`INSERT INTO od_recipients (od_id, recipient_id, recipient_name, recipient_role, decision) VALUES (?, ?, ?, ?, 'Pending')`)
    .run('OD-DEMO-001', 'DEMO-FAC-001', 'Meera Krishnamurthy', 'Subject Faculty (Cloud Computing)');

  // Demo Department Updates, Assignments, Study Materials
  db.prepare(`
    INSERT INTO department_updates (
      id, title, description, department, academic_year, target_classes, update_date, start_time, end_time,
      attachments, links, publisher_id, publisher_name, publisher_role, created_at, updated_at
    ) VALUES (?, ?, ?, 'BCA', 'Second Year', ?, ?, '10:00', '11:00', '[]', ?, 'DEMO-HOD-001', 'Nandita Srinivasan', 'HOD', ?, ?)
  `).run(
    'UPD-DEMO-001',
    'CTS Preparation & Internal Timetable Notice (Demo)',
    'Campus Training Sessions and CAT I schedule preparation details for BCA Second Year sections A and B.',
    JSON.stringify(['BCA/A', 'BCA/B']),
    tomorrowStr,
    JSON.stringify(['https://sdnbvc.edu.in']),
    now,
    now
  );

  db.prepare(`
    INSERT INTO assignments (
      id, title, subject, description, department, academic_year, target_classes, due_date, due_time,
      attachments, links, creator_id, creator_name, created_at
    ) VALUES (?, ?, 'Cloud Computing', ?, 'BCA', 'Second Year', ?, ?, '17:00', '[]', '[]', 'DEMO-FAC-001', 'Meera Krishnamurthy', ?)
  `).run(
    'ASG-DEMO-001',
    'Cloud Service Models Comparative Report (Demo)',
    'Compare IaaS, PaaS, and SaaS deployment workflows with architecture diagrams. Submit PDF or document link.',
    JSON.stringify(['BCA/A', 'BCA/B']),
    nextWeekStr,
    now
  );

  db.prepare(`
    INSERT INTO study_materials (
      id, title, subject, unit, description, department, academic_year, target_classes,
      attachments, links, uploader_id, uploader_name, upload_date, created_at
    ) VALUES (?, ?, 'Cloud Computing', 'Unit II', ?, 'BCA', 'Second Year', ?, '[]', ?, 'DEMO-FAC-001', 'Meera Krishnamurthy', ?, ?)
  `).run(
    'MAT-DEMO-001',
    'Virtualization & Hypervisor Architecture Notes (Demo)',
    'Lecture notes and reference architecture links for Unit II.',
    JSON.stringify(['BCA/A', 'BCA/B']),
    JSON.stringify(['https://cloud.google.com/learn/what-is-virtualization']),
    todayStr,
    now
  );

  // Demo Facility Booking (Approved)
  db.prepare(`
    INSERT INTO facility_bookings (
      id, facility_kind, facility_id, facility_name, booking_date, start_time, end_time, shift,
      purpose, department, status, requested_by, requested_by_name, approved_by, approved_by_name, created_at, updated_at
    ) VALUES (?, 'Hall', 'HALL-001', 'Main Auditorium', ?, '10:00', '13:00', 'First Shift',
      'TechNova Symposium 2026 (Demo booking)', 'BCA', 'Approved', 'DEMO-FAC-001', 'Meera Krishnamurthy', 'DEMO-CA-001', 'Campus Administrator', ?, ?)
  `).run('BK-DEMO-001', nextWeekStr, now, now);

  // Demo Notifications
  db.prepare(`
    INSERT INTO notifications (id, user_id, title, message, target_module, target_record_id, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?)
  `).run('NOTIF-001', 'DEMO-HOD-001', 'New OD Request Pending', 'Hannah Whitmore (BCA-005) submitted an OD request for Inter-Collegiate Fine Arts Fest.', 'od', 'OD-DEMO-001', now);
  db.prepare(`
    INSERT INTO notifications (id, user_id, title, message, target_module, target_record_id, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?)
  `).run('NOTIF-002', 'DEMO-FAC-001', 'New OD Request Pending', 'Hannah Whitmore (BCA-005) selected you as Subject Faculty recipient.', 'od', 'OD-DEMO-001', now);
  db.prepare(`
    INSERT INTO notifications (id, user_id, title, message, target_module, target_record_id, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?)
  `).run('NOTIF-003', 'DEMO-STU-005', 'Latecomer Entry Recorded', 'An active latecomer entry was logged for First Shift. ID card status: Confiscated.', 'latecomer', 'LC-DEMO-001', now);

  // Initial Audit Log
  db.prepare(`
    INSERT INTO audit_logs (user_id, user_name, action, entity_type, entity_id, previous_value, new_value, created_at)
    VALUES ('DEMO-SA-001', 'Super Admin', 'INITIALIZE_DEMO_DB', 'system', 'deptsync_v2', NULL, 'Isolated demonstration database initialized with 29 accounts, 15 approved roster entries, and 880 preserved legacy attendance rows.', ?)
  `).run(now);
}

export function syncApprovedDemoMigration(): void {
  const now = new Date().toISOString();
  const futureExpiry = new Date(Date.now() + 30 * 86400 * 1000).toISOString();
  const demoPassHash = hashPassword('DeptSync@2026');

  const alreadyMigrated = db
    .prepare(`SELECT value FROM app_settings WHERE key = 'migration_v3_demo_accounts_done'`)
    .get() as { value: string } | undefined;

  if (!alreadyMigrated) {
    db.exec('BEGIN');
    try {
      const updateStaff = db.prepare(`
        UPDATE users
        SET login_id = ?, password_hash = ?, full_name = ?, base_role = ?, staff_classification = ?,
            job_title = ?, official_designation = ?, institutional_id = ?, department = ?,
            assigned_classes = ?, assigned_subjects = ?, permissions = ?,
            email = COALESCE(email, ?), qualification = COALESCE(qualification, ?), is_phd_verified = ?
        WHERE id = ?
      `);

      const staffUpdates: Array<{
        id: string;
        loginId: string;
        fullName: string;
        baseRole: BaseRole;
        staffClassification: StaffClassification | null;
        jobTitle: string;
        officialDesignation: string;
        institutionalId: string | null;
        department: string | null;
        assignedClasses: string[];
        assignedSubjects: string[];
        permissions: string[];
        email: string;
        qualification: string | null;
        isPhdVerified: number;
      }> = [
        {
          id: 'DEMO-SA-001',
          loginId: 'DEMO-SA-001',
          fullName: 'Super Admin',
          baseRole: 'Super Admin',
          staffClassification: null,
          jobTitle: 'System Administrator',
          officialDesignation: 'System Administrator',
          institutionalId: null,
          department: null,
          assignedClasses: [],
          assignedSubjects: [],
          permissions: ['*'],
          email: 'superadmin@deptsync.demo',
          qualification: null,
          isPhdVerified: 0,
        },
        {
          id: 'DEMO-CA-001',
          loginId: 'DEMO-CA-001',
          fullName: 'Campus Administrator',
          baseRole: 'Campus Administrator',
          staffClassification: null,
          jobTitle: 'Campus Operations Administrator',
          officialDesignation: 'Campus Operations Administrator',
          institutionalId: null,
          department: null,
          assignedClasses: [],
          assignedSubjects: [],
          permissions: ['campus.oversee', 'requests.review_staff', 'booking.approve'],
          email: 'campusadmin@deptsync.demo',
          qualification: null,
          isPhdVerified: 0,
        },
        {
          id: 'DEMO-HOD-001',
          loginId: 'DEMO-HOD-001',
          fullName: 'Nandita Srinivasan',
          baseRole: 'HOD',
          staffClassification: null,
          jobTitle: 'Head of Department — BCA',
          officialDesignation: 'Head of Department',
          institutionalId: 'STF-HOD-001',
          department: 'BCA',
          assignedClasses: ['BCA/A', 'BCA/B'],
          assignedSubjects: ['Software Engineering', 'Cloud Computing'],
          permissions: ['attendance.take', 'latecomer.record', 'booking.create', 'booking.approve', 'updates.publish', 'gatepass.record_departure'],
          email: 'nandita.s@deptsync.demo',
          qualification: 'M.C.A., M.Phil.',
          isPhdVerified: 0,
        },
        {
          id: 'DEMO-FAC-001',
          loginId: 'DEMO-FAC-001',
          fullName: 'Meera Krishnamurthy',
          baseRole: 'Faculty/Staff',
          staffClassification: 'Faculty Member',
          jobTitle: 'Assistant Professor',
          officialDesignation: 'Assistant Professor',
          institutionalId: 'STF-FAC-001',
          department: 'BCA',
          assignedClasses: ['BCA/A', 'BCA/B'],
          assignedSubjects: ['Cloud Computing', 'Web Technology Lab'],
          permissions: ['attendance.take', 'booking.create', 'updates.publish'],
          email: 'meera.k@deptsync.demo',
          qualification: 'M.Sc., M.Phil.',
          isPhdVerified: 0,
        },
        {
          id: 'DEMO-FAC-002',
          loginId: 'DEMO-STAFF-001',
          fullName: 'Anandhi Venkatesh',
          baseRole: 'Faculty/Staff',
          staffClassification: 'Regular Staff',
          jobTitle: 'Regular Staff',
          officialDesignation: 'Regular Staff',
          institutionalId: 'STF-REG-003',
          department: 'Administration',
          assignedClasses: [],
          assignedSubjects: [],
          permissions: ['booking.create'],
          email: 'anandhi.v@deptsync.demo',
          qualification: 'M.A.',
          isPhdVerified: 0,
        },
        {
          id: 'DEMO-FAC-003',
          loginId: 'DEMO-UN-001',
          fullName: 'Lakshmi Narasimhan',
          baseRole: 'Faculty/Staff',
          staffClassification: 'Faculty Member',
          jobTitle: 'Associate Professor · Union Staff',
          officialDesignation: 'Associate Professor',
          institutionalId: 'STF-FAC-003',
          department: 'Computer Science',
          assignedClasses: [],
          assignedSubjects: ['Operating Systems'],
          permissions: ['attendance.take', 'booking.create', 'updates.publish', 'latecomer.record'],
          email: 'lakshmi.n@deptsync.demo',
          qualification: 'M.C.A., M.Phil.',
          isPhdVerified: 0,
        },
        {
          id: 'DEMO-FAC-004',
          loginId: 'DEMO-FA-002',
          fullName: 'Sangeetha Balasubramanian',
          baseRole: 'Faculty/Staff',
          staffClassification: 'Faculty Member',
          jobTitle: 'Assistant Professor · Fine Arts & Event Coordinator',
          officialDesignation: 'Assistant Professor',
          institutionalId: 'STF-FAC-004',
          department: 'Commerce',
          assignedClasses: [],
          assignedSubjects: ['Financial Accounting'],
          permissions: ['attendance.take', 'booking.create', 'updates.publish'],
          email: 'sangeetha.b@deptsync.demo',
          qualification: 'M.Com., M.Phil.',
          isPhdVerified: 0,
        },
        {
          id: 'DEMO-STF-001',
          loginId: 'DEMO-EC-001',
          fullName: 'Divya Narayanan',
          baseRole: 'Faculty/Staff',
          staffClassification: 'Regular Staff',
          jobTitle: 'Office Superintendent · Event Coordinator',
          officialDesignation: 'Office Superintendent',
          institutionalId: 'STF-REG-001',
          department: 'Administration',
          assignedClasses: [],
          assignedSubjects: [],
          permissions: ['booking.create'],
          email: 'divya.n@deptsync.demo',
          qualification: 'B.Com.',
          isPhdVerified: 0,
        },
        {
          id: 'DEMO-STF-002',
          loginId: 'DEMO-FA-001',
          fullName: 'Kavitha Sundaram',
          baseRole: 'Faculty/Staff',
          staffClassification: 'Regular Staff',
          jobTitle: 'Administrative Assistant · Fine Arts Group Staff',
          officialDesignation: 'Administrative Assistant',
          institutionalId: 'STF-REG-002',
          department: 'Administration',
          assignedClasses: [],
          assignedSubjects: [],
          permissions: ['booking.create', 'updates.publish'],
          email: 'kavitha.s@deptsync.demo',
          qualification: 'B.A.',
          isPhdVerified: 0,
        },
        {
          id: 'DEMO-LAB-001',
          loginId: 'DEMO-LAB-001',
          fullName: 'Revathi Subramanian',
          baseRole: 'Lab Incharge',
          staffClassification: null,
          jobTitle: 'Senior Lab Incharge',
          officialDesignation: 'Lab Incharge',
          institutionalId: 'STF-LAB-001',
          department: 'BCA',
          assignedClasses: ['BCA/A', 'BCA/B'],
          assignedSubjects: ['Web Technology Lab', 'DBMS Lab'],
          permissions: ['booking.create', 'booking.approve_lab'],
          email: 'revathi.s@deptsync.demo',
          qualification: 'B.Sc., PGDCA',
          isPhdVerified: 0,
        },
        {
          id: 'DEMO-SEC-001',
          loginId: 'DEMO-SEC-001',
          fullName: 'Kalapana Devi',
          baseRole: 'Security Personnel',
          staffClassification: null,
          jobTitle: 'Campus Gate Security Officer',
          officialDesignation: 'Security Personnel',
          institutionalId: 'STF-SEC-001',
          department: null,
          assignedClasses: [],
          assignedSubjects: [],
          permissions: ['gatepass.record_departure'],
          email: 'kalapana.d@deptsync.demo',
          qualification: null,
          isPhdVerified: 0,
        },
        {
          id: 'DEMO-MNT-001',
          loginId: 'DEMO-MNT-001',
          fullName: 'Shanthi Rajan',
          baseRole: 'Maintenance Staff',
          staffClassification: null,
          jobTitle: 'Facilities Supervisor',
          officialDesignation: 'Maintenance Staff',
          institutionalId: 'STF-MNT-001',
          department: null,
          assignedClasses: [],
          assignedSubjects: [],
          permissions: ['facility.maintain'],
          email: 'shanthi.r@deptsync.demo',
          qualification: null,
          isPhdVerified: 0,
        },
        {
          id: 'DEMO-HST-001',
          loginId: 'DEMO-HW-001',
          fullName: 'Preethi Chandrasekar',
          baseRole: 'Hostel Warden',
          staffClassification: null,
          jobTitle: 'Hostel Warden',
          officialDesignation: 'Hostel Warden',
          institutionalId: 'STF-HST-001',
          department: null,
          assignedClasses: [],
          assignedSubjects: [],
          permissions: ['hostel.manage'],
          email: 'preethi.c@deptsync.demo',
          qualification: null,
          isPhdVerified: 0,
        },
        {
          id: 'DEMO-LIB-001',
          loginId: 'DEMO-LIB-001',
          fullName: 'Gayathri Raman',
          baseRole: 'Librarian',
          staffClassification: null,
          jobTitle: 'Chief Librarian',
          officialDesignation: 'Librarian',
          institutionalId: 'STF-LIB-001',
          department: null,
          assignedClasses: [],
          assignedSubjects: [],
          permissions: ['library.manage'],
          email: 'gayathri.r@deptsync.demo',
          qualification: 'M.L.I.Sc.',
          isPhdVerified: 0,
        },
      ];

      for (const s of staffUpdates) {
        updateStaff.run(
          s.loginId,
          demoPassHash,
          s.fullName,
          s.baseRole,
          s.staffClassification,
          s.jobTitle,
          s.officialDesignation,
          s.institutionalId,
          s.department,
          JSON.stringify(s.assignedClasses),
          JSON.stringify(s.assignedSubjects),
          JSON.stringify(s.permissions),
          s.email,
          s.qualification,
          s.isPhdVerified,
          s.id
        );
      }

      // Update display names on existing operational rows where IDs map cleanly
      db.prepare(`UPDATE hostel_entry_exit SET recorded_by_name = 'Preethi Chandrasekar' WHERE recorded_by = 'DEMO-HST-001'`).run();
      db.prepare(`UPDATE hostel_entry_exit SET return_recorded_by_name = 'Preethi Chandrasekar' WHERE return_recorded_by = 'DEMO-HST-001'`).run();

      // Cleanly reconcile active designations without creating duplicate rows or Union+Fine Arts conflicts
      const deactivateDesig = db.prepare(`
        UPDATE designations SET is_active = 0, revoked_at = COALESCE(revoked_at, ?), revoked_by = COALESCE(revoked_by, 'DEMO-SA-001')
        WHERE user_id = ? AND designation = ? AND is_active = 1
      `);
      const ensureDesig = (userId: string, designation: string, eventName: string | null, expiresAt: string | null) => {
        const existing = db.prepare(`SELECT id FROM designations WHERE user_id = ? AND designation = ? AND is_active = 1`).get(userId, designation);
        if (!existing) {
          db.prepare(`
            INSERT INTO designations (user_id, designation, event_name, expires_at, is_active, assigned_by, created_at)
            VALUES (?, ?, ?, ?, 1, 'DEMO-SA-001', ?)
          `).run(userId, designation, eventName, expiresAt, now);
        }
      };

      // Meera Krishnamurthy: regular Faculty Member (EC moved to Divya DEMO-EC-001 & Sangeetha DEMO-FA-002)
      deactivateDesig.run(now, 'DEMO-FAC-001', 'Event Coordinator');
      // Divya Narayanan (DEMO-EC-001): Event Coordinator (not Union)
      deactivateDesig.run(now, 'DEMO-STF-001', 'Union');
      ensureDesig('DEMO-STF-001', 'Event Coordinator', 'Annual Cultural Fest 2026', futureExpiry);
      // Lakshmi Narasimhan (DEMO-UN-001): Union Staff
      deactivateDesig.run(now, 'DEMO-FAC-003', 'Fine Arts Group');
      ensureDesig('DEMO-FAC-003', 'Union', null, null);
      // Kavitha Sundaram (DEMO-FA-001): Fine Arts Group Staff
      deactivateDesig.run(now, 'DEMO-STF-002', 'Union');
      ensureDesig('DEMO-STF-002', 'Fine Arts Group', null, null);
      // Sangeetha Balasubramanian (DEMO-FA-002): ONE account with Fine Arts Group + Event Coordinator (NEVER Union)
      deactivateDesig.run(now, 'DEMO-FAC-004', 'Union');
      ensureDesig('DEMO-FAC-004', 'Fine Arts Group', null, null);
      ensureDesig('DEMO-FAC-004', 'Event Coordinator', 'TechNova Symposium 2026', futureExpiry);

      // Update all 8 approved demo students -> Programme: BCA (UG Self-Finance), Second Year, BCA/B, Semester III
      const studentUpdates: Array<{
        userId: string;
        rosterId: string;
        fullName: string;
        rollNumber: string;
        isHostel: number;
        perms: string[];
        assignedClasses: string[];
        email: string;
      }> = [
        { userId: 'DEMO-STU-001', rosterId: 'ROSTER-002', fullName: 'Ananya Krishnan', rollNumber: 'BCA-001', isHostel: 0, perms: [], assignedClasses: [], email: 'ananya.k@deptsync.demo' },
        { userId: 'DEMO-STU-002', rosterId: 'ROSTER-001', fullName: 'Aisha Rahman', rollNumber: 'BCA-002', isHostel: 1, perms: [], assignedClasses: [], email: 'aisha.r@deptsync.demo' },
        { userId: 'DEMO-STU-003', rosterId: 'ROSTER-003', fullName: 'Diya Reddy', rollNumber: 'BCA-003', isHostel: 0, perms: ['latecomer.record'], assignedClasses: [], email: 'diya.r@deptsync.demo' },
        { userId: 'DEMO-STU-004', rosterId: 'ROSTER-004', fullName: 'Hailey Sinclair', rollNumber: 'BCA-004', isHostel: 0, perms: ['updates.publish', 'booking.create'], assignedClasses: [], email: 'hailey.s@deptsync.demo' },
        { userId: 'DEMO-STU-005', rosterId: 'ROSTER-005', fullName: 'Hannah Whitmore', rollNumber: 'BCA-005', isHostel: 0, perms: ['booking.create'], assignedClasses: [], email: 'hannah.w@deptsync.demo' },
        { userId: 'DEMO-STU-006', rosterId: 'ROSTER-006', fullName: 'Hina Qureshi', rollNumber: 'BCA-006', isHostel: 0, perms: ['attendance.take'], assignedClasses: ['BCA/B'], email: 'hina.q@deptsync.demo' },
        { userId: 'DEMO-STU-007', rosterId: 'ROSTER-014', fullName: 'Shreya Iyer', rollNumber: 'BCA-007', isHostel: 0, perms: ['attendance.take'], assignedClasses: ['BCA/B'], email: 'shreya.i@deptsync.demo' },
        { userId: 'DEMO-STU-008', rosterId: 'ROSTER-010', fullName: 'Pooja Menon', rollNumber: 'BCA-008', isHostel: 0, perms: ['updates.publish'], assignedClasses: [], email: 'pooja.m@deptsync.demo' },
      ];

      const updStudentUser = db.prepare(`
        UPDATE users
        SET password_hash = ?, full_name = ?, institutional_id = ?, department = 'BCA', programme = 'BCA',
            academic_category = 'UG Self-Finance', academic_year = 'Second Year', semester = 'III',
            class_section = 'BCA/B', is_hostel_resident = ?, permissions = ?, assigned_classes = ?,
            email = COALESCE(email, ?)
        WHERE id = ?
      `);
      const updStudentRoster = db.prepare(`
        UPDATE approved_student_roster
        SET full_name = ?, roll_number = ?, department = 'BCA', programme = 'BCA',
            academic_category = 'UG Self-Finance', academic_year = 'Second Year', semester = 'III',
            class_section = 'BCA/B', is_hostel_resident = ?, leaderboard_eligible = 1,
            is_fictional_sample = 0, updated_at = ?
        WHERE id = ?
      `);

      for (const st of studentUpdates) {
        updStudentUser.run(
          demoPassHash,
          st.fullName,
          st.rollNumber,
          st.isHostel,
          JSON.stringify(st.perms),
          JSON.stringify(st.assignedClasses),
          st.email,
          st.userId
        );
        updStudentRoster.run(st.fullName, st.rollNumber, st.isHostel, now, st.rosterId);
      }

      // Pooja Menon (DEMO-STU-008): strictly Event Coordinator (remove Union & Fine Arts Group conflict)
      deactivateDesig.run(now, 'DEMO-STU-008', 'Union');
      deactivateDesig.run(now, 'DEMO-STU-008', 'Fine Arts Group');
      ensureDesig('DEMO-STU-008', 'Event Coordinator', 'TechNova Symposium 2026', futureExpiry);

      // Ensure remaining approved roster-only records keep programme & category metadata
      db.prepare(`
        UPDATE approved_student_roster
        SET programme = COALESCE(programme, 'BCA'),
            academic_category = COALESCE(academic_category, 'UG Self-Finance')
        WHERE COALESCE(is_fictional_sample, 0) = 0
      `).run();

      db.prepare(`
        INSERT INTO app_settings (key, value, updated_at)
        VALUES ('migration_v3_demo_accounts_done', '1', ?)
        ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at
      `).run(now);

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  // Idempotent follow-up corrections migration (preserves all existing records, IDs, and sessions)
  const migratedV4 = db.prepare(`SELECT value FROM app_settings WHERE key = 'migration_v4_followup_corrections_done'`).get() as { value: string } | undefined;
  if (!migratedV4 || migratedV4.value !== '1') {
    const now = new Date().toISOString();
    const futureExpiry = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
    db.exec('BEGIN');
    try {
      // 1. Reclassify Divya Narayanan (DEMO-STF-001 / DEMO-EC-001) & Kavitha Sundaram (DEMO-STF-002 / DEMO-FA-001)
      //    as teaching staff / subject teachers (Faculty Member), preserving their additional designations
      //    and keeping classes & subjects configurable in Super Admin management without fabricating subjects.
      db.prepare(`
        UPDATE users
        SET base_role = 'Faculty/Staff',
            staff_classification = 'Faculty Member',
            job_title = 'Assistant Professor · Event Coordinator',
            official_designation = 'Assistant Professor',
            permissions = ?
        WHERE id = 'DEMO-STF-001'
      `).run(JSON.stringify(['attendance.take', 'booking.create', 'updates.publish']));

      db.prepare(`
        UPDATE users
        SET base_role = 'Faculty/Staff',
            staff_classification = 'Faculty Member',
            job_title = 'Assistant Professor · Fine Arts Group Staff',
            official_designation = 'Assistant Professor',
            permissions = ?
        WHERE id = 'DEMO-STF-002'
      `).run(JSON.stringify(['attendance.take', 'booking.create', 'updates.publish']));

      const ensureDesigV4 = (userId: string, designation: string, eventName: string | null, expiresAt: string | null) => {
        const existing = db.prepare(`SELECT id FROM designations WHERE user_id = ? AND designation = ? AND is_active = 1`).get(userId, designation);
        if (!existing) {
          db.prepare(`
            INSERT INTO designations (user_id, designation, event_name, expires_at, is_active, assigned_by, created_at)
            VALUES (?, ?, ?, ?, 1, 'DEMO-SA-001', ?)
          `).run(userId, designation, eventName, expiresAt, now);
        }
      };
      ensureDesigV4('DEMO-STF-001', 'Event Coordinator', 'Annual Cultural Fest 2026', futureExpiry);
      ensureDesigV4('DEMO-STF-002', 'Fine Arts Group', null, null);

      // 2. Keep Anandhi Venkatesh (DEMO-FAC-002 / DEMO-STAFF-001) strictly non-teaching Regular Staff,
      //    authorised for operational bookings and campus Events & Info announcements (no attendance/timetable teaching rights)
      db.prepare(`
        UPDATE users
        SET base_role = 'Faculty/Staff',
            staff_classification = 'Regular Staff',
            job_title = 'Regular Staff',
            official_designation = 'Regular Staff',
            assigned_classes = '[]',
            assigned_subjects = '[]',
            permissions = ?
        WHERE id = 'DEMO-FAC-002'
      `).run(JSON.stringify(['booking.create', 'updates.publish']));

      // 3. Leaderboard eligibility: explicitly exclude Ananya Krishnan (ROSTER-002 / DEMO-STU-001)
      //    while keeping her in attendance records and <75% shortage alerts.
      //    Keep the 7 eligible real BCA demo students eligible.
      db.prepare(`UPDATE approved_student_roster SET leaderboard_eligible = 0, updated_at = ? WHERE id = 'ROSTER-002' OR linked_user_id = 'DEMO-STU-001'`).run(now);
      db.prepare(`
        UPDATE approved_student_roster
        SET leaderboard_eligible = 1, updated_at = ?
        WHERE id IN ('ROSTER-001', 'ROSTER-003', 'ROSTER-004', 'ROSTER-005', 'ROSTER-006', 'ROSTER-010', 'ROSTER-014')
      `).run(now);

      db.prepare(`
        INSERT INTO app_settings (key, value, updated_at)
        VALUES ('migration_v4_followup_corrections_done', '1', ?)
        ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at
      `).run(now);

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  // Idempotent campus venues master list migration (preserves bookings, timetable records, and HALL-001 continuity)
  const migratedV5 = db
    .prepare(`SELECT value FROM app_settings WHERE key = 'migration_v5_campus_venues_2026_done'`)
    .get() as { value: string } | undefined;

  if (!migratedV5 || migratedV5.value !== '1') {
    db.exec('BEGIN');
    try {
      // Remove only unreferenced legacy placeholder room rows so Evening Block has zero labs and no bogus placeholders appear
      const delLegacyRoom = db.prepare(`
        DELETE FROM campus_rooms
        WHERE id = ?
          AND NOT EXISTS (
            SELECT 1 FROM facility_bookings
            WHERE facility_kind = 'Room' AND facility_id = campus_rooms.id
          )
      `);
      for (const legacyId of LEGACY_PLACEHOLDER_ROOM_IDS) {
        delLegacyRoom.run(legacyId);
      }

      const upsertRoom = db.prepare(`
        INSERT INTO campus_rooms (
          id, room_name, original_name, display_name, room_type, block, floor, location,
          capacity, capacity_verified, description, is_available, is_active, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, 1, 1, ?)
        ON CONFLICT(id) DO UPDATE SET
          room_name = excluded.room_name,
          original_name = excluded.original_name,
          display_name = excluded.display_name,
          room_type = excluded.room_type,
          block = excluded.block,
          floor = excluded.floor,
          location = excluded.location,
          capacity = NULL,
          capacity_verified = 0,
          description = excluded.description,
          is_available = 1,
          is_active = 1,
          updated_at = excluded.updated_at
      `);
      for (const r of CAMPUS_ROOM_AND_LAB_SEEDS) {
        upsertRoom.run(
          r.id,
          r.displayName,
          r.originalName,
          r.displayName,
          r.category,
          r.block,
          r.floor,
          r.location,
          r.description,
          now
        );
      }

      const upsertHall = db.prepare(`
        INSERT INTO campus_halls (
          id, hall_name, original_name, display_name, hall_type, block, floor, location,
          capacity, capacity_verified, description, is_available, is_active, updated_at
        ) VALUES (?, ?, ?, ?, 'Hall', ?, ?, ?, NULL, 0, ?, 1, 1, ?)
        ON CONFLICT(id) DO UPDATE SET
          hall_name = excluded.hall_name,
          original_name = excluded.original_name,
          display_name = excluded.display_name,
          hall_type = 'Hall',
          block = excluded.block,
          floor = excluded.floor,
          location = excluded.location,
          capacity = NULL,
          capacity_verified = 0,
          description = excluded.description,
          is_available = 1,
          is_active = 1,
          updated_at = excluded.updated_at
      `);
      for (const h of CAMPUS_HALL_SEEDS) {
        upsertHall.run(
          h.id,
          h.displayName,
          h.originalName,
          h.displayName,
          h.block,
          h.floor,
          h.location,
          h.description,
          now
        );
      }

      db.prepare(`
        INSERT INTO app_settings (key, value, updated_at)
        VALUES ('migration_v5_campus_venues_2026_done', '1', ?)
        ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at
      `).run(now);

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  // Idempotent standardization of venue category 'Lab' -> 'Laboratory' (preserves IDs and all bookings)
  const migratedV6 = db
    .prepare(`SELECT value FROM app_settings WHERE key = 'migration_v6_venue_type_laboratory_done'`)
    .get() as { value: string } | undefined;

  if (!migratedV6 || migratedV6.value !== '1') {
    db.exec('BEGIN');
    try {
      db.prepare(`UPDATE campus_rooms SET room_type = 'Laboratory', updated_at = ? WHERE room_type = 'Lab'`).run(now);
      db.prepare(`
        INSERT INTO app_settings (key, value, updated_at)
        VALUES ('migration_v6_venue_type_laboratory_done', '1', ?)
        ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at
      `).run(now);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  // Idempotent PromptX Official Requirements migration (capacities, hall ranges, facilities, Gate Pass QR tokens)
  const migratedV7 = db
    .prepare(`SELECT value FROM app_settings WHERE key = 'migration_v7_promptx_official_requirements_done'`)
    .get() as { value: string } | undefined;

  if (!migratedV7 || migratedV7.value !== '1') {
    db.exec('BEGIN');
    try {
      const updateRoomMeta = db.prepare(`
        UPDATE campus_rooms
        SET capacity = COALESCE(capacity, ?),
            capacity_verified = CASE WHEN capacity IS NULL THEN 0 ELSE capacity_verified END,
            is_provisional_capacity = CASE WHEN capacity IS NULL THEN 1 ELSE COALESCE(is_provisional_capacity, 0) END,
            wifi_status = COALESCE(NULLIF(wifi_status, ''), ?),
            projector_status = COALESCE(NULLIF(projector_status, ''), ?),
            smart_board_status = COALESCE(NULLIF(smart_board_status, ''), ?),
            updated_at = ?
        WHERE id = ?
      `);

      for (const r of CAMPUS_ROOM_AND_LAB_SEEDS) {
        const cap = r.capacity ?? getDeterministicProvisionalCapacity(r.id);
        const fac = r.facilities ?? DEFAULT_PROVISIONAL_ROOM_FACILITIES;
        updateRoomMeta.run(cap, fac.wifi, fac.projector, fac.smartBoard, now, r.id);
      }

      // Ensure any custom rooms also have provisional capacity if null
      const nullRooms = db.prepare(`SELECT id FROM campus_rooms WHERE capacity IS NULL`).all() as Array<{ id: string }>;
      for (const nr of nullRooms) {
        db.prepare(`
          UPDATE campus_rooms
          SET capacity = ?, capacity_verified = 0, is_provisional_capacity = 1, updated_at = ?
          WHERE id = ?
        `).run(getDeterministicProvisionalCapacity(nr.id), now, nr.id);
      }

      // Apply PromptX verified hall capacities & verbatim ranges
      const updateHallMeta = db.prepare(`
        UPDATE campus_halls
        SET capacity = ?,
            capacity_label = ?,
            capacity_min = ?,
            capacity_max = ?,
            capacity_verified = 1,
            description = ?,
            updated_at = ?
        WHERE id = ?
      `);
      for (const h of CAMPUS_HALL_SEEDS) {
        updateHallMeta.run(
          h.capacity ?? null,
          h.capacityLabel ?? null,
          h.capacityMin ?? null,
          h.capacityMax ?? null,
          h.description,
          now,
          h.id
        );
      }

      // Backfill unique QR tokens for already-approved gate passes
      const approvedPasses = db
        .prepare(`SELECT id FROM gate_passes WHERE status = 'Approved' AND (qr_token IS NULL OR qr_token = '')`)
        .all() as Array<{ id: string }>;
      const setPassQr = db.prepare(`UPDATE gate_passes SET qr_token = ?, qr_issued_at = ? WHERE id = ?`);
      for (const gp of approvedPasses) {
        setPassQr.run(generateGatePassQrToken(gp.id), now, gp.id);
      }

      db.prepare(`
        INSERT INTO app_settings (key, value, updated_at)
        VALUES ('migration_v7_promptx_official_requirements_done', '1', ?)
        ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at
      `).run(now);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  // Idempotent cleanup migration: permanently remove fictional sample leaderboard records (SAMPLE-AAA/BBB/CCC)
  // and their linked attendance entries/history while preserving all genuine student records.
  const migratedV11 = db
    .prepare(`SELECT value FROM app_settings WHERE key = 'migration_v11_remove_fictional_sample_leaderboard_records_done'`)
    .get() as { value: string } | undefined;
  if (!migratedV11 || migratedV11.value !== '1') {
    const cleanupNow = new Date().toISOString();
    db.exec('BEGIN');
    try {
      const sampleIds = db.prepare(`
        SELECT id FROM approved_student_roster
        WHERE COALESCE(is_fictional_sample, 0) = 1
           OR (id IN ('SAMPLE-AAA', 'SAMPLE-BBB', 'SAMPLE-CCC') AND linked_user_id IS NULL)
      `).all() as Array<{ id: string }>;

      if (sampleIds.length > 0) {
        const placeholders = sampleIds.map(() => '?').join(', ');
        const ids = sampleIds.map((r) => r.id);
        db.prepare(`
          DELETE FROM attendance_entry_history
          WHERE entry_id IN (SELECT id FROM attendance_entries WHERE roster_id IN (${placeholders}))
        `).run(...ids);
        db.prepare(`
          DELETE FROM attendance_correction_requests
          WHERE entry_id IN (SELECT id FROM attendance_entries WHERE roster_id IN (${placeholders}))
        `).run(...ids);
        db.prepare(`
          DELETE FROM attendance_entries
          WHERE roster_id IN (${placeholders})
        `).run(...ids);
        db.prepare(`
          DELETE FROM approved_student_roster
          WHERE id IN (${placeholders})
        `).run(...ids);
      }

      db.prepare(`
        INSERT INTO app_settings (key, value, updated_at)
        VALUES ('migration_v11_remove_fictional_sample_leaderboard_records_done', '1', ?)
        ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at
      `).run(cleanupNow);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  // Non-destructive initial attendance sessions seed ONLY if attendance_sessions is currently empty
  // (Preserves all 880 legacy_attendance rows untouched and never duplicates sessions on restart)
  const sessCount = (db.prepare(`SELECT COUNT(*) as c FROM attendance_sessions`).get() as { c: number }).c;
  if (sessCount === 0) {
    const bcaBStudents = db.prepare(`
      SELECT id, linked_user_id, full_name
      FROM approved_student_roster
      WHERE department = 'BCA'
        AND academic_year = 'Second Year'
        AND class_section = 'BCA/B'
        AND COALESCE(is_fictional_sample, 0) = 0
        AND COALESCE(is_demo_expansion, 0) = 0
      ORDER BY id ASC
    `).all() as Array<{ id: string; linked_user_id: string | null; full_name: string }>;

    if (bcaBStudents.length > 0) {
      // Exact attendance targets across 10 Theory + 10 Practical sessions (20 countable sessions total)
      // Ananya Krishnan (ROSTER-002 / DEMO-STU-001) intentionally < 75% (70.0% Theory & 70.0% Practical -> Condonation warning!)
      const patternByName: Record<string, { tPresent: number; tOd: number; pPresent: number; pOd: number }> = {
        'Aisha Rahman': { tPresent: 9, tOd: 1, pPresent: 9, pOd: 0 },      // 95.0%
        'Diya Reddy': { tPresent: 7, tOd: 2, pPresent: 8, pOd: 1 },        // 90.0%
        'Hailey Sinclair': { tPresent: 9, tOd: 0, pPresent: 9, pOd: 0 },   // 90.0%
        'Hannah Whitmore': { tPresent: 7, tOd: 1, pPresent: 8, pOd: 1 },   // 85.0%
        'Pooja Menon': { tPresent: 8, tOd: 1, pPresent: 8, pOd: 0 },       // 85.0%
        'Shreya Iyer': { tPresent: 8, tOd: 0, pPresent: 8, pOd: 0 },       // 80.0%
        'Hina Qureshi': { tPresent: 8, tOd: 0, pPresent: 8, pOd: 0 },      // 80.0%
        'Ananya Krishnan': { tPresent: 6, tOd: 1, pPresent: 7, pOd: 0 },   // 70.0% (<75% shortage!)
      };

      const insSess = db.prepare(`
        INSERT INTO attendance_sessions (
          id, department, academic_category, programme, academic_year, semester, class_section,
          subject, session_date, session_type, paper_type, period_info, target_audience, created_by, created_at
        ) VALUES (?, 'BCA', 'UG Self-Finance', 'BCA', 'Second Year', 'III', 'BCA/B', ?, ?, ?, ?, ?, NULL, 'DEMO-FAC-001', ?)
      `);
      const insEntry = db.prepare(`
        INSERT INTO attendance_entries (id, session_id, roster_id, user_id, status, leave_request_id, updated_by, updated_at)
        VALUES (?, ?, ?, ?, ?, NULL, 'DEMO-FAC-001', ?)
      `);
      const insHist = db.prepare(`
        INSERT INTO attendance_entry_history (entry_id, previous_status, new_status, changed_by, reason, changed_at)
        VALUES (?, NULL, ?, 'DEMO-FAC-001', 'Initial BCA Second Year Sem III session record', ?)
      `);

      db.exec('BEGIN');
      try {
        for (let i = 0; i < 10; i++) {
          const d = new Date(Date.now() - (12 - i) * 86400 * 1000).toISOString().slice(0, 10);
          const tSid = `ATT-SEED-T-${i + 1}`;
          insSess.run(tSid, 'Cloud Computing', d, 'Regular Class', 'Theory', `Period ${1 + (i % 3)}`, now);

          const pSid = `ATT-SEED-P-${i + 1}`;
          insSess.run(pSid, 'Web Technology Lab', d, 'Laboratory', 'Practical', `Lab Slot ${1 + (i % 2)}`, now);

          for (const st of bcaBStudents) {
            const pat = patternByName[st.full_name] ?? { tPresent: 8, tOd: 0, pPresent: 8, pOd: 0 };
            const tStatus = i < pat.tPresent ? 'Present' : i < pat.tPresent + pat.tOd ? 'OD' : 'Absent';
            const tEid = `ATT-ENT-T-${i + 1}-${st.id}`;
            insEntry.run(tEid, tSid, st.id, st.linked_user_id, tStatus, now);
            insHist.run(tEid, tStatus, now);

            const pStatus = i < pat.pPresent ? 'Present' : i < pat.pPresent + pat.pOd ? 'OD' : 'Absent';
            const pEid = `ATT-ENT-P-${i + 1}-${st.id}`;
            insEntry.run(pEid, pSid, st.id, st.linked_user_id, pStatus, now);
            insHist.run(pEid, pStatus, now);
          }
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }
  }

  // Migration v12: Enforce exact 50-student BCA/B Second Year Sem III roster (8 demo + 42 fictional),
  // add performance indexes, and seed consistent synthetic attendance across all 24 BCA academic groups
  // so every BCA class has an independent dynamic leaderboard enforcing the >= 75% eligibility rule.
  const migratedV12 = db
    .prepare(`SELECT value FROM app_settings WHERE key = 'migration_v12_bca_roster_50_and_dynamic_attendance_done'`)
    .get() as { value: string } | undefined;

  if (!migratedV12 || migratedV12.value !== '1') {
    const v12Now = new Date().toISOString();
    db.exec('BEGIN');
    try {
      // Performance indexes for fast roll-number lookups and class-scoped leaderboard aggregation
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_attendance_entries_roster ON attendance_entries (roster_id);
        CREATE INDEX IF NOT EXISTS idx_attendance_entries_user ON attendance_entries (user_id);
        CREATE INDEX IF NOT EXISTS idx_attendance_sessions_scope ON attendance_sessions (academic_year, semester, class_section);
        CREATE INDEX IF NOT EXISTS idx_roster_roll_lower ON approved_student_roster (LOWER(roll_number));
      `);

      // 1. Trim BCA/B Second Year Sem III from 58 (8 demo + 50 expansion) to EXACTLY 50 (8 demo + 42 fictional)
      //    Delete only the 8 surplus unreferenced expansion rows (43..50).
      const excessIds = [
        'ROSTER-EXP-US02-Y2-SIII-B-43',
        'ROSTER-EXP-US02-Y2-SIII-B-44',
        'ROSTER-EXP-US02-Y2-SIII-B-45',
        'ROSTER-EXP-US02-Y2-SIII-B-46',
        'ROSTER-EXP-US02-Y2-SIII-B-47',
        'ROSTER-EXP-US02-Y2-SIII-B-48',
        'ROSTER-EXP-US02-Y2-SIII-B-49',
        'ROSTER-EXP-US02-Y2-SIII-B-50',
      ];
      const delExcess = db.prepare(`
        DELETE FROM approved_student_roster
        WHERE id = ?
          AND COALESCE(is_demo_expansion, 0) = 1
          AND linked_user_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM attendance_entries WHERE roster_id = approved_student_roster.id)
          AND NOT EXISTS (SELECT 1 FROM latecomer_records WHERE roster_id = approved_student_roster.id)
          AND NOT EXISTS (SELECT 1 FROM hostel_allocations WHERE roster_id = approved_student_roster.id)
          AND NOT EXISTS (SELECT 1 FROM campus_entry_logs WHERE roster_id = approved_student_roster.id)
      `);
      for (const eid of excessIds) delExcess.run(eid);

      // 2. Assign 42 realistic, diverse Indian and international names to the 42 fictional BCA/B Sem III students
      //    (preserves unique EXP-US02-Y2-SIII-B-01..42 roll numbers, is_demo_expansion=1, record_origin='demo_expansion').
      const bcaBFictionalNames: string[] = [
        'Kavya Sundaram', 'Maya Patel', 'Clara Bennett', 'Nandini Rao', 'Sofia Martinez',
        'Priya Deshmukh', 'Elena Novak', 'Ishita Chatterjee', 'Grace Holloway', 'Rhea Kulkarni',
        'Zoya Siddiqui', 'Amara Okafor', 'Tanvi Joshi', 'Chloe Takahashi', 'Divya Subramanian',
        'Nadia Mansour', 'Saanvi Nair', 'Hannah Lindqvist', 'Meghna Bose', 'Olivia Fernandez',
        'Bhavana Shetty', 'Layla Al-Rashid', 'Aditi Verma', 'Freya Gallagher', 'Harini Venkatesh',
        'Mina Park', 'Pallavi Hegde', 'Tessa Morales', 'Ritika Agarwal', 'Aylin Kaya',
        'Keerthana Murugan', 'Naomi Watanabe', 'Sneha Mishra', 'Isabelle Laurent', 'Varsha Gowda',
        'Soraia Silva', 'Deepika Rajan', 'Maya Kowalski', 'Shalini Tiwari', 'Anjali Pillai',
        'Linh Nguyen', 'Gayathri Mohan',
      ];
      const updFictionalName = db.prepare(`
        UPDATE approved_student_roster
        SET full_name = ?, academic_status = 'Active', leaderboard_eligible = 1, updated_at = ?
        WHERE id = ? AND COALESCE(is_demo_expansion, 0) = 1
      `);
      for (let idx = 0; idx < 42; idx++) {
        const rid = `ROSTER-EXP-US02-Y2-SIII-B-${String(idx + 1).padStart(2, '0')}`;
        updFictionalName.run(bcaBFictionalNames[idx], v12Now, rid);
      }

      // 3. Enable leaderboard eligibility for all active assigned BCA students across all 24 BCA groups
      //    while keeping Ananya Krishnan (ROSTER-002 / BCA-001) excluded and all 7 other demo students eligible.
      db.prepare(`
        UPDATE approved_student_roster
        SET leaderboard_eligible = 1, academic_status = 'Active', updated_at = ?
        WHERE (programme IN ('B.C.A', 'BCA') OR department IN ('B.C.A', 'BCA'))
          AND academic_year IS NOT NULL
          AND semester IS NOT NULL
          AND class_section IS NOT NULL
          AND COALESCE(is_fictional_sample, 0) = 0
          AND id <> 'ROSTER-002'
      `).run(v12Now);
      db.prepare(`
        UPDATE approved_student_roster
        SET leaderboard_eligible = 0, updated_at = ?
        WHERE id = 'ROSTER-002' OR linked_user_id = 'DEMO-STU-001'
      `).run(v12Now);

      const insSess = db.prepare(`
        INSERT OR IGNORE INTO attendance_sessions (
          id, department, academic_category, programme, academic_year, semester, class_section,
          subject, session_date, session_type, paper_type, period_info, target_audience, created_by, created_at
        ) VALUES (?, 'BCA', 'UG Self-Finance', 'B.C.A', ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'DEMO-FAC-001', ?)
      `);
      const insEntry = db.prepare(`
        INSERT OR IGNORE INTO attendance_entries (id, session_id, roster_id, user_id, status, leave_request_id, updated_by, updated_at)
        VALUES (?, ?, ?, NULL, ?, NULL, 'DEMO-FAC-001', ?)
      `);

      // 4. Seed attendance entries for the 42 fictional BCA/B Sem III students across the EXISTING 20 sessions
      //    (preserves all 160 entries of the 8 demo students untouched).
      //      - 3 fictional students at 95%, 90%, 85% (genuinely compete and place in Top 10 with the 7 demo students)
      //      - 25 fictional students at EXACT 75.0% (15/20 — eligible at boundary, ranked below Top 10)
      //      - 14 fictional students at 55%–70% (strictly < 75% — excluded before ranking)
      const bcaBSessT = db.prepare(`
        SELECT id FROM attendance_sessions
        WHERE class_section = 'BCA/B' AND academic_year = 'Second Year' AND semester = 'III' AND paper_type = 'Theory'
        ORDER BY id ASC LIMIT 10
      `).all() as Array<{ id: string }>;
      const bcaBSessP = db.prepare(`
        SELECT id FROM attendance_sessions
        WHERE class_section = 'BCA/B' AND academic_year = 'Second Year' AND semester = 'III' AND paper_type = 'Practical'
        ORDER BY id ASC LIMIT 10
      `).all() as Array<{ id: string }>;

      if (bcaBSessT.length === 10 && bcaBSessP.length === 10) {
        const bcaBFictional = db.prepare(`
          SELECT id FROM approved_student_roster
          WHERE programme = 'B.C.A' AND academic_year = 'Second Year' AND semester = 'III' AND class_section = 'BCA/B'
            AND COALESCE(is_demo_expansion, 0) = 1
          ORDER BY roll_number ASC
        `).all() as Array<{ id: string }>;

        for (let idx = 0; idx < bcaBFictional.length; idx++) {
          const rid = bcaBFictional[idx].id;
          let tAtt = 8;
          let pAtt = 7;
          if (idx === 0) { tAtt = 10; pAtt = 9; }       // 19/20 = 95.0%
          else if (idx === 1) { tAtt = 9; pAtt = 9; }   // 18/20 = 90.0%
          else if (idx === 2) { tAtt = 9; pAtt = 8; }   // 17/20 = 85.0%
          else if (idx < 28) {                          // 25 students at EXACT 75.0% (15/20)
            tAtt = idx % 2 === 0 ? 8 : 7;
            pAtt = idx % 2 === 0 ? 7 : 8;
          } else {                                      // 14 students BELOW 75% (55%–70%)
            const totalLow = [14, 14, 14, 14, 13, 13, 13, 13, 12, 12, 12, 11, 11, 11][(idx - 28) % 14];
            tAtt = Math.ceil(totalLow / 2);
            pAtt = totalLow - tAtt;
          }
          for (let i = 0; i < 10; i++) {
            const tStatus = i < tAtt ? (idx % 5 === 0 && i === tAtt - 1 ? 'OD' : 'Present') : 'Absent';
            insEntry.run(`ATT-EXP-${bcaBSessT[i].id}-${rid}`, bcaBSessT[i].id, rid, tStatus, v12Now);
            const pStatus = i < pAtt ? (idx % 7 === 0 && i === pAtt - 1 ? 'OD' : 'Present') : 'Absent';
            insEntry.run(`ATT-EXP-${bcaBSessP[i].id}-${rid}`, bcaBSessP[i].id, rid, pStatus, v12Now);
          }
        }
      }

      // 5. Seed real subject-linked attendance sessions (10 Theory + 10 Practical = 20 sessions)
      //    for the other 23 BCA academic groups so every configured BCA class has an independent leaderboard.
      const bcaCombos = db.prepare(`
        SELECT DISTINCT academic_year, semester, class_section
        FROM approved_student_roster
        WHERE (programme IN ('B.C.A', 'BCA') OR department IN ('B.C.A', 'BCA'))
          AND academic_year IS NOT NULL
          AND semester IS NOT NULL
          AND class_section IS NOT NULL
          AND COALESCE(is_fictional_sample, 0) = 0
          AND NOT (academic_year = 'Second Year' AND semester = 'III' AND class_section = 'BCA/B')
        ORDER BY academic_year, semester, class_section
      `).all() as Array<{ academic_year: string; semester: string; class_section: string }>;

      const getSubjectForSem = db.prepare(`
        SELECT subject_name
        FROM programme_subjects
        WHERE REPLACE(UPPER(programme), '.', '') = 'BCA'
          AND academic_year = ?
          AND semester = ?
          AND paper_classification = ?
        ORDER BY CASE WHEN subject_code IS NOT NULL AND subject_code <> '' THEN 0 ELSE 1 END, subject_code ASC, subject_name ASC
        LIMIT 1
      `);

      const getClassStudents = db.prepare(`
        SELECT id
        FROM approved_student_roster
        WHERE (programme IN ('B.C.A', 'BCA') OR department IN ('B.C.A', 'BCA'))
          AND academic_year = ?
          AND semester = ?
          AND class_section = ?
          AND COALESCE(is_fictional_sample, 0) = 0
        ORDER BY roll_number ASC
      `);

      for (let cIdx = 0; cIdx < bcaCombos.length; cIdx++) {
        const { academic_year: yr, semester: sem, class_section: sec } = bcaCombos[cIdx];
        const secShort = sec.includes('/') ? sec.split('/').pop()! : sec;
        const yrCode = yr === 'First Year' ? 'Y1' : yr === 'Second Year' ? 'Y2' : 'Y3';
        const theorySubj = (getSubjectForSem.get(yr, sem, 'Theory') as { subject_name: string } | undefined)?.subject_name ?? 'Core Theory';
        const practicalSubj = (getSubjectForSem.get(yr, sem, 'Practical') as { subject_name: string } | undefined)?.subject_name ?? 'Core Practical Lab';
        const students = getClassStudents.all(yr, sem, sec) as Array<{ id: string }>;
        if (students.length === 0) continue;

        const sessTIds: string[] = [];
        const sessPIds: string[] = [];
        for (let i = 0; i < 10; i++) {
          const d = new Date(Date.now() - (16 - i) * 86400 * 1000).toISOString().slice(0, 10);
          const tId = `ATT-BCA-${yrCode}-S${sem}-${secShort}-T-${i + 1}`;
          const pId = `ATT-BCA-${yrCode}-S${sem}-${secShort}-P-${i + 1}`;
          insSess.run(tId, yr, sem, sec, theorySubj, d, 'Regular Class', 'Theory', `Period ${1 + (i % 4)}`, v12Now);
          insSess.run(pId, yr, sem, sec, practicalSubj, d, 'Laboratory', 'Practical', `Lab Slot ${1 + (i % 2)}`, v12Now);
          sessTIds.push(tId);
          sessPIds.push(pId);
        }

        const totalPool = [
          20, 19, 19, 19, 18, 18, 18, 18, 17, 17,
          17, 17, 16, 16, 16, 16, 16, 16, 16, 16,
          16, 16, 16, 16, 16, 16, 16, 16, 15, 15,
          15, 15, 15, 15, 15, 15, 14, 14, 14, 14,
          13, 13, 13, 13, 12, 12, 12, 11, 11, 11,
        ];
        for (let sIdx = 0; sIdx < students.length; sIdx++) {
          const rid = students[sIdx].id;
          const totalAtt = totalPool[(sIdx + cIdx * 7) % totalPool.length];
          const tAtt = Math.min(10, Math.ceil(totalAtt / 2));
          const pAtt = Math.min(10, totalAtt - tAtt);
          for (let i = 0; i < 10; i++) {
            const tStatus = i < tAtt ? ((sIdx + cIdx) % 6 === 0 && i === tAtt - 1 ? 'OD' : 'Present') : 'Absent';
            insEntry.run(`ATT-ENT-${sessTIds[i]}-${rid}`, sessTIds[i], rid, tStatus, v12Now);
            const pStatus = i < pAtt ? ((sIdx + cIdx) % 8 === 0 && i === pAtt - 1 ? 'OD' : 'Present') : 'Absent';
            insEntry.run(`ATT-ENT-${sessPIds[i]}-${rid}`, sessPIds[i], rid, pStatus, v12Now);
          }
        }
      }

      db.prepare(`
        INSERT INTO app_settings (key, value, updated_at)
        VALUES ('migration_v12_bca_roster_50_and_dynamic_attendance_done', '1', ?)
        ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at
      `).run(v12Now);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

export function getUserDesignations(userId: string): UserDesignation[] {
  const rows = db.prepare(`
    SELECT id, user_id, designation, event_name, expires_at, is_active, assigned_by, created_at, revoked_at
    FROM designations WHERE user_id = ? ORDER BY created_at DESC
  `).all(userId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: Number(r.id),
    userId: String(r.user_id),
    designation: String(r.designation) as UserDesignation['designation'],
    eventName: r.event_name ? String(r.event_name) : null,
    expiresAt: r.expires_at ? String(r.expires_at) : null,
    isActive: Boolean(r.is_active),
    assignedBy: r.assigned_by ? String(r.assigned_by) : null,
    createdAt: String(r.created_at),
    revokedAt: r.revoked_at ? String(r.revoked_at) : null,
  }));
}

export function buildAuthUser(
  userId: string,
  options?: { includeStudentQr?: boolean }
): AuthUser | null {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown> | undefined;
  if (!u) return null;

  // Approved roster overrides student-facing identity where linked!
  const roster = db.prepare('SELECT * FROM approved_student_roster WHERE linked_user_id = ?').get(userId) as Record<string, unknown> | undefined;
  const designations = getUserDesignations(userId);

  const safeJsonArray = (raw: unknown): string[] => {
    try {
      const parsed = JSON.parse(String(raw ?? '[]'));
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  };

  const fullName = roster ? String(roster.full_name) : String(u.full_name);
  const isPhdVerified = Boolean(u.is_phd_verified);
  const baseRole = String(u.base_role) as BaseRole;

  let studentQrToken: string | null = null;
  let studentQrIssuedAt: string | null = null;
  if (options?.includeStudentQr && baseRole === 'Student') {
    const ensured = ensureStudentIdQrToken(String(u.id));
    studentQrToken = ensured?.token ?? null;
    studentQrIssuedAt = ensured?.issuedAt ?? null;
  }

  return {
    id: String(u.id),
    loginId: String(u.login_id),
    fullName,
    displayName: formatDisplayNameInitial(fullName, isPhdVerified),
    baseRole,
    staffClassification: u.staff_classification ? (String(u.staff_classification) as StaffClassification) : null,
    jobTitle: u.job_title ? String(u.job_title) : null,
    officialDesignation: u.official_designation ? String(u.official_designation) : (u.job_title ? String(u.job_title) : null),
    institutionalId: roster?.roll_number
      ? String(roster.roll_number)
      : u.institutional_id
        ? String(u.institutional_id)
        : null,
    rollNumber: roster?.roll_number ? String(roster.roll_number) : null,
    department: roster?.department
      ? String(roster.department)
      : u.department
        ? String(u.department)
        : null,
    programme: roster?.programme
      ? String(roster.programme)
      : u.programme
        ? String(u.programme)
        : null,
    academicCategory: roster?.academic_category
      ? String(roster.academic_category)
      : u.academic_category
        ? String(u.academic_category)
        : null,
    academicYear: roster?.academic_year
      ? String(roster.academic_year)
      : u.academic_year
        ? String(u.academic_year)
        : null,
    semester: roster?.semester
      ? String(roster.semester)
      : u.semester
        ? String(u.semester)
        : null,
    classSection: roster?.class_section
      ? String(roster.class_section)
      : u.class_section
        ? String(u.class_section)
        : null,
    email: u.email ? String(u.email) : null,
    phone: u.phone ? String(u.phone) : null,
    address: u.address ? String(u.address) : null,
    emergencyContact: u.emergency_contact ? String(u.emergency_contact) : null,
    profilePhoto: u.profile_photo ? String(u.profile_photo) : null,
    qualification: u.qualification ? String(u.qualification) : null,
    isPhdVerified,
    isHostelResident: roster ? Boolean(roster.is_hostel_resident) : Boolean(u.is_hostel_resident),
    isFictionalLegacy: Boolean(u.is_fictional_legacy),
    isDemo: Boolean(u.is_demo),
    isActive: Boolean(u.is_active),
    assignedClasses: safeJsonArray(u.assigned_classes),
    assignedSubjects: safeJsonArray(u.assigned_subjects),
    permissions: safeJsonArray(u.permissions),
    designations,
    ...(options?.includeStudentQr && baseRole === 'Student' ? { studentQrToken, studentQrIssuedAt } : {}),
  };
}

export function getApprovedRosterWithDesignations(options?: {
  includeFictionalSamples?: boolean;
  includeDemoExpansion?: boolean;
}): RosterStudent[] {
  const includeSamples = Boolean(options?.includeFictionalSamples);
  const includeExpansion = options?.includeDemoExpansion !== false;
  const clauses: string[] = [];
  if (!includeSamples) clauses.push('COALESCE(is_fictional_sample, 0) = 0');
  if (!includeExpansion) clauses.push('COALESCE(is_demo_expansion, 0) = 0');
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db.prepare(`
    SELECT * FROM approved_student_roster
    ${whereSql}
    ORDER BY full_name ASC
  `).all() as Array<Record<string, unknown>>;

  // Batch-load active designations for linked users (avoids N+1 queries on 15k+ roster rows)
  const desigByUser = new Map<string, ReturnType<typeof getUserDesignations>>();
  const linkedIds = Array.from(new Set(rows.map((r) => (r.linked_user_id ? String(r.linked_user_id) : '')).filter(Boolean)));
  for (const uid of linkedIds) {
    desigByUser.set(uid, getUserDesignations(uid));
  }

  return rows.map((r) => {
    const fullName = String(r.full_name);
    const linkedUserId = r.linked_user_id ? String(r.linked_user_id) : null;
    return {
      id: String(r.id),
      fullName,
      displayName: formatDisplayNameInitial(fullName),
      linkedUserId,
      rollNumber: r.roll_number ? String(r.roll_number) : null,
      department: r.department ? String(r.department) : null,
      programme: r.programme ? String(r.programme) : null,
      academicCategory: r.academic_category ? String(r.academic_category) : null,
      academicYear: r.academic_year ? String(r.academic_year) : null,
      semester: r.semester ? String(r.semester) : null,
      classSection: r.class_section ? String(r.class_section) : null,
      academicStatus: r.academic_status ? String(r.academic_status) : 'Active',
      isDemoExpansion: Boolean(r.is_demo_expansion),
      recordOrigin: r.record_origin ? String(r.record_origin) : 'configured_demo',
      isHostelResident: Boolean(r.is_hostel_resident),
      isFictionalSample: Boolean(r.is_fictional_sample),
      leaderboardEligible: Boolean(r.leaderboard_eligible),
      designations: linkedUserId ? (desigByUser.get(linkedUserId) ?? []) : [],
      isDemo: Boolean(r.is_demo),
      updatedAt: String(r.updated_at),
    };
  });
}

export function logAudit(
  userId: string,
  userName: string,
  action: string,
  entityType: string,
  entityId: string,
  previousValue: unknown,
  newValue: unknown,
  userRole?: string | null,
  moduleName?: string | null,
  department?: string | null
): void {
  const userRow = !userRole || department === undefined
    ? (db.prepare('SELECT base_role, department FROM users WHERE id = ?').get(userId) as { base_role?: string; department?: string | null } | undefined)
    : undefined;
  const resolvedRole = userRole ?? (userRow?.base_role ? String(userRow.base_role) : 'System');
  const resolvedDept = department !== undefined ? department : (userRow?.department ?? null);
  const resolvedModule = moduleName ?? entityType;

  db.prepare(`
    INSERT INTO audit_logs (user_id, user_name, user_role, module, department, action, entity_type, entity_id, previous_value, new_value, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    userId,
    userName,
    resolvedRole,
    resolvedModule,
    resolvedDept,
    action,
    entityType,
    entityId,
    previousValue === null || previousValue === undefined ? null : typeof previousValue === 'string' ? previousValue : JSON.stringify(previousValue),
    newValue === null || newValue === undefined ? null : typeof newValue === 'string' ? newValue : JSON.stringify(newValue),
    new Date().toISOString()
  );
}

export function logActivity(
  userId: string,
  userName: string,
  userRole: string,
  action: string,
  moduleName: string,
  recordId: string | null = null,
  details: unknown = null,
  department: string | null = null
): void {
  const cleanDetails =
    details === null || details === undefined
      ? null
      : typeof details === 'string'
        ? details
        : JSON.stringify(details);
  db.prepare(`
    INSERT INTO activity_logs (user_id, user_name, user_role, department, action, module, record_id, details, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(userId, userName, userRole, department, action, moduleName, recordId, cleanDetails, new Date().toISOString());
}

export function generateGatePassQrToken(_passId?: string): string {
  const randomCode = crypto.randomBytes(12).toString('hex').toUpperCase();
  return `DS-GP-${randomCode}`;
}

export function generateStudentIdQrToken(): string {
  const randomCode = crypto.randomBytes(12).toString('hex').toUpperCase();
  return `DS-ID-${randomCode}`;
}

export function ensureStudentIdQrToken(userId: string): { token: string; issuedAt: string } | null {
  const row = db
    .prepare(`SELECT base_role, student_qr_token, student_qr_issued_at FROM users WHERE id = ?`)
    .get(userId) as { base_role: string; student_qr_token: string | null; student_qr_issued_at: string | null } | undefined;
  if (!row || row.base_role !== 'Student') return null;
  if (row.student_qr_token && row.student_qr_token.trim() !== '') {
    return {
      token: row.student_qr_token,
      issuedAt: row.student_qr_issued_at || new Date().toISOString(),
    };
  }
  const token = generateStudentIdQrToken();
  const issuedAt = new Date().toISOString();
  db.prepare(
    `UPDATE users SET student_qr_token = ?, student_qr_issued_at = ? WHERE id = ? AND base_role = 'Student' AND (student_qr_token IS NULL OR student_qr_token = '')`
  ).run(token, issuedAt, userId);
  const reread = db
    .prepare(`SELECT student_qr_token, student_qr_issued_at FROM users WHERE id = ?`)
    .get(userId) as { student_qr_token: string | null; student_qr_issued_at: string | null } | undefined;
  return reread?.student_qr_token
    ? { token: reread.student_qr_token, issuedAt: reread.student_qr_issued_at || issuedAt }
    : null;
}

export function generateEventQrToken(regId: string): string {
  const randomCode = crypto.randomBytes(8).toString('hex').toUpperCase();
  return `DS-EVT:${regId}:${randomCode}`;
}

export function createNotification(
  userId: string,
  title: string,
  message: string,
  targetModule: string,
  targetRecordId: string | null = null
): void {
  const id = `NOTIF-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  db.prepare(`
    INSERT INTO notifications (id, user_id, title, message, target_module, target_record_id, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?)
  `).run(id, userId, title, message, targetModule, targetRecordId, new Date().toISOString());
}
