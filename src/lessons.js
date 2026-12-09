// ระบบบทเรียน: พนักงานอ่านได้อิสระ (ไม่บันทึกการอ่าน) แอดมินสร้าง/แก้ไข/เผยแพร่
import { HttpError, requireValue, DEPARTMENTS } from './domain.js';
const clip = (v, max) => String(v ?? '').trim().slice(0, max);

export const LESSON_AUDIENCES = { all: 'พื้นฐานสำหรับทุกคน', ...DEPARTMENTS };
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_IMAGE_B64 = 1400000; // ประมาณ 1 MB หลังถอดรหัส (ฝั่งเว็บย่อรูปให้ก่อนอัปโหลด)

function httpsUrl(value, max = 1000) {
  const raw = String(value ?? '').trim();
  requireValue(raw && raw.length <= max, 'กรุณาใส่ลิงก์');
  let u; try { u = new URL(raw); } catch { throw new HttpError(400, 'ลิงก์ไม่ถูกต้อง'); }
  requireValue(u.protocol === 'https:', 'ลิงก์ต้องขึ้นต้นด้วย https://');
  return u.toString();
}
export function youtubeId(url) {
  try {
    const u = new URL(url), host = u.hostname.replace(/^www\.|^m\./, '');
    let id = null;
    if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') id = u.searchParams.get('v') || (u.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]{11})/) || [])[1];
    return /^[\w-]{11}$/.test(id || '') ? id : null;
  } catch { return null; }
}

export function validateLesson(input) {
  requireValue(input && typeof input === 'object', 'ข้อมูลบทเรียนไม่ถูกต้อง');
  const title = String(input.title ?? '').trim();
  requireValue(title.length >= 2 && title.length <= 200, 'กรุณาใส่ชื่อบทเรียน (2–200 ตัวอักษร)');
  requireValue(typeof input.department === 'string' && Object.hasOwn(LESSON_AUDIENCES, input.department), 'กรุณาเลือกกลุ่มผู้เรียน');
  const summary = String(input.summary ?? '').trim();
  requireValue(summary.length <= 1000, 'คำอธิบายย่อยาวเกิน 1,000 ตัวอักษร');
  const sort_order = input.sort_order === undefined || input.sort_order === '' ? 100 : Number(input.sort_order);
  requireValue(Number.isInteger(sort_order) && sort_order >= 0 && sort_order <= 9999, 'ลำดับต้องเป็นเลข 0–9999');
  const blocksIn = Array.isArray(input.blocks) ? input.blocks : [];
  requireValue(blocksIn.length <= 60, 'เนื้อหาได้ไม่เกิน 60 ส่วน');
  const blocks = blocksIn.map((b, i) => {
    const n = `ส่วนที่ ${i + 1}: `;
    requireValue(b && typeof b === 'object', n + 'ข้อมูลไม่ถูกต้อง');
    if (b.type === 'text') { const t = String(b.text ?? '').trim(); requireValue(t && t.length <= 20000, n + 'กรุณาใส่ข้อความ (ไม่เกิน 20,000 ตัวอักษร)'); return { type: 'text', text: t }; }
    if (b.type === 'image') { requireValue(/^[\w-]{6,64}$/.test(String(b.image_id || '')), n + 'กรุณาอัปโหลดรูปภาพ'); return { type: 'image', image_id: b.image_id, caption: clip(b.caption, 300) }; }
    if (b.type === 'video') { const url = httpsUrl(b.url); return { type: 'video', url, title: clip(b.title, 200) }; }
    if (b.type === 'link') { const url = httpsUrl(b.url); return { type: 'link', url, label: clip(b.label, 200) || 'เปิดเอกสาร' }; }
    throw new HttpError(400, n + 'ชนิดเนื้อหาไม่ถูกต้อง');
  });
  const quizIn = Array.isArray(input.quiz) ? input.quiz : [];
  requireValue(quizIn.length <= 20, 'แบบฝึกหัดท้ายบทได้ไม่เกิน 20 ข้อ');
  const quiz = quizIn.map((q, i) => {
    const n = `แบบฝึกหัดข้อ ${i + 1}: `;
    const prompt = String(q?.prompt ?? '').trim();
    requireValue(prompt && prompt.length <= 1000, n + 'กรุณาใส่คำถาม');
    const options = Array.isArray(q.options) ? q.options.map(o => String(o ?? '').trim()) : [];
    requireValue(options.length >= 2 && options.length <= 6 && options.every(o => o && o.length <= 300), n + 'ต้องมีตัวเลือก 2–6 ข้อ และกรอกครบทุกตัวเลือก');
    const correct = Number(q.correct);
    requireValue(Number.isInteger(correct) && correct >= 0 && correct < options.length, n + 'กรุณาเลือกคำตอบที่ถูก');
    return { prompt, options, correct, explanation: String(q.explanation ?? '').trim().slice(0, 1000) };
  });
  requireValue(blocks.length || summary, 'บทเรียนต้องมีเนื้อหาอย่างน้อย 1 ส่วน');
  return { title, department: input.department, summary, sort_order, blocks, quiz };
}

const listItem = ({ blocks_json, quiz_json, ...l }) => {
  const blocks = JSON.parse(blocks_json), quiz = JSON.parse(quiz_json);
  return { ...l, published: !!l.published, quiz_count: quiz.length, video_count: blocks.filter(b => b.type === 'video').length, link_count: blocks.filter(b => b.type === 'link').length, image_count: blocks.filter(b => b.type === 'image').length };
};
const full = ({ blocks_json, quiz_json, ...l }) => ({ ...l, published: !!l.published, blocks: JSON.parse(blocks_json), quiz: JSON.parse(quiz_json) });

export async function handleLessons({ request, env, user, path, method, body, json, stmt, audit }) {
  const readers = ['employee', 'admin', 'hr'];
  // รูปภาพประกอบบทเรียน (เฉพาะผู้ที่ล็อกอินและอ่านบทเรียนได้)
  const img = path.match(/^\/api\/lesson-images\/([\w-]{6,64})$/);
  if (img && method === 'GET') {
    requireValue(readers.includes(user.role), 'ไม่มีสิทธิ์', 403);
    const r = await stmt(env, 'SELECT mime,data FROM lesson_images WHERE id=?', img[1]).first();
    requireValue(r, 'ไม่พบรูปภาพ', 404);
    const bin = Uint8Array.from(atob(r.data), c => c.charCodeAt(0));
    return new Response(bin, { headers: { 'content-type': r.mime, 'cache-control': 'private, max-age=86400' } });
  }
  if (path === '/api/lessons' && method === 'GET') {
    requireValue(readers.includes(user.role), 'ไม่มีสิทธิ์', 403);
    const q = user.role === 'employee'
      ? stmt(env, "SELECT * FROM lessons WHERE published=1 AND department IN ('all',?) ORDER BY sort_order,created_at", user.department)
      : env.DB.prepare('SELECT * FROM lessons WHERE published=1 ORDER BY sort_order,created_at');
    const { results } = await q.all();
    return json({ lessons: results.map(listItem), audiences: LESSON_AUDIENCES });
  }
  const one = path.match(/^\/api\/lessons\/([\w-]+)$/);
  if (one && method === 'GET') {
    requireValue(readers.includes(user.role), 'ไม่มีสิทธิ์', 403);
    const l = await stmt(env, 'SELECT * FROM lessons WHERE id=?', one[1]).first();
    const visible = l && (user.role === 'admin' || (l.published && (user.role === 'hr' || l.department === 'all' || l.department === user.department)));
    requireValue(visible, 'ไม่พบบทเรียน', 404);
    return json({ lesson: full(l) });
  }
  if (!path.startsWith('/api/admin/lesson')) return null;
  // ส่วนจัดการ (worker ตรวจสิทธิ์แอดมินของ /api/admin/ แล้ว)
  if (path === '/api/admin/lessons' && method === 'GET') {
    const { results } = await env.DB.prepare('SELECT * FROM lessons ORDER BY sort_order,created_at').all();
    return json({ lessons: results.map(full), audiences: LESSON_AUDIENCES });
  }
  if (path === '/api/admin/lesson-images' && method === 'POST') {
    const b = await body(request, 1600000);
    const m = String(b.data || '').match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
    requireValue(m && IMAGE_TYPES.includes(m[1]), 'รองรับเฉพาะรูป JPG, PNG หรือ WebP');
    requireValue(m[2].length <= MAX_IMAGE_B64, 'รูปภาพใหญ่เกินไป (ไม่เกินประมาณ 1 MB)', 413);
    const id = 'img-' + crypto.randomUUID().replaceAll('-', '').slice(0, 20);
    await stmt(env, 'INSERT INTO lesson_images(id,mime,data,bytes,created_by,created_at) VALUES(?,?,?,?,?,?)', id, m[1], m[2], Math.floor(m[2].length * 3 / 4), user.email, Date.now()).run();
    return json({ id }, 201);
  }
  if (path === '/api/admin/lessons' && method === 'POST') {
    const v = validateLesson(await body(request)), id = 'lesson-' + crypto.randomUUID().slice(0, 8), now = Date.now();
    await stmt(env, 'INSERT INTO lessons(id,title,department,summary,blocks_json,quiz_json,sort_order,published,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,0,?,?,?)', id, v.title, v.department, v.summary, JSON.stringify(v.blocks), JSON.stringify(v.quiz), v.sort_order, user.email, now, now).run();
    await audit(env, user.email, 'create_lesson', id + ' | ' + v.title.slice(0, 150));
    return json({ id }, 201);
  }
  const act = path.match(/^\/api\/admin\/lessons\/([\w-]+)\/(update|publish|delete)$/);
  if (act && method === 'POST') {
    const old = await stmt(env, 'SELECT id,title FROM lessons WHERE id=?', act[1]).first();
    requireValue(old, 'ไม่พบบทเรียน', 404);
    if (act[2] === 'update') {
      const v = validateLesson(await body(request));
      await stmt(env, 'UPDATE lessons SET title=?,department=?,summary=?,blocks_json=?,quiz_json=?,sort_order=?,updated_at=? WHERE id=?', v.title, v.department, v.summary, JSON.stringify(v.blocks), JSON.stringify(v.quiz), v.sort_order, Date.now(), old.id).run();
      await audit(env, user.email, 'edit_lesson', old.id + ' | ' + v.title.slice(0, 150));
      return json({ ok: true });
    }
    if (act[2] === 'publish') {
      const b = await body(request), on = b.published === true;
      await stmt(env, 'UPDATE lessons SET published=?,updated_at=? WHERE id=?', on ? 1 : 0, Date.now(), old.id).run();
      await audit(env, user.email, on ? 'publish_lesson' : 'unpublish_lesson', old.id + ' | ' + old.title.slice(0, 150));
      return json({ ok: true });
    }
    await stmt(env, 'DELETE FROM lessons WHERE id=?', old.id).run();
    await audit(env, user.email, 'delete_lesson', old.id + ' | ' + old.title.slice(0, 150));
    return json({ ok: true });
  }
  return null;
}
