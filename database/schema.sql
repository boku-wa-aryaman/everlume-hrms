-- Everlume HRMS
-- Run this script in MySQL Workbench against a local MySQL 8 server.

CREATE DATABASE IF NOT EXISTS everlume_hrms
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE everlume_hrms;

CREATE TABLE IF NOT EXISTS employees (
  id INT AUTO_INCREMENT PRIMARY KEY,
  employee_code VARCHAR(20) NOT NULL UNIQUE,
  full_name VARCHAR(120) NOT NULL,
  father_name VARCHAR(120) NULL,
  residential_address VARCHAR(255) NULL,
  official_email VARCHAR(160) NOT NULL UNIQUE,
  contact_number VARCHAR(40) NULL,
  emergency_contact VARCHAR(120) NULL,
  designation VARCHAR(80) NULL,
  employee_level VARCHAR(20) NULL,
  domain VARCHAR(80) NULL,
  team VARCHAR(80) NULL,
  joining_date DATE NULL,
  employment_status VARCHAR(40) NOT NULL DEFAULT 'Active',
  reporting_manager VARCHAR(120) NULL,
  work_location VARCHAR(160) NULL,
  initials VARCHAR(8) NULL,
  photo_path VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS employee_credentials (
  id INT AUTO_INCREMENT PRIMARY KEY,
  employee_id INT NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  failed_attempts INT NOT NULL DEFAULT 0,
  locked_until DATETIME NULL,
  password_updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  must_change_password TINYINT(1) NOT NULL DEFAULT 0,
  CONSTRAINT fk_credentials_employee
    FOREIGN KEY (employee_id) REFERENCES employees(id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sessions (
  id CHAR(36) PRIMARY KEY,
  employee_id INT NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at DATETIME NULL,
  CONSTRAINT fk_sessions_employee
    FOREIGN KEY (employee_id) REFERENCES employees(id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS profile_update_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  reference_code VARCHAR(30) NOT NULL UNIQUE,
  employee_id INT NOT NULL,
  title VARCHAR(100) NOT NULL,
  body VARCHAR(200) NOT NULL,
  field_key VARCHAR(60) NOT NULL,
  field_label VARCHAR(80) NOT NULL,
  current_value TEXT NULL,
  requested_value TEXT NOT NULL,
  reason VARCHAR(500) NOT NULL,
  supporting_document VARCHAR(255) NULL,
  status ENUM('Pending', 'Approved', 'Rejected') NOT NULL DEFAULT 'Pending',
  hr_comment TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at DATETIME NULL,
  CONSTRAINT fk_profile_requests_employee
    FOREIGN KEY (employee_id) REFERENCES employees(id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS profile_update_edits (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NOT NULL,
  employee_id INT NOT NULL,
  previous_title VARCHAR(100) NOT NULL,
  previous_body TEXT NOT NULL,
  previous_at DATETIME(6) NOT NULL,
  previous_value TEXT NOT NULL,
  new_value TEXT NOT NULL,
  previous_reason VARCHAR(500) NOT NULL,
  new_reason VARCHAR(500) NOT NULL,
  document_changed TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT fk_profile_edits_request
    FOREIGN KEY (request_id) REFERENCES profile_update_requests(id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS leaves_data(
id INT AUTO_INCREMENT PRIMARY KEY,
employee_id INT NOT NULL,
leave_type_key VARCHAR(40) NOT NULL,
leave_type_label VARCHAR(80) NOT NULL,
start_date DATE NOT NULL,
end_date DATE NOT NULL,
duration_type ENUM('Full Day', 'Half Day') NOT NULL,
day_count DECIMAL(5,1) NOT NULL,
half_day_session ENUM('Morning','Afternoon') NULL,
description VARCHAR(500) NOT NULL,
supporting_document VARCHAR(255) NULL,
status ENUM('Pending', 'Approved', 'Rejected') NOT NULL DEFAULT 'Pending',
hr_comment TEXT NULL,
created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
reviewed_at DATETIME NULL
);

ALTER TABLE leaves_data
ADD CONSTRAINT fk_employee_id FOREIGN KEY (employee_id) REFERENCES everlume_hrms.employees(id) ON DELETE CASCADE;





CREATE INDEX idx_sessions_employee ON sessions (employee_id);
CREATE INDEX idx_requests_employee ON profile_update_requests (employee_id);

CREATE TABLE IF NOT EXISTS documents (
  id INT AUTO_INCREMENT PRIMARY KEY,
  employee_id INT NOT NULL,
  reference_code VARCHAR(30) NULL UNIQUE,
  source ENUM('issued', 'upload') NOT NULL,
  category_key VARCHAR(60) NOT NULL,
  category_label VARCHAR(80) NOT NULL,
  document_name VARCHAR(180) NOT NULL,
  description VARCHAR(500) NULL,
  status ENUM('Issued', 'Pending verification', 'Verified', 'Rejected') NOT NULL,
  current_version INT NOT NULL DEFAULT 1,
  hr_comment TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_documents_employee
    FOREIGN KEY (employee_id) REFERENCES employees(id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS document_versions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  document_id INT NOT NULL,
  version_number INT NOT NULL,
  original_filename VARCHAR(255) NOT NULL,
  stored_filename VARCHAR(255) NOT NULL,
  file_size INT NULL,
  description VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_document_versions_document
    FOREIGN KEY (document_id) REFERENCES documents(id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS handbook (
  id INT PRIMARY KEY,
  title VARCHAR(180) NOT NULL,
  version_label VARCHAR(40) NOT NULL,
  effective_date DATE NOT NULL,
  stored_filename VARCHAR(255) NOT NULL,
  published TINYINT NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS handbook_chapters (
  id INT AUTO_INCREMENT PRIMARY KEY,
  handbook_id INT NOT NULL,
  sort_order INT NOT NULL,
  title VARCHAR(120) NOT NULL,
  body TEXT NOT NULL,
  CONSTRAINT fk_handbook_chapters_handbook
    FOREIGN KEY (handbook_id) REFERENCES handbook(id)
    ON DELETE CASCADE
);

-- HR portal (setup_hr.py applies the same changes and adds sample data)
CREATE TABLE IF NOT EXISTS departments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE
);

ALTER TABLE employees
  ADD COLUMN department_id INT NULL,
  ADD CONSTRAINT fk_employees_department FOREIGN KEY (department_id) REFERENCES departments(id);
ALTER TABLE employees ADD COLUMN role ENUM('employee', 'hr') NOT NULL DEFAULT 'employee';
ALTER TABLE profile_update_requests ADD COLUMN reviewed_by INT NULL;

CREATE TABLE IF NOT EXISTS project_assignments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  employee_id INT NOT NULL,
  project_name VARCHAR(120) NOT NULL,
  project_role VARCHAR(80) NOT NULL,
  project_lead VARCHAR(120) NULL,
  start_date DATE NOT NULL,
  end_date DATE NULL,
  CONSTRAINT fk_projects_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
);

ALTER TABLE profile_update_requests ADD COLUMN updated_at DATETIME(6) NULL;

-- Dropdown lists (rows are inserted by setup_hr.py)
CREATE TABLE IF NOT EXISTS document_categories (
  type_key VARCHAR(40) PRIMARY KEY,
  label VARCHAR(80) NOT NULL,
  sort_order INT NOT NULL
);
CREATE TABLE IF NOT EXISTS leave_types (
  type_key VARCHAR(40) PRIMARY KEY,
  label VARCHAR(80) NOT NULL,
  sort_order INT NOT NULL
);

-- Create / Update Employee (setup_employees.py applies the same and fills form_options)
ALTER TABLE employees ADD COLUMN date_of_birth DATE NULL;
ALTER TABLE employees ADD COLUMN personal_email VARCHAR(160) NULL;
ALTER TABLE employees ADD COLUMN work_mode VARCHAR(40) NULL;
ALTER TABLE employees ADD COLUMN employment_type VARCHAR(40) NULL;
ALTER TABLE employees ADD COLUMN shift_name VARCHAR(60) NULL;
ALTER TABLE employees ADD COLUMN probation_months INT NULL;
ALTER TABLE employees ADD COLUMN manager_id INT NULL;
ALTER TABLE employees ADD COLUMN manager_id_2 INT NULL;
ALTER TABLE employees ADD COLUMN reporting_manager_2 VARCHAR(120) NULL;
ALTER TABLE employees ADD COLUMN skip_line_manager_id INT NULL;
ALTER TABLE employees ADD COLUMN skip_line_manager VARCHAR(120) NULL;
ALTER TABLE employees ADD COLUMN hr_contact_id INT NULL;
ALTER TABLE employees ADD COLUMN record_version INT NOT NULL DEFAULT 1;
CREATE TABLE IF NOT EXISTS form_options (
  list_key VARCHAR(40) NOT NULL,
  value VARCHAR(160) NOT NULL,
  sort_order INT NOT NULL,
  PRIMARY KEY (list_key, value)
);
CREATE TABLE IF NOT EXISTS employee_change_batches (
  id INT AUTO_INCREMENT PRIMARY KEY,
  employee_id INT NOT NULL,
  reason VARCHAR(500) NOT NULL,
  effective_date DATE NOT NULL,
  changed_by INT NOT NULL,
  documents_added INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_change_batches_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS employee_changes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  batch_id INT NOT NULL,
  field_name VARCHAR(60) NOT NULL,
  old_label VARCHAR(255) NULL,
  new_value VARCHAR(255) NULL,
  new_label VARCHAR(255) NULL,
  applied_at DATETIME NULL,
  cancelled_at DATETIME NULL,
  CONSTRAINT fk_changes_batch FOREIGN KEY (batch_id) REFERENCES employee_change_batches(id) ON DELETE CASCADE
);
ALTER TABLE documents ADD COLUMN reviewed_by INT NULL;
ALTER TABLE documents ADD COLUMN reviewed_at DATETIME NULL;

-- Attendance shortfall (setup_attendance.py also fills attendance_settings)
CREATE TABLE IF NOT EXISTS attendance_settings (
  setting_key VARCHAR(40) PRIMARY KEY,
  value DECIMAL(5,2) NOT NULL
);
CREATE TABLE IF NOT EXISTS attendance_queries (
  id INT AUTO_INCREMENT PRIMARY KEY,
  employee_id INT NOT NULL,
  week_start DATE NOT NULL,
  status ENUM('Open', 'Resolved') NOT NULL DEFAULT 'Open',
  resolved_by INT NULL,
  resolved_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY one_per_week (employee_id, week_start),
  CONSTRAINT fk_queries_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS attendance_query_messages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  query_id INT NOT NULL,
  sender_id INT NOT NULL,
  kind ENUM('message', 'reminder', 'action') NOT NULL DEFAULT 'message',
  body VARCHAR(1000) NOT NULL,
  created_at DATETIME NOT NULL,
  CONSTRAINT fk_query_messages FOREIGN KEY (query_id) REFERENCES attendance_queries(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS email_outbox (
  id INT AUTO_INCREMENT PRIMARY KEY,
  employee_id INT NOT NULL,
  recipient VARCHAR(160) NOT NULL,
  subject VARCHAR(200) NOT NULL,
  body TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Queued',
  created_at DATETIME NOT NULL,
  CONSTRAINT fk_outbox_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS hr_attendance_edits (
  id INT AUTO_INCREMENT PRIMARY KEY,
  employee_id INT NOT NULL,
  work_date DATE NOT NULL,
  description VARCHAR(300) NOT NULL,
  reason VARCHAR(500) NOT NULL,
  edited_by INT NOT NULL,
  created_at DATETIME NOT NULL,
  CONSTRAINT fk_edits_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
);

-- Managers and the CEO (setup_managers.py). Leave and WFH go to the manager; corrections go to HR.
ALTER TABLE employees MODIFY role ENUM('employee', 'hr', 'manager', 'ceo') NOT NULL DEFAULT 'employee';
ALTER TABLE leaves_data ADD COLUMN reviewed_by INT NULL, ADD COLUMN review_comment VARCHAR(500) NULL;
ALTER TABLE wfh_requests ADD COLUMN reviewed_by INT NULL, ADD COLUMN reviewed_at DATETIME NULL, ADD COLUMN review_comment VARCHAR(500) NULL;
ALTER TABLE attendance_corrections ADD COLUMN reviewed_by INT NULL, ADD COLUMN reviewed_at DATETIME NULL, ADD COLUMN review_comment VARCHAR(500) NULL;

-- HR documents (setup_hr_documents.py also copies the handbook into policies)
ALTER TABLE documents MODIFY status
  ENUM('Issued', 'Pending verification', 'Verified', 'Rejected', 'Resubmission requested') NOT NULL;
CREATE TABLE IF NOT EXISTS document_reviews (
  id INT AUTO_INCREMENT PRIMARY KEY,
  document_id INT NOT NULL,
  version_number INT NOT NULL,
  decision VARCHAR(40) NOT NULL,
  comment VARCHAR(500) NULL,
  reviewed_by INT NOT NULL,
  reviewed_at DATETIME NOT NULL,
  CONSTRAINT fk_reviews_document FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS notification_reads (
  employee_id INT NOT NULL,
  notification_id VARCHAR(40) NOT NULL,
  PRIMARY KEY (employee_id, notification_id),
  CONSTRAINT fk_notification_reads_employee
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS policies (
  id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(180) NOT NULL,
  audience_department_id INT NULL,
  version INT NOT NULL,
  effective_date DATE NOT NULL,
  stored_filename VARCHAR(255) NOT NULL,
  original_filename VARCHAR(255) NOT NULL,
  published_by INT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY one_version (title, version),
  CONSTRAINT fk_policies_department FOREIGN KEY (audience_department_id) REFERENCES departments(id)
);

-- Career chart (setup_career.py fills career_structure and maps sample employees)
ALTER TABLE employees ADD COLUMN employee_grade VARCHAR(10) NULL;
CREATE TABLE IF NOT EXISTS career_structure (
  id INT AUTO_INCREMENT PRIMARY KEY,
  sort_order INT NOT NULL,
  career_level VARCHAR(8) NOT NULL,
  grade VARCHAR(10) NOT NULL,
  designation VARCHAR(80) NOT NULL,
  UNIQUE KEY one_designation (grade, designation)
);

-- Previous employment captured when HR creates an employee
ALTER TABLE employees ADD COLUMN has_past_experience TINYINT(1) NULL;
CREATE TABLE IF NOT EXISTS previous_employment (
  employee_id INT PRIMARY KEY,
  company_name VARCHAR(160) NOT NULL,
  prev_employee_code VARCHAR(40) NULL,
  designation VARCHAR(120) NOT NULL,
  department VARCHAR(120) NULL,
  employment_type VARCHAR(20) NULL,
  joining_date DATE NOT NULL,
  last_working_date DATE NOT NULL,
  experience_months INT NULL,
  last_drawn_ctc DECIMAL(14, 2) NOT NULL,
  reason_for_leaving VARCHAR(500) NOT NULL,
  employer_address VARCHAR(255) NULL,
  CONSTRAINT fk_previous_employment_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS employee_education (
  employee_id INT PRIMARY KEY,
  twelfth_board VARCHAR(120) NULL,
  twelfth_percentage VARCHAR(20) NULL,
  graduation_degree VARCHAR(120) NULL,
  graduation_college VARCHAR(160) NULL,
  graduation_score VARCHAR(20) NULL,
  pg_degree VARCHAR(120) NULL,
  pg_college VARCHAR(160) NULL,
  pg_score VARCHAR(20) NULL,
  CONSTRAINT fk_employee_education_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS employee_bank_details (
  employee_id INT PRIMARY KEY,
  account_holder VARCHAR(120) NULL,
  bank_name VARCHAR(120) NULL,
  account_number VARCHAR(40) NULL,
  ifsc_code VARCHAR(20) NULL,
  branch_name VARCHAR(120) NULL,
  account_type VARCHAR(20) NULL,
  CONSTRAINT fk_employee_bank_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
);
