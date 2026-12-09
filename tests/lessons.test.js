import test from 'node:test';import assert from 'node:assert/strict';
import {fixture,prepareExam} from './helpers.js';
import {validateLesson,youtubeId} from '../src/lessons.js';
const lesson=(over={})=>({title:'รู้จักรถ Robovan',department:'all',summary:'ภาพรวมสินค้า',sort_order:1,blocks:[{type:'text',text:'## หัวข้อ\nเนื้อหา'},{type:'video',url:'https://youtu.be/dQw4w9WgXcQ'},{type:'link',url:'https://superx.sg.larksuite.com/docx/abc',label:'SOP ฉบับเต็ม'}],quiz:[{prompt:'รถใช้อะไรขับเคลื่อน?',options:['น้ำมัน','มอเตอร์ไฟฟ้า'],correct:1,explanation:'รถไฟฟ้า'}],...over});
const PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('lesson validation: https links only, quiz answers in range, YouTube ids parsed',()=>{
 assert.equal(validateLesson(lesson()).blocks.length,3);
 assert.throws(()=>validateLesson(lesson({blocks:[{type:'link',url:'javascript:alert(1)'}]})));
 assert.throws(()=>validateLesson(lesson({blocks:[{type:'video',url:'http://youtu.be/dQw4w9WgXcQ'}]})));
 assert.throws(()=>validateLesson(lesson({department:'finance'})));
 assert.throws(()=>validateLesson(lesson({quiz:[{prompt:'x',options:['a','b'],correct:2}]})));
 assert.throws(()=>validateLesson(lesson({blocks:[{type:'script',text:'x'}]})));
 for(const u of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ','https://youtu.be/dQw4w9WgXcQ?t=3','https://youtube.com/shorts/dQw4w9WgXcQ'])assert.equal(youtubeId(u),'dQw4w9WgXcQ');
 assert.equal(youtubeId('https://superx.larksuite.com/minutes/abc'),null);
});

test('employees read published lessons for everyone plus their own department only',async()=>{
 const f=fixture();const {adminCookie}=await prepareExam(f,{mixed:false,department:'technical'});f.cookie=adminCookie;
 const ids={};for(const [k,dept] of [['all','all'],['tech','technical'],['sales','sales'],['draft','technical']]){const r=await f.request('/admin/lessons',lesson({title:'บท '+k,department:dept}));assert.equal(r.status,201);ids[k]=r.body.id;}
 for(const k of ['all','tech','sales'])assert.equal((await f.request('/admin/lessons/'+ids[k]+'/publish',{published:true})).status,200);
 await f.employee('SX-001');
 const list=(await f.request('/lessons')).body.lessons;assert.deepEqual(list.map(l=>l.title).sort(),['บท all','บท tech']);assert.equal(list[0].quiz_count,1);assert.equal(list[0].video_count,1);assert.equal(list[0].blocks,undefined);
 assert.equal((await f.request('/lessons/'+ids.tech)).body.lesson.blocks[2].label,'SOP ฉบับเต็ม');
 assert.equal((await f.request('/lessons/'+ids.sales)).status,404,'other department');
 assert.equal((await f.request('/lessons/'+ids.draft)).status,404,'draft');
 assert.equal((await f.request('/admin/lessons',lesson())).status,403);
 f.cookie=adminCookie;assert.equal((await f.request('/lessons/'+ids.draft)).status,200,'admin previews drafts');
});

test('admin edits, unpublishes and deletes lessons; each change is audited',async()=>{
 const f=fixture();await f.admin();const id=(await f.request('/admin/lessons',lesson())).body.id;
 assert.equal((await f.request('/admin/lessons/'+id+'/update',lesson({title:'แก้ชื่อแล้ว',quiz:[]}))).status,200);
 let l=(await f.request('/admin/lessons')).body.lessons[0];assert.equal(l.title,'แก้ชื่อแล้ว');assert.equal(l.quiz.length,0);assert.equal(l.published,false);
 await f.request('/admin/lessons/'+id+'/publish',{published:true});await f.request('/admin/lessons/'+id+'/publish',{published:false});
 assert.equal((await f.request('/admin/lessons/'+id+'/delete',{})).status,200);assert.equal((await f.request('/admin/lessons')).body.lessons.length,0);
 const actions=(await f.env.DB.prepare('SELECT action FROM audit_log ORDER BY created_at').all()).results.map(r=>r.action);
 for(const a of ['create_lesson','edit_lesson','publish_lesson','unpublish_lesson','delete_lesson'])assert.ok(actions.includes(a),a);
});

test('lesson images: admin uploads, readers fetch, applicants and strangers cannot',async()=>{
 const f=fixture();const {adminCookie}=await prepareExam(f,{mixed:false});f.cookie=adminCookie;
 assert.equal((await f.request('/admin/lesson-images',{data:'data:text/html;base64,PHNjcmlwdD4='})).status,400);
 const up=await f.request('/admin/lesson-images',{data:PNG});assert.equal(up.status,201);
 await f.employee('SX-001');const img=await f.request('/lesson-images/'+up.body.id);assert.equal(img.status,200);assert.equal(img.headers.get('content-type'),'image/png');
 f.cookie='';assert.equal((await f.request('/lesson-images/'+up.body.id)).status,401);
 f.cookie=adminCookie;const code=(await f.request('/reports/invites',{department:'technical',label:'x',days:1})).body.invite.code;f.cookie='';
 await f.request('/auth/apply',{code,name:'ผู้สมัคร',phone:'0812345678',email:'a@mail.test'});await f.emailLogin('a@mail.test');
 assert.equal((await f.request('/lessons')).status,403);assert.equal((await f.request('/lesson-images/'+up.body.id)).status,403);
});

test('YouTube can be embedded but the page still cannot be framed by others',async()=>{
 const f=fixture();const r=await f.request('/config');const csp=r.headers.get('content-security-policy');
 assert.match(csp,/frame-src https:\/\/www\.youtube-nocookie\.com/);assert.match(csp,/frame-ancestors 'none'/);assert.match(csp,/script-src 'self'/);
});
