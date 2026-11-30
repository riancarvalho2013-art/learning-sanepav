// Run from repository root after installation and npm run build (requires Node >=24).
import assert from 'node:assert/strict'
process.env.LEARNING_DB=':memory:'
const {BUCKET,DOMAIN}=await import('./storage.mjs'),{default:worker}=await import('./platform.mjs')
const origin='http://127.0.0.1:4187',password=crypto.randomUUID()
async function raw(path,cookie='',body,method=body===undefined?'GET':'POST',headers={}){const req=new Request(origin+path,{method,headers:{origin,cookie,'oai-authenticated-user-id':'test',...headers},body});return worker.fetch(req,{BUCKET,DOMAIN})}
async function call(path,cookie,body){const res=await raw('/api/'+path,cookie,body===undefined?undefined:JSON.stringify(body),'POST',{'content-type':'application/json'});return {status:res.status,data:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]}}
async function good(path,cookie,body){const r=await call(path,cookie,body);assert.equal(r.status,200,JSON.stringify(r.data));return r}
const admin=(await good('login','',{email:'admin@example.test',name:'Admin',password})).cookie
for(const [name,role] of [['director','Diretoria'],['leader','Líder'],['rh','RH/DHO'],['employee','Colaborador'],['recipient','Colaborador']])await good('user',admin,{name,email:name+'@example.test',role,password,active:true})
const people=await (await raw('/api/data',admin)).json(),recipient=people.people.find(p=>p.name==='recipient');assert.ok(recipient)
const companyV391=(await good('v2/company',admin,{name:'Empresa QA V391'})).data.id;
for(const p of people.people)await good('v2/assignment',admin,{person_id:p.id,company_id:companyV391,revision:0});
const cookies={admin};for(const name of ['director','leader','rh','employee'])cookies[name]=(await good('login','',{email:name+'@example.test',password})).cookie
for(const [name,cookie] of Object.entries(cookies)){await good('record',cookie,{kind:'Elogio',person:recipient.id,title:'Teste '+name,note:'Reconhecimento',status:'Concluído'});const data=await (await raw('/api/data',cookie)).json();assert.ok(data.praise.some(p=>p.title==='Teste '+name));assert.equal((await call('record',cookie,{kind:'Elogio',person:data.me.id,title:'Autoelogio'})).status,400)}
for(const cookie of [admin,cookies.director])assert.equal((await call('record',cookie,{kind:'PDI',person:recipient.id,title:'Privado',date:'2099-01-01'})).status,403)
const size=4*1024**2+100,upload=async(q,body)=>{const res=await raw('/api/socialUpload?'+new URLSearchParams(q),admin,body,'POST');return {status:res.status,...await res.json()}}
const start=await upload({action:'start',extension:'mp4',size});assert.equal(start.status,200);const a=Buffer.alloc(4*1024**2),b=Buffer.alloc(100,9);a.write('ftyp',4,'ascii');assert.equal((await upload({action:'part',id:start.id,index:0},a)).status,200);assert.equal((await upload({action:'part',id:start.id,index:1},b)).status,200);assert.equal((await upload({action:'finish',id:start.id})).status,200);await good('socialPost',admin,{text:'Vídeo de teste',upload:start.id});const feed=await (await raw('/api/socialFeed',admin)).json();const post=feed.items.find(p=>p.text==='Vídeo de teste');assert.ok(post)
const response=await raw('/social/post/'+post.id,admin,undefined,'GET',{range:'bytes=4194302-4194305'});assert.equal(response.status,206);assert.deepEqual(Buffer.from(await response.arrayBuffer()),Buffer.from([0,0,9,9]));assert.equal((await raw('/social/post/'+post.id,'')).status,401)
console.log('OK: cinco perfis, autoelogio recusado, proteção de PDI, upload via API, publicação e leitura por intervalo.')

// V36 moderation: HTTP regression on the real worker.
await good('socialPost',cookies.employee,{text:'Publicação de outro autor V36'});
const other=(await (await raw('/api/socialFeed',cookies.employee)).json()).items.find(p=>p.text==='Publicação de outro autor V36');assert.ok(other);
assert.equal(other.canDelete,false);
assert.equal((await call('socialDelete',cookies.employee,{id:other.id})).status,403);
for(const name of ['director','leader','rh'])assert.equal((await call('socialDelete',cookies[name],{id:other.id})).status,403);
assert.equal((await raw('/api/socialFeed?moderation=1',cookies.employee)).status,403);
assert.equal((await raw('/api/socialDelete','',JSON.stringify({id:other.id}),'POST',{'content-type':'application/json'})).status,401);
assert.equal((await raw('/api/socialDelete',admin,JSON.stringify({id:other.id}),'POST',{origin:'https://other.test','content-type':'application/json'})).status,403);
await good('socialComment',cookies.employee,{id:other.id,text:'Comentário V36'});
await good('socialReaction',cookies.employee,{id:other.id,reaction:'Curtir'});
const allV36=await (await raw('/api/socialFeed?moderation=1',admin)).json();assert.ok(allV36.items.some(p=>p.id===other.id&&p.canDelete&&p.comments.length===1&&p.reactions.Curtir===1));
// V36.1: delete one comment while preserving other interactions.
const commentV361=allV36.items.find(p=>p.id===other.id).comments[0].id;
await good('socialComment',cookies.employee,{id:other.id,text:'Comentário preservado V36.1'});
for(const name of ['employee','director','leader','rh'])assert.equal((await call('socialCommentDelete',cookies[name],{id:other.id,commentId:commentV361})).status,403);
assert.equal((await raw('/api/socialCommentDelete','',JSON.stringify({id:other.id,commentId:commentV361}),'POST',{'content-type':'application/json'})).status,401);
assert.equal((await raw('/api/socialCommentDelete',admin,JSON.stringify({id:other.id,commentId:commentV361}),'POST',{origin:'https://other.test','content-type':'application/json'})).status,403);
assert.equal((await call('socialCommentDelete',admin,{id:post.id,commentId:commentV361})).status,404);
assert.equal((await call('socialCommentDelete',admin,{id:other.id,commentId:'bad'})).status,400);
await good('socialCommentDelete',admin,{id:other.id,commentId:commentV361});
assert.equal((await call('socialCommentDelete',admin,{id:other.id,commentId:commentV361})).status,404);
const remainingV361=(await (await raw('/api/socialFeed?post='+other.id,cookies.employee)).json()).items[0];
assert.ok(remainingV361);assert.deepEqual(remainingV361.comments.map(c=>c.text),['Comentário preservado V36.1']);assert.equal(remainingV361.reactions.Curtir,1);
console.log('PASS V36.1: exclusão individual de comentários, ACL, CSRF e preservação das demais interações.');
await good('socialDelete',admin,{id:other.id});
assert.equal((await call('socialDelete',admin,{id:other.id})).status,404);
assert.equal((await (await raw('/api/socialFeed?post='+other.id,cookies.employee)).json()).items.length,0);
assert.equal((await call('socialComment',cookies.employee,{id:other.id,text:'Não deve existir'})).status,404);
await good('socialDelete',admin,{id:post.id});
assert.equal((await raw('/social/post/'+post.id,admin)).status,404);
assert.equal((await (await raw('/api/socialFeed?post='+post.id,admin)).json()).items.length,0);
console.log('PASS V36: exclusão administrativa, acesso, CSRF, comentários, reações e mídia indisponível.');

// V39.1: no shared null tenant; administrator moderation remains explicit.
await good('user',admin,{name:'Sem vínculo A',email:'unlinked-a@example.test',role:'Colaborador',password,active:true});
await good('user',admin,{name:'Sem vínculo B',email:'unlinked-b@example.test',role:'Colaborador',password,active:true});
const noA=(await good('login','',{email:'unlinked-a@example.test',password})).cookie,noB=(await good('login','',{email:'unlinked-b@example.test',password})).cookie;
const noData=await (await raw('/api/data',admin)).json(),noBId=noData.people.find(p=>p.email==='unlinked-b@example.test').id;
assert.equal((await call('record',noA,{kind:'Elogio',person:noBId,title:'Não compartilhar',status:'Concluído'})).status,400);
await good('socialPost',noA,{text:'Publicação isolada V391'});
const ownPostV391=(await (await raw('/api/socialFeed',noA)).json()).items.find(p=>p.text==='Publicação isolada V391');assert.ok(ownPostV391);
assert.equal((await (await raw('/api/socialFeed?post='+ownPostV391.id,noB)).json()).items.length,0);
assert.equal((await call('socialReaction',noB,{id:ownPostV391.id,reaction:'Curtir'})).status,404);
console.log('V39.1: contas sem vínculo não compartilham conteúdo.');
