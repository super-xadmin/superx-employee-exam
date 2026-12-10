-- แจ้งเตือน Lark: รองรับเหตุการณ์ที่ไม่ผูกกับผลสอบ (ผู้สมัครลงทะเบียนใหม่) และส่งข้อมูลผู้สมัคร/เกณฑ์ผ่านไปกับเหตุการณ์
DROP TRIGGER IF EXISTS attempt_notification;
CREATE TABLE notifications_v2 (
  id TEXT PRIMARY KEY,
  attempt_id TEXT,
  revision INTEGER NOT NULL DEFAULT 0,
  event_json TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending',
  tries INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  sent_at INTEGER,
  UNIQUE(attempt_id, revision)
);
INSERT INTO notifications_v2(id,attempt_id,revision,event_json,state,tries,next_at,lease_until,last_error,sent_at)
  SELECT id,attempt_id,revision,event_json,state,tries,next_at,lease_until,last_error,sent_at FROM notifications;
DROP TABLE notifications;
ALTER TABLE notifications_v2 RENAME TO notifications;
CREATE INDEX notifications_due ON notifications(state, next_at);
-- เหตุการณ์เก่าที่ค้างก่อนเชื่อมต่อ Lark ไม่ต้องส่งย้อนหลัง (กันข้อความท่วมกลุ่มตอนตั้งค่าครั้งแรก)
UPDATE notifications SET state='skipped', last_error='ไม่ส่งย้อนหลัง (เกิดก่อนเชื่อมต่อ Lark)' WHERE state != 'sent';
CREATE TRIGGER attempt_notification AFTER UPDATE ON attempts
WHEN NEW.status != 'in_progress' AND (OLD.status = 'in_progress' OR NEW.revision != OLD.revision)
BEGIN
 INSERT OR IGNORE INTO notifications(id, attempt_id, revision, event_json)
 VALUES(NEW.id || ':' || NEW.revision, NEW.id, NEW.revision,
 json_object('type','attempt','attempt_id',NEW.id,'attempt_no',NEW.attempt_no,'employee_id',NEW.employee_id,
 'name',(SELECT name FROM employees WHERE id=NEW.employee_id),
 'kind',(SELECT kind FROM employees WHERE id=NEW.employee_id),
 'email',(SELECT email FROM employees WHERE id=NEW.employee_id),
 'phone',(SELECT phone FROM employees WHERE id=NEW.employee_id),
 'department',json_extract(NEW.snapshot_json,'$.department'),
 'title',json_extract(NEW.snapshot_json,'$.title'),
 'pass_percent',json_extract(NEW.snapshot_json,'$.pass_percent'),
 'status',NEW.status,'previous_status',OLD.status,
 'result',json(NEW.result_json)));
END;
