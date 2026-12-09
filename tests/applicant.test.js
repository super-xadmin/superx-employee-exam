import test from 'node:test';import assert from 'node:assert/strict';
import {fixture,prepareExam,startAndSubmit,examInput} from './helpers.js';
const hrEmail='hr@company.test',appEmail='applicant@mail.test';
const applicantExam=(department='technical')=>({...examInput(department,false),title:'แบบวัดผู้สมัคร',audience:'applicant',pass_percent:70,questions:[1,2,3,4,5,6,7,8,9,10].map(i=>({type:'mcq',prompt:'ข้อ '+i,topic:'ทั่วไป',points:10,options:['A','B'],correct:1,explanation:'ตอบ B'}))});
async function setup(){
 const f=fixture();const emp=await prepareExam(f,{mixed:false});f.cookie=emp.adminCookie;
 const ex=await f.request('/admin/exams',applicantExam());assert.equal(ex.status,201,JSON.stringify(ex.body));await f.request('/admin/exams/'+ex.body.id+'/publish',{published:true});
 const inv=await f.request('/reports/invites',{department:'technical',label:'สัมภาษณ์ 10 ธ.ค.',days:7,max_uses:2});assert.equal(inv.status,201);
 return {f,adminCookie:emp.adminCookie,employeeExam:emp.examId,applicantExamId:ex.body.id,code:inv.body.invite.code};
}
async function apply(f,code,email=appEmail,extra={}){f.cookie='';const r=await f.request('/auth/apply',{code,name:'ผู้สมัคร ทดสอบ',phone:'081-234-5678',email,...extra});if(r.status!==200)return r;return f.emailLogin(email);}
const answers=n=>Object.fromEntries([1,2,3,4,5,6,7,8,9,10].map(i=>['q'+i,i<=n?1:0]));

test('applicant pass mark must be 70% and employee 95%',async()=>{
 const f=fixture();await f.admin();
 assert.equal((await f.request('/admin/exams',{...applicantExam(),pass_percent:95})).status,400);
 assert.equal((await f.request('/admin/exams',{...examInput(),pass_percent:70})).status,400);
 assert.equal((await f.request('/admin/exams',applicantExam())).status,201);
});

test('invite code is required, must be active, unexpired and within its use limit',async()=>{
 const {f,code,adminCookie}=await setup();
 assert.equal((await apply(f,'NOPE1234')).status,404);
 assert.equal((await apply(f,code,appEmail,{phone:'12'})).status,400);
 assert.equal((await apply(f,code,'a1@mail.test')).status,200);
 assert.equal((await apply(f,code,'a2@mail.test')).status,200);
 assert.equal((await apply(f,code,'a3@mail.test')).status,409,'max_uses reached');
 const login=await apply(f,code,'a1@mail.test');assert.equal(login.status,200,'re-registering an existing applicant does not use a seat');
 f.cookie=adminCookie;const inv2=(await f.request('/reports/invites',{department:'sales',label:'x',days:1})).body.invite.code;
 await f.env.DB.prepare('UPDATE invites SET expires_at=? WHERE code=?').bind(Date.now()-1,inv2).run();assert.equal((await apply(f,inv2,'b@mail.test')).status,404);
 f.cookie=adminCookie;const inv3=(await f.request('/reports/invites',{department:'sales',label:'y',days:1})).body.invite.code;
 assert.equal((await f.request('/reports/invites/'+inv3+'/deactivate',{})).status,200);assert.equal((await apply(f,inv3,'c@mail.test')).status,404);
 assert.equal((await apply(f,code,'assessor@company.test')).status,409,'admin email cannot apply');
 assert.equal((await apply(f,code,'sx-001@company.test')).status,409,'employee email cannot apply');
});

test('applicant sees only applicant exams for the invited position, tests once and never sees the score',async()=>{
 const {f,code,applicantExamId,employeeExam}=await setup();
 const login=await apply(f,code);assert.equal(login.status,200);assert.equal(login.body.user.role,'applicant');
 const {exams}=(await f.request('/exams')).body;assert.deepEqual(exams.map(e=>e.id),[applicantExamId]);assert.equal(exams[0].pass_percent,70);
 assert.equal((await f.request('/attempts',{exam_id:employeeExam})).status,404);
 const a=await startAndSubmit(f,applicantExamId,answers(7));assert.equal(a.status,'submitted');assert.equal(a.result,undefined);
 const again=(await f.request('/exams')).body.exams[0].attempts.at(-1);assert.equal(again.status,'submitted');assert.ok(!again.result);
 const detail=(await f.request('/attempts/'+a.id)).body.attempt;assert.equal(detail.status,'submitted');assert.equal(detail.result,undefined);
 assert.equal((await f.request('/attempts',{exam_id:applicantExamId})).status,409);
 assert.equal((await f.request('/certificates/'+a.id)).status,404);
 for(const p of ['/admin/overview','/reports/applicants','/reports/results'])assert.equal((await f.request(p)).status,403,p);
});

test('HR creates invites and sees applicant scores at the 70% line; applicants stay out of employee reports',async()=>{
 const {f,code,applicantExamId,adminCookie}=await setup();
 await apply(f,code,'pass@mail.test');const p=await startAndSubmit(f,applicantExamId,answers(7));
 await apply(f,code,'fail@mail.test');await startAndSubmit(f,applicantExamId,answers(6));
 f.cookie=adminCookie;assert.equal((await f.request('/admin/hr',{name:'ฝ่ายบุคคล',email:hrEmail})).status,201);f.cookie='';assert.equal((await f.emailLogin(hrEmail)).status,200);
 const r=(await f.request('/reports/applicants')).body;assert.equal(r.applicants.length,2);assert.equal(r.can_review,false);
 const byId=Object.fromEntries(r.applicants.map(x=>[x.email,x.id]));const st=Object.fromEntries(r.attempts.map(a=>[a.applicant_id,a]));
 assert.equal(st[byId['pass@mail.test']].status,'passed');assert.equal(st[byId['pass@mail.test']].percent,70);assert.equal(st[byId['fail@mail.test']].status,'failed');assert.equal(st[byId['fail@mail.test']].pass_percent,70);
 assert.equal((await f.request('/reports/invites',{department:'sales',label:'HR',days:3})).status,201);
 const csv=await f.request('/reports/applicants/export');assert.equal(csv.status,200);assert.match(csv.body,/pass@mail\.test/);assert.match(csv.body,/ผ่าน/);
 const emp=(await f.request('/reports/results')).body;assert.ok(!JSON.stringify(emp).includes('mail.test'));
 f.cookie=adminCookie;const ov=(await f.request('/admin/overview')).body;assert.ok(!ov.employees.some(e=>e.email.endsWith('mail.test')));assert.ok(!ov.attempts.some(a=>a.id===p.id));
 assert.equal((await f.request('/attempts/'+p.id)).body.attempt.result.percent,70,'admin still sees full result');
});

test('employees and applicants cannot create invites; employee sign-in never auto-binds applicants',async()=>{
 const {f,code}=await setup();await f.employee('SX-001');
 assert.equal((await f.request('/reports/invites',{department:'sales',label:'x',days:1})).status,403);
 assert.equal((await f.request('/exams')).body.exams.every(e=>e.audience!=='applicant'&&e.pass_percent===95),true);
 await apply(f,code);assert.equal((await f.request('/reports/invites',{department:'sales',label:'x',days:1})).status,403);
 assert.equal((await f.request('/reports/applicants/export')).status,403);
});
