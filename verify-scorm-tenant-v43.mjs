import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {createScormRuntime} from './scorm-v3.mjs';
import {handleCompletionV11} from './completion-v11.mjs';

const id=()=>randomUUID();

const origin='https://learning-v43.example.test';
const identity='v43-scorm-tenant-test';

const companyA=id();
const companyB=id();

const violations=[];
let checks=0;

function check(label,condition){
  checks++;

  if(condition){
    console.log('PASS:',label);
  }else{
    violations.push(label);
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

const hrA=person('RH A','RH/DHO');
const hrB=person('RH B','RH/DHO');
const orphan=person('RH sem empresa','RH/DHO');
const learner=person('Colaborador A','Colaborador');
const transferred=person('Colaborador transferido','Colaborador');
const admin=person('Administrador QA','Administrador');

const users=[
  hrA,
  hrB,
  orphan,
  learner,
  transferred,
  admin
];

const tokens=new Map(
  users.map(user=>[user.id,id()])
);

const assignments=new Map([
  [hrA.id,{company_id:companyA}],
  [hrB.id,{company_id:companyB}],
  [learner.id,{company_id:companyA}],
  [transferred.id,{company_id:companyB}]
]);

const organization={
  companies:[
    {
      id:companyA,
      name:'Empresa QA A',
      active:true
    },
    {
      id:companyB,
      name:'Empresa QA B',
      active:true
    }
  ],
  assignments,
  grants:[]
};

const scorm={
  id:id(),
  companyId:companyA,
  title:'SCORM privado da empresa A',
  type:'SCORM',
  status:'published',
  revision:1,
  track:'V43 Security',
  minutes:10,
  upload:id(),
  entry:'index.html'
};

const reading={
  id:id(),
  companyId:companyA,
  title:'Leitura privada da empresa A',
  type:'Leitura',
  status:'published',
  revision:1,
  minutes:10,
  track:'V43 Security',
  body:'Conteudo sintetico autorizado.'
};

const legacy={
  id:id(),
  title:'SCORM legado sem empresa',
  type:'SCORM',
  status:'published',
  revision:1,
  minutes:10,
  upload:id(),
  entry:'index.html'
};

function enrollment(user,course){
  return {
    id:id(),
    person:user.id,
    course:course.id,
    progress:0
  };
}

const ownScorm=enrollment(learner,scorm);
const ownReading=enrollment(learner,reading);

const foreignScorm=enrollment(
  transferred,
  scorm
);

const foreignReading=enrollment(
  transferred,
  reading
);

const legacyEnrollment=enrollment(
  learner,
  legacy
);

const pendingForeign={
  ...enrollment(transferred,reading),
  progress:99,
  completionV11:{
    version:1,
    courseRevision:1,
    organization:{
      companyId:companyB
    },
    criteriaAt:new Date().toISOString(),
    requirements:[],
    content:{
      type:'manual',
      assurance:'self_attested'
    },
    event:null
  }
};

let state={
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
    scorm,
    reading,
    legacy
  ],
  enroll:[
    ownScorm,
    ownReading,
    foreignScorm,
    foreignReading,
    legacyEnrollment,
    pendingForeign
  ],
  records:[],
  pulses:[],
  uploads:[],
  missions:[],
  missionEnrollments:[],
  logs:[]
};

const files=new Map();

files.set(
  'files/'+scorm.upload+'/index.html',
  Buffer.from(
    '<!doctype html><html><head><title>QA SCORM</title></head><body>Conteudo sintetico</body></html>'
  )
);

files.set(
  'files/'+legacy.upload+'/index.html',
  Buffer.from(
    '<!doctype html><html><body>SCORM legado QA</body></html>'
  )
);

let etag=id();

const BUCKET={

  async get(key){

    if(key==='system/state-v1'){

      const snapshot=JSON.stringify(state);
      const revision=etag;

      return {
        etag:revision,
        body:Buffer.from(snapshot),

        json:async()=>({
          ...JSON.parse(snapshot),
          organization
        }),

        text:async()=>snapshot
      };
    }

    const bytes=files.get(key);

    if(!bytes)return null;

    return {
      body:bytes,
      etag:'fixture',
      text:async()=>bytes.toString(),
      json:async()=>JSON.parse(bytes.toString())
    };
  },

  async put(key,value,options){

    if(key!=='system/state-v1'){
      throw new Error(
        'Gravacao inesperada: '+key
      );
    }

    if(options?.onlyIf?.etagMatches!==etag){
      return null;
    }

    const next=JSON.parse(value);

    delete next.organization;

    state=next;
    etag=id();

    return {etag};
  }
};

const DOMAIN={

  allowedCompanies(current,user){

    if(user.role==='Administrador'){
      return [companyA,companyB];
    }

    const own=assignments.get(user.id)?.company_id;

    return own?[own]:[];
  },

  canSeePerson(current,user,personId){

    if(user.role==='Administrador')return true;

    return user.id===personId;
  }
};

const context={BUCKET,DOMAIN};

const runtime=createScormRuntime();

async function call(path,user,body,method){

  const headers={
    origin,
    'content-type':'application/json',
    'oai-authenticated-user-id':identity
  };

  if(user){
    headers.cookie='learning='+tokens.get(user.id);
  }

  const request=new Request(
    origin+path,
    {
      method:method||(body===undefined?'GET':'POST'),
      headers,
      ...(body===undefined?{}:{
        body:JSON.stringify(body)
      })
    }
  );

  const response=(
    path.startsWith('/api/scorm/v3/')||
    path.startsWith('/scorm/v3/')
  )
    ?await runtime(request,context)
    :await handleCompletionV11(request,context);

  assert.ok(
    response,
    'Rota nao encontrada: '+path
  );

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
  [403,404].includes(result.status);

const currentEnrollment=enrollmentId=>
  state.enroll.find(
    item=>item.id===enrollmentId
  );

async function expect(
  label,
  path,
  user,
  statuses,
  body,
  method
){

  const result=await call(
    path,
    user,
    body,
    method
  );

  check(
    label,
    statuses.includes(result.status)
  );

  console.log('HTTP:',result.status);

  return result;
}

/* Authorized management access */

await expect(
  'RH A pode visualizar SCORM da propria empresa',
  '/api/scorm/v3/launch?course='+scorm.id,
  hrA,
  [200]
);

await expect(
  'RH A pode diagnosticar SCORM autorizado',
  '/api/scorm/v3/diagnostics?course='+scorm.id,
  hrA,
  [200]
);

/* Cross-company management access */

await expect(
  'RH B nao pode visualizar SCORM privado A',
  '/api/scorm/v3/launch?course='+scorm.id,
  hrB,
  [403,404]
);

await expect(
  'RH B nao pode diagnosticar SCORM privado A',
  '/api/scorm/v3/diagnostics?course='+scorm.id,
  hrB,
  [403,404]
);

await expect(
  'RH sem empresa nao pode visualizar SCORM privado',
  '/api/scorm/v3/launch?course='+scorm.id,
  orphan,
  [403,404]
);

await expect(
  'RH sem empresa nao pode diagnosticar SCORM privado',
  '/api/scorm/v3/diagnostics?course='+scorm.id,
  orphan,
  [403,404]
);

/* Authorized learning session */

const launched=await expect(
  'Colaborador autorizado consegue abrir SCORM',
  '/api/scorm/v3/launch?enrollment='+ownScorm.id,
  learner,
  [200]
);

assert.equal(
  launched.status,
  200,
  'Sessao autorizada nao foi criada'
);

const launch=launched.data;
const token=launch.url.split('/')[3];

const ticket={
  id:ownScorm.id,
  token,
  key:launch.key
};

await expect(
  'Conteudo SCORM autorizado permanece acessivel',
  launch.url,
  null,
  [200]
);

await expect(
  'Keepalive autorizado permanece funcional',
  '/api/scorm/v3/keepalive?token='+token,
  learner,
  [200]
);

await expect(
  'Commit SCORM autorizado registra progresso',
  '/api/scorm/v3/commit',
  learner,
  [200],
  {
    ...ticket,
    cmi:{
      'cmi.core.lesson_status':'incomplete',
      'cmi.progress_measure':'0.25'
    }
  }
);

check(
  'Progresso SCORM autorizado foi persistido',
  currentEnrollment(ownScorm.id).progress===25
);

/* Stale enrollments and legacy resources */

await expect(
  'Matricula antiga nao permite acesso SCORM de outra empresa',
  '/api/scorm/v3/launch?enrollment='+foreignScorm.id,
  transferred,
  [403,404]
);

await expect(
  'SCORM legado sem empresa nao fica disponivel ao colaborador',
  '/api/scorm/v3/launch?enrollment='+legacyEnrollment.id,
  learner,
  [403,404]
);

await expect(
  'Administrador preserva acesso de migracao ao SCORM legado',
  '/api/scorm/v3/launch?course='+legacy.id,
  admin,
  [200]
);

/* Completion gateway */

const unauthorizedProgress=await call(
  '/api/progress',
  transferred,
  {
    id:foreignReading.id,
    progress:40
  }
);

check(
  'Matricula antiga nao permite registrar progresso',
  denied(unauthorizedProgress)
);

check(
  'Progresso indevido nao altera matricula',
  currentEnrollment(foreignReading.id).progress===0
);

const foreignMine=await call(
  '/api/completion/v11/mine',
  transferred
);

check(
  'Consulta de conclusoes nao revela matriculas de outra empresa',
  foreignMine.status===200&&
  Array.isArray(foreignMine.data.items)&&
  !foreignMine.data.items.some(
    item=>item.courseId===reading.id||
          item.courseId===scorm.id
  )
);

const ownProgress=await expect(
  'Registro de progresso autorizado continua funcional',
  '/api/progress',
  learner,
  [200],
  {
    id:ownReading.id,
    progress:30
  }
);

check(
  'Progresso autorizado foi persistido corretamente',
  ownProgress.status===200&&
  currentEnrollment(ownReading.id).progress===30
);

/* Reconciliation */

const reconciliation=await call(
  '/api/completion/v11/reconcile',
  transferred,
  {
    courseId:reading.id
  }
);

check(
  'Reconciliação nao retorna conclusoes de outra empresa',
  denied(reconciliation)||
  (
    reconciliation.status===200&&
    Array.isArray(reconciliation.data.items)&&
    reconciliation.data.items.length===0
  )
);

check(
  'Reconciliação indevida nao conclui matricula',
  currentEnrollment(pendingForeign.id).progress===99
);

/* Company transfer during an active SCORM session */

assignments.set(
  learner.id,
  {company_id:companyB}
);

await expect(
  'URL SCORM antiga revogada apos transferencia',
  launch.url,
  null,
  [403,404]
);

await expect(
  'HEAD SCORM antigo revogado apos transferencia',
  launch.url,
  null,
  [403,404],
  undefined,
  'HEAD'
);

await expect(
  'Keepalive revogado apos transferencia',
  '/api/scorm/v3/keepalive?token='+token,
  learner,
  [403,404]
);

await expect(
  'Commit SCORM revogado apos transferencia',
  '/api/scorm/v3/commit',
  learner,
  [403,404],
  {
    ...ticket,
    cmi:{
      'cmi.core.lesson_status':'incomplete',
      'cmi.progress_measure':'0.80'
    }
  }
);

check(
  'Sessao antiga nao altera progresso persistido',
  currentEnrollment(ownScorm.id).progress===25
);

await expect(
  'Progresso manual bloqueado apos transferencia',
  '/api/progress',
  learner,
  [403,404],
  {
    id:ownReading.id,
    progress:80
  }
);

check(
  'Progresso manual anterior permanece preservado',
  currentEnrollment(ownReading.id).progress===30
);

const transferredMine=await call(
  '/api/completion/v11/mine',
  learner
);

check(
  'Consulta nao revela cursos da empresa anterior',
  transferredMine.status===200&&
  Array.isArray(transferredMine.data.items)&&
  !transferredMine.data.items.some(
    item=>item.courseId===scorm.id||
          item.courseId===reading.id
  )
);

/* Authentication */

await expect(
  'Usuario sem sessao nao inicia SCORM',
  '/api/scorm/v3/launch?course='+scorm.id,
  null,
  [401]
);

console.log(
  'TOTAL DE VERIFICACOES SCORM:',
  checks
);

console.log(
  'TOTAL DE VIOLACOES SCORM:',
  violations.length
);

assert.equal(
  violations.length,
  0,
  'Falhas de isolamento SCORM:\n'+
    violations.join('\n')
);

console.log(
  'PASS V43: isolamento SCORM e conclusoes'
);
