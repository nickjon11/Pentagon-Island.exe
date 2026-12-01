export default {async fetch(req,env){
 const match=new URL(req.url).pathname.match(/^\/rooms\/([A-Z0-9]{6})$/);
 const out=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store'}});
 if(!match)return out({error:'Not found'},404);
 const code=match[1], now=Math.floor(Date.now()/1000);
 if(req.method==='GET'){
  const row=await env.DB.prepare('SELECT endpoint FROM rooms WHERE code=? AND expires>?').bind(code,now).first();
  return row?out(row):out({error:'Expired'},404);
 }
 if(!['PUT','DELETE'].includes(req.method))return out({error:'Method'},405);
 let data;try{data=JSON.parse(await req.text())}catch{return out({error:'Invalid JSON'},400)}
 if(!data||typeof data.token!=='string'||! /^[A-Za-z0-9_-]{43}$/.test(data.token))return out({error:'Invalid token'},400);
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data.token))),x=>x.toString(16).padStart(2,'0')).join('');
 if(req.method==='DELETE'){await env.DB.prepare('DELETE FROM rooms WHERE code=? AND owner=?').bind(code,hash).run();return out({ok:true});}
 if(typeof data.endpoint!=='string'||! /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(data.endpoint))return out({error:'Invalid endpoint'},400);
 const result=await env.DB.prepare('INSERT INTO rooms(code,endpoint,owner,expires) VALUES(?,?,?,?) ON CONFLICT(code) DO UPDATE SET endpoint=excluded.endpoint,owner=excluded.owner,expires=excluded.expires WHERE rooms.owner=excluded.owner OR rooms.expires<=?').bind(code,data.endpoint,hash,now+75,now).run();
 return result.meta.changes?out({ok:true}):out({error:'Code occupied'},409);
},async scheduled(event,env){await env.DB.prepare('DELETE FROM rooms WHERE expires<=?').bind(Math.floor(Date.now()/1000)).run();}};
