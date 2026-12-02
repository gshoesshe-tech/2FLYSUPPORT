export const config = {path: '/api/*'};
const error = (message, status) => Response.json({error:message},{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
export default async function handler(req, context) {
  const u = new URL(req.url);
  if (!['GET','POST'].includes(req.method)) return error('Method not allowed.',405);
  if (req.method === 'POST' && req.headers.get('origin') !== u.origin) return error('Invalid request origin.',403);
  const secret = process.env.SUPPORT_PROXY_SECRET;
  const upstream = process.env.SUPPORT_WORKER_URL;
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret) || !upstream) return error('Support is not configured yet.',503);
  try {
    const base = new URL(upstream);
    if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' || base.search || base.hash) return error('Support is not configured yet.',503);
    const h = new Headers({'X-2FLY-Proxy-Secret':secret,'X-2FLY-Client-IP':context.ip || 'unknown','Origin':base.origin});
    const cookie=req.headers.get('cookie'); if(cookie) h.set('cookie',cookie);
    let body;
    if(req.method==='POST'){
      if(!req.headers.get('content-type')?.includes('application/json')) return error('JSON required.',415);
      h.set('content-type','application/json');
      if(Number(req.headers.get('content-length'))>32768) return error('Request too large.',413);
      body=await req.arrayBuffer(); if(body.byteLength>32768)return error('Request too large.',413);
    }
    const target=new URL(base.origin); target.pathname=u.pathname; target.search=u.search;
    const r=await fetch(target,{method:req.method,headers:h,body,redirect:'manual'});
    if(r.status>=300&&r.status<400) return error('Support service unavailable.',502);
    const out=new Headers({'Content-Type':r.headers.get('content-type')||'application/json','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});
    const session=r.headers.get('set-cookie');if(session)out.set('set-cookie',session);
    return new Response(r.body,{status:r.status,headers:out});
  } catch {return error('Support service unavailable. Please try again.',502);}
}
