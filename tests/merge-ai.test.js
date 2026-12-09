import test from 'node:test';import assert from 'node:assert/strict';
import {fixture,prepareExam,startAndSubmit,examInput} from './helpers.js';
import {readFileSync} from 'node:fs';

test('installation is no longer a selectable department; config lists two departments',async()=>{
 const f=fixture();assert.deepEqual(Object.keys((await f.request('/config')).body.departments),['technical','sales']);
 await f.admin();assert.equal((await f.request('/admin/employees',{id:'I1',name:'ช่าง',department:'installation',email:'i1@company.test'})).status,400);
 assert.equal((await f.request('/admin/exams',examInput('installation'))).status,400);
});

test('migration moves installation employees and exams into technical and hides old seeded exams',async()=>{
 const f=fixture();const db=f.env.DB.raw;
 db.exec("INSERT INTO employees(id,name,department,email,code_hash,created_at) VALUES('OLD-1','ช่างติดตั้ง','installation','old1@company.test','',1)");
 db.exec("INSERT INTO exams(id,title,department,duration_minutes,pass_percent,questions_json,published,created_at) VALUES('superx-technical-v1','เก่า','technical',45,95,'[]',1,1),('sample-installation','ติดตั้ง','installation',30,95,'[]',0,1)");
 db.exec(readFileSync(new URL('../migrations/0006_merge_departments_v2_exams.sql',import.meta.url),'utf8'));
 assert.equal(db.prepare("SELECT department FROM employees WHERE id='OLD-1'").get().department,'technical');
 const old=db.prepare("SELECT department,archived,published FROM exams WHERE id='superx-technical-v1'").get();assert.equal(old.archived,1);assert.equal(old.published,0);
 assert.equal(db.prepare("SELECT department FROM exams WHERE id='sample-installation'").get().department,'technical');
});

test('standard exams are 20 auto-graded questions worth 100 points for each department',async()=>{
 const f=fixture();await f.admin();await f.request('/admin/seed',{});
 const all=(await f.request('/admin/overview')).body.exams;const exams=all.filter(e=>e.audience==='employee');assert.deepEqual(exams.map(e=>e.department).sort(),['sales','technical']);assert.deepEqual(all.filter(e=>e.audience==='applicant').map(e=>[e.department,e.pass_percent]).sort(),[['sales',70],['technical',70]]);
 for(const e of all){assert.equal(e.questions.length,20);assert.equal(e.questions.reduce((s,q)=>s+q.points,0),100);assert.ok(e.questions.every(q=>q.type==='mcq'));assert.ok(e.title_en);}
});

test('AI analysis covers multiple-choice topics, never sends employee identity, and runs automatically after submit',async()=>{
 const f=fixture();const {examId,adminCookie}=await prepareExam(f,{mixed:false});let sent=null;
 f.env.AI_ENABLED='true';f.env.AI={run:async(_m,input)=>{sent=input;return {response:'จุดแข็ง: เทคนิค · ควรทบทวน: ข้อ 1'};}};
 const a=await startAndSubmit(f,examId,{q1:0});assert.equal(a.status,'failed');await f.drain();
 const payload=JSON.parse(sent.messages[1].content);assert.equal(payload.multiple_choice.score,'0/1');assert.equal(payload.multiple_choice.wrong_answers[0].correct,'B');assert.ok(!JSON.stringify(sent).includes('SX-001'));assert.ok(!JSON.stringify(sent).includes('พนักงาน ทดสอบ'));
 f.cookie=adminCookie;const detail=(await f.request('/attempts/'+a.id)).body.attempt;assert.match(detail.analysis.ai.text,/ควรทบทวน/);assert.equal(detail.status,'failed');
 assert.equal((await f.request('/admin/overview')).body.integrations.ai,true);
});

test('AI failure never blocks submitting an exam',async()=>{
 const f=fixture();const {examId}=await prepareExam(f,{mixed:false});f.env.AI_ENABLED='true';f.env.AI={run:async()=>{throw new Error('down');}};
 const a=await startAndSubmit(f,examId,{q1:1});assert.equal(a.status,'passed');await f.drain();
});
