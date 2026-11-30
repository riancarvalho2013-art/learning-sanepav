import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const directory=await mkdtemp(
  join(tmpdir(),'learning-v43-media-')
);

process.env.NODE_ENV='test';
process.env.LEARNING_DB=join(directory,'security.sqlite');
process.env.LEARNING_MEDIA_MODE='sqlite';
process.env.LEARNING_BACKUP_DIRECTORY='';
process.env.LEARNING_NOTIFICATIONS_ENABLED='false';

const origin='https://learning-v43.example.test';
const identity='v43-media-security-test';
const password=randomUUID()+randomUUID();

const violations=[];

try{

  const {BUCKET,DOMAIN}=await import('./storage.mjs');
  const {default:app}=await import('./platform.mjs');

  const context={BUCKET,DOMAIN};

  async function request(path,cookie='',body,method){

    const req=new Request(origin+path,{
      method:method||(body===undefined?'GET':'POST'),
      headers:{
        origin,
        cookie,
        'content-type':'application/json',
        'oai-authenticated-user-id':identity
      },
      ...(body===undefined?{}:{
        body:JSON.stringify(body)
      })
    });

    return app.fetch(req,context);
  }

  async function good(path,cookie='',body){

    const result=await request(
      '/api/'+path,
      cookie,
      body
    );

    const data=await result.json();

    assert.equal(
      result.status,
      200,
      path+': '+JSON.stringify(data)
    );

    return {
      data,
      cookie:result.headers.get('set-cookie')
        ?.split(';')[0]
    };
  }

  async function upload(cookie,name,bytes){

    const id=randomUUID();

    const url=new URL('/api/upload',origin);

    url.searchParams.set('id',id);
    url.searchParams.set('path',name);

    const req=new Request(url,{
      method:'POST',
      headers:{
        origin,
        cookie,
        'content-type':'application/octet-stream',
        'oai-authenticated-user-id':identity
      },
      body:bytes
    });

    const response=await app.fetch(req,context);

    const data=await response.json();

    assert.equal(
      response.status,
      200,
      'Upload '+name+': '+JSON.stringify(data)
    );

    return data.id;
  }

  function check(label,condition){

    if(condition){
      console.log('PASS:',label);
    }else{
      violations.push(label);
      console.error('FAIL:',label);
    }
  }

  async function checkAccess(
    label,
    path,
    cookie,
    expected,
    method='GET'
  ){

    const response=await request(
      path,
      cookie,
      undefined,
      method
    );

    const status=response.status;

    await response.arrayBuffer();

    check(
      label,
      expected.includes(status)
    );

    console.log('HTTP:',status);
  }

  const admin=(await good('login','',{
    name:'V43 Media Admin',
    email:'admin@example.test',
    password
  })).cookie;

  const companyA=(await good('v2/company',admin,{
    name:'Empresa Media A'
  })).data.id;

  const companyB=(await good('v2/company',admin,{
    name:'Empresa Media B'
  })).data.id;

  async function createUser(name,role,companyId){

    const email=name+'@example.test';

    await good('user',admin,{
      name,
      email,
      role,
      active:true,
      password,
      ...(companyId?{
        organization:{
          company_id:companyId,
          revision:0
        }
      }:{})
    });

    const organization=(
      await good('v2/organization',admin)
    ).data;

    const person=organization.people.find(
      item=>item.email===email||item.name===name
    );

    assert.ok(person,'Usuario ausente: '+name);

    const session=await good('login','',{
      email,
      password
    });

    return {
      id:person.id,
      cookie:session.cookie
    };
  }

  const hrA=await createUser(
    'rh-media-a',
    'RH/DHO',
    companyA
  );

  const hrB=await createUser(
    'rh-media-b',
    'RH/DHO',
    companyB
  );

  const employeeA=await createUser(
    'employee-media-a',
    'Colaborador',
    companyA
  );

  const employeeB=await createUser(
    'employee-media-b',
    'Colaborador',
    companyB
  );

  const employeeWithoutEnrollment=await createUser(
    'employee-without-enrollment',
    'Colaborador',
    companyA
  );

  const orphan=await createUser(
    'rh-media-orphan',
    'RH/DHO',
    null
  );

  const png=Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=',
    'base64'
  );

  const pdf=Buffer.from(
    '%PDF-1.7\n% V43 synthetic security fixture\n%%EOF\n'
  );

  const documentUpload=await upload(
    hrA.cookie,
    'material.pdf',
    pdf
  );

  const courseCover=await upload(
    hrA.cookie,
    'cover.png',
    png
  );

  await good('course',hrA.cookie,{
    title:'Curso privado de arquivos QA',
    type:'PDF',
    track:'V43 Security',
    companyId:companyA,
    minutes:10,
    upload:documentUpload,
    entry:'material.pdf',
    cover:{
      upload:courseCover,
      entry:'cover.png'
    }
  });

  const course=(
    await good('data',hrA.cookie)
  ).data.courses.find(
    c=>c.title==='Curso privado de arquivos QA'
  );

  assert.ok(course,'Curso privado ausente.');

  await good('courseState',hrA.cookie,{
    id:course.id,
    revision:course.revision,
    status:'published'
  });

  const missionCover=await upload(
    hrA.cookie,
    'cover.png',
    png
  );

  await good('mission',hrA.cookie,{
    title:'Trilha privada de arquivos QA',
    description:'Trilha exclusiva da empresa A',
    companyId:companyA,
    courses:[course.id],
    sequential:false,
    cover:{
      upload:missionCover,
      entry:'cover.png'
    }
  });

  const mission=(
    await good('data',hrA.cookie)
  ).data.missions.find(
    m=>m.title==='Trilha privada de arquivos QA'
  );

  assert.ok(mission,'Trilha privada ausente.');

  await good('missionAssign',hrA.cookie,{
    id:mission.id,
    people:[employeeA.id]
  });

  const contentPath=
    '/content/'+course.id+'/material.pdf';

  const courseCoverPath=
    '/cover/course/'+course.id;

  const missionCoverPath=
    '/cover/mission/'+mission.id;

  const allowed=[200];
  const denied=[403,404];

  await checkAccess(
    'RH A acessa arquivo autorizado',
    contentPath,
    hrA.cookie,
    allowed
  );

  await checkAccess(
    'RH A acessa capa autorizada',
    courseCoverPath,
    hrA.cookie,
    allowed
  );

  await checkAccess(
    'RH A acessa capa da trilha autorizada',
    missionCoverPath,
    hrA.cookie,
    allowed
  );

  await checkAccess(
    'Colaborador matriculado acessa arquivo',
    contentPath,
    employeeA.cookie,
    allowed
  );

  await checkAccess(
    'Colaborador matriculado acessa capa',
    courseCoverPath,
    employeeA.cookie,
    allowed
  );

  await checkAccess(
    'Colaborador matriculado acessa capa da trilha',
    missionCoverPath,
    employeeA.cookie,
    allowed
  );

  await checkAccess(
    'RH B nao acessa arquivo privado A',
    contentPath,
    hrB.cookie,
    denied
  );

  await checkAccess(
    'RH B nao acessa capa privada A',
    courseCoverPath,
    hrB.cookie,
    denied
  );

  await checkAccess(
    'RH B nao acessa capa de trilha privada A',
    missionCoverPath,
    hrB.cookie,
    denied
  );

  await checkAccess(
    'RH sem empresa nao acessa arquivo privado',
    contentPath,
    orphan.cookie,
    denied
  );

  await checkAccess(
    'RH sem empresa nao acessa capa privada',
    courseCoverPath,
    orphan.cookie,
    denied
  );

  await checkAccess(
    'RH sem empresa nao acessa capa da trilha',
    missionCoverPath,
    orphan.cookie,
    denied
  );

  await checkAccess(
    'Colaborador B nao acessa arquivo privado A',
    contentPath,
    employeeB.cookie,
    denied
  );

  await checkAccess(
    'Colaborador B nao acessa capa privada A',
    courseCoverPath,
    employeeB.cookie,
    denied
  );

  await checkAccess(
    'Colaborador B nao acessa capa da trilha A',
    missionCoverPath,
    employeeB.cookie,
    denied
  );

  await checkAccess(
    'Colaborador A sem matricula nao acessa arquivo',
    contentPath,
    employeeWithoutEnrollment.cookie,
    denied
  );

  await checkAccess(
    'Colaborador A sem matricula nao acessa capa',
    courseCoverPath,
    employeeWithoutEnrollment.cookie,
    denied
  );

  await checkAccess(
    'Colaborador A sem matricula nao acessa trilha',
    missionCoverPath,
    employeeWithoutEnrollment.cookie,
    denied
  );

  await checkAccess(
    'HEAD autorizado preservado',
    contentPath,
    employeeA.cookie,
    allowed,
    'HEAD'
  );

  await checkAccess(
    'HEAD nao permite acesso entre empresas',
    contentPath,
    hrB.cookie,
    denied,
    'HEAD'
  );

  await checkAccess(
    'Usuario sem sessao nao acessa arquivo',
    contentPath,
    '',
    [401]
  );

  await checkAccess(
    'Usuario sem sessao nao acessa capa',
    courseCoverPath,
    '',
    [401]
  );

  console.log(
    'TOTAL DE VIOLACOES DE MIDIA:',
    violations.length
  );

  assert.equal(
    violations.length,
    0,
    'Falhas de isolamento de midia:\n'+
      violations.join('\n')
  );

  console.log(
    'PASS V43: isolamento de arquivos e capas'
  );

}finally{

  await rm(directory,{
    recursive:true,
    force:true
  });

}
