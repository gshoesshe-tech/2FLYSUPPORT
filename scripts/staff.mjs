import {randomBytes,createHash} from 'node:crypto';
const [email,name,role,department]=process.argv.slice(2);
if(!email||!name||!['owner','staff'].includes(role)||!['All','Finance','Admin','Shipment','Packing','Customer service'].includes(department)|| (role==='staff'&&department==='All')) {console.error('Usage: npm run staff -- email "Name" owner All\nStaff departments: Finance, Admin, Shipment, Packing, Customer service');process.exit(1);}
const key=randomBytes(32).toString('base64url'),hash=createHash('sha256').update(key).digest('hex');
const q=s=>"'"+s.replaceAll("'","''")+"'";
console.log('\nPRIVATE LOGIN KEY (send privately; never commit):\n'+key+'\n\nRun this SQL in D1 console (only the hash is stored):\n');
console.log(`INSERT INTO staff(email,name,role,department,key_hash,active) VALUES (${[email.toLowerCase(),name,role,department,hash].map(q).join(',')},1) ON CONFLICT(email) DO UPDATE SET name=excluded.name,role=excluded.role,department=excluded.department,key_hash=excluded.key_hash,active=1;\nDELETE FROM sessions WHERE email=${q(email.toLowerCase())};`);
