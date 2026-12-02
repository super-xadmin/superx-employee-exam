-- รวมฝ่ายติดตั้งเข้ากับฝ่ายเทคนิค → "ฝ่ายเทคนิคและติดตั้ง" (ใช้ค่า technical)
UPDATE employees SET department='technical' WHERE department='installation';
UPDATE exams SET department='technical' WHERE department='installation';
-- ซ่อนชุดข้อสอบรุ่นเก่า (ยากเกินไป/ข้อสอบตัวอย่าง) ผลสอบและใบประกาศเดิมยังอยู่ครบ
-- จากนั้นกด "เพิ่มชุดข้อสอบมาตรฐาน" เพื่อเพิ่มชุดใหม่ (v2) แล้วตรวจและเปิดสอบ
UPDATE exams SET archived=1, published=0 WHERE id IN ('sample-technical','sample-installation','sample-sales','superx-technical-v1','superx-sales-v1');
