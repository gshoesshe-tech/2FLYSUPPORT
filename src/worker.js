const categories={'Payment not confirmed':'Finance','Order not yet inputted':'Admin','Delayed shipment':'Shipment','Missing or incorrect items':'Packing','Refund concern':'Finance','Other concern':'Customer service','I want to order — no reply yet':'Customer service'};
const statuses=['New','In progress','Waiting for customer','Resolved','Spam'];
const departments=[...new Set(Object.values(categories))];
const priorities=['Normal','High','Urgent'];
const enc=new TextEncoder();
export async function hash(s){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),x=>x.toString(16).padStart(2,'0')).join('');}
function token(){return Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');}
function bad(message,status=400){throw Object.assign(new Error(message),{status});}
function json(data,status=200,extra={}){return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...extra}});}
function field(v,max){if(typeof v!=='string')return '';if(v.length>max)bad('A field is too long.');return v.trim();}
function norm(v){return v.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();}
export function parseOrder(v){const name=v.match(/(?:^|\n)\s*(?:full\s+name|name)\s*[:–-]\s*([^\n]+)/i)?.[1]||'';let phone=(v.match(/(?:^|\n)\s*(?:phone(?:\s*(?:number|no\.?))?|contact(?:\s*(?:number|no\.?))?|mobile(?:\s*number)?)\s*[:–-]\s*([^\n]+)/i)?.[1]||'').replace(/\D/g,'');if(phone.startsWith('63')&&phone.length===12)phone='0'+phone.slice(2);const validPhone=/^09\d{9}$/.test(phone);return {name,phone:validPhone?phone:'',flagged:!name||!validPhone||!/order\s*form/i.test(v)};}
async function body(req){if(!req.headers.get('content-type')?.includes('application/json'))bad('JSON required.',415);const reader=req.body?.getReader();if(!reader)bad('Missing request.');let size=0,parts=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>60000){await reader.cancel();bad('Request too large.',413);}parts.push(value);}const data=new Uint8Array(size);let off=0;for(const p of parts){data.set(p,off);off+=p.length;}try{const p=JSON.parse(new TextDecoder().decode(data));if(!p||typeof p!=='object'||Array.isArray(p))bad('Invalid request.');return p;}catch{bad('Invalid request.');}}
const db=(env,sql,...args)=>env.DB.prepare(sql).bind(...args);
async function rate(env,key,limit,seconds){const now=Date.now(),bucket=Math.floor(now/(seconds*1000))*seconds*1000;const k=await hash(key);const r=await db(env,'INSERT INTO rate_limits(key,bucket,hits) VALUES(?,?,1) ON CONFLICT(key,bucket) DO UPDATE SET hits=hits+1 RETURNING hits',k,bucket).first();if(r.hits>limit)bad('Too many requests. Please try again later.',429);}
const ip=req=>req.headers.get('X-2FLY-Client-IP')||'unknown';
function cookie(req){return req.headers.get('cookie')?.match(/(?:^|;\s*)support_session=([a-f0-9]{64})(?:;|$)/)?.[1]||'';}
async function auth(req,env){const t=cookie(req);if(!t)bad('Sign in first.',401);const staff=await db(env,'SELECT staff.email,staff.name,staff.role,staff.department FROM sessions JOIN staff USING(email) WHERE token_hash=? AND expires>? AND active=1',await hash(t),Date.now()).first();if(!staff)bad('Your session expired. Sign in again.',401);return staff;}
const allowed=(staff,t)=>!!staff&&['owner','staff'].includes(staff.role);
const dayPH=(offset=0,now=Date.now())=>new Date(now+8*3600000+offset*86400000).toISOString().slice(0,10);
function paymentDate(value){if(value==null||value==='')return null;if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))bad('Enter a valid payment date.');const ms=Date.parse(value+'T00:00:00Z');if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==value||value<'2000-01-01'||value>dayPH())bad('Payment date must be valid and cannot be in the future.');return value;}
const inquiryConcern='I want to order — no reply yet';
const paymentIssues=['Payment not confirmed','Order not yet inputted'];
const view=t=>({id:t.id,concern:t.concern,department:t.department,order:t.order_text,notes:t.notes,status:t.status,priority:t.priority,assigned:t.assigned,internal:t.internal,publicUpdate:t.public_update,created:new Date(t.created).toISOString(),updated:new Date(t.updated).toISOString(),publicUpdated:new Date(t.public_updated).toISOString(),closed:t.closed?new Date(t.closed).toISOString():null,version:t.version,by:t.updated_by,flagged:!!t.flagged,paymentDate:t.payment_date||null});
async function submit(req,env){await rate(env,'submit-ip:'+ip(req),12,3600);const p=await body(req);if(p.website)bad('Unable to submit.');const concern=field(p.concern,100),order=field(p.order,12000),notes=field(p.notes,2000);if(!Object.hasOwn(categories,concern)||order.length<25)bad('Select a concern and paste your complete order form.');const inquiry=concern===inquiryConcern;const paid=inquiry?null:paymentDate(p.paymentDate);if((concern==='Delayed shipment'||Object.hasOwn(p,'paymentDate')&&paymentIssues.includes(concern))&&!paid)bad('Choose the date you sent your payment.');if(concern==='Delayed shipment'&&paid>=dayPH(-3)){const paymentAgeDays=Math.round((Date.parse(dayPH()+'T00:00:00Z')-Date.parse(paid+'T00:00:00Z'))/86400000);return json({error:'Your order is still within the processing time. Please return after the 3-day processing period.',code:'WITHIN_PROCESSING_TIME',paymentAgeDays},422);}const parsed=parseOrder(order);if(inquiry){const details=order.match(/(?:^|\n)Order details:\s*([\s\S]+)/i)?.[1]?.trim()||'';if(!parsed.name.trim()||details.length<5)bad('Enter your Facebook name and what you want to order.');parsed.flagged=false;}const fingerprint=await hash(norm(order));const customer=await hash(parsed.phone||norm(parsed.name)||fingerprint);await rate(env,'customer:'+customer,5,3600);
 const existing=await db(env,"SELECT id FROM tickets WHERE fingerprint=? AND concern=? AND status NOT IN ('Resolved','Spam')",fingerprint,concern).first();if(existing)return json({duplicate:true});
 const id='2FLY-'+token().slice(0,12).toUpperCase(),secret=token(),now=Date.now();try{await env.DB.batch([db(env,'INSERT INTO tickets(id,track_hash,fingerprint,customer_key,concern,department,order_text,notes,priority,created,updated,public_updated,flagged,payment_date) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',id,await hash(secret),fingerprint,customer,concern,categories[concern],order,notes,paymentIssues.includes(concern)&&paid!==dayPH()?'High':'Normal',now,now,now,+parsed.flagged,paid),db(env,'INSERT INTO history(ticket_id,version,at,actor,event,details) VALUES(?,1,?,?,?,?)',id,now,'Customer','Created',(parsed.flagged?'Needs verification':'Submitted')+(paid?' · Reported payment date: '+paid:''))]);}catch(e){const duplicate=await db(env,"SELECT id FROM tickets WHERE fingerprint=? AND concern=? AND status NOT IN ('Resolved','Spam')",fingerprint,concern).first();if(duplicate)return json({duplicate:true});throw e;}
 return json({id,token:secret},201);}
async function track(req,env){await rate(env,'track-ip:'+ip(req),60,60);const p=await body(req),secret=field(p.token,64);if(!/^[a-f0-9]{64}$/.test(secret))bad('Invalid or unavailable tracking link.',404);const t=await db(env,'SELECT id,concern,status,public_update,public_updated,created FROM tickets WHERE track_hash=?',await hash(secret)).first();if(!t||t.status==='Spam')bad('Invalid or unavailable tracking link.',404);return json({id:t.id,concern:t.concern,status:t.status,publicUpdate:t.public_update,updated:new Date(t.public_updated).toISOString(),created:new Date(t.created).toISOString()});}
async function login(req,env){await rate(env,'login:'+ip(req),12,900);const p=await body(req),email=field(p.email,254).toLowerCase(),key=field(p.key,128);if(!email||!key)bad('Enter your staff email and login key.');const s=await db(env,'SELECT email FROM staff WHERE email=? AND key_hash=? AND active=1',email,await hash(key)).first();if(!s)bad('Invalid login details.',401);const t=token();await db(env,'INSERT INTO sessions(token_hash,email,expires) VALUES(?,?,?)',await hash(t),email,Date.now()+12*3600000).run();return json({ok:true},200,{'Set-Cookie':`support_session=${t}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200`});}
async function list(req,env,s){
 const query=new URL(req.url).searchParams, requestedPage=Math.max(0,Math.min(1000000,Math.floor(Number(query.get('page'))||0)));
 // Keep the original response compatible with older dashboards until the frontend is redeployed.
 const modern=query.has('queue'),queue=query.get('queue')||'All tickets',size=modern?([25,50,100].includes(Number(query.get('size')))?Number(query.get('size')):25):500;
 const cutoff=Date.now()-86400000,today=dayPH(),yesterday=dayPH(-1),twoDays=dayPH(-2),threeDays=dayPH(-3);
 const clauses=[],args=[];
 const active="status IN ('New','In progress')",open="status NOT IN ('Resolved','Spam')";
 if(modern){
   if(queue==='All')clauses.push(active,'flagged=0');
   else if(queue==='Order inquiries'){clauses.push(active,'flagged=0','concern=?');args.push('I want to order — no reply yet');}
   else if(queue==='Overdue'){clauses.push(open,'updated<?');args.push(cutoff);}
   else if(queue==='Flagged')clauses.push(open,'flagged=1');
   else if(statuses.includes(queue)){clauses.push('status=?');args.push(queue);}
   else if(queue!=='All tickets')bad('Unknown ticket queue.');
   const concern=query.get('concern')||'',department=query.get('department')||'',priority=query.get('priority')||'',search=(query.get('q')||'').trim().slice(0,200);
   if(concern){if(!Object.hasOwn(categories,concern))bad('Unknown concern.');clauses.push('concern=?');args.push(concern);}
   if(department){if(!departments.includes(department))bad('Unknown department.');clauses.push('department=?');args.push(department);}
   if(priority){if(!priorities.includes(priority))bad('Unknown priority.');clauses.push('priority=?');args.push(priority);}
   const period=query.get('paid')||'';
   if(period==='today'){clauses.push('payment_date=?');args.push(today);}
   else if(period==='yesterday'){clauses.push('payment_date=?');args.push(yesterday);}
   else if(period==='2-3'){clauses.push('payment_date BETWEEN ? AND ?');args.push(threeDays,twoDays);}
   else if(period==='4+'){clauses.push('payment_date<?');args.push(threeDays);}
   else if(period==='unknown'){clauses.push('payment_date IS NULL','concern<>?');args.push(inquiryConcern);}
   else if(period==='exact'){const date=paymentDate(query.get('paidDate'));if(!date)bad('Choose a payment date.');clauses.push('payment_date=?');args.push(date);}
   else if(period)bad('Unknown payment date filter.');
   if(search){clauses.push("instr(lower(id||' '||order_text||' '||concern||' '||assigned||' '||notes),lower(?))>0");args.push(search);}
 }
 const where=clauses.length?clauses.join(' AND '):'1=1';
 const matched=await db(env,'SELECT COUNT(*) AS n FROM tickets WHERE '+where,...args).first();
 const total=Number(matched.n),page=Math.min(requestedPage,Math.max(0,Math.ceil(total/size)-1));
 const sorting=!modern?"CASE WHEN status IN ('Resolved','Spam') THEN 1 ELSE 0 END, updated DESC,id":['Resolved','Spam','All tickets'].includes(queue)?"updated DESC,id":"CASE WHEN status NOT IN ('Resolved','Spam') AND updated<? THEN 0 ELSE 1 END, CASE WHEN priority='Urgent' THEN 0 WHEN priority='High' OR (concern IN ('Payment not confirmed','Order not yet inputted') AND payment_date<?) THEN 1 ELSE 2 END, CASE WHEN concern IN ('Payment not confirmed','Order not yet inputted','Delayed shipment') THEN COALESCE(payment_date,'9999-12-31') ELSE '9999-12-31' END, created ASC,id";
 const sortOldest=modern&&query.get('sort')==='payment';
 const paymentSort="CASE WHEN payment_date IS NULL THEN 1 ELSE 0 END, payment_date ASC, created ASC,id";
 const orderArgs=modern&&!sortOldest&&!['Resolved','Spam','All tickets'].includes(queue)?[cutoff,today]:[];
 const all=await db(env,"SELECT * FROM tickets WHERE "+where+" ORDER BY "+(sortOldest?paymentSort:sorting)+" LIMIT ? OFFSET ?",...args,...orderArgs,size,page*size).all();
 const staff=await db(env,'SELECT email,name,department,role FROM staff WHERE active=1 ORDER BY name,email').all();
 const counts=await db(env,"SELECT concern,status,COUNT(*) AS n,SUM(CASE WHEN status='Resolved' THEN closed-created ELSE 0 END) AS resolution_ms FROM tickets GROUP BY concern,status").all();
 const overdue=await db(env,"SELECT COUNT(*) AS n FROM tickets WHERE "+open+" AND updated<?",cutoff).first();
 const queueCounts=await db(env,"SELECT COUNT(CASE WHEN "+active+" AND flagged=0 THEN 1 END) AS main,COUNT(CASE WHEN status='New' THEN 1 END) AS new,COUNT(CASE WHEN status='In progress' THEN 1 END) AS progress,COUNT(CASE WHEN status='Waiting for customer' THEN 1 END) AS waiting,COUNT(CASE WHEN status='Resolved' THEN 1 END) AS resolved,COUNT(CASE WHEN "+open+" AND flagged=1 THEN 1 END) AS flagged,COUNT(CASE WHEN status='Spam' THEN 1 END) AS spam,COUNT(CASE WHEN "+active+" AND flagged=0 AND concern=? THEN 1 END) AS inquiries,COUNT(*) AS all_tickets FROM tickets",'I want to order — no reply yet').first();
 const latest=await db(env,"SELECT id FROM tickets WHERE status='New' ORDER BY created DESC,id DESC LIMIT 1").first();
 return json({staffManagement:true,sharedInbox:true,queuePagination:true,paymentDateFilters:true,todayPH:today,queueCounts:{...queueCounts,overdue:overdue.n},latestNew:latest?.id||'',overdue:overdue.n,email:s.email,role:s.role,department:s.department,staff:staff.results,tickets:all.results.map(view),counts:counts.results,page,total,pageSize:size});
}
async function update(req,env,s){const p=await body(req);const id=field(p.id,80),t=await db(env,'SELECT * FROM tickets WHERE id=?',id).first();if(!t||!allowed(s,t))bad('Ticket not found.',404);if(p.version!==t.version)bad('Another admin changed this ticket. Refresh and try again.',409);if(!statuses.includes(p.status)||!priorities.includes(p.priority))bad('Invalid status or priority.');const department=field(p.department,80)||t.department;if(!departments.includes(department))bad('Invalid department.');const assigned=field(p.assigned,254);if(assigned&&assigned!==t.assigned){const a=await db(env,'SELECT email FROM staff WHERE email=? AND active=1',assigned).first();if(!a)bad('Choose an active admin.');}const internal=field(p.internal,5000),publicUpdate=field(p.publicUpdate,1000)||t.public_update;if(p.status==='Resolved'&&(!internal||publicUpdate===t.public_update&&t.status!=='Resolved'))bad('Add resolution notes and a new customer-facing update before closing.');const now=Date.now(),version=t.version+1,flagged=p.flagged===false?0:t.flagged;const paid=t.concern===inquiryConcern?null:Object.hasOwn(p,'paymentDate')?paymentDate(p.paymentDate):t.payment_date;const changes=JSON.stringify({from:t.status,to:p.status,assigned,department,priority:p.priority,internal,publicUpdate,...(paid!==t.payment_date?{paymentDateFrom:t.payment_date,paymentDateTo:paid}: {})});
 const results=await env.DB.batch([db(env,'UPDATE tickets SET status=?,priority=?,department=?,assigned=?,internal=?,public_update=?,public_updated=?,closed=?,updated=?,version=?,updated_by=?,flagged=?,payment_date=? WHERE id=? AND version=?',p.status,p.priority,department,assigned,internal,publicUpdate,publicUpdate!==t.public_update||p.status!==t.status?now:t.public_updated,p.status==='Resolved'?(t.closed||now):null,now,version,s.email,flagged,paid,id,t.version),db(env,'INSERT INTO history(ticket_id,version,at,actor,event,details) SELECT ?,?,?,?,?,? WHERE changes()=1',id,version,now,s.email,'Updated',changes)]);if(!results[0].meta.changes)bad('Another admin changed this ticket. Refresh and try again.',409);return json({ok:true});}
async function history(req,env,s){const id=new URL(req.url).searchParams.get('id')||'';const t=await db(env,'SELECT department FROM tickets WHERE id=?',id).first();if(!t||!allowed(s,t))bad('Ticket not found.',404);const h=await db(env,'SELECT at,actor,event,details FROM history WHERE ticket_id=? ORDER BY version DESC LIMIT 100',id).all();return json({history:h.results});}

function requireOwner(s){if(s.role!=='owner')bad('Only the owner can manage staff accounts.',403);}
async function staffAccounts(env,s){requireOwner(s);const rows=await db(env,'SELECT email,name,role,department,active FROM staff ORDER BY role,name,email').all();return json({accounts:rows.results});}
async function manageStaff(req,env,s){
 requireOwner(s);
 const p=await body(req),action=field(p.action,20),email=field(p.email,254).toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))bad('Enter a valid login email.');
 if(!['create','reset','disable','enable'].includes(action))bad('Invalid account action.');
 const existing=await db(env,'SELECT email,role,active FROM staff WHERE email=?',email).first();
 if(existing?.role==='owner'||email===s.email)bad('Owner accounts cannot be changed here.',403);
 if(action==='create'){
   if(existing)bad('This email already has an account.',409);
   const name=field(p.name,100);if(!name)bad('Enter the staff name.');
   const key=token();
   const result=await db(env,"INSERT OR IGNORE INTO staff(email,name,role,department,key_hash,active) VALUES (?,?,'staff','All',?,1)",email,name,await hash(key)).run();
   if(!result.meta.changes)bad('Account already exists. Refresh and try again.',409);
   return json({ok:true,email,key},201);
 }
 if(!existing)bad('Account not found.',404);
 if(action==='reset'){
   if(!existing.active)bad('Enable the account before resetting its login key.');
   const key=token();
   const results=await env.DB.batch([
     db(env,"UPDATE staff SET key_hash=? WHERE email=? AND role='staff' AND active=1",await hash(key),email),
     db(env,'DELETE FROM sessions WHERE email=?',email)
   ]);
   if(!results[0].meta.changes)bad('Account changed. Refresh and try again.',409);
   return json({ok:true,email,key});
 }
 const active=action==='enable'?1:0;
 await env.DB.batch([
   db(env,"UPDATE staff SET active=? WHERE email=? AND role='staff'",active,email),
   db(env,'DELETE FROM sessions WHERE email=?',email)
 ]);
 return json({ok:true,email,active});
}

export default {async fetch(req,env){try{const u=new URL(req.url),p=u.pathname;if(!p.startsWith('/api/'))return json({error:'Not found.'},404);if(!env.SUPPORT_PROXY_SECRET||! /^[a-f0-9]{64}$/i.test(env.SUPPORT_PROXY_SECRET))return json({error:'Support is not configured yet.'},503);if(req.headers.get('X-2FLY-Proxy-Secret')!==env.SUPPORT_PROXY_SECRET)bad('Access denied.',403);if(req.method!=='GET'&&req.headers.get('Origin')!==u.origin)bad('Invalid request origin.',403);if(p==='/api/submit'&&req.method==='POST')return await submit(req,env);if(p==='/api/track'&&req.method==='POST')return await track(req,env);if(p==='/api/login'&&req.method==='POST')return await login(req,env);if(p==='/api/logout'&&req.method==='POST'){const t=cookie(req);if(t)await db(env,'DELETE FROM sessions WHERE token_hash=?',await hash(t)).run();return json({ok:true},200,{'Set-Cookie':'support_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0'});}if(p.startsWith('/api/admin/')){const s=await auth(req,env);if(p==='/api/admin/staff'&&req.method==='GET')return await staffAccounts(env,s);if(p==='/api/admin/staff'&&req.method==='POST')return await manageStaff(req,env,s);if(p==='/api/admin/tickets'&&req.method==='GET')return await list(req,env,s);if(p==='/api/admin/update'&&req.method==='POST')return await update(req,env,s);if(p==='/api/admin/history'&&req.method==='GET')return await history(req,env,s);}return json({error:'Not found.'},404);}catch(e){if(!e.status)console.error('Support API error:',e.name);return json({error:e.status?e.message:'Something went wrong. Please try again.'},e.status||500);}}};
