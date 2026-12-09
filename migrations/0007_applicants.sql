-- ผู้สมัครงาน: เก็บในตาราง employees (kind='applicant') เพื่อใช้ระบบสอบเดิม แต่แยกการแสดงผลจากพนักงานทั้งหมด
ALTER TABLE employees ADD COLUMN kind TEXT NOT NULL DEFAULT 'employee';
ALTER TABLE employees ADD COLUMN phone TEXT;
ALTER TABLE employees ADD COLUMN invite_code TEXT;
-- ชุดข้อสอบสำหรับใคร: employee (เกณฑ์ 95%) หรือ applicant (เกณฑ์ 70%)
ALTER TABLE exams ADD COLUMN audience TEXT NOT NULL DEFAULT 'employee';
-- รหัสเชิญสมัครสอบ ที่ HR สร้างต่อรอบสัมภาษณ์
CREATE TABLE invites (
 code TEXT PRIMARY KEY,
 department TEXT NOT NULL,
 label TEXT NOT NULL,
 expires_at INTEGER NOT NULL,
 max_uses INTEGER,
 uses INTEGER NOT NULL DEFAULT 0,
 active INTEGER NOT NULL DEFAULT 1,
 created_by TEXT NOT NULL,
 created_at INTEGER NOT NULL
);
CREATE INDEX employees_kind ON employees(kind);
