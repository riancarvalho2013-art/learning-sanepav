import {createAccountDeletionV41A} from './contas-v41-a.mjs'
import {verifyPassword as verifyDeletionPasswordV41A} from './credentials.mjs'
import {commitCertificatePair,aggregateMonitorV391} from './estabilidade-v39-1.mjs'
import {auditSnapshotV391} from './auditoria-operacional-v39-1.mjs'
import {readHistoricalIndex} from './historical-analytics-v12.mjs'
import {migrate} from './migrations.mjs'
import {installOrganizationHistory,recordManagerHistory,readOrganizationHistory} from './organization-history-v11.mjs'
import {createDomain} from './domain.mjs'
import {DatabaseSync,backup} from 'node:sqlite'
import {randomUUID,createHash} from 'node:crypto'
import {mkdirSync,existsSync,chmodSync,renameSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {mediaConfig,createS3Store,createMediaAdapter,verifyRemote,unseal} from './media-storage-v27.mjs'
import {startBackupScheduler} from './backup-scheduler-v27.mjs'
import {scheduledBackup} from './recovery-v13.mjs'
const databasePath=process.env.LEARNING_DB||'data/learning.sqlite'
const existingDatabase=databasePath!==':memory:'&&existsSync(databasePath)
if(databasePath!==':memory:')mkdirSync(dirname(databasePath),{recursive:true})
const db=new DatabaseSync(databasePath)
// One consistent pre-release snapshot, including SQLite WAL data, before writes.
if(existingDatabase){
 const backupDirectory=join(dirname(databasePath),'backups')
 const backupPath=join(backupDirectory,'pre-foundation-v1.sqlite')
 if(!existsSync(backupPath)){
  mkdirSync(backupDirectory,{recursive:true,mode:0o700})
  const temporary=backupPath+'.'+randomUUID()+'.tmp'
  await backup(db,temporary)
  chmodSync(temporary,0o600)
  renameSync(temporary,backupPath)
 }
}
db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS objects (key TEXT PRIMARY KEY, etag TEXT NOT NULL, body BLOB NOT NULL)')
migrate(db)
/* V41-A account deletion */
export const DOMAIN = createDomain(db)
DOMAIN.deleteAccountV41A=createAccountDeletionV41A(db,{verifyPassword:verifyDeletionPasswordV41A,recordManagerHistory})
const current = db.prepare('SELECT body FROM objects WHERE key=?').get('system/state-v1')
const initialState=current?JSON.parse(Buffer.from(current.body).toString()):null
if(initialState)DOMAIN.syncPeople(initialState)
installOrganizationHistory(db,initialState)
DOMAIN.organizationHistory=filters=>readOrganizationHistory(db,filters)
DOMAIN.historicalIndex=ids=>readHistoricalIndex(db,ids)

// Includes direct v2 organizational edits which do not necessarily change the legacy ETag.
function organizationRevision(){const h=createHash('sha256');for(const table of ['companies','units','departments','person_organizations','company_access'])h.update(JSON.stringify(db.prepare(`SELECT * FROM ${table} ORDER BY ${table==='company_access'?'person_id,company_id':table==='person_organizations'?'person_id':'id'}`).all()));return h.digest('hex')}
const monitorAggregateV391=aggregateMonitorV391();
for(const row of db.prepare("SELECT key,length(body) AS bytes FROM objects WHERE key IN (?,?)").all("system/state-v1","lxp/v2/state"))monitorAggregateV391(row.key,row.bytes);
const legacy = {
 async commitCertificatePairV391(cert,guards){return commitCertificatePair(db,cert,guards,organizationRevision)},
 // Delete only unpublished video parts whose server-issued ID was authorized by the upload session.
 async deleteSocialVideoParts(id){
  if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))throw new TypeError('Identificador inválido.')
  db.prepare('DELETE FROM objects WHERE key GLOB ?').run('social-video/'+id+'/*')
 },
 // Internal read-only batch check; callers must first derive authorized object keys.
 async countExisting(keys){
  if(!Array.isArray(keys)||keys.some(x=>typeof x!=='string'))throw new TypeError('Chaves inválidas.')
  const unique=[...new Set(keys)],statement=db.prepare('SELECT COUNT(*) AS n FROM objects WHERE key IN (SELECT value FROM json_each(?))');let total=0
  for(let i=0;i<unique.length;i+=2000)total+=statement.get(JSON.stringify(unique.slice(i,i+2000))).n
  return total
 },
 async get(key) {
  const row = db.prepare('SELECT * FROM objects WHERE key=?').get(key)
  if(!row) return null
  const body = Buffer.from(row.body)
  return {etag:row.etag,body,text:async()=>body.toString(),json:async()=>{
   const value=JSON.parse(body.toString())
   if(key==='system/state-v1'){DOMAIN.decorateState(value);value.organization.departments=db.prepare('SELECT id,company_id,name,active FROM departments WHERE active=1 ORDER BY name').all();value.organization.units=db.prepare('SELECT id,company_id,name,active FROM units WHERE active=1 ORDER BY name').all();value.organization.revision=organizationRevision()}
   return value
  }}
 },
 async put(key,value,options) {
  const etag=randomUUID(),body=Buffer.from(value)
  const expected=options?.onlyIf?.etagMatches
  db.exec('BEGIN IMMEDIATE')
  try {
   // OKR authorization is tied to the organization/session snapshot, not just the LXP revision.
   if(options?.requireStateEtag!==undefined&&db.prepare('SELECT etag FROM objects WHERE key=?').get('system/state-v1')?.etag!==options.requireStateEtag){db.exec('ROLLBACK');return null}
   if(options?.requireOrganizationRevision!==undefined&&organizationRevision()!==options.requireOrganizationRevision){db.exec('ROLLBACK');return null}
   const result=expected
    ? db.prepare('UPDATE objects SET etag=?,body=? WHERE key=? AND etag=?').run(etag,body,key,expected)
    : db.prepare('INSERT OR IGNORE INTO objects VALUES(?,?,?)').run(key,etag,body)
   if(result.changes && key==='system/state-v1') {
    const state=JSON.parse(body.toString())
    DOMAIN.syncPeople(state,false)
    const assignments=options?.organizationAssignments|| (options?.organizationAssignment?[options.organizationAssignment]:[])
    for(const assignment of assignments){
     const actor=state.users.find(person=>person.id===assignment.actorId&&person.active)
     if(!actor)throw Object.assign(new Error('Sessão administrativa indisponível.'),{status:403})
     DOMAIN.assignPerson(state,actor,assignment.body)
    }
    DOMAIN.syncPeople(state)
    recordManagerHistory(db,state)
   }
   db.exec('COMMIT')
   if(result.changes)monitorAggregateV391(key,body.length);
   return result.changes ? {etag} : null
  } catch(error) {
   db.exec('ROLLBACK')
   throw error
  }
 }
}
// Default is exactly the legacy adapter. The S3 SDK is loaded only after explicit opt-in.
const configuration=mediaConfig()
const remote=configuration.mode==='sqlite'?null:await createS3Store(configuration)
const adapter=createMediaAdapter({db,legacy,config:configuration,remote})
if(configuration.mode==='external')await verifyRemote(configuration,remote)
if(configuration.mode==='rehydrate'){
 const restored=await adapter.rehydrate()
 console.info(JSON.stringify({event:'media_v27_rehydrated',objects:restored,remaining:adapter.externalCount()}))
}
export const BUCKET=adapter.bucket

// Explicit opt-in only; the scheduler refuses the same device and never deletes backups.
if(configuration.mode!=='rehydrate')startBackupScheduler(databasePath,(primary,dir)=>scheduledBackup(primary,dir,{auditSnapshot:path=>auditSnapshotV391(path,{config:configuration,remote,unseal,verifyRemote:process.env.LEARNING_BACKUP_VERIFY_REMOTE==='true'})}))
