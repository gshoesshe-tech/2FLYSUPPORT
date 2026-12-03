import {test} from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync} from 'node:fs';import worker,{hash} from '../src/worker.js';
function setup(){const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../migrations/0001_init.sql',import.meta.url),'utf8'));sql.exec(readFileSync(new URL('../migrations/0002_payment_date.sql',import.meta.url),'utf8'));const bind=(query,args=[])=>({bind:(...a)=>bind(query,a),first:async()=>sql.prepare(query).get(...args)||null,all:async()=>({results:sql.prepare(query).all(...args)}),run:async()=>({meta:{changes:Number(sql.prepare(query).run(...args).changes)}})});return {sql,SUPPORT_PROXY_SECRET:'a'.repeat(64),DB:{prepare:bind,batch:async stmts=>{sql.exec('BEGIN');try{const r=[];for(const s of stmts)r.push(await s.run());sql.exec('COMMIT');return r;}catch(e){sql.exec('ROLLBACK');throw e;}}}};}
const origin='https://support.example';async function call(env,path,p,session='',ip='1.1.1.1'){const headers={Origin:origin,'X-2FLY-Client-IP':ip,'X-2FLY-Proxy-Secret':env.SUPPORT_PROXY_SECRET};if(session)headers.Cookie=session;if(p!==undefined)headers['Content-Type']='application/json';const r=await worker.fetch(new Request(origin+path,{method:p===undefined?'GET':'POST',headers,body:p===undefined?undefined:JSON.stringify(p)}),env);return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
const order='🛒 ORDER FORM – 2FLY.GALLERIA\nName: Sample Buyer\nPhone: 09123456789\n[BOXERS]\n• DEMO – x10\nTotal Amount: ₱350';
test('public submission, duplicate safety, login, shared department access, updates, tracking privacy, audit and stale update',async()=>{const env=setup();const p={concern:'Payment not confirmed',order};const a=await call(env,'/api/submit',p);assert.equal(a.status,201);assert.equal(a.data.token.length,64);const dup=await call(env,'/api/submit',p);assert.deepEqual(dup.data,{duplicate:true});assert.equal((await call(env,'/api/admin/tickets')).status,401);const t=await call(env,'/api/track',{token:a.data.token});assert.equal(t.data.status,'New');assert.equal(t.data.order,undefined);assert.equal((await call(env,'/api/track',{token:'0'.repeat(64)})).status,404);for(const [email,role,dep] of [['owner@test','owner','All'],['pack@test','staff','Packing'],['fin@test','staff','Finance']])env.sql.prepare('INSERT INTO staff(email,name,role,department,key_hash) VALUES (?,?,?,?,?)').run(email,email,role,dep,await hash('test-key-'+email));const fin=await call(env,'/api/login',{email:'fin@test',key:'test-key-fin@test'});assert.equal(fin.status,200);const pack=await call(env,'/api/login',{email:'pack@test',key:'test-key-pack@test'});assert.equal((await call(env,'/api/admin/tickets',undefined,pack.cookie)).data.tickets.length,1);const d=await call(env,'/api/admin/tickets',undefined,fin.cookie);assert.equal(d.data.tickets.length,1);const r=d.data.tickets[0];const update={id:r.id,version:r.version,status:'Resolved',priority:'High',department:'Finance',assigned:'fin@test',internal:'Verified via test.',publicUpdate:'Payment confirmed.'};assert.equal((await call(env,'/api/admin/update',update,pack.cookie)).status,200);assert.equal((await call(env,'/api/admin/update',update,fin.cookie)).status,409);const track=await call(env,'/api/track',{token:a.data.token});assert.equal(track.data.status,'Resolved');assert.equal(track.data.publicUpdate,'Payment confirmed.');assert.equal(track.data.internal,undefined);const history=await call(env,'/api/admin/history?id='+r.id,undefined,fin.cookie);assert.equal(history.data.history.length,2);assert.equal((await call(env,'/api/admin/history?id='+r.id,undefined,pack.cookie)).status,200);await call(env,'/api/logout',{},fin.cookie);assert.equal((await call(env,'/api/admin/tickets',undefined,fin.cookie)).status,401);});
test('malformed form, honeypot, rate limit and origin',async()=>{const env=setup();assert.equal((await call(env,'/api/submit',{concern:'fake',order})).status,400);assert.equal((await call(env,'/api/submit',{concern:'Payment not confirmed',order,website:'spam'})).status,400);const f=await call(env,'/api/submit',{concern:'Other concern',order:'This is a long unstructured concern with no form'});assert.equal(f.status,201);assert.equal(env.sql.prepare('SELECT flagged FROM tickets').get().flagged,1);for(let i=0;i<9;i++)await call(env,'/api/submit',{concern:'fake',order});assert.equal((await call(env,'/api/submit',{concern:'fake',order})).status,429);const r=await worker.fetch(new Request(origin+'/api/submit',{method:'POST',headers:{Origin:'https://evil.example','X-2FLY-Proxy-Secret':env.SUPPORT_PROXY_SECRET,'Content-Type':'application/json'},body:'{}'}),env);assert.equal(r.status,403);});

test('direct backend access denied, missing configuration fails closed',async()=>{const env=setup();const req=()=>new Request(origin+'/api/admin/tickets');assert.equal((await worker.fetch(req(),env)).status,403);delete env.SUPPORT_PROXY_SECRET;assert.equal((await worker.fetch(req(),env)).status,503);});

test('owner-only account lifecycle, shared admin access, and session revocation',async()=>{
 const env=setup();
 const ownerEmail='owner@example.test',adminEmail='admin@example.test';
 env.sql.prepare('INSERT INTO staff(email,name,role,department,key_hash) VALUES (?,?,?,?,?)').run(ownerEmail,'Owner','owner','All',await hash('test-owner-key'));
 const o=await call(env,'/api/login',{email:ownerEmail,key:'test-owner-key'});
 assert.equal(o.status,200);
 const create={action:'create',email:adminEmail,name:'Support admin'};
 assert.equal((await call(env,'/api/admin/staff',create)).status,401);
 const a=await call(env,'/api/admin/staff',create,o.cookie);
 assert.equal(a.status,201);assert.equal(a.data.key.length,64);
 assert.equal((await call(env,'/api/admin/staff',create,o.cookie)).status,409);
 const row=env.sql.prepare('SELECT * FROM staff WHERE email=?').get(adminEmail);
 assert.equal(row.role,'staff');assert.equal(row.department,'All');assert.equal(row.key_hash,await hash(a.data.key));
 const l=await call(env,'/api/login',{email:adminEmail,key:a.data.key});
 assert.equal(l.status,200);
 assert.equal((await call(env,'/api/admin/staff',undefined,l.cookie)).status,403);
 for(const action of ['create','reset','disable','enable'])assert.equal((await call(env,'/api/admin/staff',{...create,action},l.cookie)).status,403);
 const list=await call(env,'/api/admin/staff',undefined,o.cookie);
 assert.equal(list.status,200);assert.equal(list.data.accounts.length,2);assert.ok(list.data.accounts.every(x=>!('key_hash' in x)&&!('key' in x)));
 assert.equal((await call(env,'/api/admin/staff',{action:'disable',email:ownerEmail},o.cookie)).status,403);
 const a2=await call(env,'/api/admin/staff',{action:'reset',email:adminEmail},o.cookie);
 assert.equal(a2.status,200);assert.notEqual(a2.data.key,a.data.key);
 assert.equal((await call(env,'/api/admin/tickets',undefined,l.cookie)).status,401);
 assert.equal((await call(env,'/api/login',{email:adminEmail,key:a.data.key})).status,401);
 const l2=await call(env,'/api/login',{email:adminEmail,key:a2.data.key});
 assert.equal(l2.status,200);
 assert.equal((await call(env,'/api/admin/staff',{action:'disable',email:adminEmail},o.cookie)).status,200);
 assert.equal((await call(env,'/api/admin/tickets',undefined,l2.cookie)).status,401);
 assert.equal((await call(env,'/api/login',{email:adminEmail,key:a2.data.key})).status,401);
 assert.equal((await call(env,'/api/admin/staff',{action:'enable',email:adminEmail},o.cookie)).status,200);
 assert.equal((await call(env,'/api/login',{email:adminEmail,key:a2.data.key})).status,200);
});

test('unanswered order inquiries without full order form, duplicate protection and priority',async()=>{
 const env=setup(),concern='I want to order — no reply yet';
 const inquiry={concern,order:'Name: Sample Buyer\nOrder details:\n10 black boxer shorts'};
 const created=await call(env,'/api/submit',inquiry);
 assert.equal(created.status,201);
 assert.equal(env.sql.prepare('SELECT department,priority,flagged FROM tickets WHERE id=?').get(created.data.id).department,'Customer service');
 const t=env.sql.prepare('SELECT priority,flagged FROM tickets WHERE id=?').get(created.data.id);
 assert.equal(t.priority,'Normal');assert.equal(t.flagged,0);
 assert.deepEqual((await call(env,'/api/submit',inquiry)).data,{duplicate:true});
 assert.equal((await call(env,'/api/submit',{concern,order:'Random text without buyer identity'})).status,400);
 const paid=await call(env,'/api/submit',{concern:'Order not yet inputted',order});
 assert.equal(paid.status,201);
 assert.equal(env.sql.prepare('SELECT priority FROM tickets WHERE id=?').get(paid.data.id).priority,'High');
 const tracked=await call(env,'/api/track',{token:created.data.token});
 assert.equal(tracked.data.concern,concern);assert.equal(tracked.data.order,undefined);
});

test('queue separation, global search, pagination and page clamping after a status change',async()=>{
 const env=setup(),email='owner@queue.test';
 env.sql.prepare('INSERT INTO staff(email,name,role,department,key_hash) VALUES (?,?,?,?,?)').run(email,'Owner','owner','All',await hash('test-queue-key'));
 const session=(await call(env,'/api/login',{email,key:'test-queue-key'})).cookie;
 const now=Date.now(),insert=env.sql.prepare('INSERT INTO tickets(id,track_hash,fingerprint,customer_key,concern,department,order_text,status,priority,created,updated,public_updated,flagged) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)');
 function add(id,status,flag=0,concern='Payment not confirmed',priority='Normal',age=0){
  insert.run(id,'track-'+id,'fingerprint-'+id,'customer-'+id,concern,'Finance','Name: Customer '+id+'\nOrder details: test',status,priority,now-age,now-age,now-age,flag);
 }
 for(let i=0;i<27;i++)add('T'+String(i).padStart(2,'0'),'New');
 add('WAIT','Waiting for customer',0,'Payment not confirmed','Normal',90000000);
 add('DONE','Resolved');add('SPAM','Spam');add('FLAG','New',1);add('BUY','In progress',0,'I want to order — no reply yet');
 const get=(q)=>call(env,'/api/admin/tickets?'+new URLSearchParams(q),undefined,session);
 const first=await get({queue:'All',size:'25'});
 assert.equal(first.status,200);assert.equal(first.data.total,28);assert.equal(first.data.tickets.length,25);assert.equal(first.data.page,0);assert.equal(first.data.pageSize,25);
 assert.ok(first.data.tickets.every(t=>['New','In progress'].includes(t.status)&&!t.flagged));
 const second=await get({queue:'All',size:'25',page:'1'});
 assert.equal(second.data.tickets.length,3);
 assert.equal(new Set([...first.data.tickets,...second.data.tickets].map(t=>t.id)).size,28);
 assert.equal(first.data.queueCounts.waiting,1);assert.equal(first.data.queueCounts.resolved,1);assert.equal(first.data.queueCounts.flagged,1);assert.equal(first.data.queueCounts.main,28);assert.equal(first.data.queueCounts.all_tickets,32);
 assert.deepEqual((await get({queue:'Waiting for customer'})).data.tickets.map(t=>t.id),['WAIT']);
 assert.deepEqual((await get({queue:'Resolved'})).data.tickets.map(t=>t.id),['DONE']);
 assert.deepEqual((await get({queue:'Flagged'})).data.tickets.map(t=>t.id),['FLAG']);
 assert.deepEqual((await get({queue:'Overdue'})).data.tickets.map(t=>t.id),['WAIT']);
 assert.deepEqual((await get({queue:'Order inquiries'})).data.tickets.map(t=>t.id),['BUY']);
 assert.deepEqual((await get({queue:'All tickets',q:'Customer DONE'})).data.tickets.map(t=>t.id),['DONE']);
 assert.equal((await get({queue:'All',q:'Customer DONE'})).data.total,0);
 assert.equal((await get({queue:'All',size:'50'})).data.tickets.length,28);
 const old=second.data.tickets[0];
 const u={id:old.id,version:old.version,status:'Waiting for customer',priority:old.priority,department:old.department,assigned:'',internal:'Awaiting reply',publicUpdate:'Please reply to our message.'};
 assert.equal((await call(env,'/api/admin/update',u,session)).status,200);
 assert.equal((await get({queue:'All'})).data.total,27);
 assert.equal((await get({queue:'Waiting for customer'})).data.total,2);
 for(const t of second.data.tickets.slice(1)) env.sql.prepare("UPDATE tickets SET status='Resolved' WHERE id=?").run(t.id);
 const clamped=await get({queue:'All',size:'25',page:'1'});
 assert.equal(clamped.data.page,0);assert.equal(clamped.data.total,25);
 assert.equal((await get({queue:'All',q:"%' OR 1=1 --"})).data.total,0);
});

test('payment-date triage, Manila calendar filters, validation, and staff correction',async()=>{
 const env=setup(),email='owner@dates.test';
 env.sql.prepare('INSERT INTO staff(email,name,role,department,key_hash) VALUES (?,?,?,?,?)').run(email,'Owner','owner','All',await hash('test-date-owner'));
 const session=(await call(env,'/api/login',{email,key:'test-date-owner'})).cookie;
 const day=(n)=>new Date(Date.now()+8*3600000+n*86400000).toISOString().slice(0,10);
 const concern='Payment not confirmed';
 const input=(tag,paid)=>({concern,order:order+'\nRef: '+tag,paymentDate:paid});
 const now=await call(env,'/api/submit',input('today',day(0)));
 const old=await call(env,'/api/submit',input('old',day(-4)));
 const y=await call(env,'/api/submit',input('yesterday',day(-1)));
 const mid=await call(env,'/api/submit',input('mid',day(-2)));
 assert.equal(now.status,201);assert.equal(old.status,201);assert.equal(y.status,201);assert.equal(mid.status,201);
 const get=(q)=>call(env,'/api/admin/tickets?'+new URLSearchParams({queue:'All',...q}),undefined,session);
 const today=await get({paid:'today'});assert.equal(today.data.total,1);assert.equal(today.data.tickets[0].id,now.data.id);assert.equal(today.data.tickets[0].priority,'Normal');
 const older=await get({paid:'4+'});assert.equal(older.data.tickets[0].id,old.data.id);assert.equal(older.data.tickets[0].priority,'High');
 assert.equal((await get({paid:'yesterday'})).data.tickets[0].id,y.data.id);
 assert.equal((await get({paid:'2-3'})).data.tickets[0].id,mid.data.id);
 assert.equal((await get({paid:'exact',paidDate:day(-4)})).data.tickets[0].id,old.data.id);
 assert.deepEqual((await get({sort:'payment'})).data.tickets.map(t=>t.id),[old.data.id,mid.data.id,y.data.id,now.data.id]);
 assert.equal((await get({})).data.tickets[0].id,old.data.id);
 assert.equal((await call(env,'/api/submit',input('future',day(1)))).status,400);
 assert.equal((await call(env,'/api/submit',input('invalid','2024-02-30'))).status,400);
 assert.equal((await call(env,'/api/submit',input('missing',null))).status,400);
 const legacy=await call(env,'/api/submit',{concern,order:order.replace('09123456789','09123456780')+'\nRef: legacy'});
 assert.equal(legacy.status,201);
 assert.equal((await get({paid:'unknown'})).data.tickets[0].id,legacy.data.id);
 const t=(await get({paid:'today'})).data.tickets[0];
 assert.equal((await call(env,'/api/admin/update',{id:t.id,version:t.version,status:'In progress',priority:'Normal',department:t.department,assigned:'',internal:'Checked actual payment date',publicUpdate:'We are reviewing your payment.',paymentDate:day(-1)},session)).status,200);
 assert.equal((await get({paid:'today'})).data.total,0);
 assert.equal((await get({paid:'yesterday'})).data.total,2);
 const history=await call(env,'/api/admin/history?id='+t.id,undefined,session);
 assert.equal(JSON.parse(history.data.history[0].details).paymentDateTo,day(-1));
 assert.equal((await call(env,'/api/track',{token:now.data.token})).data.paymentDate,undefined);
});


test('shipment follow-ups require four Manila calendar days, with no bypass by omitting the payment date',async()=>{
 const env=setup(),day=n=>new Date(Date.now()+8*3600000+n*86400000).toISOString().slice(0,10);
 const concern='Delayed shipment';
 for(let n=0;n<=3;n++){
  const rejected=await call(env,'/api/submit',{concern,order,paymentDate:day(-n)});
  assert.equal(rejected.status,422);
  assert.equal(rejected.data.code,'WITHIN_PROCESSING_TIME');
  assert.equal(rejected.data.paymentAgeDays,n);
 }
 assert.equal((await call(env,'/api/submit',{concern,order})).status,400);
 assert.equal((await call(env,'/api/submit',{concern,order,paymentDate:null})).status,400);
 assert.equal((await call(env,'/api/submit',{concern,order,paymentDate:day(1)})).status,400);
 assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM tickets').get().n,0);
 const accepted=await call(env,'/api/submit',{concern,order,paymentDate:day(-4)});
 assert.equal(accepted.status,201);
 const refund=await call(env,'/api/submit',{concern:'Refund concern',order,paymentDate:day(0)});
 assert.equal(refund.status,201);
 const payment=await call(env,'/api/submit',{concern:'Payment not confirmed',order,paymentDate:day(0)});
 assert.equal(payment.status,201);
 assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM tickets').get().n,3);
});
