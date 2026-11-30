import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {handleEvolution} from './learning-evolution.mjs';
import {commitCertificatePair} from './estabilidade-v39-1.mjs';

const id=()=>randomUUID();
const origin='https://learning-v43.example.test';
const identity='v43-certificates-security';

const A=id();
const B=id();

const db=new DatabaseSync(':memory:');

db.exec(`
 CREATE TABLE objects(
  key TEXT PRIMARY KEY,
  etag TEXT NOT NULL,
  body BLOB NOT NULL
 )
`);

const failures=[];
let checks=0;

function check(label,condition){
 checks++;

 if(condition){
  console.log('PASS:',label);
 }else{
  failures.push(label);
  console.error('FAIL:',label);
 }
}

function person(name,role){
 return {
  id:id(),
  name,
  role,
  active:true
 };
}

const admin=person('Administrador QA','Administrador');
const learnerA=person('Colaborador A','Colaborador');
const learnerB=person('Colaborador B','Colaborador');
const orphan=person('Colaborador sem empresa','Colaborador');
const hrB=person('RH B','RH/DHO');

const users=[
 admin,
 learnerA,
 learnerB,
 orphan,
 hrB
];

const tokens=new Map(
 users.map(user=>[user.id,id()])
);

const companies=[
 {
  id:A,
  name:'Empresa QA A',
  active:1
 },
 {
  id:B,
  name:'Empresa QA B',
  active:1
 }
];

const assignments=new Map([
 [learnerA.id,{company_id:A}],
 [learnerB.id,{company_id:B}],
 [hrB.id,{company_id:B}]
]);

let organizationRevision=id();

const organization=()=>({
 companies,
 assignments,
 grants:[],
 revision:organizationRevision
});

function course(title,companyId){
 return {
  id:id(),
  title,
  companyId,
  type:'Leitura',
  status:'published',
  revision:1,
  track:'Seguranca V43',
  minutes:30
 };
}

const courseA=course('Curso privado A',A);
const courseB=course('Curso privado B',B);
const legacyCourse=course('Curso legado',null);

function enrollment(person,course,progress=100){
 return {
  id:id(),
  person:person.id,
  course:course.id,
  progress
 };
}

const ownA=enrollment(learnerA,courseA);
const ownB=enrollment(learnerB,courseB);

const staleB=enrollment(learnerB,courseA);
const orphanA=enrollment(orphan,courseA);
const legacyA=enrollment(learnerA,legacyCourse);

const incomplete=enrollment(
 learnerA,
 courseA,
 50
);

const mismatchedCertificate=enrollment(
 learnerA,
 courseA
);

const state={
 users,
 sessions:users.map(user=>({
  person:user.id,
  identity,
  digest:createHash('sha256')
   .update(tokens.get(user.id))
   .digest('hex'),
  until:Date.now()+3600000
 })),
 courses:[
  courseA,
  courseB,
  legacyCourse
 ],
 enroll:[
  ownA,
  ownB,
  staleB,
  orphanA,
  legacyA,
  incomplete,
  mismatchedCertificate
 ],
 missions:[],
 missionEnrollments:[],
 records:[],
 logs:[]
};

const insert=db.prepare(
 'INSERT INTO objects(key,etag,body) VALUES(?,?,?)'
);

const find=db.prepare(
 'SELECT etag,body FROM objects WHERE key=?'
);

const update=db.prepare(
 'UPDATE objects SET etag=?,body=? WHERE key=?'
);

function store(key,value){
 insert.run(
  key,
  id(),
  Buffer.from(JSON.stringify(value))
 );
}

store('system/state-v1',state);

const BUCKET={

 async get(key){

  const row=find.get(key);

  if(!row)return null;

  const body=Buffer.from(row.body);

  return {

   etag:row.etag,

   body,

   text:async()=>body.toString(),

   json:async()=>{

    const parsed=JSON.parse(body.toString());

    if(key==='system/state-v1'){

     Object.defineProperty(
      parsed,
      'organization',
      {
       value:organization(),
       configurable:true
      }
     );
    }

    return parsed;
   }
  };
 },

 async put(key,value,options){

  const old=find.get(key);

  if(
   options?.onlyIf?.etagMatches&&
   old?.etag!==options.onlyIf.etagMatches
  ){
   return null;
  }

  if(
   options?.onlyIf?.etagDoesNotMatch==='*'&&
   old
  ){
   return null;
  }

  const etag=id();
  const bytes=Buffer.from(value);

  if(old){

   update.run(
    etag,
    bytes,
    key
   );

  }else{

   insert.run(
    key,
    etag,
    bytes
   );
  }

  return {etag};
 },

 async commitCertificatePairV391(cert,guard){

  return commitCertificatePair(
   db,
   cert,
   guard,
   ()=>organizationRevision
  );
 }
};

const DOMAIN={

 allowedCompanies(current,user){

  const active=companies
   .filter(c=>c.active===1)
   .map(c=>c.id);

  if(user.role==='Administrador'){
   return active;
  }

  const own=assignments
   .get(user.id)?.company_id;

  return active.includes(own)
   ?[own]
   :[];
 }
};

const ctx={BUCKET,DOMAIN};

const issuedKey=enrollmentId=>
 'evolution/v1/issued/'+enrollmentId;

const verificationKey=code=>
 'evolution/v1/verification/'+code;

function certificate(enrollment,person,course,company){

 return {
  enrollmentId:enrollment.id,
  personId:person.id,
  personName:person.name,
  company,
  courseId:course.id,
  courseTitle:course.title,
  brandTitle:'Learning QA',
  track:course.track,
  minutes:course.minutes,
  issuedAt:new Date().toISOString(),
  code:id(),
  evidenceType:'legacy',
  template:null
 };
}

/* Intentionally inconsistent historical fixture. */

const inconsistent=certificate(
 mismatchedCertificate,
 learnerB,
 courseB,
 A
);

store(
 issuedKey(mismatchedCertificate.id),
 inconsistent
);

async function call(path,user,body){

 const headers={
  origin,
  'content-type':'application/json',
  'oai-authenticated-user-id':identity
 };

 if(user){

  headers.cookie=
   'learning='+tokens.get(user.id);
 }

 const request=new Request(
  origin+path,
  {
   method:body===undefined
    ?'GET'
    :'POST',

   headers,

   ...(body===undefined
    ?{}
    :{
     body:JSON.stringify(body)
    })
  }
 );

 const response=await handleEvolution(
  request,
  ctx
 );

 assert.ok(response);

 const type=response.headers.get(
  'content-type'
 )||'';

 const data=type.includes('application/json')
  ?await response.json()
  :await response.text();

 return {
  status:response.status,
  data
 };
}

const denied=result=>
 [403,404,409].includes(result.status);

const issue=(user,enrollment)=>call(
 '/api/evo/certificates/issue',
 user,
 {
  enrollmentId:enrollment.id
 }
);

const print=(user,enrollment)=>call(
 '/api/evo/certificates/print?id='+enrollment.id,
 user
);

const list=user=>call(
 '/api/evo/certificates',
 user
);

const verify=code=>call(
 '/api/evo/verify?code='+code,
 null
);

const hasItem=(response,enrollment)=>
 Array.isArray(response.data?.items)&&
 response.data.items.some(
  item=>item.enrollmentId===enrollment.id
 );

try{

 /* Authorized certificate lifecycle */

 const initial=await list(learnerA);

 check(
  'Colaborador lista conclusao autorizada',
  initial.status===200&&
  hasItem(initial,ownA)
 );

 const first=await issue(
  learnerA,
  ownA
 );

 check(
  'Emissao autorizada funciona',
  first.status===200&&
  typeof first.data.code==='string'
 );

 assert.equal(first.status,200);

 const code=first.data.code;

 check(
  'Certificado e indice publico persistidos',
  Boolean(
   find.get(issuedKey(ownA.id))&&
   find.get(verificationKey(code))
  )
 );

 const storedBefore=Buffer.from(
  find.get(issuedKey(ownA.id)).body
 ).toString();

 const repeat=await issue(
  learnerA,
  ownA
 );

 check(
  'Emissao repetida preserva o codigo original',
  repeat.status===200&&
  repeat.data.code===code
 );

 const printed=await print(
  learnerA,
  ownA
 );

 check(
  'Impressao autorizada permanece funcional',
  printed.status===200&&
  printed.data.includes(learnerA.name)
 );

 const publicVerification=await verify(code);

 check(
  'Verificacao publica funciona sem autenticacao',
  publicVerification.status===200&&
  publicVerification.data.valid===true
 );

 check(
  'Verificacao publica nao revela dados pessoais',
  publicVerification.data.personName===undefined&&
  publicVerification.data.personId===undefined&&
  publicVerification.data.enrollmentId===undefined
 );

 const unknown=await verify(id());

 check(
  'Codigo inexistente nao valida certificado',
  unknown.status===200&&
  unknown.data.valid===false
 );

 /* Unauthorized access */

 check(
  'Outro colaborador nao imprime certificado alheio',
  denied(await print(learnerB,ownA))
 );

 check(
  'RH B nao imprime certificado privado A',
  denied(await print(hrB,ownA))
 );

 check(
  'Outro colaborador nao emite certificado alheio',
  denied(await issue(learnerB,ownA))
 );

 const pending=await issue(
  learnerA,
  incomplete
 );

 check(
  'Matricula incompleta nao gera certificado',
  pending.status===409
 );

 check(
  'Matricula incompleta nao gera gravacao',
  !find.get(issuedKey(incomplete.id))
 );

 /* Cross-company enrollment */

 const listB=await list(learnerB);

 check(
  'Empresa B preserva conclusao autorizada',
  listB.status===200&&
  hasItem(listB,ownB)
 );

 check(
  'Matricula antiga A nao aparece para empresa B',
  listB.status===200&&
  !hasItem(listB,staleB)
 );

 check(
  'Matricula antiga nao emite certificado em outra empresa',
  denied(await issue(learnerB,staleB))
 );

 check(
  'Administrador nao emite certificado com vinculo empresarial invalido',
  denied(await issue(admin,staleB))
 );

 check(
  'Emissao incompatível nao cria certificado',
  !find.get(issuedKey(staleB.id))
 );

 /* Unassigned person and legacy courses */

 const orphanList=await list(orphan);

 check(
  'Pessoa sem empresa nao lista certificado privado',
  orphanList.status===200&&
  !hasItem(orphanList,orphanA)
 );

 check(
  'Pessoa sem empresa nao emite certificado privado',
  denied(await issue(orphan,orphanA))
 );

 check(
  'Curso legado sem empresa nao aparece para colaborador',
  !hasItem(await list(learnerA),legacyA)
 );

 check(
  'Curso legado sem empresa nao gera nova emissao',
  denied(await issue(learnerA,legacyA))
 );

 /* Inconsistent historical certificate */

 check(
  'Certificado inconsistente nao pode ser impresso',
  denied(await print(
   learnerA,
   mismatchedCertificate
  ))
 );

 const inconsistentList=await list(
  learnerA
 );

 check(
  'Codigo de certificado inconsistente nao e exposto',
  !inconsistentList.data?.items?.some(
   item=>
    item.enrollmentId===mismatchedCertificate.id&&
    item.code===inconsistent.code
  )
 );

 /* Transfer after issuance */

 assignments.set(
  learnerA.id,
  {company_id:B}
 );

 organizationRevision=id();

 const afterTransfer=await list(
  learnerA
 );

 check(
  'Transferencia revoga listagem empresarial antiga',
  afterTransfer.status===200&&
  !hasItem(afterTransfer,ownA)
 );

 check(
  'Transferencia revoga impressao empresarial antiga',
  denied(await print(learnerA,ownA))
 );

 check(
  'Transferencia impede nova emissao empresarial antiga',
  denied(await issue(learnerA,ownA))
 );

 check(
  'Certificado historico permanece preservado',
  Buffer.from(
   find.get(issuedKey(ownA.id)).body
  ).toString()===storedBefore
 );

 const historicVerification=await verify(
  code
 );

 check(
  'Verificacao publica historica continua valida',
  historicVerification.status===200&&
  historicVerification.data.valid===true
 );

 /* Authentication */

 const anonymous=await list(null);

 check(
  'Consulta privada exige autenticacao',
  anonymous.status===401
 );

 console.log(
  'TOTAL DE VERIFICACOES DE CERTIFICADOS:',
  checks
 );

 console.log(
  'TOTAL DE VIOLACOES DE CERTIFICADOS:',
  failures.length
 );

 assert.equal(
  failures.length,
  0,
  'Falhas de seguranca de certificados:\n'+
   failures.join('\n')
 );

 console.log(
  'PASS V43: seguranca de certificados'
 );

}finally{

 db.close();
}
