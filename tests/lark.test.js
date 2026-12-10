import test from 'node:test';import assert from 'node:assert/strict';
import {fixture,prepareExam,startAndSubmit,examInput} from './helpers.js';
import {dispatchNotifications,larkMessage} from '../src/services.js';
const HOOK='https://open.larksuite.com/open-apis/bot/v2/hook/test-hook';
async function sendAll(f){const sent=[];f.env.LARK_WEBHOOK_URL=HOOK;await dispatchNotifications(f.env,async(_u,o)=>{sent.push(JSON.parse(o.body));return Response.json({code:0});});delete f.env.LARK_WEBHOOK_URL;return sent;}
const text=p=>JSON.stringify(p);

test('employee results become colored Lark cards; failing twice is flagged for warning letters',async()=>{
 const f=fixture();const {examId}=await prepareExam(f,{mixed:false});f.env.APP_URL='https://exam.example';
 const first=await startAndSubmit(f,examId,{q1:0});let sent=await sendAll(f);
 assert.equal(sent.length,1);assert.equal(sent[0].card.header.template,'orange');assert.match(text(sent[0]),/ไม่ผ่านครั้งแรก/);assert.match(text(sent[0]),/#review\//);
 await startAndSubmit(f,examId,{q1:0});sent=await sendAll(f);
 assert.equal(sent.length,1);assert.equal(sent[0].card.header.template,'red');assert.match(text(sent[0]),/ไม่ผ่านครบ 2 ครั้ง/);assert.match(text(sent[0]),/ใบเตือน/);assert.match(text(sent[0]),/หมดแล้ว/);
 assert.equal((await f.env.DB.prepare("SELECT count(*) AS n FROM notifications WHERE state='sent'").first()).n,2);assert.ok(first.id);
});

test('applicant registration and applicant result are sent with contact details and the 70% line',async()=>{
 const f=fixture();const {adminCookie}=await prepareExam(f,{mixed:false});f.cookie=adminCookie;
 const ex=await f.request('/admin/exams',{...examInput('sales',false),title:'แบบวัดผู้สมัครขาย',audience:'applicant',pass_percent:70});await f.request('/admin/exams/'+ex.body.id+'/publish',{published:true});
 const code=(await f.request('/reports/invites',{department:'sales',label:'สัมภาษณ์ 16 ธ.ค.',days:3})).body.invite.code;f.cookie='';
 assert.equal((await f.request('/auth/apply',{code,name:'สมหญิง [คลิก](https://evil.test)',phone:'081-111-2222',email:'s@mail.test'})).status,200);
 let sent=await sendAll(f);assert.equal(sent.length,1);const reg=text(sent[0]);
 assert.match(reg,/ผู้สมัครลงทะเบียนใหม่/);assert.match(reg,/0811112222/);assert.match(reg,/สัมภาษณ์ 16 ธ.ค./);assert.match(reg,/ฝ่ายขาย/);assert.ok(!reg.includes('](https://evil.test'),'user text cannot inject Lark links');
 await f.request('/auth/apply',{code,name:'สมหญิง',phone:'0811112222',email:'s@mail.test'});assert.equal((await f.env.DB.prepare("SELECT count(*) AS n FROM notifications WHERE id LIKE 'reg:%'").first()).n,1,'re-registering does not notify again');
 await f.emailLogin('s@mail.test');const a=await startAndSubmit(f,ex.body.id,{q1:1});assert.equal(a.status,'submitted');
 sent=await sendAll(f);assert.equal(sent.length,1);assert.equal(sent[0].card.header.template,'green');assert.match(text(sent[0]),/ผู้สมัครผ่านเกณฑ์/);assert.match(text(sent[0]),/70%/);assert.match(text(sent[0]),/100\/100/);
});

test('old pending events are skipped, not sent; manual retry can still send one',async()=>{
 const f=fixture();const {examId,adminCookie}=await prepareExam(f,{mixed:false});await startAndSubmit(f,examId,{q1:1});
 await f.env.DB.prepare("UPDATE notifications SET state='skipped'").run();assert.equal((await sendAll(f)).length,0);
 const n=await f.env.DB.prepare('SELECT id FROM notifications').first();f.cookie=adminCookie;delete f.env.LARK_WEBHOOK_URL;
 assert.equal((await f.request('/admin/notifications/retry',{id:n.id})).status,503);f.env.LARK_WEBHOOK_URL=HOOK;
 let posted=0;f.setExternal(async()=>{posted++;return Response.json({code:0});});assert.equal((await f.request('/admin/notifications/retry',{id:n.id})).status,200);await f.drain();assert.equal(posted,1);assert.equal((await f.env.DB.prepare('SELECT state FROM notifications').first()).state,'sent');
});

test('admin test message reports Lark errors in plain Thai; only admins can send it',async()=>{
 const f=fixture();await f.admin();assert.equal((await f.request('/admin/notifications/test',{})).status,503);
 f.env.LARK_WEBHOOK_URL=HOOK;f.env.LARK_SIGNING_SECRET='sig';let body;f.setExternal(async(_u,o)=>{body=JSON.parse(o.body);return Response.json({code:19021,msg:'sign match fail'});});
 const bad=await f.request('/admin/notifications/test',{});assert.equal(bad.status,502);assert.match(bad.body.error,/Signing Secret/);assert.ok(body.sign&&body.timestamp);
 f.setExternal(async()=>Response.json({code:0}));assert.equal((await f.request('/admin/notifications/test',{})).status,200);
 f.env.LARK_WEBHOOK_URL='https://evil.test/hook';assert.equal((await f.request('/admin/notifications/test',{})).status,502);
});

test('pending essay review and post-review result are labelled',()=>{
 const base={type:'attempt',kind:'employee',name:'ก',employee_id:'SX-1',department:'technical',title:'T',attempt_no:1,pass_percent:95};
 assert.match(text(larkMessage({...base,status:'pending_review',previous_status:'in_progress',result:{earned:60,total:100}},{})),/รอตรวจข้อเขียน/);
 assert.match(text(larkMessage({...base,status:'passed',previous_status:'pending_review',result:{earned:95,total:100,percent:95}},{})),/ผลหลังตรวจข้อเขียน/);
});

test('old workers.dev links move to the company domain; API writes and the main domain are untouched',async()=>{
 const {createWorker}=await import('../src/worker.js');const w=createWorker(async()=>{throw new Error('no network');});
 const f=fixture();const env={...f.env,APP_URL:'https://academy.super-x.tech'};const ctx={waitUntil(){}};
 const r=await w.fetch(new Request('https://employee-assessment-hub.mnbfri9.workers.dev/?apply=SXABC123'),env,ctx);
 assert.equal(r.status,301);assert.equal(r.headers.get('location'),'https://academy.super-x.tech/?apply=SXABC123');
 assert.notEqual((await w.fetch(new Request('https://academy.super-x.tech/api/config'),env,ctx)).status,301);
 assert.notEqual((await w.fetch(new Request('https://employee-assessment-hub.mnbfri9.workers.dev/api/auth/apply',{method:'POST',headers:{origin:'https://employee-assessment-hub.mnbfri9.workers.dev'},body:'{}'}),env,ctx)).status,301);
 assert.notEqual((await w.fetch(new Request('http://127.0.0.1:8787/'),env,ctx)).status,301,'local preview not redirected');
});
