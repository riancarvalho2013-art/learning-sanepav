import {renderEmailV37} from './email-compatibilidade-v37.mjs';
import {pageV34,actionV34,variantsV34} from './notificacoes-v34.mjs';
/** V33: presentation only; V31 remains authoritative for recipients, timing and queue. */
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const plain=v=>String(v??'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,90);
const pages={'Pulse':'Pulse','Pulse Seguro':'Pulse Seguro','1:1':'Conversas 1:1','Feedback':'Feedback','PDI':'Plano de Desenvolvimento Individual','OKR':'Objetivos e Resultados-Chave','Intranet':'Intranet','Rede social':'Intranet','Catálogo LMS':'Aprendizagem','Missões':'Trilhas de aprendizagem','Elogio':'Reconhecimento','Desempenho':'Avaliação de desempenho'};
const action={'Pulse':'Responder Pulse','Pulse Seguro':'Responder pesquisa','1:1':'Consultar conversa','Feedback':'Acessar feedback','PDI':'Consultar meu PDI','OKR':'Acessar OKRs','Intranet':'Abrir Intranet','Rede social':'Abrir Intranet','Catálogo LMS':'Acessar treinamentos','Missões':'Acessar trilhas','Elogio':'Ver reconhecimento','Desempenho':'Acessar avaliações'};
// Only fixed event types, never free-form subjects, notes or survey responses.
const variants={
 weekly:['Seu Pulse semanal está aberto','Como foi sua semana? Reserve um momento para registrar seu check-in. O Pulse fica disponível até domingo.','Responder meu Pulse'],
 pulse:['Nova pesquisa Pulse disponível','Uma pesquisa foi disponibilizada para você. Acesse a plataforma e participe.','Responder pesquisa'],
 pulseFriday:['Lembrete de pesquisa Pulse','Você tem uma pesquisa pendente. Reserve um momento para participar antes do encerramento.','Responder pesquisa'],
 pdi:['Nova ação de PDI','Há uma nova ação de desenvolvimento vinculada ao seu acompanhamento. Consulte os próximos passos na plataforma.','Acessar PDI'],
 pdiUpdate:['Atualização no PDI','Uma ação de desenvolvimento que você acompanha foi atualizada. Consulte os detalhes na plataforma.','Acessar PDI'],
 meeting:['Nova conversa 1:1 agendada','Uma conversa de acompanhamento foi agendada. Consulte a data e prepare-se para o encontro.','Consultar conversa'],
 meetingUpdate:['Conversa 1:1 reagendada','A data de uma conversa de acompanhamento foi alterada. Confira o novo agendamento.','Consultar conversa'],
 feedback:['Solicitação de feedback','Você recebeu uma solicitação de feedback. Acesse sua conta para participar.','Responder feedback'],
 feedbackAnswer:['Seu feedback recebeu uma resposta','Uma solicitação de feedback que você enviou foi respondida. Consulte a resposta com privacidade.','Consultar resposta'],
 okr:['Novo OKR publicado','Um objetivo foi disponibilizado no seu escopo de acesso. Consulte os resultados-chave e os próximos passos.','Acessar OKRs'],
 okrUpdate:['OKR atualizado','Um objetivo que você acompanha teve seu escopo atualizado. Consulte os detalhes na plataforma.','Acessar OKRs'],
 okrCheck:['Novo check-in de OKR','Há uma atualização de acompanhamento em um objetivo do seu escopo. Consulte o progresso na plataforma.','Ver acompanhamento'],
 post:['Nova publicação na Intranet','Há uma nova publicação na intranet da sua empresa. Acesse para conferir as novidades.','Ver publicação'],
 comment:['Novo comentário na sua publicação','Uma publicação sua recebeu um comentário. Acesse a intranet para acompanhar.','Ver publicação'],
 reaction:['Nova reação à sua publicação','Uma publicação sua recebeu uma reação. Acesse a intranet para acompanhar.','Ver publicação'],
 course:['Novo curso atribuído','Um treinamento foi atribuído a você. Acesse o catálogo para começar sua jornada.','Iniciar treinamento'],
 trail:['Nova trilha atribuída','Uma trilha de aprendizagem foi atribuída a você. Confira as etapas e os conteúdos disponíveis.','Acessar trilha'],
 praise:['Você recebeu um reconhecimento','Há um novo reconhecimento para você na plataforma. Acesse sua conta para conferir.','Ver reconhecimento'],
 evaluation:['Nova avaliação de desempenho','Há uma nova notificação de avaliação de desempenho no seu perfil. Consulte as orientações na plataforma.','Acessar avaliações'],
 evaluationUpdate:['Avaliação de desempenho atualizada','Uma avaliação vinculada ao seu perfil foi atualizada. Consulte a plataforma.','Acessar avaliações'],
 feedbackReceived:['Você recebeu um feedback','Há um novo feedback disponível para você. Consulte o conteúdo em sua conta.','Acessar feedback'],
 feedbackUpdate:['Feedback atualizado','Há uma atualização de feedback no seu perfil. Consulte os detalhes em sua conta.','Acessar feedback'],
 praiseUpdate:['Reconhecimento atualizado','Há uma atualização de reconhecimento no seu perfil. Consulte a plataforma.','Ver reconhecimento'],
 reset:['Recupere seu acesso','Você solicitou a recuperação de acesso. Defina uma nova senha pessoal para voltar à sua jornada.','Definir nova senha'],
};
Object.assign(variants,{okrClosed:['OKR encerrado','Um objetivo que você acompanha foi encerrado. Consulte os resultados autorizados na plataforma.','Consultar OKR'],meetingSharedUpdate:['Conversa 1:1 atualizada','Os combinados ou a pauta de uma conversa foram atualizados. Confira os detalhes na sua conta.','Consultar conversa']});
Object.assign(pages,pageV34);Object.assign(action,actionV34);Object.assign(variants,variantsV34);
const legacy={
 'Intranet':{'Novo comentário na sua publicação':'comment','Nova reação à sua publicação':'reaction'},
 'Rede social':{'Novo comentário na sua publicação':'comment','Nova reação à sua publicação':'reaction'},
 'Catálogo LMS':{'Novo curso atribuído':'course'},'Missões':{'Nova trilha atribuída':'trail'},
 'Elogio':{'Você recebeu um elogio':'praise','Elogio atualizado':'praiseUpdate'},
 'Desempenho':{'Nova avaliação de desempenho':'evaluation','Avaliação de desempenho atualizada':'evaluationUpdate'},
 'Feedback':{'Você recebeu um feedback':'feedbackReceived','Feedback atualizado':'feedbackUpdate'},
 'PDI':{'Nova ação de PDI':'pdi','Ação de PDI atualizada':'pdiUpdate'},
 '1:1':{'Nova conversa 1:1':'meeting','Conversa 1:1 atualizada':'meetingUpdate'},
 'OKR':{'Novo OKR':'okr','OKR atualizado':'okrUpdate'},'Pulse':{'Nova pesquisa de Pulse':'pulse'}
};
export function notificationContent(job){
 const page=Object.hasOwn(pages,job.page)?job.page:'',module=pages[page]||'Notificações';
 let kind=job.kind;
 if(kind==='legacy')kind=Object.hasOwn(legacy,page)&&Object.hasOwn(legacy[page],job.legacyTitle)?legacy[page][job.legacyTitle]:'generic';
 if(kind==='meeting'&&job.label==='Conversa 1:1 reagendada')kind='meetingUpdate';
 let title,body,cta;
 if(kind==='deadline'){
  const late=String(job.label||'').endsWith('prazo vencido');
  title=late?'Prazo vencido':'Prazo próximo';body=late?'Há uma atividade com prazo vencido. Consulte sua conta para verificar as próximas ações.':'Uma atividade tem prazo próximo. Consulte sua conta e organize os próximos passos.';cta=action[page]||'Acessar Learning Academy';
 }else if(Object.hasOwn(variants,kind)){[title,body,cta]=variants[kind]}
 else{title='Você tem uma nova notificação';body='Acesse sua conta para consultar as novidades e as ações disponíveis.';cta=action[page]||'Acessar Learning Academy'}
 if(page==='Pulse Seguro'&&['pulse','pulseFriday'].includes(kind)){title=kind==='pulse'?'Nova pesquisa Pulse Seguro':'Lembrete de Pulse Seguro';body='Uma pesquisa está disponível para você. As respostas são registradas na plataforma conforme as regras de privacidade do módulo.'}
 const due=typeof job.due==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(job.due)&&Number.isFinite(Date.parse(job.due))&&new Date(job.due).toISOString().slice(0,10)===job.due?job.due.split('-').reverse().join('/'):'';
 return {module,title,body,cta,due:due?(page==='1:1'?'Data da conversa: ':'Prazo: ')+due:'',first:plain(job.first).split(/\s+/)[0],note:'Aviso automático. Consulte informações e ações somente após autenticação na plataforma.'};
}
function baseURL(origin){const u=new URL(origin);if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('Origem de e-mail inválida.');return u}
export function notificationPayload(job,origin){
 const base=baseURL(origin),url=new URL('/',base),c=notificationContent(job);
 if(Object.hasOwn(pages,job.page)){url.searchParams.set('view',job.page==='Rede social'?'Intranet':job.page);if(typeof job.target==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(job.target))url.searchParams.set('item',job.target)}
 return makePayload(c,url,base);
}
export function recoveryPayload(message,origin){
 const base=baseURL(origin);if(typeof message.token!=='string'||!/^[a-f0-9]{64}$/.test(message.token))throw Error('Token de recuperação inválido.');
 const url=new URL('/',base);url.hash='reset='+message.token;
 const [title,body,cta]=variants.reset;return makePayload({module:'Segurança de acesso',title,body,cta,due:'',first:'',note:'Link individual, válido por 30 minutos e de uso único. Não compartilhe. Se não solicitou a alteração, ignore este e-mail.'},url,base,'Recuperação de acesso ao Learning Academy');
}
function makePayload(c,url,base,subject='Learning Academy | '+c.title){
 return {subject,text:[c.first?'Olá, '+c.first+'!':'Olá!',c.module,c.title,c.body,c.due,c.cta+': '+url,c.note].filter(Boolean).join('\n\n'),html:render(c,url,base)};
}
function render(c,access,base){return renderEmailV37(c,access,base);}

export function patchV31(src){
 const imp="import {notificationPayload} from './email-notificacoes-v33.mjs';";
 if(src.includes(imp)&&src.includes('return notificationPayload(job,origin);'))return src;
 const start=src.indexOf('export function payload(job,origin){'),end=src.indexOf('\nexport function schema(',start);
 if(start<0||end<0)throw Error('V33: função de notificações incompatível.');
 let next=imp+'\n'+src.slice(0,start)+'export function payload(job,origin){return notificationPayload(job,origin);}\n'+src.slice(end);
 // Metadata is presentation only. Existing keys, recipient checks and scheduler are unchanged.
 const pairs=[['version=\'\',target=entity,priority=10','version=\'\',target=entity,priority=10,legacyTitle=\'\''],['email:active.get(recipient).email,page,label,due:','email:active.get(recipient).email,first:active.get(recipient).name,legacyTitle,page,label,due:'],["due:n.due,target:n.target,priority:4","due:n.due,target:n.target,priority:4,legacyTitle:n.title"]];
 for(const [old,value] of pairs){if(next.split(old).length!==2)throw Error('V33: contrato V31 incompatível.');next=next.replace(old,()=>value)}return next;
}
export function patchRecoveryV33(src){
 const imp="import {recoveryPayload} from './email-notificacoes-v33.mjs'";
 if(src.includes(imp)&&src.includes('recoveryPayload(message,config.origin)'))return src;
 const start=src.indexOf("  const payload=message.kind==='invite'?invitationEmail(message,config.origin):"),end=src.indexOf('\n',start);
 if(start<0||end<0||!src.slice(start,end).includes('Recuperação de acesso ao Learning Academy'))throw Error('V33: contrato de recuperação incompatível.');
 return imp+'\n'+src.slice(0,start)+"  const payload=message.kind==='invite'?invitationEmail(message,config.origin):recoveryPayload(message,config.origin)"+src.slice(end);
}
function install(){
 const files=['notificacoes-v31.mjs','recovery.mjs'];const patches=[patchV31,patchRecoveryV33];
 const outputs=files.map((f,i)=>patches[i](readFileSync(f,'utf8')));for(let i=0;i<files.length;i++)writeFileSync(files[i],outputs[i]);console.log('V33: identidade visual aplicada a notificações e recuperação; gatilhos preservados.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)&&process.argv.includes('--install'))install();
