// Safe storage: works even where localStorage/sessionStorage are blocked or throw (e.g. iOS Quick Look); falls back to memory.
function safeStore(name){let s=null;try{s=window[name];s.setItem('__ff_t','1');s.removeItem('__ff_t');}catch(e){s=null;}
  const m={};const api={removeItem(k){delete m[k];try{if(s)s.removeItem(k);}catch(e){}},persistent:!!s};
  return new Proxy(api,{get(t,k){if(k in api)return api[k];if(typeof k!=='string')return undefined;if(k in m)return m[k];
      try{if(s){const v=s.getItem(k);if(v!==null){m[k]=v;return v;}}}catch(e){}return undefined;},
    set(t,k,v){m[k]=String(v);try{if(s)s.setItem(k,String(v));}catch(e){}return true;}});}
const LS=safeStore('localStorage'),SS=safeStore('sessionStorage');
'use strict';
const TYPES=['truck','dump truck','trailer','loader','excavator','dozer','generator','other'];
const CATS=['Filters','Belts','Hydraulic','Electrical','Hardware','Fluids','Tires','Engine','Other'];
const STATUSES=['in service','in shop','down'];
const $=s=>document.querySelector(s), app=$('#app');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store={get token(){return LS.ff_token},set token(v){LS.ff_token=v},get name(){return LS.ff_name||''},set name(v){LS.ff_name=v}};
const state={q:'',type:'all',status:'all',tab:'notes'};
const sameCI=(a,b)=>String(a??'').trim().toLowerCase()===String(b??'').trim().toLowerCase();
const typeKey=t=>{const s=String(t||'').trim().toLowerCase();if(TYPES.includes(s))return s;const hits=TYPES.filter(x=>x!=='other'&&s.includes(x)).sort((a,b)=>b.length-a.length);return hits[0]||'other';};
const typeImg=t=>{const hit=typeKey(t);return window.FF_PHOTOS?window.FF_PHOTOS[hit.replace(' ','-')]:'/photos/'+hit.replace(' ','-')+'.jpg';};
const fmtDate=d=>d?new Date(d.length===10?d+'T12:00:00':d).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'—';
const fmtTime=d=>new Date(d).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
// status color follows the list role (so renaming keeps the color); custom statuses are blue
const sc=s=>{const r=((LISTS.roles||{}).status||{})[s];return r==='ok'?'in-service':r==='shop'?'in-shop':r==='down'?'down':'custom';};
// ---------- Privacy (App Store 5.1.1) ----------
const PRIVACY_URL=(location.protocol==='http:'||location.protocol==='https:')&&!window.FF_STANDALONE?'/privacy':'https://fleet-files.onrender.com/privacy';
const PRIVACY_LINK=t=>`<a href="${PRIVACY_URL}" target="_blank" rel="noopener">${t||'Privacy Policy'}</a>`;
const UPLOAD_NOTE='<div class="mini upnote" style="margin-top:6px">Photos and files you add are saved to your shop’s records and can be seen by everyone in your shop.</div>';
function toast(m){if(m==null||m===''||m==='billing-gate')return;const t=$('#toast');t.textContent=m;t.hidden=false;clearTimeout(t._t);t._t=setTimeout(()=>t.hidden=true,2200);}

// ---------- DEMO MODE (all data local to this device) ----------
const DEMO_KEY='ff_demo_db';
const DEMO_LOOSE=[{name:'Grease Cartridge',part_number:'FL-GR-14',manufacturer:'Fleetline',category:'Fluids',qty:12,reorder_level:6,bin:'Shelf F1',fits:'Most machines',supplier:'Shop counter'},
 {name:'V-Belt',part_number:'FL-VB-A42',manufacturer:'Fleetline',category:'Belts',qty:1,reorder_level:2,bin:'Peg wall B',fits:'Generators, compressors',supplier:'Shop counter'},
 {name:'Hydraulic Hose 1/2" x 36"',part_number:'FL-HH-0836',manufacturer:'Fleetline',category:'Hydraulic',qty:3,reorder_level:1,bin:'Hose rack',fits:'Loader, excavator',supplier:'Shop counter'},
 {name:'Grade 8 Bolt Kit',part_number:'FL-BK-G8',manufacturer:'Fleetline',category:'Hardware',qty:0,reorder_level:1,bin:'Bin H3',fits:null,supplier:'Shop counter'}];
const DEMO_CHECK=['Walk-around: no leaks, damage, or loose parts','Engine oil level OK','Coolant level OK','Hydraulic / fuel levels OK','Tires / tracks and wheels OK','Lights, horn, and backup alarm work','Brakes and steering work','Seat belt, mirrors, and fire extinguisher OK'];
const isDemo=()=>LS.ff_demo==='1'||!!window.FF_STANDALONE;
async function demoSeed(){return window.FF_SEED?JSON.parse(JSON.stringify(window.FF_SEED)):fetch('/demo-seed.json').then(r=>r.json());}
async function demoDb(){let d=LS[DEMO_KEY];if(d)return JSON.parse(d);const s=await demoSeed();s.next=1000;LS[DEMO_KEY]=JSON.stringify(s);return s;}
function demoSave(d){try{LS[DEMO_KEY]=JSON.stringify(d);}catch(e){throw new Error('Phone storage is full – try a smaller photo or Reset demo');}}
async function demoReset(){LS.removeItem(DEMO_KEY);await demoDb();}
async function demoApi(path,opt){
  const d=await demoDb(),m=(opt.method||'GET'),b=opt.body||{},now=new Date().toISOString(),nid=()=>d.next++;
  const clean=o=>{const r={};for(const k in o)r[k]=o[k]===''||o[k]===undefined?null:o[k];return r;};
  const num=(o,ks)=>{ks.forEach(k=>{if(o[k]!=null)o[k]=Number(o[k]);});return o;};
  const lastSvc=id=>d.service.filter(s=>s.equipment_id===id).map(s=>s.date).sort().pop()||null;
  const low=p=>p.qty!=null&&p.reorder_level!=null&&Number(p.qty)<=Number(p.reorder_level);
  let x;
  if(!d.checklists){d.checklists=[];d.inspections=[];d.equipment.filter(e=>e.is_example).forEach(e=>d.checklists.push({id:nid(),equipment_id:e.id,name:'Daily Pre-Op Inspection',items:DEMO_CHECK.slice(),is_example:1,created_at:now,updated_at:now}));demoSave(d);}
  if(path==='/check')return{ok:true};
  if(m==='DELETE'&&(x=path.match(/^\/(notes|service|inspections)\/(\d+)$/))){const k=x[1],id=+x[2];d[k]=(d[k]||[]).filter(r=>r.id!==id);demoSave(d);return{ok:true};}
  if(m==='PUT'&&(x=path.match(/^\/notes\/(\d+)$/))){const n=(d.notes||[]).find(r=>r.id===+x[1]);if(!n)throw new Error('Not found');const body=String(b.body||'').trim();if(!body)throw new Error('Name and note text required');n.body=body;demoSave(d);return{ok:true};}
  if(m==='PUT'&&(x=path.match(/^\/service\/(\d+)$/))){const s=(d.service||[]).find(r=>r.id===+x[1]);if(!s)throw new Error('Not found');if(!b.date||!String(b.work_done||'').trim())throw new Error('Date and work done required');Object.assign(s,num({...s,...clean(b),id:s.id},['meter','cost']));demoSave(d);return{ok:true};}
  if(path==='/me')return DEMO_ME;
  if(path==='/logout')return{ok:true};
  if(path==='/config')return{support_email:null};
  if(path==='/support'||path.startsWith('/support/')){if(!d.support)d.support=[];
    if(m==='GET')return{requests:d.support.slice().reverse()};
    if(m==='DELETE'){const id=+path.split('/')[2];d.support=d.support.filter(r=>r.id!==id);demoSave(d);return{ok:true};}
    const message=String(b.message||'').trim();if(message.length<2)throw new Error('Enter a message');
    d.support.push({id:nid(),name:String(b.name||'').trim()||null,contact:String(b.contact||'').trim()||null,message:message.slice(0,2000),created_at:now});demoSave(d);return{ok:true};}
  if(path.startsWith('/people')||path==='/permissions'){
    const L={eq_add:'Add equipment',eq_delete:'Delete equipment',parts_add:'Add parts (shop + machine)',parts_delete:'Delete parts (shop + machine)',todo_add:'Add to-dos',todo_delete:'Delete to-dos',pri_add:'Add priority items',pri_delete:'Delete priority items',records_add:'Add notes, service records, checklists, inspections & manuals',records_delete:'Delete notes, service records, checklists, inspections & manuals',lists_edit:'Edit chip lists (types, categories, status…)'};
    if(!d.people){d.people=[{id:1,name:'Demo User',role:'admin',is_owner:true},{id:2,name:'Example Mechanic',role:'member',is_owner:false}];d.mperms={eq_add:false,eq_delete:false,parts_add:true,parts_delete:true,todo_add:false,todo_delete:false,pri_add:false,pri_delete:false,records_add:true,records_delete:false,lists_edit:false};}
    const pid=+path.split('/')[2],u=d.people.find(p=>p.id===pid),na=()=>d.people.filter(p=>p.role==='admin').length;
    if(path==='/permissions'){Object.assign(d.mperms,b);demoSave(d);return{member_perms:d.mperms};}
    if(path==='/people'&&m==='GET')return{people:d.people,member_perms:d.mperms,labels:L};
    if(path==='/people'){if(!b.name)throw new Error('Enter a name');if(d.people.some(p=>p.name.toLowerCase()===b.name.toLowerCase()))throw new Error('Someone already has that name');d.people.push({id:nid(),name:b.name,role:b.role,is_owner:false});demoSave(d);return{ok:true};}
    if(!u)throw new Error('Not found');
    if(m==='DELETE'){if(u.is_owner)throw new Error('The owner can’t be removed');if(u.role==='admin'&&na()<=1)throw new Error('You need at least one admin');d.people=d.people.filter(p=>p!==u);demoSave(d);return{ok:true};}
    if(b.role&&b.role!==u.role){if(u.role==='admin'&&na()<=1)throw new Error('You need at least one admin');u.role=b.role;}demoSave(d);return{ok:true};}
  if(!d.loose){d.loose=DEMO_LOOSE.map(p=>({...p,id:nid(),notes:'On the shop shelf. Reorder at the low mark.',photo:null,is_example:1,created_at:now,updated_at:now}));demoSave(d);}
  if(!d.lists){d.lists={type:TYPES.slice(),category:CATS.slice()};
    const seen=(k,v)=>{if(v&&!d.lists[k].some(o=>o.toLowerCase()===String(v).toLowerCase()))d.lists[k].push(v);};
    d.equipment.forEach(e=>seen('type',e.type));(d.loose||[]).forEach(p=>seen('category',p.category));demoSave(d);}
  if(!d.lists.status){d.lists.status=STATUSES.slice();d.lists.stock=STOCKS.slice();d.lists.roles={status:{'in service':'ok','in shop':'shop','down':'down'},stock:{'In stock':'in','Low stock':'low','Out of stock':'out'}};
    d.equipment.forEach(e=>{if(e.status&&!d.lists.status.some(o=>o.toLowerCase()===e.status.toLowerCase()))d.lists.status.push(e.status);});demoSave(d);}
  if(!d.todos)d.todos=[];
  if(!d.lists.todo_status){d.lists.todo_status=['Open','In progress','Done'];d.lists.priority=['High','Normal','Low'];
    d.lists.roles.todo_status={'Open':'open','In progress':'doing','Done':'done'};d.lists.roles.priority={'High':'high','Normal':'normal','Low':'low'};demoSave(d);}
  if(!d.lists.pri_status){d.lists.pri_status=['Open','In progress','Done'];d.lists.pri_category=['Safety','Breakdown','Parts needed','Other'];d.lists.roles.pri_status={'Open':'open','In progress':'doing','Done':'done'};demoSave(d);}
  {const L=d.lists,has=(k,v)=>L[k].find(o=>o.toLowerCase()===String(v).trim().toLowerCase()),add=(k,v)=>{v=String(v||'').trim();if(v&&!has(k,v)){L[k].push(v);return true;}return false;};
   const rec=k=>k==='type'||k==='status'?[d.equipment,k]:k==='todo_status'?[d.todos,'status']:k==='priority'?[d.todos,'priority']:k==='pri_status'?[d.pitems||[],'status']:k==='pri_category'?[d.pitems||[],'category']:[d.loose||[],k],R=L.roles;
   const rv=(k,r)=>Object.keys(R[k]||{}).find(v=>R[k][v]===r&&L[k].includes(v));
   const use=(k,v)=>{const hit=has(k,v);return hit||String(v||'').trim();};
   if((m==='POST'||m==='PUT')&&/^\/equipment(\/\d+)?$/.test(path)){b.type=use('type',b.type);b.status=use('status',b.status);add('type',b.type);add('status',b.status);}
   if((m==='POST'||m==='PUT')&&/^\/loose(\/\d+)?$/.test(path)){b.category=use('category',b.category);b.stock=use('stock',b.stock);add('category',b.category);add('stock',b.stock);}
   if(x=path.match(/^\/todos(?:\/(\d+))?(\/done)?$/)){const id=x[1]&&+x[1],t=id&&d.todos.find(o=>o.id===id);if(id&&!t)throw new Error('Not found');
     const eqn=o=>{const e=d.equipment.find(e=>e.id===+o.equipment_id);return{...o,equipment_name:e?e.name:null,equipment_unit:e?e.unit:null};};
     const doneV=rv('todo_status','done')||'Done',openV=rv('todo_status','open')||L.todo_status[0];
     if(x[2]){t.status=b.done?doneV:openV;add('todo_status',t.status);t.done_at=b.done?now:null;t.updated_at=now;demoSave(d);return{ok:true,status:t.status};}
     if(m==='GET')return id?eqn(t):d.todos.map(eqn).sort((p,q)=>q.created_at.localeCompare(p.created_at));
     if(m==='DELETE'){d.todos=d.todos.filter(o=>o.id!==id);demoSave(d);return{ok:true};}
     const title=String(b.title||'').trim();if(!title)throw new Error('Title is required');
     const v={title,notes:b.notes||null,status:String(b.status||'').trim()||openV,priority:String(b.priority||'').trim()||rv('priority','normal')||L.priority[0],equipment_id:b.equipment_id?+b.equipment_id:null,due_date:b.due_date||null,updated_at:now};
     add('todo_status',v.status);add('priority',v.priority);const dn=v.status.toLowerCase()===doneV.toLowerCase();
     if(m==='POST'){const o={id:nid(),...v,author:b.author||null,done_at:dn?now:null,created_at:now};d.todos.push(o);demoSave(d);return{id:o.id};}
     Object.assign(t,v,{done_at:dn?(t.done_at||now):null});demoSave(d);return{ok:true};}
   if(x=path.match(/^\/priority(?:\/(\d+))?(\/done)?$/)){if(!d.pitems)d.pitems=[];const id=x[1]&&+x[1],t=id&&d.pitems.find(o=>o.id===id);if(id&&!t)throw new Error('Not found');
     const eqn=o=>{const e=d.equipment.find(e=>e.id===+o.equipment_id);return{...o,equipment_name:e?e.name:null,equipment_unit:e?e.unit:null};};
     const doneV=rv('pri_status','done')||'Done',openV=rv('pri_status','open')||L.pri_status[0];
     if(x[2]){t.status=b.done?doneV:openV;add('pri_status',t.status);t.done_at=b.done?now:null;t.updated_at=now;demoSave(d);return{ok:true,status:t.status};}
     if(m==='GET')return id?eqn(t):d.pitems.map(eqn).sort((p,q)=>q.created_at.localeCompare(p.created_at));
     if(m==='DELETE'){d.pitems=d.pitems.filter(o=>o.id!==id);demoSave(d);return{ok:true};}
     const title=String(b.title||'').trim();if(!title)throw new Error('Title is required');
     const v={title,notes:b.notes||null,status:String(b.status||'').trim()||openV,category:String(b.category||'').trim()||null,equipment_id:b.equipment_id?+b.equipment_id:null,due_date:b.due_date||null,updated_at:now};
     add('pri_status',v.status);if(v.category)add('pri_category',v.category);const dn=v.status.toLowerCase()===doneV.toLowerCase();
     if(m==='POST'){const o={id:nid(),...v,author:b.author||null,done_at:dn?now:null,created_at:now};d.pitems.push(o);demoSave(d);return{id:o.id};}
     Object.assign(t,v,{done_at:dn?(t.done_at||now):null});demoSave(d);return{ok:true};}
   if(path==='/lists')return{type:L.type.slice(),category:L.category.slice(),status:L.status.slice(),stock:L.stock.slice(),todo_status:L.todo_status.slice(),priority:L.priority.slice(),pri_status:L.pri_status.slice(),pri_category:L.pri_category.slice(),roles:JSON.parse(JSON.stringify(R))};
   if(x=path.match(/^\/lists\/(type|category|status|stock|todo_status|priority|pri_status|pri_category)(\/usage|\/order)?(?:\?(.*))?$/)){const k=x[1],q=new URLSearchParams(x[3]||''),[arr,col]=rec(k);
     const uses=v=>arr.filter(r=>r[col]&&r[col].toLowerCase()===String(v).toLowerCase());
     if(x[2]==='/usage')return{count:uses(q.get('value')||'').length};
     if(x[2]==='/order'){const vs=(b.values||[]).filter(v=>L[k].includes(v));L[k]=vs.concat(L[k].filter(v=>!vs.includes(v)));demoSave(d);return{ok:true};}
     if(m==='POST'){const v=String(b.value||'').trim();if(!v)throw new Error('Enter a name');if(!add(k,v))throw new Error(`“${v}” is already in the list`);demoSave(d);return{ok:true};}
     if(m==='PUT'){const from=b.from,to=String(b.to||'').trim(),i=L[k].indexOf(from);if(i<0)throw new Error('Not found');if(!to)throw new Error('Enter a name');
       const o=has(k,to),merged=!!(o&&o!==from);if(merged)L[k].splice(i,1);else L[k][i]=to;if(R[k]&&R[k][from]){if(!merged)R[k][to]=R[k][from];delete R[k][from];}uses(from).forEach(r=>{r[col]=merged?o:to;r.updated_at=now;});demoSave(d);return{ok:true,merged};}
     if(m==='DELETE'){const v=q.get('value'),i=L[k].findIndex(o=>o.toLowerCase()===String(v).toLowerCase());let rep=(q.get('replace')||'').trim()||null;if(i<0)throw new Error('Not found');
       if(['status','todo_status','priority','pri_status'].includes(k)){if(L[k].length<2)throw new Error('Keep at least one');if(!rep)rep=L[k].find((o,j)=>j!==i);}
       if(R[k])delete R[k][L[k][i]];L[k].splice(i,1);uses(v).forEach(r=>{r[col]=rep;r.updated_at=now;});if(rep)add(k,rep);demoSave(d);return{ok:true};}}}
  if(x=path.match(/^\/equipment\/(\d+)\/checklists$/)){const id=+x[1];
    if(m==='GET')return d.checklists.filter(c=>c.equipment_id===id).map(c=>{const ins=d.inspections.filter(i=>i.checklist_id===c.id);return{...c,inspection_count:ins.length,last_done:ins.map(i=>i.created_at).sort().pop()||null};}).sort((p,q)=>p.is_example-q.is_example||p.name.localeCompare(q.name));
    if(!b.name)throw new Error('Checklist name is required');const c={id:nid(),equipment_id:id,name:b.name,items:b.items||[],is_example:0,created_at:now,updated_at:now};d.checklists.push(c);demoSave(d);return{id:c.id};}
  if(x=path.match(/^\/checklists\/(\d+)$/)){const id=+x[1],i=d.checklists.findIndex(c=>c.id===id);if(i<0)throw new Error('Not found');
    if(m==='GET')return d.checklists[i];
    if(m==='PUT'){if(!b.name)throw new Error('Checklist name is required');Object.assign(d.checklists[i],{name:b.name,items:b.items||[],updated_at:now});demoSave(d);return{ok:true};}
    if(m==='DELETE'){d.checklists.splice(i,1);d.inspections=d.inspections.filter(r=>r.checklist_id!==id);demoSave(d);return{ok:true};}}
  if(x=path.match(/^\/checklists\/(\d+)\/inspections$/)){const id=+x[1],c=d.checklists.find(c=>c.id===id);if(!c)throw new Error('Not found');
    if(m==='GET')return d.inspections.filter(r=>r.checklist_id===id).sort((p,q)=>q.created_at.localeCompare(p.created_at));
    const r={id:nid(),checklist_id:id,equipment_id:c.equipment_id,checklist_name:c.name,performed_by:b.performed_by,date:b.date,meter:b.meter===''||b.meter==null?null:+b.meter,results:b.results,pass_count:b.results.filter(r=>r.result==='pass').length,fail_count:b.results.filter(r=>r.result==='fail').length,notes:b.notes||null,created_at:now};
    d.inspections.push(r);demoSave(d);return{id:r.id};}
  if(x=path.match(/^\/inspections\/(\d+)$/)){d.inspections=d.inspections.filter(r=>r.id!==+x[1]);demoSave(d);return{ok:true};}
  if(!d.docs)d.docs=[];
  if(x=path.match(/^\/equipment\/(\d+)\/docs$/)){const id=+x[1];
    if(m==='GET')return d.docs.filter(doc=>doc.equipment_id===id);
    if(!String(b.title||'').trim())throw new Error('Title is required');
    if(!b.data)throw new Error('No file received');
    const doc={id:nid(),equipment_id:id,title:String(b.title).trim(),filename:b.filename||'file',mime:b.mime||'application/octet-stream',size:b.size||0,uploaded_by:b.uploaded_by||store.name||null,data:b.data,created_at:now,updated_at:now};
    d.docs.push(doc);demoSave(d);return{id:doc.id};}
  if(x=path.match(/^\/docs\/(\d+)$/)){const id=+x[1],i=(d.docs||[]).findIndex(doc=>doc.id===id);if(i<0)throw new Error('Not found');
    if(m==='PUT'){if(!String(b.title||'').trim())throw new Error('Title is required');d.docs[i].title=String(b.title).trim();d.docs[i].updated_at=now;demoSave(d);return{ok:true};}
    if(m==='DELETE'){d.docs.splice(i,1);demoSave(d);return{ok:true};}}
  if(path==='/equipment'&&m==='GET')return d.equipment.map(e=>({...e,photo:undefined,photo_src:e.photo,has_photo:!!e.photo,last_service:lastSvc(e.id),note_count:d.notes.filter(n=>n.equipment_id===e.id).length,low_parts:d.parts.filter(p=>p.equipment_id===e.id&&low(p)).length})).sort((p,q)=>p.is_example-q.is_example||p.name.localeCompare(q.name));
  if(path==='/equipment'&&m==='POST'){if(!b.name)throw new Error('Name is required');const e=num({...clean(b),id:nid(),is_example:0,created_at:now,updated_at:now},['meter','year']);d.equipment.push(e);demoSave(d);return{id:e.id};}
  if(x=path.match(/^\/equipment\/(\d+)$/)){const id=+x[1],i=d.equipment.findIndex(e=>e.id===id);if(i<0)throw new Error('Not found');
    if(m==='GET')return{...d.equipment[i],last_service:lastSvc(id)};
    if(m==='PUT'){if(!b.name)throw new Error('Name is required');d.equipment[i]=num({...d.equipment[i],...clean(b),id,updated_at:now},['meter','year']);demoSave(d);return{ok:true};}
    if(m==='DELETE'){d.equipment.splice(i,1);['notes','service','parts','checklists','inspections','docs'].forEach(k=>d[k]=(d[k]||[]).filter(r=>r.equipment_id!==id));(d.todos||[]).forEach(t=>{if(t.equipment_id===id)t.equipment_id=null;});(d.pitems||[]).forEach(t=>{if(t.equipment_id===id)t.equipment_id=null;});demoSave(d);return{ok:true};}}
  if(x=path.match(/^\/equipment\/(\d+)\/photo$/)){const e=d.equipment.find(e=>e.id===+x[1]);e.photo=b.photo||null;e.updated_at=now;demoSave(d);return{ok:true};}
  if(x=path.match(/^\/equipment\/(\d+)\/(notes|service|parts)$/)){const id=+x[1],k=x[2];
    if(m==='GET'){if(k==='notes')return d.notes.filter(n=>n.equipment_id===id).sort((p,q)=>q.created_at.localeCompare(p.created_at));
      if(k==='service')return d.service.filter(n=>n.equipment_id===id).sort((p,q)=>q.date.localeCompare(p.date)||q.id-p.id);
      return d.parts.filter(n=>n.equipment_id===id).map(p=>({...p,photo:undefined,photo_src:p.photo,has_photo:!!p.photo})).sort((p,q)=>p.name.localeCompare(q.name));}
    if(k==='notes'){if(!b.author||!b.body)throw new Error('Name and note text required');d.notes.push({id:nid(),equipment_id:id,author:b.author,body:b.body,created_at:now});}
    if(k==='service'){if(!b.date||!b.work_done)throw new Error('Date and work done required');d.service.push(num({...clean(b),id:nid(),equipment_id:id,created_at:now},['meter','cost']));}
    if(k==='parts'){if(!b.name)throw new Error('Part name is required');d.parts.push(num({...clean(b),id:nid(),equipment_id:id,is_example:0,created_at:now,updated_at:now},['qty','reorder_level','price']));}
    demoSave(d);return{id:d.next-1};}
  if(path==='/loose'){if(m==='GET')return d.loose.map(p=>({...p,photo:undefined,photo_src:p.photo,has_photo:!!p.photo})).sort((p,q)=>p.is_example-q.is_example||p.name.localeCompare(q.name));
    if(!b.name)throw new Error('Part name is required');const p=num({...clean(b),id:nid(),is_example:0,created_at:now,updated_at:now},['qty','reorder_level']);d.loose.push(p);demoSave(d);return{id:p.id};}
  if(x=path.match(/^\/loose\/(\d+)(\/qty)?$/)){const id=+x[1],i=d.loose.findIndex(p=>p.id===id);if(i<0)throw new Error('Not found');const p=d.loose[i];
    if(x[2]){p.qty=Math.max(0,(Number(p.qty)||0)+(Number(b.delta)||0));p.updated_at=now;demoSave(d);return{qty:p.qty};}
    if(m==='GET')return p;
    if(m==='PUT'){if(!b.name)throw new Error('Part name is required');d.loose[i]=num({...p,...clean(b),id,updated_at:now},['qty','reorder_level']);demoSave(d);return{ok:true};}
    if(m==='DELETE'){d.loose.splice(i,1);demoSave(d);return{ok:true};}}
  if(path==='/parts'&&m==='GET')return d.parts.map(p=>{const e=d.equipment.find(e=>e.id===p.equipment_id)||{};return{...p,photo:undefined,equipment_name:e.name,equipment_unit:e.unit};}).sort((p,q)=>p.name.localeCompare(q.name));
  if(x=path.match(/^\/parts\/(\d+)$/)){const id=+x[1],i=d.parts.findIndex(p=>p.id===id);if(i<0)throw new Error('Not found');
    if(m==='GET')return d.parts[i];
    if(m==='PUT'){if(!b.name)throw new Error('Part name is required');d.parts[i]=num({...d.parts[i],...clean(b),id,updated_at:now},['qty','reorder_level','price']);demoSave(d);return{ok:true};}
    if(m==='DELETE'){d.parts.splice(i,1);demoSave(d);return{ok:true};}}
  throw new Error('Not available in demo');
}
function demoBanner(){let bn=$('#demobar');document.body.classList.toggle('demo',isDemo());if(!isDemo()){if(bn)bn.remove();return;}
  if(!bn){bn=document.createElement('div');bn.id='demobar';$('#top').after(bn);}
  bn.innerHTML=`<span>DEMO MODE · ${LS.persistent?'saved on this device only':'changes not saved (preview mode)'}</span><button id="dreset">Reset demo</button>${window.FF_STANDALONE?'':'<button id="dexit">Exit</button>'}`;
  $('#dreset').onclick=resetDemo;if($('#dexit'))$('#dexit').onclick=exitDemo;}
function resetDemo(){modal(`<h2>Reset demo?</h2><p>All demo changes on this device will be erased and the sample shop records restored.</p><div class="row" style="margin-top:12px"><button class="btn" id="x">Cancel</button><button class="btn danger" id="y">Reset Demo</button></div>`);
  $('#x').onclick=close;$('#y').onclick=async()=>{await demoReset();close();toast('Demo reset');location.hash='';route();};}
function exitDemo(){LS.removeItem('ff_demo');close();demoBanner();location.hash='';route();}
function scrollPageTop(){
  try{window.scrollTo({top:0,left:0,behavior:'instant'});}catch(e){window.scrollTo(0,0);}
  const root=document.scrollingElement;if(root){root.scrollTop=0;root.scrollLeft=0;}
  document.documentElement.scrollTop=0;document.body.scrollTop=0;
  document.querySelectorAll('main,#app').forEach(el=>{el.scrollTop=0;el.scrollLeft=0;});
  document.querySelectorAll('*').forEach(el=>{
    if(el.scrollTop>0&&/auto|scroll/.test(getComputedStyle(el).overflowY))el.scrollTop=0;
  });
}
async function startDemo(){
  LS.ff_demo='1';if(!store.name)store.name='Demo User';await demoDb();route();
  scrollPageTop();
  requestAnimationFrame(()=>{scrollPageTop();requestAnimationFrame(scrollPageTop);});
}

function isNative(){try{const C=window.Capacitor;return !!(C&&typeof C.isNativePlatform==='function'&&C.isNativePlatform());}catch(e){return false;}}
function apiOrigin(){if(!isNative())return '';return String(window.FF_API_BASE||'https://fleet-files.onrender.com').replace(/\/$/,'');}
function mediaUrl(p){return apiOrigin()+p;}
function photoPath(kind,id,updated){return mediaUrl('/api/'+kind+'/'+id+'/photo?v='+encodeURIComponent(updated||''));}
function isPolicyUrl(href){try{const u=new URL(href,location.origin);const p=u.pathname.replace(/\/$/,'')||'/';return p==='/privacy'||p==='/privacy.html'||p==='/privacy-policy';}catch(e){return false;}}
const DEV_EMAIL='rboettner15@gmail.com';
function nativePlugin(name){try{const C=window.Capacitor;if(!isNative()||!C||!C.Plugins)return null;return C.Plugins[name]||null;}catch(e){return null;}}
function cacheGet(path){try{const v=LS['ff_cache:'+path];return v?JSON.parse(v):null;}catch(e){return null;}}
function cacheSet(path,j){try{const s=JSON.stringify(j);if(s.length>150000)return;LS['ff_cache:'+path]=s;}catch(e){}}
async function openExternal(url){
  if(!url)return;
  if(/^data:/i.test(url)){window.open(url,'_blank');return;}
  const abs=/^https?:/i.test(url)?url:(apiOrigin()||location.origin)+url;
  const B=nativePlugin('Browser');
  if(B){try{await B.open({url:abs});return;}catch(e){}}
  window.open(abs,'_blank','noopener');
}
async function openDemoDoc(e,d){
  if(!isNative()){openExternal(d.data);return;}
  const mime=d.mime||((String(d.data||'').match(/^data:([^;,]+)/)||[])[1]||'');
  let view='<p class="mini">This file can’t be previewed here. Use Share to open it in another app.</p>';
  if(/^image\//i.test(mime))view=`<img class="hero" alt="" src="${d.data}">`;
  else if(/pdf/i.test(mime)||/\.pdf$/i.test(d.filename||''))view=`<iframe title="${esc(d.title)}" src="${d.data}" style="width:100%;height:60vh;border:0;background:#fff"></iframe>`;
  modal(`<h2>${esc(d.title)}</h2><div class="mini">${esc(d.filename||'')}</div>${view}<button class="btn block" id="sh" type="button" style="margin-top:10px">Share</button><button class="btn block" id="x" type="button" style="margin-top:10px">Close</button>`);
  $('#x').onclick=()=>docSheet(e,d);
  $('#sh').onclick=async()=>{try{
    const blob=await(await fetch(d.data)).blob();
    const file=new File([blob],d.filename||'document',{type:mime||blob.type||'application/octet-stream'});
    if(navigator.canShare&&navigator.canShare({files:[file]})){await navigator.share({files:[file],title:d.title});return;}
    await shareText(d.title,d.title);
  }catch(x){if(x&&x.name==='AbortError')return;toast((x&&x.message)||'Could not share');}};
}
function shrinkDataUrl(url){return new Promise((res,rej)=>{const i=new Image();i.onload=()=>{const k=Math.min(1,1280/Math.max(i.width||1,i.height||1));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(i.width*k));c.height=Math.max(1,Math.round(i.height*k));c.getContext('2d').drawImage(i,0,0,c.width,c.height);res(c.toDataURL('image/jpeg',0.72));};i.onerror=()=>rej(new Error('Could not read photo'));i.src=url;});}
async function choosePhoto(){
  const Cam=nativePlugin('Camera');
  if(!Cam)return null;
  const photo=await Cam.getPhoto({quality:72,width:1280,height:1280,resultType:'dataUrl',source:'PROMPT',correctOrientation:true,promptLabelHeader:'Add a photo',promptLabelPhoto:'Photo Library',promptLabelPicture:'Take Photo'});
  if(!photo||!photo.dataUrl)throw new Error('No photo');
  return shrinkDataUrl(photo.dataUrl);
}
function watchPhoto(input,apply){
  if(!input)return;
  input.addEventListener('click',async ev=>{
    if(!isNative()||!nativePlugin('Camera'))return;
    ev.preventDefault();
    try{const photo=await choosePhoto();if(photo)await apply(photo);}catch(e){const m=String(e&&(e.message||e)||'');if(!/cancel|dismiss/i.test(m))toast(m||'Could not read photo');}
  });
  input.onchange=async ev=>{const f=ev.target.files&&ev.target.files[0];ev.target.value='';if(!f)return;try{await apply(await shrink(f));}catch(e){toast((e&&e.message)||'Could not read photo');}};
}
async function shareText(title,text){
  const S=nativePlugin('Share');
  if(S){await S.share({title,text,dialogTitle:title});return;}
  if(navigator.share){await navigator.share({title,text});return;}
  throw new Error('Sharing is not available on this device');
}
async function syncPriorityReminder(items,ask){
  const N=nativePlugin('LocalNotifications');
  if(!N)return false;
  const want=LS.ff_pri_remind==='1';
  if(!want){try{await N.cancel({notifications:[{id:4101}]});}catch(e){}return false;}
  let perm;try{perm=await N.checkPermissions();}catch(e){perm=null;}
  if(ask&&(!perm||perm.display!=='granted')){try{perm=await N.requestPermissions();}catch(e){return false;}}
  if(!perm||perm.display!=='granted')return false;
  try{await N.cancel({notifications:[{id:4101}]});}catch(e){}
  const open=(items||[]).filter(t=>!piDone(t));
  if(!open.length)return true;
  const overdue=open.filter(t=>t.due_date&&t.due_date<today()).length;
  await N.schedule({notifications:[{id:4101,title:'Fleet Files priority',body:overdue?(overdue+' overdue · '+open.length+' open'):(open.length+' open priority item'+(open.length===1?'':'s')),schedule:{on:{hour:7,minute:0},repeats:true,allowWhileIdle:true}}]});
  return true;
}
async function bootNative(){
  if(!isNative())return;
  const Bar=nativePlugin('StatusBar');
  try{if(Bar){await Bar.setStyle({style:'LIGHT'});if(Bar.setOverlaysWebView)await Bar.setOverlaysWebView({overlay:true});}}catch(e){}
  const Spl=nativePlugin('SplashScreen');
  try{if(Spl)await Spl.hide();}catch(e){}
  document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[href]');if(!a)return;const href=a.getAttribute('href')||'';if(!/^https?:/i.test(href)&&!isPolicyUrl(href)&&!/^\/api\/docs\//.test(href))return;e.preventDefault();openExternal(isPolicyUrl(href)?new URL(href,location.origin).href:a.href);},true);
  bootBilling();
}
let billingListening=false;
let planTitle='Fleet Files Shop';
let planAmount='$49.99';
let planIntroEligible=false;
let planProductId='com.fleetfiles.shop.monthly';
let meReady=false,trialEndShown=false,closingGate=false;
/*FFPLAN*/
function ffStatus(shop){return (shop&&shop.billing_status)||'none';}
function ffTrialDays(shop, nowMs){
  if(!shop||!(shop.is_trial===true||shop.is_trial===1)||!shop.expires_at)return null;
  const end=new Date(shop.expires_at).getTime();
  if(!isFinite(end))return null;
  const ms=end-(nowMs==null?Date.now():nowMs);
  if(ms<=0)return 0;
  return Math.ceil(ms/86400000);
}
function ffDayPhrase(n){return n+' day'+(n===1?'':'s')+' left';}
function ffGated(shop, demo, enforced){
  if(demo)return false;
  if(shop&&(shop.billing_exempt||Number(shop.id)===1))return false;
  if(!enforced)return false;
  const s=ffStatus(shop);
  return s!=='trial'&&s!=='active'&&s!=='grace';
}
const FF_WEB_LINE='Subscriptions are purchased in the Fleet Files iPhone app.';
const FF_GETS='Full Fleet Files for your whole shop: equipment, parts, inspections, service records and team access';
const FF_GATE_LINE='Your shop needs an active subscription to keep using Fleet Files.';
const FF_PRICE='$49.99';
function ffStatusLine(shop, nowMs){
  const s=ffStatus(shop);
  if(shop&&shop.billing_exempt&&s!=='trial'&&s!=='active'&&s!=='grace')return 'Included';
  const label={none:'No subscription',trial:'Free trial',active:'Active',grace:'Billing grace period',expired:'Expired',revoked:'Revoked'}[s]||'No subscription';
  if(s==='trial'){const d=ffTrialDays(shop, nowMs);if(d==null)return label;return label+' · '+ffDayPhrase(d);}
  return label;
}
function ffPrimaryLabel(price, eligible){return eligible?'Start 1-month free trial':'Subscribe · '+price+'/month';}
function ffTrialOffer(price, eligible){return eligible?('1 month free for new subscribers, then '+price+' per month'):'';}
function ffDisclosure(price, eligible){
  const tail=' Payment is charged to your Apple ID. It renews automatically unless cancelled at least 24 hours before the end of the current period. Manage or cancel in Settings > Apple ID > Subscriptions.';
  if(eligible)return 'Fleet Files Shop – monthly subscription, '+price+'/month after a 1-month free trial.'+tail;
  return 'Fleet Files Shop – monthly subscription, '+price+'/month.'+tail;
}
function ffBanner(shop, opt){
  opt=opt||{};
  if(opt.demo){
    if(!opt.native)return {show:true, text:FF_WEB_LINE, action:'demo'};
    return {show:true, text:'Not subscribed · Subscribe', action:'demo'};
  }
  const s=ffStatus(shop);
  if(s==='active'||s==='grace')return {show:false, text:'', action:''};
  if(!opt.native)return {show:true, text:FF_WEB_LINE, action:'web'};
  if(s==='trial'){
    const d=ffTrialDays(shop, opt.now);
    return {show:true, text:d==null?'Free trial · Subscribe':'Free trial · '+ffDayPhrase(d)+' · Subscribe', action:'paywall'};
  }
  if(shop&&shop.billing_exempt)return {show:true, text:'Included · Subscribe', action:'paywall'};
  return {show:true, text:'Not subscribed · Subscribe', action:'paywall'};
}
function ffCard(shop, opt){
  opt=opt||{};
  const demo=!!opt.demo, native=!!opt.native, price=opt.price||FF_PRICE;
  return {
    show:true,
    status:demo?'No subscription':ffStatusLine(shop, opt.now),
    buttons:native||demo,
    webText:native?'':FF_WEB_LINE,
    primary:ffPrimaryLabel(price, !!(opt.eligible&&native&&!demo)),
    gated:ffGated(shop, demo, !!opt.enforced),
  };
}
/*FFPLAN_END*/
function currentPlanShop(){if(isDemo())return null;return (ME&&ME.shop)||null;}
function shopGated(){
  if(isDemo())return false;
  const shop=ME&&ME.shop;
  if(!shop||shop.billing_exempt)return false;
  return !!shop.subscribe_prompt;
}
function gateErr(e){return !!(e&&(e.billingGate||e.message==='billing-gate'));}
async function submitAndFinish(tx){
  if(!tx||!tx.jws||tx.cancelled||tx.pending||!store.token)return;
  const j=await api('/billing/transaction',{method:'POST',body:{signedTransaction:tx.jws}});
  if(j&&j.shop){ME=ME||{};ME.shop=Object.assign({},ME.shop||{},j.shop);try{LS.ff_me=JSON.stringify(ME);}catch(e){}}
  const P=nativePlugin('FleetBilling');
  if(P&&tx.transactionId)await P.finish({transactionId:String(tx.transactionId)});
}
async function bootBilling(){
  if(!isNative()||isDemo()||billingListening)return;
  const P=nativePlugin('FleetBilling');
  if(!P||typeof P.addListener!=='function')return;
  billingListening=true;
  try{await P.addListener('transactionUpdated',tx=>{submitAndFinish(tx).catch(()=>{});});}catch(e){billingListening=false;}
}
async function refreshPlanPrice(){
  if(!isNative()||isDemo())return;
  const P=nativePlugin('FleetBilling');
  try{const r=await fetch(apiOrigin()+'/api/config',{credentials:'include'});const j=await r.json();if(j&&j.product_id)planProductId=j.product_id;}catch(e){}
  if(!P)return;
  try{
    const p=await P.getProduct({productId:planProductId});
    if(p&&p.displayName)planTitle=p.displayName;
    if(p&&p.displayPrice)planAmount=p.displayPrice;
    planIntroEligible=!!(p&&p.eligibleForIntroOffer===true);
  }catch(e){planIntroEligible=false;}
  const sub=$('#planSub'),pay=$('#sub'),gate=$('#gateSub');
  const label=ffPrimaryLabel(planAmount, planIntroEligible);
  if(sub)sub.textContent=label;
  if(pay)pay.textContent=label;
  if(gate)gate.textContent=label;
  const payStatus=$('#paystatus');if(payStatus)payStatus.textContent='Status: '+ffStatusLine(currentPlanShop());
  const planStatus=$('#planstatus');if(planStatus)planStatus.textContent=ffStatusLine(currentPlanShop());
  const title=$('#paytitle');if(title)title.textContent=planTitle;
  const offer=ffTrialOffer(planAmount, planIntroEligible);
  let trial=$('#paytrial');
  if(offer){if(!trial){const h=$('#paymonthly');if(h){trial=document.createElement('p');trial.id='paytrial';h.insertAdjacentElement('afterend',trial);}}if(trial)trial.textContent=offer;}
  else if(trial)trial.remove();
  const disc=$('#paydisc');if(disc)disc.textContent=ffDisclosure(planAmount, planIntroEligible);
}
function billingMissing(){if(isNative())toast('Update iOS to subscribe');}
async function refreshBillingMe(){
  if(isDemo()||!store.token)return;
  try{const me=await api('/me');if(me&&me.shop){ME=me;if(me.user&&me.user.name)store.name=me.user.name;try{LS.ff_me=JSON.stringify(ME);}catch(e){}}}catch(e){}
}
async function manageSubs(){
  const P=nativePlugin('FleetBilling');
  if(!P)return billingMissing();
  try{await P.manage();}catch(e){toast((e&&e.message)||'Could not open subscriptions');}
}
async function restorePurchases(){
  const P=nativePlugin('FleetBilling');
  if(!P)return billingMissing();
  try{const res=await P.restore();const list=(res&&res.transactions)||[];
    for(const tx of list)await submitAndFinish(tx);
    toast(list.length?'Purchases restored':'No purchases to restore');
    if(!shopGated()){document.body.classList.remove('billing-gate');close();route();}
    else{const st=$('#planstatus');if(st)st.textContent=ffStatusLine(currentPlanShop());}
  }catch(e){if(!gateErr(e))toast((e&&e.message)||'Could not restore');}
}
function demoShopExplainer(){
  modal(`<h2>Fleet Files Shop</h2><p>Subscribing needs a real shop. Try Demo stays free.</p>
   <div class="row plan-actions"><button class="btn primary" id="makeshop" type="button">Create a shop</button><button class="btn" id="backdemo" type="button">Back to demo</button></div>`);
  $('#backdemo').onclick=close;
  $('#makeshop').onclick=()=>{LS.removeItem('ff_demo');close();location.hash='';route();if(isNative()&&$('#newshop'))$('#newshop').click();};
}
function webPlanNote(){
  const shop=currentPlanShop();
  modal(`<h2>Fleet Files Shop</h2><p id="planstatus">${esc(ffStatusLine(shop))}</p><p class="mini" id="planweb">${esc(FF_WEB_LINE)}</p><button class="btn block" id="x" type="button">Close</button>`);
  $('#x').onclick=close;
}
async function showPaywall(opt){
  opt=opt||{};
  if(isDemo())return demoShopExplainer();
  if(!isNative()){await refreshBillingMe();return webPlanNote();}
  await refreshBillingMe();
  const locked=!!(opt.locked||shopGated());
  document.body.classList.toggle('billing-gate', locked);
  const label=ffPrimaryLabel(planAmount, planIntroEligible);
  const offer=ffTrialOffer(planAmount, planIntroEligible);
  modal(`<h2 id="paytitle">${esc(planTitle)}</h2>
   <p class="mini" id="paystatus">Status: ${esc(ffStatusLine(currentPlanShop()))}</p>
   ${locked?`<p id="payneed">${esc(FF_GATE_LINE)}</p>`:''}
   <p class="mini" id="paymonthly">monthly</p>
   ${offer?`<p id="paytrial">${esc(offer)}</p>`:''}
   <p>${esc(FF_GETS)}</p>
   <div class="row plan-actions"><button class="btn primary" id="sub" type="button">${esc(label)}</button><button class="btn" id="cancelSub" type="button">Cancel / Manage</button></div>
   <p class="mini" id="paydisc">${esc(ffDisclosure(planAmount, planIntroEligible))}</p>
   <p class="mini plan-legal">
    <button class="linkbtn" id="restore" type="button">Restore Purchases</button>
    <a href="https://www.apple.com/legal/internet-services/itunes/dev/stdeula/" target="_blank" rel="noopener">Terms of Use (Apple standard EULA)</a>
    <a href="https://fleet-files.onrender.com/privacy" target="_blank" rel="noopener">Privacy Policy</a>
   </p>
   <button class="btn block" id="payClose" type="button" style="margin-top:8px">Close</button>
   ${locked?'':`<button class="btn block" id="notNow" type="button" style="margin-top:8px">Not now</button>`}`);
  const m=$('#modal');
  m.onclick=ev=>{if(ev.target===m&&!locked)close();};
  $('#payClose').onclick=()=>close();
  $('#sub').onclick=async()=>{
    const P=nativePlugin('FleetBilling');
    if(!P)return billingMissing();
    const uuid=ME&&ME.shop&&ME.shop.uuid;if(!uuid)return toast('Sign in again before subscribing');
    try{const res=await P.purchase({productId:planProductId,appAccountToken:uuid});
      if(!res||res.cancelled)return;if(res.pending)return toast('Purchase is pending');
      await submitAndFinish(res);toast('Subscribed');
      if(!shopGated()){document.body.classList.remove('billing-gate');close();route();}
      else{const st=$('#paystatus');if(st)st.textContent='Status: '+ffStatusLine(currentPlanShop());}
    }catch(e){if(!gateErr(e))toast((e&&e.message)||'Could not subscribe');}
  };
  $('#cancelSub').onclick=()=>manageSubs();
  if($('#notNow'))$('#notNow').onclick=()=>{if(!locked)close();};
  $('#restore').onclick=()=>restorePurchases();
  refreshPlanPrice();
}
function wireGateActions(){
  if($('#gateSub'))$('#gateSub').onclick=()=>showPaywall({locked:true});
  if($('#gateRestore'))$('#gateRestore').onclick=()=>restorePurchases();
  if($('#gateOut'))$('#gateOut').onclick=async()=>{try{await api('/logout',{method:'POST'});}catch(e){}signOutLocal();};
  if($('#gateSup'))$('#gateSup').onclick=()=>supportSheet();
}
function lockedScreen(){
  if(isDemo())return;
  header('Fleet Files', false);
  const status=esc(ffStatusLine(currentPlanShop()));
  if(isNative()){
    document.body.classList.add('billing-gate');
    const label=esc(ffPrimaryLabel(planAmount, planIntroEligible));
    app.innerHTML=`<div class="plan-card" id="gatescreen"><div class="plan-kicker">Subscription</div><div class="plan-head">${ic('credit-card',22)}<div><b>Fleet Files Shop</b><div class="mini" id="planstatus">${status}</div></div></div><p id="payneed">${esc(FF_GATE_LINE)}</p><div class="row plan-actions"><button class="btn primary" id="gateSub" type="button">${label}</button><button class="btn" id="gateRestore" type="button">Restore Purchases</button></div><div class="row plan-actions"><button class="btn" id="gateOut" type="button">Sign out</button><button class="btn" id="gateSup" type="button">Support</button></div></div>`;
    refreshPlanPrice();
  }else{
    document.body.classList.remove('billing-gate');
    app.innerHTML=`<div class="plan-card" id="gatescreen"><div class="plan-kicker">Subscription</div><div class="plan-head">${ic('credit-card',22)}<div><b>Fleet Files Shop</b><div class="mini" id="planstatus">${status}</div></div></div><p class="mini" id="planweb">${esc(FF_WEB_LINE)}</p><div class="row plan-actions"><button class="btn" id="gateOut" type="button">Sign out</button><button class="btn" id="gateSup" type="button">Support</button></div></div>`;
  }
  wireGateActions();
  planBanner();
}
function openBillingGate(){
  if(isDemo())return;
  lockedScreen();
  if(isNative())showPaywall({locked:true});
}
function planCardHtml(){
  const native=isNative(), demo=isDemo();
  const card=ffCard(currentPlanShop(), {demo:demo, native:native, now:Date.now(), enforced:!!(ME&&ME.shop&&ME.shop.billing_enforced), eligible:planIntroEligible, price:planAmount});
  const web=card.webText?`<p class="mini" id="planweb">${esc(card.webText)}</p>`:'';
  const actions=card.buttons?`<div class="row plan-actions"><button class="btn primary" id="planSub" type="button">${esc(card.primary)}</button><button class="btn" id="planManage" type="button">Cancel / Manage</button></div>`:'';
  return `<div class="plan-card" id="plancard"><div class="plan-kicker">Subscription</div><div class="plan-head">${ic('credit-card',22)}<div><b>Fleet Files Shop</b><div class="mini" id="planstatus">${esc(card.status)}</div></div></div>${web}${actions}</div>`;
}
function wirePlanCard(){
  const sub=$('#planSub'), man=$('#planManage');
  if(sub)sub.onclick=()=>{if(isDemo())return demoShopExplainer();if(isNative())return showPaywall({locked:false});};
  if(man)man.onclick=()=>{if(isDemo())return demoShopExplainer();if(isNative())return manageSubs();};
  if(isNative()&&!isDemo())refreshPlanPrice();
}
function planBanner(){
  let bar=$('#planbar');
  if(document.body.classList.contains('login-bg')||(!isDemo()&&!store.token)){if(bar)bar.remove();return;}
  const model=ffBanner(currentPlanShop(), {demo:isDemo(), native:isNative(), now:Date.now()});
  if(!model.show){if(bar)bar.remove();return;}
  if(!bar){bar=document.createElement('div');bar.id='planbar';}
  const demo=$('#demobar');
  if(demo)demo.after(bar);else $('#top').after(bar);
  bar.innerHTML=`<button type="button" id="planbarbtn">${esc(model.text)}</button>`;
  $('#planbarbtn').onclick=()=>{
    if(model.action==='demo')return demoShopExplainer();
    if(model.action==='web')return webPlanNote();
    showPaywall({locked:shopGated()});
  };
}
function maybeTrialEnd(){
  if(!isNative()||isDemo()||trialEndShown||shopGated()||!meReady)return;
  const st=ffStatus(currentPlanShop());
  if(st==='expired'||st==='revoked'){trialEndShown=true;showPaywall({locked:false});}
}
async function api(path,opt={}){
  if(isDemo())return demoApi(path,opt);
  const method=opt.method||'GET';
  const h={'Content-Type':'application/json','x-session':store.token||''};
  let r=null;
  try{r=await fetch(apiOrigin()+'/api'+path,{method,headers:h,credentials:'include',body:opt.body?JSON.stringify(opt.body):undefined});}catch(e){r=null;}
  const offlineMiss='This screen hasn’t been saved for offline yet. Connect to load it.';
  if(!r){
    if(method==='GET'){const c=cacheGet(path);if(c){$('#offline').hidden=false;return c;}throw new Error(offlineMiss);}
    throw new Error('You are offline – changes need a connection');
  }
  const offline=r.status===503; $('#offline').hidden=!offline;
  const j=await r.json().catch(()=>({}));
  if(r.status===401){LS.removeItem('ff_token');LS.removeItem('ff_me');ME=null;close();route();throw new Error('Please sign in');}
  if(r.status===402){
    if(ME&&ME.shop){ME.shop.subscribe_prompt=true;ME.shop.billing_enforced=true;if(j.billing_status)ME.shop.billing_status=j.billing_status;try{LS.ff_me=JSON.stringify(ME);}catch(e){}}
    if(!isDemo())openBillingGate();
    const err=new Error('billing-gate');err.billingGate=true;throw err;
  }
  if(!r.ok){
    if(offline&&method==='GET'){const c=cacheGet(path);if(c)return c;throw new Error(offlineMiss);}
    throw new Error(offline?'You are offline – changes need a connection':(j.error||'Error'));
  }
  if(method==='GET')cacheSet(path,j);
  return j;
}
const WM_MARK='<svg class="wm-mark" width="24" height="18" viewBox="0 0 32 24" aria-hidden="true"><polygon points="9,2 31,2 27,10 5,10" fill="currentColor"/><polygon points="5,14 21,14 17,22 1,22" fill="currentColor"/></svg>';
const WM='<span class="wm"><span class="wm-y">'+WM_MARK+'</span>FLEET<span class="wm-y">FILES</span></span>';
function header(title,back){const t=$('#title');if(title==='Fleet Files')t.innerHTML=WM;else t.textContent=title;$('#back').hidden=!back;}
$('#back').innerHTML=ic('chevron-left',24);$('#menu').classList.add('has-label');$('#menu').setAttribute('aria-label','Account');
$('#back').onclick=()=>history.length>1?history.back():(location.hash='');
$('#menu').onclick=settings;
window.addEventListener('hashchange',route);

function login(){
  header('Fleet Files');document.body.classList.add('login-bg');$('#menu').hidden=true;
  app.innerHTML=`<div class="login"><div class="login-wm"><span class="wm-y">${WM_MARK}</span><span>FLEET<span class="wm-y"> FILES</span></span></div><div class="login-tag">Equipment, parts and tasks for the shop</div>
  <p class="mini">${isNative()?'Each shop has its own records. Sign in with your shop code, name and PIN, or create a new shop. Try Demo never uses the company database. This device will remember you.':'Sign in with your name and PIN. Enter the shop code if you have one. This device will remember you.'}</p>
  ${isNative()?'':'<p class="mini">New shop? Get the Fleet Files iPhone app.</p>'}
  <label for="shop">Shop code</label><input id="shop" value="${esc(LS.ff_shop||'')}" autocapitalize="off" autocomplete="off" placeholder="${isNative()?'':'Optional'}">
  <label for="n">Your name</label><input id="n" value="${esc(store.name)}" autocomplete="username" autocapitalize="words">
  <label for="c">PIN</label><input id="c" type="password" inputmode="numeric" autocomplete="current-password">
  <button class="linkbtn" id="forgot" type="button">Forgot PIN?</button>
  <div class="err" id="e"></div><button class="btn primary block" id="go" style="margin-top:6px">Sign in</button>
  ${isNative()?'<button class="btn block" id="newshop" style="margin-top:12px">Create a new shop</button>':''}
  <button class="btn block demo-btn" id="demo" style="margin-top:12px">Try the demo</button><div class="mini" style="margin-top:6px">Demo uses example data only and saves nothing to the company database.</div>
  <button class="btn block" id="sup" style="margin-top:12px">${ic('circle-help',18)}Support</button>
  <p class="mini privacy-note" style="margin-top:18px">Fleet Files saves your name, your shop’s records, photos and files to run the app. No ads. No tracking. ${PRIVACY_LINK()}</p></div>`;
  $('#demo').onclick=startDemo;
  $('#sup').onclick=()=>supportSheet();
  $('#forgot').onclick=()=>{modal(`<h2>Forgot PIN?</h2><p>Ask your shop admin to reset it in Account → People &amp; permissions.</p><p class="mini">The shop owner can contact support from the sign-in screen.</p><button class="btn block" id="x" type="button">Close</button>`);$('#x').onclick=close;};
  const go=async()=>{const c=$('#c').value.trim(),n=$('#n').value.trim();
    const body={name:n,pin:c};
    body.shop=($('#shop')&&$('#shop').value||'').replace(/\s+/g,'');
    if(isNative()&&(!c||!n||!body.shop))return $('#e').textContent='Enter your shop code, name and PIN.';
    if(!c||!n)return $('#e').textContent='Enter your name and PIN.';
    const r=await fetch(apiOrigin()+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'include',body:JSON.stringify(body)}).catch(()=>null);
    const j=r?await r.json().catch(()=>({})):{};
    if(!r||!r.ok)return $('#e').textContent=r?(j.error||'Name or PIN is not right.'):'No connection.';
    store.token=j.token;store.name=j.user.name;if(j.shop&&j.shop.code)LS.ff_shop=j.shop.code;ME={user:j.user,perms:j.perms,shop:j.shop};LS.ff_me=JSON.stringify(ME);LS.removeItem('ff_code');$('#menu').hidden=false;bootBilling();route();};
  $('#go').onclick=go;$('#c').onkeydown=e=>{if(e.key==='Enter')go();};
  if($('#newshop'))$('#newshop').onclick=()=>{modal(`<h2>Create a shop</h2><p class="mini">This shop’s records stay separate from every other shop.</p><label for="snm">Shop name</label><input id="snm" maxlength="80"><label for="yn">Your name</label><input id="yn" maxlength="80"><label for="yp">PIN (4–8 digits)</label><input id="yp" type="password" inputmode="numeric" maxlength="8"><div class="err" id="er"></div><div class="row" style="margin-top:12px"><button class="btn" id="x">Cancel</button><button class="btn primary" id="s">Create shop</button></div>`);
    $('#x').onclick=close;
    $('#s').onclick=async()=>{const shopName=$('#snm').value.trim(),name=$('#yn').value.trim(),pin=$('#yp').value.trim();
      if(!shopName||!name||!pin)return $('#er').textContent='Fill in every box.';
      const r=await fetch(apiOrigin()+'/api/shops',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'include',body:JSON.stringify({shopName,name,pin})}).catch(()=>null);
      const j=r?await r.json().catch(()=>({})):{};
      if(!r||!r.ok)return $('#er').textContent=r?(j.error||'Could not create the shop'):'No connection.';
      store.token=j.token;store.name=j.user.name;if(j.shop&&j.shop.code)LS.ff_shop=j.shop.code;ME={user:j.user,perms:j.perms,shop:j.shop};LS.ff_me=JSON.stringify(ME);meReady=true;routeMe=1;$('#menu').hidden=false;bootBilling();shopCodeSheet(j.shop&&j.shop.code,()=>{route();if(isNative()&&!shopGated())showPaywall({locked:false});});};};
}

let routeMe=0;
function route(){
  if(typeof SEL!=='undefined'&&SEL.on)selStop();
  demoBanner();
  if(isDemo()&&!store.name)store.name='Demo User';
  if(!isDemo()&&!store.token){login();planBanner();document.body.classList.remove('billing-gate');return;}
  if(!isDemo()&&!routeMe){routeMe=1;loadMe().then(()=>{meReady=true;gate();planBanner();if(shopGated())route();else maybeTrialEnd();});}
  $('#menu').hidden=false;document.body.classList.remove('login-bg');
  if(shopGated()){
    lockedScreen();
    if(isNative())showPaywall({locked:true});
    return;
  }
  document.body.classList.remove('billing-gate');
  const m=location.hash.match(/^#\/eq\/(\d+)/);
  m?detail(+m[1]):location.hash==='#/parts'?partsPage():location.hash==='#/todo'?todoPage():location.hash==='#/priority'?priorityPage():location.hash==='#/tasks'?((state.tview||(PRI_OPEN?'pri':'todo'))==='pri'?priorityPage():todoPage()):list();
  planBanner();
  if(meReady||isDemo())maybeTrialEnd();
  if(location.hash!=='#/priority'&&!m)refreshPriCount();
}

let cache=[];
async function list(){
  if(shopGated())return;
  header('Fleet Files',false);
  app.innerHTML=SEG('eq')+`<div class="searchrow"><input class="search" id="q" type="search" aria-label="Search equipment" placeholder="Search name, unit #, VIN" value="${esc(state.q)}">${SELBTN('eq')}</div>
   <div class="chips" id="tc"></div><div class="chips" id="sc"></div><div id="list"><div class="empty">Loading…</div></div>
   <button class="btn primary fab" data-perm="eq_add" id="add">${ic('plus',20,2.25)}Add equipment</button>`;
  const chips=(el,arr,key)=>{el.innerHTML=['all',...arr].map(v=>`<button class="chip ${state[key]===v?'on':''}" aria-pressed="${state[key]===v?'true':'false'}" data-v="${esc(v)}">${v==='all'?(key==='type'?'All types':'All status'):esc(v)}</button>`).join('')+editChip(key);
    el.onclick=e=>{if(e.target.closest('[data-edit]'))return listEditor(key,list);const b=e.target.closest('.chip');if(!b)return;state[key]=b.dataset.v;chips(el,LISTS[key],key);draw();};};
  await loadLists();if(!$('#tc'))return;chips($('#tc'),LISTS.type,'type');if(state.status!=='all'&&!LISTS.status.includes(state.status))state.status='all';chips($('#sc'),LISTS.status,'status');
  let qt;$('#q').oninput=e=>{state.q=e.target.value;clearTimeout(qt);qt=setTimeout(draw,150);};
  $('#add').onclick=()=>editForm();
  try{cache=await api('/equipment');}catch(e){if(gateErr(e))return;const el=$('#list');if(el)el.innerHTML=`<div class="empty">${esc(e.message)}</div>`;return;}
  draw();
}
function draw(){
  if(!$('#list'))return;
  const q=state.q.toLowerCase();
  const rows=cache.filter(e=>(state.type==='all'||sameCI(e.type,state.type)||typeKey(e.type)===String(state.type||'').toLowerCase())&&(state.status==='all'||sameCI(e.status,state.status))&&
    (!q||[e.name,e.unit,e.make,e.model,e.vin,e.location,e.type].join(' ').toLowerCase().includes(q)));
  const eqEmpty=()=>{if(cache.length)return 'No equipment matches.';if(!can('eq_add'))return 'No equipment yet. Ask your shop admin to add equipment.';
    const code=(!isDemo()&&ME&&ME.shop&&ME.shop.code)?ME.shop.code:'';
    return `<div class="item" style="text-align:left"><b>Start here</b><div class="mini" style="margin-top:8px">1. Add your first machine.</div><div class="mini">2. Invite your team with the shop code${code?' <b>'+esc(code)+'</b>':''}.</div><div class="mini">3. Try the demo to see a full shop.</div><button class="btn block" id="gotodemo" type="button" style="margin-top:10px">Try the demo</button></div>`;};
  $('#list').innerHTML=rows.length?`<div class="mini">${rows.length} of ${cache.length} units</div>`+rows.map(e=>`
   <button class="card s-${sc(e.status)}" data-sel="equipment" data-id="${e.id}" onclick="location.hash='#/eq/${e.id}'">${X('equipment',e.id,e.name)}
    <div class="thumb"><img loading="lazy" src="${e.photo_src?e.photo_src:e.has_photo?photoPath('equipment',e.id,e.updated_at):typeImg(e.type)}" alt="" onerror="this.src='${typeImg(e.type)}'"></div>
    <div class="main"><div class="name">${esc(e.name)}</div>
     <div class="sub">${esc([e.unit&&('#'+e.unit),e.year,e.make,e.model].filter(Boolean).join(' · '))}</div>
     <div class="sub"><span class="badge b-${sc(e.status)}">${esc(e.status)}</span>${/example/i.test(e.name||'')?'<span class="badge b-ex">Example</span>':''}${e.low_parts?`<span class="badge b-low">${e.low_parts} low part${e.low_parts>1?'s':''}</span>`:''}</div>
     <div class="sub">${ic('wrench',15)} Last service ${fmtDate(e.last_service)}</div></div></button>`).join('')
   :`<div class="empty">${eqEmpty()}</div>`;
  if($('#gotodemo'))$('#gotodemo').onclick=()=>startDemo();
}

let openEq=null;
async function detail(id){
  if(shopGated())return;
  if(openEq!==id){state.tab='notes';openEq=id;}
  header('Equipment',true);tabbar('eq');app.innerHTML='<div class="empty">Loading…</div>';
  let e;try{e=await api('/equipment/'+id);}catch(err){if(gateErr(err))return;app.innerHTML=`<div class="empty">${esc(err.message==='Not found'?'This equipment was not found.':err.message)}</div><button class="btn block" id="backeq" type="button">Back to equipment</button>`;if($('#backeq'))$('#backeq').onclick=()=>{location.hash='';};return;}
  await loadLists();
  header(e.unit?'#'+e.unit:'Equipment',true);
  const kv=(k,v)=>`<div class="kv"><b>${k}</b><span>${esc(v??'—')||'—'}</span></div>`;
  app.innerHTML=`<button class="hero-wrap" id="heroBtn" aria-label="Change photo"><img class="hero" src="${e.photo||typeImg(e.type)}" alt=""><span class="hero-cta">${ic('camera',18)}${e.photo?'Change photo':'Add photo'}</span>${e.photo?'':'<span class="hero-def">Stock photo · tap to add your own</span>'}</button>
   ${/example/i.test(e.name||'')?'<div class="item ex-note"><b>Sample unit.</b> It is a complete record you can edit. Admins can delete it when the real machine is added.</div>':''}
   <h2 style="margin:4px 0">${esc(e.name)}</h2>
   <div style="margin-bottom:10px"><span class="badge b-${sc(e.status)}">${esc(e.status)}</span> <span class="mini">· Last service ${fmtDate(e.last_service)}</span></div>
   <div class="row strow" style="margin-bottom:10px">${LISTS.status.map(s=>`<button class="btn ${sameCI(e.status,s)?'primary':''}" data-s="${esc(s)}" style="padding:0 6px;font-size:14px">${esc(s)}</button>`).join('')}</div>
   <div class="grid">${kv('Type',e.type)}${kv('Unit / ID',e.unit)}${kv('Make',e.make)}${kv('Model',e.model)}${kv('Year',e.year)}${kv(e.meter_unit==='miles'?'Mileage':'Hours',e.meter!=null?Number(e.meter).toLocaleString()+' '+(e.meter_unit||''):null)}${kv('VIN / Serial',e.vin)}${kv('Location',e.location)}</div>
   <button class="btn block" id="edit" style="margin-top:12px">${ic('pencil',18)}Edit details</button>
   ${(isNative()||navigator.share)?'<button class="btn block" id="share" style="margin-top:8px">Share this machine</button>':''}
   <div class="tabs">${['notes','service','parts','procedures'].map(t=>`<button class="tab ${state.tab===t?'on':''}" data-t="${t}">${t==='parts'?'Parts':t==='service'?'Service records':t==='procedures'?'Procedures':'Notes'}</button>`).join('')}</div>
   ${LS.ff_proc_hint==='1'?'':'<p class="mini" id="prochint">Inspections and manuals are in Procedures.</p>'}
   <div id="tabbody"></div>`;
  app.querySelectorAll('[data-s]').forEach(b=>b.onclick=async()=>{try{await api('/equipment/'+id,{method:'PUT',body:{...e,status:b.dataset.s}});toast('Status: '+b.dataset.s);detail(id);}catch(x){toast(x.message);}});
  $('#edit').onclick=()=>editForm(e);
  if($('#share'))$('#share').onclick=async()=>{try{await shareText(e.name,[e.unit&&('#'+e.unit),e.status,e.location,e.make,e.model].filter(Boolean).join(' · '));}catch(x){if(x&&x.name==='AbortError')return;toast(x.message||'Could not share');}};
  $('#heroBtn').onclick=()=>photoSheet(e);
  app.querySelectorAll('.tab').forEach(b=>b.onclick=()=>{state.tab=b.dataset.t;if(b.dataset.t==='procedures'){LS.ff_proc_hint='1';const h=$('#prochint');if(h)h.remove();}app.querySelectorAll('.tab').forEach(x=>x.classList.toggle('on',x===b));tab(e);});
  tab(e);
}
async function tab(e){
  const tb=$('#tabbody');
  if(state.tab==='parts')return partsTab(e);
  if(state.tab==='procedures')return procTab(e);
  if(state.tab==='notes'){
    tb.innerHTML=`<label for="nb">Note</label><textarea id="nb" placeholder="Write a note about this unit…"></textarea><div class="mini" style="margin:4px 0 8px">Posting as <b>${esc(store.name)}</b></div>
     <button class="btn primary block" data-perm="records_add" id="post">Save note</button><div id="nl"><div class="empty">Loading…</div></div>`;
    $('#post').onclick=async()=>{const body=$('#nb').value.trim();if(!body)return toast('Type a note first');
      try{await api(`/equipment/${e.id}/notes`,{method:'POST',body:{author:store.name,body}});toast('Note saved');tab(e);}catch(x){toast(x.message);}};
    const ns=await api(`/equipment/${e.id}/notes`).catch(()=>[]);
    $('#nl').innerHTML=ns.length?ns.map(n=>`<div class="item xrow" data-note="${n.id}">${X('notes',n.id,'note by '+(n.author||''))}<div class="meta"><b>${esc(n.author)}</b><span>${fmtTime(n.created_at)}</span></div><div class="body">${esc(n.body)}</div></div>`).join(''):`<div class="empty">${can('records_add')?'No notes yet.':'No notes yet. Ask your shop admin to add notes.'}</div>`;
    if(can('records_add'))$('#nl').querySelectorAll('[data-note]').forEach(row=>row.onclick=ev=>{if(ev.target.closest('.xdel'))return;noteForm(e,ns.find(n=>n.id===+row.dataset.note));});
    return;}
  tb.innerHTML=`<button class="btn primary block" data-perm="records_add" id="addsvc">${ic('plus',20,2.25)}Add service record</button><div id="sl"><div class="empty">Loading…</div></div>`;
  $('#addsvc').onclick=()=>serviceForm(e);
  const ss=await api(`/equipment/${e.id}/service`).catch(()=>[]);
  $('#sl').innerHTML=ss.length?ss.map(s=>`<div class="item xrow" data-svc="${s.id}">${X('service',s.id,'service record '+fmtDate(s.date))}<div class="meta"><b>${fmtDate(s.date)}</b><span>${s.meter!=null?Number(s.meter).toLocaleString()+' '+(e.meter_unit||''):''}</span></div>
    <div class="body"><b>${esc(s.work_done)}</b></div>${s.parts_used?`<div class="mini">Parts: ${esc(s.parts_used)}</div>`:''}
    <div class="mini">${s.performed_by?'By '+esc(s.performed_by):''}${s.cost!=null?' · $'+Number(s.cost).toFixed(2):''}</div></div>`).join(''):`<div class="empty">${can('records_add')?'No service records yet.':'No service records yet. Ask your shop admin to add a service record.'}</div>`;
  if(can('records_add'))$('#sl').querySelectorAll('[data-svc]').forEach(row=>row.onclick=ev=>{if(ev.target.closest('.xdel'))return;serviceForm(e,ss.find(s=>s.id===+row.dataset.svc));});
}
function noteForm(e,n){
  modal(`<h2>Edit note</h2><div class="mini">${esc(n.author||'')} · ${fmtTime(n.created_at)}</div>
   <label for="nb2">Note</label><textarea id="nb2">${esc(n.body)}</textarea>
   <div class="row" style="margin-top:16px"><button class="btn" id="x" type="button">Cancel</button><button class="btn primary" id="s" type="button">Save</button></div>`);
  $('#x').onclick=close;
  $('#s').onclick=async()=>{const body=$('#nb2').value.trim();if(!body)return toast('Type a note first');
    try{await api('/notes/'+n.id,{method:'PUT',body:{body}});close();toast('Note saved');tab(e);}catch(x){toast(x.message);}};
}

let sheetDirty=false;
function modal(html){const m=$('#modal');m.innerHTML=`<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;m.hidden=false;sheetDirty=false;
  const sheet=m.querySelector('.sheet');if(sheet){const mark=()=>{sheetDirty=true;};sheet.addEventListener('input',mark);sheet.addEventListener('change',mark);}
  m.onclick=ev=>{if(ev.target===m)askClose();};return m;}
function askClose(){const m=$('#modal');if(!m||m.hidden)return;if(sheetDirty&&!window.confirm('Discard changes?'))return;close();}
function close(){
  sheetDirty=false;
  $('#modal').hidden=true;$('#modal').innerHTML='';
  if(closingGate)return;
  if(!(shopGated()&&!document.body.classList.contains('login-bg')))document.body.classList.remove('billing-gate');
}

function serviceForm(e,existing){
  const today=new Date().toLocaleDateString('en-CA');
  const s=existing||{};
  modal(`<h2>${existing?'Edit Service Record':'Add Service Record'}</h2><div class="mini">${esc(e.name)}</div>
   <label for="d">Date</label><input id="d" type="date" value="${esc(s.date||today)}">
   <label for="m">${e.meter_unit==='miles'?'Mileage':'Hours'} at service</label><input id="m" type="number" inputmode="decimal" value="${s.meter??e.meter??''}">
   <label for="w">Work done</label><textarea id="w" placeholder="e.g. Oil change, replaced fuel filter">${esc(s.work_done)}</textarea>
   <label for="p">Parts used</label><input id="p" placeholder="e.g. 2x fuel filter, 15 qt oil" value="${esc(s.parts_used)}">
   <label for="c">Cost ($)</label><input id="c" type="number" inputmode="decimal" step="0.01" value="${s.cost??''}">
   <label for="b">Done by</label><input id="b" value="${esc(s.performed_by||store.name)}">
   <div class="row" style="margin-top:16px"><button class="btn" id="x" type="button">Cancel</button><button class="btn primary" id="s" type="button">Save</button></div>`);
  $('#x').onclick=close;
  $('#s').onclick=async()=>{const body={date:$('#d').value,meter:$('#m').value,work_done:$('#w').value.trim(),parts_used:$('#p').value.trim(),cost:$('#c').value,performed_by:$('#b').value.trim()};
    if(!body.work_done)return toast('Describe the work done');
    try{if(existing)await api('/service/'+existing.id,{method:'PUT',body});else await api(`/equipment/${e.id}/service`,{method:'POST',body});close();toast('Service saved');state.tab='service';detail(e.id);}catch(x){toast(x.message);}};
}

function shrink(file){return new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>{const i=new Image();i.onload=()=>{const k=Math.min(1,1280/Math.max(i.width,i.height));const c=document.createElement('canvas');c.width=i.width*k;c.height=i.height*k;c.getContext('2d').drawImage(i,0,0,c.width,c.height);res(c.toDataURL('image/jpeg',0.72));};i.onerror=rej;i.src=r.result;};r.readAsDataURL(file);});}

function editForm(e){
  const isNew=!e;e=e||{status:LISTS.status[0]||'in service',type:'truck',meter_unit:'hours'};
  const opt=(arr,v)=>arr.map(o=>`<option ${o===v?'selected':''}>${o}</option>`).join('');
  let photo=e.photo||null;
  modal(`<h2>${isNew?'Add Equipment':'Edit Equipment'}</h2>
   <label for="f_name">Name *</label><input id="f_name" value="${esc(e.name)}" placeholder="e.g. Blue Service Truck">
   <div class="row"><div><label for="f_unit">Unit / ID #</label><input id="f_unit" value="${esc(e.unit)}"></div>${pickField('f_type','Type','type',e.type)}</div>
   ${pickField('f_status','Status','status',e.status)}
   <div class="row"><div><label for="f_make">Make</label><input id="f_make" value="${esc(e.make)}"></div><div><label for="f_model">Model</label><input id="f_model" value="${esc(e.model)}"></div></div>
   <div class="row"><div><label for="f_year">Year</label><input id="f_year" type="number" inputmode="numeric" value="${esc(e.year)}"></div><div><label for="f_vin">VIN / Serial</label><input id="f_vin" value="${esc(e.vin)}" autocapitalize="characters"></div></div>
   <div class="row"><div><label for="f_meter">Hours / Miles</label><input id="f_meter" type="number" inputmode="decimal" value="${esc(e.meter)}"></div><div><label for="f_meter_unit">Unit</label><select id="f_meter_unit">${opt(['hours','miles'],e.meter_unit)}</select></div></div>
   <label for="f_location">Location</label><input id="f_location" value="${esc(e.location)}" placeholder="e.g. Shop bay 1">
   <label>Photo</label><img id="pv" class="hero" style="max-height:160px;${photo?'':'display:none'}" src="${photo||''}">
   <div class="row"><label class="btn" style="margin:0;color:var(--text)">${photo?'Change':'Add'} photo<input id="f_photo" type="file" accept="image/*" hidden></label>
   <button class="btn" id="rmp" ${photo?'':'hidden'}>Remove</button></div>${UPLOAD_NOTE}
   <div class="row" style="margin-top:18px"><button class="btn" id="x">Cancel</button><button class="btn primary" id="s">Save</button></div>
   ${isNew?'':'<button class="btn danger block" data-perm="eq_delete" id="del" style="margin-top:22px">Delete equipment</button>'}`);
  watchPhoto($('#f_photo'),async p=>{photo=p;$('#pv').src=photo;$('#pv').style.display='';$('#rmp').hidden=false;});
  $('#rmp').onclick=()=>{photo=null;$('#pv').style.display='none';$('#rmp').hidden=true;};
  $('#x').onclick=close;
  $('#s').onclick=async()=>{const b={};['name','unit','make','model','year','vin','meter','meter_unit','location'].forEach(k=>b[k]=$('#f_'+k).value.trim());b.type=pickVal('f_type');b.status=pickVal('f_status')||LISTS.status[0];b.photo=photo;
    if(!b.name)return toast('Name is required');
    try{if(isNew){const r=await api('/equipment',{method:'POST',body:b});close();toast('Equipment added');location.hash='#/eq/'+r.id;}
      else{await api('/equipment/'+e.id,{method:'PUT',body:b});close();toast('Saved');detail(e.id);}}catch(x){toast(x.message);}};
  if(!isNew)$('#del').onclick=()=>adminConfirm(`Delete “${esc(e.name)}”?`,'This permanently removes the equipment and all of its notes and service records. This cannot be undone.','Delete',async()=>{await api('/equipment/'+e.id,{method:'DELETE'});close();toast('Deleted');location.hash='';list();});
}
async function signOutLocal(){try{if(typeof ffClearDeviceCaches==='function')await ffClearDeviceCaches();}catch(e){}LS.removeItem('ff_token');LS.removeItem('ff_me');ME=null;routeMe=0;meReady=false;trialEndShown=false;document.body.classList.remove('billing-gate');close();route();}
function settings(){
  const nm=isDemo()?'Demo User':(ME&&ME.user.name)||store.name||'';const ini=nm.split(/\s+/).map(w=>w[0]||'').join('').slice(0,2).toUpperCase();
  const th=LS.ff_theme||'auto';
  const install=isNative()?'':`<p class="mini" style="margin-top:14px">On the website: iPhone Safari → Share → Add to Home Screen. Android Chrome → menu → Install app.</p>`;
  modal(`<h2>Account</h2>
   <div class="acct-row"><div class="acct-av">${esc(ini)}</div><div><b>${esc(nm)}</b><div class="mini">${isAdmin()?'Admin':'Member'}</div></div></div>
   ${shopCodeBlock()}
   ${planCardHtml()}
   <div class="sub-h">Appearance</div>
   <div class="seg" id="thm">${[['auto','sun-moon','Auto'],['light','sun','Light'],['dark','moon','Dark']].map(([v,i,l])=>`<button data-th="${v}" class="${th===v?'on':''}">${ic(i,18)}${l}</button>`).join('')}</div>
   <div class="menu-list">
    ${isAdmin()?`<button id="ppl">${ic('users',20)}<span class="grow">People & permissions</span>${ic('chevron-right',18)}</button>`:''}
    ${can('lists_edit')?`<button id="lst">${ic('list',20)}<span class="grow">Edit lists</span>${ic('chevron-right',18)}</button>`:''}
    <button id="sup">${ic('circle-help',20)}<span class="grow">Support</span>${ic('chevron-right',18)}</button>
    <button id="pv">${ic('file-text',20)}<span class="grow">Privacy &amp; Data</span>${ic('chevron-right',18)}</button>
    <button id="cr">${ic('image',20)}<span class="grow">Photo credits</span>${ic('chevron-right',18)}</button>
   </div>
   ${install}
   <div class="menu-list"><button id="lo" class="danger-txt">${ic('log-out',20)}<span class="grow">Sign out</span></button></div>
   <div class="menu-list"><button id="delacc" class="danger-txt">${ic('trash-2',20)}<span class="grow">Delete account</span></button></div>
   <button class="btn block" id="x" style="margin-top:6px">Close</button>`);
  $('#thm').onclick=ev=>{const b=ev.target.closest('[data-th]');if(!b)return;LS.ff_theme=b.dataset.th;applyTheme();$('#thm').querySelectorAll('button').forEach(x=>x.classList.toggle('on',x===b));};
  if($('#ppl'))$('#ppl').onclick=peopleSheet;
  if($('#lst'))$('#lst').onclick=listsSheet;
  wirePlanCard();
  $('#sup').onclick=()=>supportSheet();
  $('#cr').onclick=credits;
  $('#pv').onclick=privacySheet;
  $('#delacc').onclick=()=>deleteAccount();
  if(isDemo()){$('#lo').querySelector('.grow').textContent=window.FF_STANDALONE?'Reset demo':'Exit demo';$('#lo').onclick=()=>window.FF_STANDALONE?resetDemo():exitDemo();}else
  $('#lo').onclick=async()=>{try{await api('/logout',{method:'POST'});}catch(e){}signOutLocal();};
  wireShopCode();
  $('#x').onclick=close;
}
function shopCodeBlock(){
  const code=ME&&ME.shop&&ME.shop.code;if(!code)return '';
  if(!isAdmin())return `<p class="mini" style="margin-top:8px">Shop code <b>${esc(code)}</b></p>`;
  return `<div class="item"><div class="mini">Shop code</div><p style="font-size:22px;letter-spacing:.06em;margin:6px 0"><b>${esc(code)}</b></p><div class="row"><button class="btn" type="button" id="copycode">Copy</button><button class="btn" type="button" id="sharecode">Share</button></div></div>`;
}
async function copyText(text){try{if(navigator.clipboard&&navigator.clipboard.writeText){await navigator.clipboard.writeText(text);toast('Copied');return;}}catch(e){}toast(text);}
function wireShopCode(){
  const code=ME&&ME.shop&&ME.shop.code;if(!code)return;
  if($('#copycode'))$('#copycode').onclick=()=>copyText(code);
  if($('#sharecode'))$('#sharecode').onclick=()=>shareText('Fleet Files shop code','Shop code: '+code).catch(x=>{if(x&&x.name==='AbortError')return;toast((x&&x.message)||'Could not share');});
}
function shopCodeSheet(code,done){
  modal(`<h2>Your shop code</h2><p class="mini">Anyone joining this shop needs this code, plus their name and PIN.</p>
   <p style="font-size:28px;letter-spacing:.08em;text-align:center"><b>${esc(code||'')}</b></p>
   <div class="row"><button class="btn" id="copycode" type="button">Copy</button><button class="btn" id="sharecode" type="button">Share</button></div>
   <button class="btn primary block" id="x" type="button" style="margin-top:12px">Done</button>`);
  wireShopCode();
  $('#x').onclick=()=>{close();if(done)done();};
}
function deleteAccount(){
  if(isDemo()){
    modal(`<h2>Delete demo data?</h2><p>This erases the demo saved on this device, including the demo sign-in. Nothing was stored on the shop server.</p><div class="row" style="margin-top:12px"><button class="btn" id="x">Cancel</button><button class="btn danger" id="y">Delete Demo Data</button></div>`);
    $('#x').onclick=close;
    $('#y').onclick=async()=>{await demoReset();LS.removeItem('ff_demo');LS.removeItem('ff_token');LS.removeItem('ff_me');ME=null;close();toast('Demo data deleted');route();};
    return;
  }
  const owner=ME&&ME.user&&ME.user.is_owner;
  const shop1=!!(ME&&ME.shop&&Number(ME.shop.id)===1);
  const extra=owner&&shop1?' The owner PIN still works. The next sign-in with it starts a new owner profile.':owner?' If you are the only admin, make someone else an admin first, or delete the shop in Account → Privacy & Data. Deleting your account does not cancel an Apple subscription. Cancel that in Settings > Apple ID > Subscriptions.':'';
  modal(`<h2>Delete your account?</h2><p>Your sign-in is removed. Your name is taken off notes and records you wrote. Equipment, parts, and shop history stay. This can’t be undone.${extra}</p>
   <label for="dp">Enter your PIN</label><input id="dp" type="password" inputmode="numeric" autocomplete="off">
   <div class="err" id="er"></div><div class="row" style="margin-top:12px"><button class="btn" id="x">Cancel</button><button class="btn danger" id="y">Delete Account</button></div>`);
  $('#x').onclick=close;
  $('#y').onclick=async()=>{const pin=$('#dp').value.trim();if(!pin)return $('#er').textContent='Enter your PIN.';
    try{await api('/me/delete',{method:'POST',body:{pin}});toast('Account deleted');signOutLocal();}catch(x){$('#er').textContent=x.message;}};
}
async function supportSheet(){
  let email=null,requests=[];
  if(isDemo()){try{const c=await api('/config');email=c.support_email;}catch(e){}if(isAdmin()){try{requests=(await api('/support')).requests||[];}catch(e){}}}
  else{try{const r=await fetch(apiOrigin()+'/api/config',{credentials:'include'});const j=await r.json();email=j.support_email;}catch(e){}if(store.token&&isAdmin()){try{requests=(await api('/support')).requests||[];}catch(e){}}}
  if(!email)email=DEV_EMAIL;
  const mail='<p class="mini">Developer: <a id="mail" href="mailto:'+esc(email)+'">'+esc(email)+'</a></p><a class="btn primary block" id="mailbtn" href="mailto:'+esc(email)+'">Email '+esc(email)+'</a>';
  const signedIn=!isDemo()&&!!store.token;
  const where=isDemo()?'In the demo, messages stay on this device.':signedIn?'This message goes to your shop’s admins.':'This message goes to the Fleet Files developer. Add a shop code to send it to that shop’s admins instead.';
  const shopField=(!isDemo()&&!store.token)?'<label for="sshop">Shop code (optional)</label><input id="sshop" maxlength="40" autocapitalize="off" autocomplete="off">':'';
  const inbox=isAdmin()&&requests.length?'<div class="sec-h" style="margin-top:18px">Messages</div>'+requests.map(r=>'<div class="item"><div class="meta"><b>'+esc(r.name||'Someone')+'</b><span>'+fmtTime(r.created_at)+'</span></div><div class="mini">'+esc(r.contact||'')+'</div><div class="body">'+esc(r.message)+'</div><button class="linkbtn" data-sid="'+r.id+'">Remove</button></div>').join(''):'';
  modal('<h2>Support</h2><p class="mini">Questions about a sign-in, a machine, or the app. '+where+'</p>'+mail+'<label for="sn">Your name</label><input id="sn" maxlength="80" value="'+esc(store.name||'')+'"><label for="sc">Email or phone</label><input id="sc" maxlength="120">'+shopField+'<label for="sm">Message</label><textarea id="sm" maxlength="2000"></textarea><div class="err" id="er"></div><button class="btn primary block" id="send" style="margin-top:12px">Send</button>'+inbox+'<button class="btn block" id="x" style="margin-top:10px">Close</button>');
  $('#x').onclick=close;
  const mailGo=ev=>{if(!isNative())return;ev.preventDefault();location.href='mailto:'+email;};
  if($('#mail'))$('#mail').onclick=mailGo;if($('#mailbtn'))$('#mailbtn').onclick=mailGo;
  $('#send').onclick=async()=>{const message=$('#sm').value.trim(),name=$('#sn').value.trim(),contact=$('#sc').value.trim(),shop=$('#sshop')?$('#sshop').value:'';
    if(message.length<2)return $('#er').textContent='Enter a message';
    try{if(isDemo())await api('/support',{method:'POST',body:{name,contact,message}});
      else{const r=await fetch(apiOrigin()+'/api/support',{method:'POST',headers:{'Content-Type':'application/json','x-session':store.token||''},credentials:'include',body:JSON.stringify({name,contact,message,shop})});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||'Could not send');}
      toast('Sent');supportSheet();}catch(x){$('#er').textContent=x.message;}};
  $('#modal').querySelectorAll('[data-sid]').forEach(b=>b.onclick=async()=>{try{await api('/support/'+b.dataset.sid,{method:'DELETE'});supportSheet();}catch(x){toast(x.message);}});
}
// Edit lists lives here now (was a dashed "✎ Edit" chip at the end of every filter row)
function listsSheet(){
  const groups=[['Equipment',[['type','Types'],['status','Statuses']]],['Parts',[['category','Categories'],['stock','Stock labels']]],['To do & priority',[['pri_category','Priority categories'],['pri_status','Priority statuses'],['priority','To-do priorities'],['todo_status','To-do statuses']]]];
  modal(`<h2>Edit lists</h2><p class="mini">The choices shown in filters and forms.</p>${groups.map(([g,ks])=>`<div class="sub-h">${g}</div><div class="menu-list">${ks.map(([k,l])=>`<button data-k="${k}"><span class="grow">${l}</span>${ic('chevron-right',18)}</button>`).join('')}</div>`).join('')}
   <button class="btn block" id="x" style="margin-top:14px">Close</button>`);
  document.querySelectorAll('#modal [data-k]').forEach(b=>b.onclick=()=>listEditor(b.dataset.k,()=>{close();route();}));
  $('#x').onclick=close;
}

// ---------- Equipment photo sheet ----------
function photoSheet(e){
  modal(`<h2>Equipment Photo</h2><div class="mini">${esc(e.name)}</div>
   <img class="hero" style="margin-top:10px;max-height:200px" src="${e.photo||typeImg(e.type)}" alt="">
   <label class="btn primary block" style="margin:10px 0 0;color:#111">Take or choose photo<input id="ph" type="file" accept="image/*" hidden></label>${UPLOAD_NOTE}
   <div class="mini" style="text-align:center;margin:6px 0">On iPhone you can take a new photo or pick one from your library.</div>
   ${e.photo?'<button class="btn block" id="rm">Remove Photo (use stock photo)</button>':''}
   <button class="btn block" id="x" style="margin-top:10px">Cancel</button>`);
  $('#x').onclick=close;
  watchPhoto($('#ph'),async photo=>{await api(`/equipment/${e.id}/photo`,{method:'PUT',body:{photo}});close();toast('Photo updated');detail(e.id);});
  if(e.photo)$('#rm').onclick=async()=>{try{await api(`/equipment/${e.id}/photo`,{method:'PUT',body:{photo:null}});close();toast('Photo removed');detail(e.id);}catch(x){toast(x.message);}};
}

// ---------- Parts ----------
const money=v=>v==null||v===''?'':'$'+Number(v).toFixed(2);
const isLow=p=>p.qty!=null&&p.reorder_level!=null&&Number(p.qty)<=Number(p.reorder_level);
async function partsTab(e){
  const tb=$('#tabbody');
  tb.innerHTML=`<button class="btn primary block" data-perm="parts_add" id="addp">${ic('plus',20,2.25)}Add part</button>
   <input id="pq" type="search" aria-label="Search parts on this machine" placeholder="Search parts, part #, brand, bin…" style="margin-top:10px" value="${esc(state.pq||'')}">
   <div id="pl"><div class="empty">Loading…</div></div>`;
  $('#addp').onclick=()=>partForm(e);
  let parts=await api(`/equipment/${e.id}/parts`).catch(()=>[]);
  const drawP=()=>{const q=(state.pq||'').toLowerCase();
    const rows=parts.filter(p=>!q||[p.name,p.part_number,p.manufacturer,p.bin,p.supplier,p.notes].join(' ').toLowerCase().includes(q));
    const low=parts.filter(isLow).length;
    $('#pl').innerHTML=(low?`<div class="lowbar">⚠ ${low} part${low>1?'s':''} at or below reorder level</div>`:'')+
     (rows.length?rows.map(p=>`<button class="pcard ${isLow(p)?'low':''}" data-id="${p.id}">${X('parts',p.id,p.name)}
       <div class="thumb">${p.photo_src?`<img src="${p.photo_src}" alt="">`:p.has_photo?`<img loading="lazy" src="${photoPath('parts',p.id,p.updated_at)}" alt="">`:ic('package',28,1.75)}</div>
       <div class="main"><div class="name">${esc(p.name)}</div>
        <div class="sub">${esc([p.part_number&&('#'+p.part_number),p.manufacturer].filter(Boolean).join(' · '))}</div>
        <div class="sub">${p.bin?esc(p.bin):''} ${p.price!=null?' · '+money(p.price):''}</div></div>
       <div class="qty"><b>${p.qty??'–'}</b><span>on hand</span>${isLow(p)?'<em>LOW</em>':''}</div></button>`).join('')
     :`<div class="empty">${parts.length?'No parts match.':(can('parts_add')?'No parts yet. Tap “Add part”.':'No parts yet. Ask your shop admin to add parts.')}</div>`);
    $('#pl').querySelectorAll('.pcard').forEach(b=>b.onclick=()=>partView(e,+b.dataset.id));};
  $('#pq').oninput=ev=>{state.pq=ev.target.value;drawP();};
  drawP();
  if(state.hl){const el=$(`#pl .pcard[data-id="${state.hl}"]`);state.hl=null;if(el){el.classList.add('hl');el.scrollIntoView({block:'center'});setTimeout(()=>el.classList.remove('hl'),2600);}}
}
async function partView(e,id){
  let p;try{p=await api('/parts/'+id);}catch(x){return toast(x.message);}
  const kv=(k,v)=>v==null||v===''?'':`<div class="kv"><b>${k}</b><span>${v}</span></div>`;
  modal(`${p.photo?`<img class="hero" src="${p.photo}" alt="" style="max-height:220px">`:''}
   <h2>${esc(p.name)}</h2>${isLow(p)?'<div class="lowbar">⚠ Low stock – at or below reorder level</div>':''}
   <div class="grid" style="margin-top:8px">${kv('Part #',esc(p.part_number))}${kv('Brand',esc(p.manufacturer))}${kv('On hand',esc(p.qty))}${kv('Reorder at',esc(p.reorder_level))}${kv('Location / bin',esc(p.bin))}${kv('Supplier',esc(p.supplier))}${kv('Price',money(p.price))}</div>
   ${p.url?`<button class="btn block" id="supl" style="margin-top:10px">Open supplier link</button>`:''}
   ${p.notes?`<div class="item"><div class="body">${esc(p.notes)}</div></div>`:''}
   <div class="row" style="margin-top:12px"><button class="btn" id="x">Close</button><button class="btn primary" id="ed">Edit</button></div>`);
  $('#x').onclick=close;$('#ed').onclick=()=>partForm(e,p);
  if($('#supl'))$('#supl').onclick=()=>openExternal(p.url);
}
function partForm(e,p){
  const isNew=!p;p=p||{};let photo=p.photo||null;
  const f=(id,lab,type='text',extra='')=>`<div><label for="p_${id}">${lab}</label><input id="p_${id}" type="${type}" ${extra} value="${esc(p[id])}"></div>`;
  modal(`<h2>${isNew?'Add Part':'Edit Part'}</h2><div class="mini">${esc(e.name)}</div>
   ${f('name','Part name *','text','placeholder="e.g. Oil filter"')}
   <div class="row">${f('part_number','Part #')}${f('manufacturer','Brand / Mfr')}</div>
   <div class="row">${f('qty','Qty on hand','number','inputmode="decimal"')}${f('reorder_level','Reorder at','number','inputmode="decimal"')}</div>
   <div class="row">${f('bin','Location / bin')}${f('price','Price ($)','number','inputmode="decimal" step="0.01"')}</div>
   ${f('supplier','Supplier')}
   ${f('url','Supplier link (optional)','url','placeholder="https://…" autocapitalize="off"')}
   <label for="p_notes">Notes</label><textarea id="p_notes">${esc(p.notes)}</textarea>
   <label>Photo (optional)</label><img id="ppv" class="hero" style="max-height:160px;${photo?'':'display:none'}" src="${photo||''}">
   <div class="row"><label class="btn" style="margin:0;color:var(--text)">${photo?'Change':'Add'} photo<input id="p_photo" type="file" accept="image/*" hidden></label><button class="btn" id="prm" ${photo?'':'hidden'}>Remove</button></div>${UPLOAD_NOTE}
   <div class="row" style="margin-top:18px"><button class="btn" id="x">Cancel</button><button class="btn primary" id="s">Save Part</button></div>
   ${isNew?'':'<button class="btn danger block" data-perm="parts_delete" id="del" style="margin-top:22px">Delete part</button>'}`);
  watchPhoto($('#p_photo'),async p2=>{photo=p2;$('#ppv').src=photo;$('#ppv').style.display='';$('#prm').hidden=false;});
  $('#prm').onclick=()=>{photo=null;$('#ppv').style.display='none';$('#prm').hidden=true;};
  $('#x').onclick=close;
  $('#s').onclick=async()=>{const b={photo};['name','part_number','manufacturer','qty','reorder_level','bin','price','supplier','url','notes'].forEach(k=>b[k]=$('#p_'+k).value.trim());
    if(!b.name)return toast('Part name is required');
    if(b.url&&!/^https?:\/\//i.test(b.url))b.url='https://'+b.url;
    try{if(isNew)await api(`/equipment/${e.id}/parts`,{method:'POST',body:b});else await api('/parts/'+p.id,{method:'PUT',body:b});close();toast(isNew?'Part added':'Part saved');state.tab='parts';tab(e);}catch(x){toast(x.message);}};
  if(!isNew)$('#del').onclick=()=>{
    modal(`<h2>Delete “${esc(p.name)}”?</h2><p>This removes the part from ${esc(e.name)}. This cannot be undone.</p>
     <div class="row" style="margin-top:12px"><button class="btn" id="x">Cancel</button><button class="btn danger" id="y">Delete Part</button></div>`);
    $('#x').onclick=close;
    $('#y').onclick=async()=>{try{await api('/parts/'+p.id,{method:'DELETE'});close();toast('Part deleted');tab(e);}catch(x){toast(x.message);}};};
}
// ---------- Procedures: inspection checklists + manuals ----------
const fmtSize=n=>n>=1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.round(n/1024))+' KB';
const docIcon=d=>/^image\//.test(d.mime||'')?ic('image',28,1.75):ic('file-text',28,1.75);
const docUrl=d=>d.data?d.data:mediaUrl('/api/docs/'+d.id+'/file');
function adminConfirm(title,text,btn,fn){
  modal(`<h2>${title}</h2><p>${text}</p>
   <div class="err" id="er"></div><div class="row" style="margin-top:12px"><button class="btn" id="x">Cancel</button><button class="btn danger" id="y">${btn}</button></div>`);
  $('#x').onclick=close;
  $('#y').onclick=async()=>{try{await fn('');}catch(x){$('#er').textContent=x.message;}};
}
async function procTab(e){
  const tb=$('#tabbody');
  tb.innerHTML=`<div class="sec-h">Inspections</div>
   <div id="cl"><div class="empty">Loading…</div></div>
   <button class="btn primary block" data-perm="records_add" id="addc">${ic('plus',20,2.25)}New checklist</button>
   <div class="sec-h" style="margin-top:26px">Manuals &amp; documents</div>
   <div id="dl"><div class="empty">Loading…</div></div>
   <label class="btn primary block" data-perm="records_add" id="upl" style="color:#111">Upload Manual / Document<input id="docf" type="file" accept=".pdf,image/*,.doc,.docx,.xls,.xlsx,.txt,.csv,.ppt,.pptx" hidden></label>
   ${UPLOAD_NOTE}
   ${isDemo()?'<div class="mini" style="margin-top:6px">Demo stores the file on this device only (max 1.2 MB). The shop app allows 25 MB.</div>':''}`;
  $('#addc').onclick=()=>checklistForm(e);
  if($('#docf'))$('#docf').onchange=ev=>{const f=ev.target.files[0];ev.target.value='';if(f)uploadForm(e,f);};
  const [cs,ds]=await Promise.all([api(`/equipment/${e.id}/checklists`).catch(()=>[]),api(`/equipment/${e.id}/docs`).catch(()=>[])]);
  $('#cl').innerHTML=cs.length?cs.map(c=>`<button class="pcard ck" data-id="${c.id}">${X('checklists',c.id,c.name)}<div class="thumb">${ic('clipboard-check',28,1.75)}</div><div class="main"><div class="name">${esc(c.name)}</div>
    <div class="sub">${c.items.length} item${c.items.length===1?'':'s'} · ${c.last_done?'Last done '+fmtDate(c.last_done):'Not done yet'}</div></div><div class="chev">${ic('chevron-right',20)}</div></button>`).join('')
    :`<div class="empty">${can('records_add')?'No checklists yet. Tap “New checklist”.':'No inspections yet. Ask your shop admin to add a checklist.'}</div>`;
  $('#cl').querySelectorAll('.ck').forEach(b=>b.onclick=()=>checklistView(e,cs.find(c=>c.id===+b.dataset.id)));
  $('#dl').innerHTML=ds.length?ds.map(d=>`<button class="pcard dc" data-id="${d.id}">${X('docs',d.id,d.title)}<div class="thumb">${docIcon(d)}</div><div class="main"><div class="name">${esc(d.title)}</div>
    <div class="sub">${esc(d.filename||'')} · ${fmtSize(d.size||0)}</div><div class="sub">Added ${fmtDate(d.created_at)}${d.uploaded_by?' by '+esc(d.uploaded_by):''}</div></div><div class="chev">${ic('chevron-right',20)}</div></button>`).join('')
    :`<div class="empty">${can('records_add')?'No manuals yet. Tap “Upload Manual / Document”.':'No manuals yet. Ask your shop admin to add manuals.'}</div>`;
  $('#dl').querySelectorAll('.dc').forEach(b=>b.onclick=()=>docSheet(e,ds.find(d=>d.id===+b.dataset.id)));
}
function backToProc(e){close();state.tab='procedures';tab(e);}
async function checklistView(e,c){
  modal(`<h2>${esc(c.name)}</h2><div class="mini">${esc(e.name)} · ${c.items.length} items</div>
   <button class="btn primary block" id="run" style="margin-top:12px">${ic('clipboard-check',20)}Start inspection</button>
   <div class="row" style="margin-top:10px"><button class="btn" id="x">Close</button><button class="btn" id="ed">Edit list</button></div>
   <div class="sec-h" style="margin-top:20px">Past Inspections</div><div id="hl"><div class="empty">Loading…</div></div>`);
  $('#x').onclick=close;$('#ed').onclick=()=>checklistForm(e,c);$('#run').onclick=()=>runInspection(e,c);
  const hs=await api(`/checklists/${c.id}/inspections`).catch(()=>[]);
  if(!$('#hl'))return;
  $('#hl').innerHTML=hs.length?hs.map(h=>`<button class="pcard hi ${h.fail_count?'low':'ok'}" data-id="${h.id}">${X('inspections',h.id,'inspection '+fmtDate(h.date))}<div class="main"><div class="name">${fmtDate(h.date)}</div>
    <div class="sub">By ${esc(h.performed_by||'—')} · ${fmtTime(h.created_at)}</div></div>
    <div class="qty">${h.fail_count?`<em>${h.fail_count} FAIL</em>`:'<b class="pass">✓</b><span>all pass</span>'}</div></button>`).join(''):'<div class="empty">No inspections yet.</div>';
  $('#hl').querySelectorAll('.hi').forEach(b=>b.onclick=()=>inspectionView(e,c,hs.find(h=>h.id===+b.dataset.id)));
}
function inspectionView(e,c,h){
  modal(`<h2>${esc(h.checklist_name||c.name)}</h2><div class="mini">${fmtDate(h.date)} · by <b>${esc(h.performed_by||'—')}</b>${h.meter!=null?' · '+Number(h.meter).toLocaleString()+' '+esc(e.meter_unit||''):''}</div>
   <div class="insp-sum ${h.fail_count?'bad':'good'}">${h.pass_count} pass · ${h.fail_count} fail</div>
   ${h.results.map(r=>`<div class="ires ${r.result}"><span class="pf">${r.result==='pass'?'✓ PASS':r.result==='fail'?'✗ FAIL':'– SKIP'}</span><div><div>${esc(r.item)}</div>${r.note?`<div class="mini">${esc(r.note)}</div>`:''}</div></div>`).join('')}
   ${h.notes?`<div class="item"><div class="body">${esc(h.notes)}</div></div>`:''}
   <button class="btn block" id="bk" style="margin-top:12px">‹ Back</button>
   <button class="linkbtn" data-perm="records_delete" id="del" style="margin-top:10px;width:100%">Delete this inspection record</button>`);
  $('#bk').onclick=()=>checklistView(e,c);
  $('#del').onclick=()=>adminConfirm('Delete inspection record?','This removes the inspection from '+fmtDate(h.date)+'. This cannot be undone.','Delete',async a=>{await api('/inspections/'+h.id,{method:'DELETE',admin:a});toast('Deleted');checklistView(e,c);});
}
function checklistForm(e,c){
  const isNew=!c;c=c||{name:'',items:[]};
  modal(`<h2>${isNew?'New Checklist':'Edit Checklist'}</h2><div class="mini">${esc(e.name)}</div>
   <label for="cn">Checklist name *</label><input id="cn" value="${esc(c.name)}" placeholder="e.g. Daily Pre-Op Inspection">
   <label for="ci">Items to check – one per line</label><textarea id="ci" rows="9" placeholder="Engine oil level OK&#10;Tires OK&#10;Lights work">${esc(c.items.join('\n'))}</textarea>
   <div class="mini">Each line becomes one Pass / Fail item.</div>
   <div class="row" style="margin-top:16px"><button class="btn" id="x">Cancel</button><button class="btn primary" id="s">Save</button></div>
   ${isNew?'':'<button class="btn danger block" data-perm="records_delete" id="del" style="margin-top:22px">Delete checklist</button>'}`);
  $('#x').onclick=isNew?close:()=>checklistView(e,c);
  $('#s').onclick=async()=>{const name=$('#cn').value.trim(),items=$('#ci').value.split('\n').map(s=>s.trim()).filter(Boolean);
    if(!name)return toast('Give the checklist a name');if(!items.length)return toast('Add at least one item');
    try{if(isNew)await api(`/equipment/${e.id}/checklists`,{method:'POST',body:{name,items}});else await api('/checklists/'+c.id,{method:'PUT',body:{name,items}});toast('Checklist saved');backToProc(e);}catch(x){toast(x.message);}};
  if(!isNew)$('#del').onclick=()=>adminConfirm(`Delete “${esc(c.name)}”?`,'This removes the checklist and all of its past inspection records. This cannot be undone.','Delete',async a=>{await api('/checklists/'+c.id,{method:'DELETE',admin:a});toast('Checklist deleted');backToProc(e);});
}
function runInspection(e,c){
  const res=c.items.map(item=>({item,result:null,note:''}));
  modal(`<h2>${esc(c.name)}</h2><div class="mini">${esc(e.name)} · Inspector <b>${esc(store.name)}</b></div>
   <div class="row" style="margin-top:6px"><div><label for="idt">Date</label><input id="idt" type="date" value="${new Date().toLocaleDateString('en-CA')}"></div>
    <div><label for="imt">${e.meter_unit==='miles'?'Mileage':'Hours'}</label><input id="imt" type="number" inputmode="decimal" value="${e.meter??''}"></div></div>
   <div class="iprog" id="ipg"></div>
   ${res.map((r,i)=>`<div class="icheck" id="ic${i}"><div class="itxt">${i+1}. ${esc(r.item)}</div>
     <div class="row"><button class="btn pfb" data-i="${i}" data-r="pass">✓ Pass</button><button class="btn pfb" data-i="${i}" data-r="fail">✗ Fail</button></div>
     <input class="inote" data-i="${i}" aria-label="Note for item ${i+1}" placeholder="Note (optional)"></div>`).join('')}
   <label for="ino">Overall notes (optional)</label><textarea id="ino"></textarea>
   <div class="row" style="margin-top:16px"><button class="btn" id="x">Cancel</button><button class="btn primary" id="s">Save Inspection</button></div>`);
  const prog=()=>{const n=res.filter(r=>r.result).length,f=res.filter(r=>r.result==='fail').length;$('#ipg').innerHTML=`<b>${n} of ${res.length}</b> checked${f?` · <span style="color:var(--red)">${f} fail</span>`:''}`;};prog();
  $('#modal').querySelectorAll('.pfb').forEach(b=>b.onclick=()=>{sheetDirty=true;const i=+b.dataset.i;res[i].result=b.dataset.r;
    const box=$('#ic'+i);box.className='icheck '+b.dataset.r;box.querySelectorAll('.pfb').forEach(x=>x.classList.toggle('on',x===b));prog();});
  $('#modal').querySelectorAll('.inote').forEach(n=>n.oninput=()=>res[+n.dataset.i].note=n.value);
  $('#x').onclick=()=>checklistView(e,c);
  $('#s').onclick=async()=>{const miss=res.findIndex(r=>!r.result);
    if(miss>=0){toast('Mark every item Pass or Fail');$('#ic'+miss).scrollIntoView({behavior:'smooth',block:'center'});return;}
    try{await api(`/checklists/${c.id}/inspections`,{method:'POST',body:{performed_by:store.name,date:$('#idt').value,meter:$('#imt').value,notes:$('#ino').value.trim(),results:res}});
      toast('Inspection saved');checklistView(e,c);tab(e);}catch(x){toast(x.message);}};
}
function uploadForm(e,f){
  const MAX=25*1024*1024;
  if(f.size>MAX)return toast('That file is too big (max 25 MB)');
  modal(`<h2>Upload Document</h2><div class="mini">${esc(f.name)} · ${fmtSize(f.size)}</div>
   <label for="dt">Title *</label><input id="dt" value="${esc(f.name.replace(/\.[^.]+$/,''))}" placeholder="e.g. Operator's Manual">
   <div class="err" id="er"></div>
   <div class="row" style="margin-top:16px"><button class="btn" id="x">Cancel</button><button class="btn primary" id="s">Upload</button></div>`);
  $('#x').onclick=close;
  $('#s').onclick=async()=>{const title=$('#dt').value.trim();if(!title)return $('#er').textContent='Enter a title.';
    const s=$('#s');s.disabled=true;s.textContent='Uploading…';
    try{
      if(isDemo()){if(f.size>1200000)throw new Error('Demo stores files up to 1.2 MB on this device');
        const data=await new Promise((res,rej)=>{const rd=new FileReader();rd.onload=()=>res(rd.result);rd.onerror=()=>rej(new Error('Could not read file'));rd.readAsDataURL(f);});
        await api(`/equipment/${e.id}/docs`,{method:'POST',body:{title,filename:f.name,mime:f.type||'application/octet-stream',size:f.size,data,uploaded_by:store.name}});}
      else{const q=new URLSearchParams({title,filename:f.name,type:f.type||'application/octet-stream',by:store.name});
        const r=await fetch(apiOrigin()+`/api/equipment/${e.id}/docs?`+q,{method:'POST',headers:{'x-session':store.token||'','Content-Type':'application/octet-stream'},body:f});
        const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(r.status===413?'File is too big (max 25 MB)':j.error||'Upload failed – check your connection');}
      toast('Uploaded');backToProc(e);}catch(x){s.disabled=false;s.textContent='Upload';$('#er').textContent=x.message;}};
}
function docSheet(e,d){
  modal(`<div style="font-size:44px;text-align:center">${docIcon(d)}</div><h2 style="text-align:center">${esc(d.title)}</h2>
   <div class="mini" style="text-align:center">${esc(d.filename||'')} · ${fmtSize(d.size||0)} · ${fmtDate(d.created_at)}</div>
   <button class="btn primary block" id="op" style="margin-top:14px">Open</button>
   <button class="btn block" id="rn" style="margin-top:10px">Rename</button>
   <button class="btn block" id="x" style="margin-top:10px">Close</button>
   <button class="btn danger block" data-perm="records_delete" id="del" style="margin-top:22px">Delete</button>`);
  $('#x').onclick=close;
  $('#op').onclick=async()=>{if(d.data){openDemoDoc(e,d);return;}try{if(isNative()){const j=await api('/docs/'+d.id+'/link');await openExternal(j.url);return;}const r=await fetch(docUrl(d),{headers:{'x-session':store.token||''},credentials:'include'});if(!r.ok)throw new Error('Could not open the file');const u=URL.createObjectURL(await r.blob());window.open(u,'_blank','noopener');}catch(x){toast(x.message||'Could not open the file');}};
  $('#rn').onclick=()=>{modal(`<h2>Rename</h2><label for="dt">Title</label><input id="dt" value="${esc(d.title)}"><div class="row" style="margin-top:16px"><button class="btn" id="x">Cancel</button><button class="btn primary" id="s">Save</button></div>`);
    $('#x').onclick=()=>docSheet(e,d);
    $('#s').onclick=async()=>{const title=$('#dt').value.trim();if(!title)return toast('Enter a title');try{await api('/docs/'+d.id,{method:'PUT',body:{title}});toast('Renamed');backToProc(e);}catch(x){toast(x.message);}};};
  $('#del').onclick=()=>adminConfirm(`Delete “${esc(d.title)}”?`,'This permanently removes the file. This cannot be undone.','Delete',async a=>{await api('/docs/'+d.id,{method:'DELETE',admin:a});toast('Deleted');backToProc(e);});
}
// ---------- Shop Parts page (loose parts not tied to a machine) ----------
let PRI_OPEN=0;
const TABS=[['eq','truck','Equipment','#/'],['parts','package','Parts','#/parts'],['todo','list-checks','To Do','#/todo'],['pri','priority','Priority','#/priority']];
function tabbar(on){let t=$('#tabbar');if(!t){t=document.createElement('nav');t.id='tabbar';t.className='tabbar';t.setAttribute('aria-label','Main');document.body.appendChild(t);}
  t.innerHTML=TABS.map(([k,i,l,h])=>{
    const mark=k==='pri'?`<i class="pri-ic" aria-hidden="true">!</i>`:ic(i,24,k===on?2.25:1.75);
    const badge=k==='pri'?`<b class="prict" aria-label="${PRI_OPEN} open priority items" ${PRI_OPEN?'':'hidden'}>${PRI_OPEN>99?'99+':PRI_OPEN}</b>`:'';
    return `<a href="${h}" class="${k===on?'on':''}${k==='pri'?' tab-pri':''}" ${k===on?'aria-current="page"':''}>${mark}<span>${l}</span>${badge}</a>`;
  }).join('');}
const SEG=on=>{tabbar(on);return '';};
let loose=[],machParts=[];
async function partsPage(){
  if(shopGated())return;
  header('Fleet Files',false);
  state.lq=state.lq||'';state.lcat=state.lcat||'all';state.lstock=state.lstock||'all';
  app.innerHTML=SEG('parts')+`<div class="searchrow"><input class="search" id="lq" type="search" aria-label="Search parts" placeholder="Search any part, part #, bin" value="${esc(state.lq)}">${SELBTN('parts')}</div>
   <div class="chips" id="lc"></div><div class="chips" id="ls"></div><div id="list"><div class="empty">Loading…</div></div>
   <button class="btn primary fab" data-perm="parts_add" id="add">${ic('plus',20,2.25)}Add part</button>`;
  $('#add').onclick=()=>looseForm();
  let qt;$('#lq').oninput=e=>{state.lq=e.target.value;clearTimeout(qt);qt=setTimeout(drawLoose,150);};
  $('#ls').onclick=e=>{if(e.target.closest('[data-edit]'))return listEditor('stock',partsPage);const b=e.target.closest('.chip');if(!b)return;state.lstock=b.dataset.v;drawLoose();};
  $('#lc').onclick=e=>{if(e.target.closest('[data-edit]'))return listEditor('category',partsPage);const b=e.target.closest('.chip');if(!b)return;state.lcat=b.dataset.v;drawLoose();};
  api('/parts').then(p=>{machParts=p;if(state.lq)drawLoose();}).catch(()=>{});
  await loadLists();
  try{loose=await api('/loose');}catch(e){if(gateErr(e))return;const el=$('#list');if(el)el.innerHTML=`<div class="empty">${esc(e.message)}</div>`;return;}
  drawLoose();
}
const partHit=(p,q)=>[p.name,p.part_number,p.manufacturer,p.supplier,p.bin,p.notes,p.category,p.fits].join(' ').toLowerCase().includes(q);
function drawLoose(){
  if(!$('#lc'))return;
  const q=state.lq.toLowerCase();
  const cats=LISTS.category.slice();loose.forEach(p=>{if(p.category&&!cats.includes(p.category))cats.push(p.category);});
  $('#lc').innerHTML=['all',...cats].map(v=>`<button class="chip ${state.lcat===v?'on':''}" aria-pressed="${state.lcat===v?'true':'false'}" data-v="${esc(v)}">${v==='all'?'All categories':esc(v)}</button>`).join('')+editChip('category');
  if(state.lstock!=='all'&&!LISTS.stock.includes(state.lstock))state.lstock='all';
  const stk=LISTS.stock.slice();loose.forEach(p=>{if(p.stock&&!stk.includes(p.stock))stk.push(p.stock);});
  $('#ls').innerHTML=['all',...stk].map(v=>`<button class="chip ${state.lstock===v?'on':''}" aria-pressed="${state.lstock===v?'true':'false'}" data-v="${esc(v)}">${v==='all'?'All stock':esc(v)}</button>`).join('')+editChip('stock');
  const rows=loose.filter(p=>(state.lcat==='all'||sameCI(p.category,state.lcat))&&(state.lstock==='all'||sameCI(effStock(p),state.lstock))&&(!q||partHit(p,q)));
  const thumb=p=>p.photo_src?`<img src="${p.photo_src}" alt="">`:p.has_photo?`<img loading="lazy" src="${photoPath('loose',p.id,p.updated_at)}" alt="">`:ic('package',28,1.75);
  let h=(q?`<div class="sec-h">Shop parts (${rows.length})</div>`:`<div class="mini">${rows.length} of ${loose.length} shop parts${loose.filter(isLow).length?` · <b style="color:var(--orange)">${loose.filter(isLow).length} low</b>`:''}</div>`)+
   (rows.length?rows.map(p=>`<button class="pcard lp ${isLow(p)?'low':''}" data-sel="loose" data-id="${p.id}">${X('loose',p.id,p.name)}<div class="thumb">${thumb(p)}</div>
    <div class="main"><div class="name">${esc(p.name)}</div>
     <div class="sub">${esc([p.part_number&&('#'+p.part_number),p.manufacturer].filter(Boolean).join(' · '))}</div>
     <div class="sub">${p.category?`<span class="badge b-cat">${esc(p.category)}</span>`:''}${p.stock?`<span class="badge b-stk">${esc(p.stock)}</span>`:''}${/example/i.test(p.name||'')?'<span class="badge b-ex">Example</span>':''}${p.bin?' · '+esc(p.bin):''}</div></div>
    <div class="qty"><b>${p.qty??'–'}</b><span>on hand</span>${isLow(p)?'<em>LOW</em>':''}</div></button>`).join('')
   :`<div class="empty">${loose.length?'No shop parts match.':(can('parts_add')?'No shop parts yet. Tap “Add part”.':'No shop parts yet. Ask your shop admin to add parts.')}</div>`);
  if(q){const mp=machParts.filter(p=>partHit(p,q)).slice(0,50);
    h+=`<div class="sec-h" style="margin-top:18px">On equipment (${mp.length})</div>`+(mp.length?mp.map(p=>`
     <button class="pcard sp ${isLow(p)?'low':''}" data-sel="parts" data-id="${p.id}" data-eq="${p.equipment_id}">${X('parts',p.id,p.name)}<div class="main"><div class="name">${esc(p.name)}</div>
      <div class="sub">${p.part_number?'#'+esc(p.part_number):'No part #'}${p.manufacturer?' · '+esc(p.manufacturer):''}</div>
      <div class="sub">${ic('truck',15)} ${esc(p.equipment_name||'')}${p.equipment_unit?' · #'+esc(p.equipment_unit):''}</div></div>
      <div class="qty"><b>${p.qty??'–'}</b><span>on hand</span>${isLow(p)?'<em>LOW</em>':''}</div></button>`).join(''):'<div class="empty" style="padding:12px">No machine parts match.</div>');}
  $('#list').innerHTML=h;
  $('#list').querySelectorAll('.lp').forEach(b=>b.onclick=()=>looseView(+b.dataset.id));
  $('#list').querySelectorAll('.sp').forEach(b=>b.onclick=()=>{state.tab='parts';state.pq='';state.hl=+b.dataset.id;location.hash='#/eq/'+b.dataset.eq;});
}
async function looseView(id){
  let p;try{p=await api('/loose/'+id);}catch(x){return toast(x.message);}
  const kv=(k,v)=>v==null||v===''?'':`<div class="kv"><b>${k}</b><span>${v}</span></div>`;
  modal(`${p.photo?`<img class="hero" src="${p.photo}" alt="" style="max-height:220px">`:''}
   <h2>${esc(p.name)}</h2>${/example/i.test(p.name||'')?'<div class="mini">Sample part. An admin can delete it.</div>':''}
   <div id="lowb">${isLow(p)?'<div class="lowbar">⚠ Low stock – at or below reorder level</div>':''}</div>
   <div class="qtybox"><button class="btn qbtn" id="qm" aria-label="One less">${ic('minus',30,2.25)}</button><div><b id="qv">${p.qty??0}</b><span>on hand</span></div><button class="btn qbtn" id="qp" aria-label="One more">${ic('plus',30,2.25)}</button></div>
   <div class="grid" style="margin-top:8px">${kv('Part #',esc(p.part_number))}${kv('Brand',esc(p.manufacturer))}${kv('Category',esc(p.category))}${kv('Stock',esc(effStock(p))+(p.stock?'':' (auto)'))}${kv('Reorder at',esc(p.reorder_level))}${kv('Location / bin',esc(p.bin))}${kv('Supplier',esc(p.supplier))}</div>
   ${p.fits?`<div class="item"><div class="mini">Fits</div><div class="body">${esc(p.fits)}</div></div>`:''}
   ${p.notes?`<div class="item"><div class="body">${esc(p.notes)}</div></div>`:''}
   <div class="row" style="margin-top:12px"><button class="btn" id="x">Close</button><button class="btn primary" id="ed">Edit</button></div>`);
  const bump=async dl=>{try{const r=await api(`/loose/${p.id}/qty`,{method:'POST',body:{delta:dl}});p.qty=r.qty;$('#qv').textContent=r.qty;
    $('#lowb').innerHTML=isLow(p)?'<div class="lowbar">⚠ Low stock – at or below reorder level</div>':'';const l=loose.find(x=>x.id===p.id);if(l){l.qty=r.qty;drawLoose();}}catch(x){toast(x.message);}};
  $('#qm').onclick=()=>bump(-1);$('#qp').onclick=()=>bump(1);
  $('#x').onclick=close;$('#ed').onclick=()=>looseForm(p);
}
function looseForm(p){
  const isNew=!p;p=p||{};let photo=p.photo||null;
  const f=(id,lab,type='text',extra='')=>`<div><label for="l_${id}">${lab}</label><input id="l_${id}" type="${type}" ${extra} value="${esc(p[id])}"></div>`;
  modal(`<h2>${isNew?'Add Shop Part':'Edit Shop Part'}</h2>
   ${f('name','Part name *','text','placeholder="e.g. V-belt A42"')}
   <div class="row">${f('part_number','Part #')}${f('manufacturer','Brand')}</div>
   <div class="row">${pickField('l_category','Category','category',p.category)}${pickField('l_stock','Stock status','stock',p.stock)}</div>
   <div class="row">${f('qty','Qty on hand','number','inputmode="decimal"')}${f('reorder_level','Low at','number','inputmode="decimal"')}</div>
   ${f('bin','Location / bin')}
   ${f('fits','Fits which machines (optional)','text','placeholder="e.g. Loader, excavator"')}
   ${f('supplier','Supplier')}
   <label for="l_notes">Notes</label><textarea id="l_notes">${esc(p.notes)}</textarea>
   <label>Photo (optional)</label><img id="lpv" class="hero" style="max-height:160px;${photo?'':'display:none'}" src="${photo||''}">
   <div class="row"><label class="btn" style="margin:0;color:var(--text)">${photo?'Change':'Add'} photo<input id="l_photo" type="file" accept="image/*" hidden></label><button class="btn" id="lrm" ${photo?'':'hidden'}>Remove</button></div>${UPLOAD_NOTE}
   <div class="row" style="margin-top:18px"><button class="btn" id="x">Cancel</button><button class="btn primary" id="s">Save Part</button></div>
   ${isNew?'':'<button class="btn danger block" data-perm="parts_delete" id="del" style="margin-top:22px">Delete part</button>'}`);
  watchPhoto($('#l_photo'),async p2=>{photo=p2;$('#lpv').src=photo;$('#lpv').style.display='';$('#lrm').hidden=false;});
  $('#lrm').onclick=()=>{photo=null;$('#lpv').style.display='none';$('#lrm').hidden=true;};
  $('#x').onclick=isNew?close:()=>looseView(p.id);
  $('#s').onclick=async()=>{const b={photo};b.category=pickVal('l_category');b.stock=pickVal('l_stock');['name','part_number','manufacturer','qty','reorder_level','bin','fits','supplier','notes'].forEach(k=>b[k]=$('#l_'+k).value.trim());
    if(!b.name)return toast('Part name is required');
    try{if(isNew)await api('/loose',{method:'POST',body:b});else await api('/loose/'+p.id,{method:'PUT',body:b});close();toast(isNew?'Part added':'Part saved');partsPage();}catch(x){toast(x.message);}};
  if(!isNew)$('#del').onclick=()=>adminConfirm(`Delete “${esc(p.name)}”?`,'This permanently removes this shop part. This cannot be undone.','Delete Part',async a=>{await api('/loose/'+p.id,{method:'DELETE',admin:a});close();toast('Part deleted');partsPage();});
}
// ---------- Editable lists (equipment types, shop-part categories) ----------
const STOCKS=['In stock','Low stock','Out of stock'];
const LISTS={type:TYPES.slice(),category:CATS.slice(),status:STATUSES.slice(),stock:STOCKS.slice(),todo_status:['Open','In progress','Done'],priority:['High','Normal','Low'],pri_status:['Open','In progress','Done'],pri_category:['Safety','Breakdown','Parts needed','Other'],
  roles:{status:{'in service':'ok','in shop':'shop','down':'down'},stock:{'In stock':'in','Low stock':'low','Out of stock':'out'},todo_status:{'Open':'open','In progress':'doing','Done':'done'},priority:{'High':'high','Normal':'normal','Low':'low'},pri_status:{'Open':'open','In progress':'doing','Done':'done'}}};
// a shop part's stock label: the one picked on the part, or automatic from qty (In / Low / Out roles)
const roleVal=(k,r)=>Object.entries((LISTS.roles||{})[k]||{}).find(([v,x])=>x===r&&LISTS[k].includes(v))?.[0]||'';
const autoStock=p=>p.qty==null||p.qty===''?'':Number(p.qty)<=0?roleVal('stock','out'):isLow(p)?roleVal('stock','low'):roleVal('stock','in');
const effStock=p=>p.stock||autoStock(p);
const LNAME={type:['type','types','machine','machines'],category:['category','categories','shop part','shop parts'],status:['status','statuses','machine','machines'],stock:['stock status','stock statuses','shop part','shop parts'],todo_status:['status','statuses','to-do','to-dos'],priority:['priority','priorities','to-do','to-dos'],pri_status:['status','statuses','priority item','priority items'],pri_category:['category','categories','priority item','priority items']};
async function loadLists(){try{const l=await api('/lists');if(l&&l.type){Object.assign(LISTS,l);LISTS.roles=l.roles||{};}}catch(e){}}
const editChip=kind=>`<button data-perm="lists_edit" class="chip chip-edit" data-edit="${kind}" aria-label="Edit ${LNAME[kind][1]}">Edit</button>`;
// <select> of the list + "New…" which reveals a text box
function pickField(id,label,kind,val){const vs=LISTS[kind].slice();if(val&&!vs.some(v=>v.toLowerCase()===String(val).toLowerCase()))vs.push(val);
  return `<div><label for="${id}">${label}</label><select id="${id}" onchange="document.getElementById('${id}_new').hidden=this.value!=='__new'">
   ${kind==='category'||kind==='stock'||kind==='pri_category'?`<option value="" ${!val?'selected':''}>${kind==='stock'?'Automatic (from qty)':'— none —'}</option>`:''}${vs.map(v=>`<option value="${esc(v)}" ${v===val?'selected':''}>${esc(v)}</option>`).join('')}<option value="__new">＋ New ${LNAME[kind][0]}…</option></select>
   <input id="${id}_new" hidden aria-label="New ${LNAME[kind][0]}" placeholder="Type a new ${LNAME[kind][0]}" style="margin-top:6px"></div>`;}
const pickVal=id=>{const s=$('#'+id);return s.value==='__new'?$('#'+id+'_new').value.trim():s.value;};
async function listEditor(kind,after){
  await loadLists();const [one,many,thing,things]=LNAME[kind];
  const draw=()=>{const vs=LISTS[kind];
    modal(`<h2>Edit ${many}</h2><div class="mini">Rename by typing in a box (saves when you leave it). Renaming updates every ${thing} using it.</div>
     <div id="lerows">${vs.map((v,i)=>`<div class="lerow"><input class="lein" data-i="${i}" value="${esc(v)}" aria-label="${esc(v)}">
      <button class="btn lebtn" data-up="${i}" ${i?'':'disabled'} aria-label="Move up">↑</button><button class="btn lebtn" data-dn="${i}" ${i<vs.length-1?'':'disabled'} aria-label="Move down">↓</button>
      <button class="btn lebtn danger" data-del="${i}" aria-label="Delete ${esc(v)}">${ic('trash-2',20)}</button></div>`).join('')||'<div class="empty">No '+many+' yet.</div>'}</div>
     <label for="lenew">Add a new ${one}</label><div class="row"><input id="lenew" placeholder="e.g. ${({type:'skid steer',category:'Lights',status:'waiting on parts',stock:'On order',todo_status:'Waiting on parts',priority:'Urgent',pri_status:'Waiting on parts',pri_category:'Hydraulics'})[kind]}" style="flex:2"><button class="btn primary" id="leadd">＋ Add</button></div>
     <button class="btn block" id="x" style="margin-top:16px">Done</button>`);
    $('#x').onclick=()=>{close();after();};
    $('#leadd').onclick=async()=>{const v=$('#lenew').value.trim();if(!v)return toast('Type a name first');
      try{await api('/lists/'+kind,{method:'POST',body:{value:v}});await loadLists();toast('Added');draw();}catch(x){toast(x.message);}};
    $('#modal').querySelectorAll('.lein').forEach(inp=>inp.onchange=async()=>{const from=vs[+inp.dataset.i],to=inp.value.trim();if(!to||to===from){inp.value=from;return;}
      try{const r=await api('/lists/'+kind,{method:'PUT',body:{from,to}});await loadLists();toast(r.merged?`Merged into “${to}”`:'Renamed');draw();}catch(x){toast(x.message);inp.value=from;}});
    const move=async(i,j)=>{const a=vs.slice();[a[i],a[j]]=[a[j],a[i]];try{await api(`/lists/${kind}/order`,{method:'PUT',body:{values:a}});LISTS[kind]=a;draw();}catch(x){toast(x.message);}};
    $('#modal').querySelectorAll('[data-up]').forEach(b=>b.onclick=()=>move(+b.dataset.up,+b.dataset.up-1));
    $('#modal').querySelectorAll('[data-dn]').forEach(b=>b.onclick=()=>move(+b.dataset.dn,+b.dataset.dn+1));
    $('#modal').querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{const v=vs[+b.dataset.del];
      let n=0;try{n=(await api(`/lists/${kind}/usage?value=`+encodeURIComponent(v))).count;}catch(x){}
      const REQ={status:'ok',todo_status:'open',priority:'normal',pri_status:'open'};
      if(REQ[kind]&&LISTS[kind].length<2)return toast('Keep at least one '+one);
      const rest=LISTS[kind].filter(t=>t.toLowerCase()!==v.toLowerCase());
      const repl=kind==='type'?(rest.find(t=>t.toLowerCase()==='other')||''):REQ[kind]?(rest.find(t=>LISTS.roles[kind]?.[t]===REQ[kind])||rest[0]):'';
      const to=kind==='stock'?'Automatic (from qty)':repl?`“${esc(repl)}”`:'blank (no '+one+')';
      const auto=kind==='stock'&&LISTS.roles.stock?.[v]?` Parts on Automatic won’t get the “${esc(v)}” label any more (the orange LOW warning still shows).`:'';
      const msg=(n?`<b>${n} ${n===1?thing:things}</b> use “${esc(v)}”. They’ll be set to ${to}.`:`No ${things} use “${esc(v)}”.`)+auto;
      adminConfirm(`Delete “${esc(v)}”?`,msg,'Delete',async a=>{await api(`/lists/${kind}?value=${encodeURIComponent(v)}&replace=${encodeURIComponent(repl)}`,{method:'DELETE',admin:a});
        if(kind==='type'&&state.type===v)state.type='all';if(kind==='category'&&state.lcat===v)state.lcat='all';if(kind==='status'&&state.status===v)state.status='all';if(kind==='stock'&&state.lstock===v)state.lstock='all';if(kind==='todo_status'&&state.tstat===v)state.tstat='all';if(kind==='priority'&&state.tpri===v)state.tpri='all';if(kind==='pri_status'&&state.pstat===v)state.pstat='all';if(kind==='pri_category'&&state.pcat===v)state.pcat='all';await loadLists();toast('Deleted');draw();});});
  };draw();
}
// ---------- To Do List (v10) ----------
const tdRole=s=>((LISTS.roles||{}).todo_status||{})[s];
const isDone=t=>tdRole(t.status)==='done';
const prCls=p=>({high:'pr-high',normal:'pr-normal',low:'pr-low'})[((LISTS.roles||{}).priority||{})[p]]||'pr-custom';
const today=()=>{const d=new Date();return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10);};
let todos=[];
async function todoPage(){
  if(shopGated())return;
  header('To Do',false);state.tview='todo';
  state.tq=state.tq||'';state.tstat=state.tstat||'all';state.tpri=state.tpri||'all';
  app.innerHTML=SEG('todo')+`<div class="searchrow"><input class="search" id="tq" type="search" aria-label="Search to-dos" placeholder="Search to-dos" value="${esc(state.tq)}">${SELBTN('todo')}</div>
   <div class="chips" id="tsc"></div><div class="chips" id="tpc"></div><div id="list"><div class="empty">Loading…</div></div>
   <button class="btn primary fab" data-perm="todo_add" id="add">${ic('plus',20,2.25)}Add to-do</button>`;
  $('#add').onclick=()=>todoForm();
  let qt;$('#tq').oninput=e=>{state.tq=e.target.value;clearTimeout(qt);qt=setTimeout(drawTodos,150);};
  const chipRow=(id,kind,key,allLbl)=>{$(id).onclick=e=>{if(e.target.closest('[data-edit]'))return listEditor(kind,todoPage);const b=e.target.closest('.chip');if(!b)return;state[key]=b.dataset.v;drawTodos();};};
  chipRow('#tsc','todo_status','tstat');chipRow('#tpc','priority','tpri');
  await loadLists();
  try{todos=await api('/todos');}catch(e){if(gateErr(e))return;const el=$('#list');if(el)el.innerHTML=`<div class="empty">${esc(e.message)}</div>`;return;}
  drawTodos();
}
function drawTodos(){if(!$('#tsc'))return;
  if(state.tstat!=='all'&&!LISTS.todo_status.includes(state.tstat))state.tstat='all';if(state.tpri!=='all'&&!LISTS.priority.includes(state.tpri))state.tpri='all';
  const row=(el,arr,key,allLbl,kind)=>{$(el).innerHTML=['all',...arr].map(v=>`<button class="chip ${state[key]===v?'on':''}" aria-pressed="${state[key]===v?'true':'false'}" data-v="${esc(v)}">${v==='all'?allLbl:esc(v)}</button>`).join('')+editChip(kind);};
  row('#tsc',LISTS.todo_status,'tstat','All status','todo_status');row('#tpc',LISTS.priority,'tpri','All priority','priority');
  const q=state.tq.trim().toLowerCase(),pi=p=>{const i=LISTS.priority.indexOf(p);return i<0?99:i;};
  const rows=todos.filter(t=>(state.tstat==='all'||t.status===state.tstat)&&(state.tpri==='all'||t.priority===state.tpri)&&
    (!q||[t.title,t.notes,t.equipment_name,t.equipment_unit,t.author].some(x=>x&&String(x).toLowerCase().includes(q))))
   .sort((a,b)=>isDone(a)-isDone(b)||pi(a.priority)-pi(b.priority)||(a.due_date||'9999').localeCompare(b.due_date||'9999')||b.created_at.localeCompare(a.created_at));
  const open=todos.filter(t=>!isDone(t)).length,od=todos.filter(t=>!isDone(t)&&t.due_date&&t.due_date<today()).length;
  $('#list').innerHTML=`<div class="mini">${rows.length} of ${todos.length} to-dos · ${open} open${od?` · <b style="color:var(--red)">${od} overdue</b>`:''}</div>`+
   (rows.length?rows.map(t=>`<div class="tcard ${isDone(t)?'done':''} ${prCls(t.priority)}" data-sel="todos" data-id="${t.id}">${X('todos',t.id,t.title)}
     <button class="tcheck" data-done="${t.id}" aria-label="${isDone(t)?'Mark not done':'Mark done'}">${isDone(t)?ic('check',16,3):''}</button>
     <div class="main"><div class="name">${esc(t.title)}</div>
      <div class="sub"><span class="badge ${prCls(t.priority)}">${esc(t.priority||'')}</span><span class="badge b-td">${esc(t.status||'')}</span>${t.due_date?`<span class="due ${!isDone(t)&&t.due_date<today()?'late':''}">${!isDone(t)&&t.due_date<today()?'Overdue':'Due'} ${fmtDate(t.due_date)}</span>`:''}</div>
      ${t.equipment_id&&t.equipment_name?`<button class="eqlink" data-eq="${t.equipment_id}">${ic('truck',15)} ${esc(t.equipment_name)}${t.equipment_unit?' · #'+esc(t.equipment_unit):''}</button>`:''}</div>
     <div class="chev">${ic('chevron-right',20)}</div></div>`).join(''):`<div class="empty">${todos.length?'No to-dos match.':(can('todo_add')?'Nothing to do yet. Tap “Add to-do”.':'Nothing to do yet. Ask your shop admin to add to-dos.')}</div>`);
  $('#list').onclick=e=>{const d=e.target.closest('[data-done]');if(d)return toggleDone(todos.find(t=>t.id===+d.dataset.done));
    const q=e.target.closest('[data-eq]');if(q){location.hash='#/eq/'+q.dataset.eq;return;}
    const c=e.target.closest('.tcard');if(c)todoDetail(todos.find(t=>t.id===+c.dataset.id));};
}
async function toggleDone(t,after){try{const r=await api(`/todos/${t.id}/done`,{method:'PUT',body:{done:!isDone(t)}});t.status=r.status;t.done_at=isDone(t)?new Date().toISOString():null;
  toast(isDone(t)?'Marked done':'Reopened');await loadLists();if(after)after();else drawTodos();}catch(x){toast(x.message);}}
function todoDetail(t){
  const kv=(k,v)=>`<div class="kv"><b>${k}</b><span>${v||'—'}</span></div>`;
  modal(`<h2>${esc(t.title)}</h2><div class="sub" style="margin-bottom:8px"><span class="badge ${prCls(t.priority)}">${esc(t.priority)}</span><span class="badge b-td">${esc(t.status)}</span></div>
   ${t.notes?`<div class="item"><div class="body" style="white-space:pre-wrap">${esc(t.notes)}</div></div>`:''}
   <div class="grid">${kv('Due',t.due_date?fmtDate(t.due_date):'')}${kv('Machine',t.equipment_name?esc(t.equipment_name):'')}${kv('Added by',esc(t.author))}${kv('Added',fmtTime(t.created_at))}${kv('Updated',fmtTime(t.updated_at))}${t.done_at?kv('Done',fmtTime(t.done_at)):''}</div>
   <button class="btn ${isDone(t)?'':'primary'} block" id="dn" style="margin-top:12px">${isDone(t)?'Reopen':'Mark done'}</button>
   ${t.equipment_id&&t.equipment_name?`<button class="btn block" id="oe" style="margin-top:8px">${ic('truck',18)} Open ${esc(t.equipment_name)}</button>`:''}
   <div class="row" style="margin-top:8px"><button class="btn" id="x">Close</button><button class="btn" id="ed">Edit</button></div>`);
  $('#x').onclick=close;$('#ed').onclick=()=>todoForm(t);
  $('#dn').onclick=()=>toggleDone(t,()=>{drawTodos();todoDetail(t);});
  if($('#oe'))$('#oe').onclick=()=>{close();location.hash='#/eq/'+t.equipment_id;};
}
async function todoForm(t){
  const isNew=!t;t=t||{status:roleVal('todo_status','open')||LISTS.todo_status[0],priority:roleVal('priority','normal')||LISTS.priority[0]};
  let eqs=[];try{eqs=await api('/equipment');}catch(e){}
  modal(`<h2>${isNew?'Add To Do':'Edit To Do'}</h2>
   <label for="t_title">What needs doing? *</label><input id="t_title" value="${esc(t.title)}" placeholder="e.g. Replace loader bucket teeth">
   <label for="t_notes">Details</label><textarea id="t_notes" placeholder="Notes, parts needed…">${esc(t.notes)}</textarea>
   <div class="row">${pickField('t_status','Status','todo_status',t.status)}${pickField('t_priority','Priority','priority',t.priority)}</div>
   <label for="t_eq">Machine (optional)</label><select id="t_eq"><option value="">— none —</option>${eqs.map(e=>`<option value="${e.id}" ${+t.equipment_id===e.id?'selected':''}>${esc(e.name)}${e.unit?' · #'+esc(e.unit):''}</option>`).join('')}</select>
   <label for="t_due">Due date (optional)</label><input id="t_due" type="date" value="${esc(t.due_date)}">
   <div class="mini" style="margin-top:8px">${isNew?`Added by <b>${esc(store.name)}</b>`:`Added by <b>${esc(t.author||'—')}</b> · ${fmtTime(t.created_at)}`}</div>
   <div class="row" style="margin-top:16px"><button class="btn" id="x">Cancel</button><button class="btn primary" id="s">Save</button></div>
   ${isNew?'':'<button class="btn danger block" data-perm="todo_delete" id="del" style="margin-top:22px">Delete to-do</button>'}`);
  $('#x').onclick=close;
  $('#s').onclick=async()=>{const b={title:$('#t_title').value.trim(),notes:$('#t_notes').value.trim(),status:pickVal('t_status'),priority:pickVal('t_priority'),equipment_id:$('#t_eq').value||null,due_date:$('#t_due').value||null,author:store.name};
    if(!b.title)return toast('Title is required');
    try{if(isNew)await api('/todos',{method:'POST',body:b});else await api('/todos/'+t.id,{method:'PUT',body:b});close();toast(isNew?'To-do added':'Saved');todoPage();}catch(x){toast(x.message);}};
  if(!isNew)$('#del').onclick=()=>adminConfirm(`Delete “${esc(t.title)}”?`,'This permanently removes this to-do. This cannot be undone.','Delete',async a=>{await api('/todos/'+t.id,{method:'DELETE',admin:a});close();toast('Deleted');todoPage();});
}
// ---------- Priority (v12): separate list of urgent items ----------
const piRole=s=>((LISTS.roles||{}).pri_status||{})[s];
const piDone=t=>piRole(t.status)==='done';
let pitems=[];
function setPriCount(n){PRI_OPEN=n;document.querySelectorAll('.prict').forEach(b=>{b.textContent=n>99?'99+':n;b.setAttribute('aria-label',n+' open priority items');b.hidden=!n;});}
async function refreshPriCount(){try{setPriCount((await api('/priority')).filter(t=>!piDone(t)).length);}catch(e){}}
async function priorityPage(){
  if(shopGated())return;
  header('Priority',false);state.tview='pri';
  state.piq=state.piq||'';state.pstat=state.pstat||'all';state.pcat=state.pcat||'all';
  const remindOn=LS.ff_pri_remind==='1';
  app.innerHTML=SEG('pri')+`<div class="searchrow"><input class="search" id="piq" type="search" aria-label="Search priority items" placeholder="Search priority items" value="${esc(state.piq)}">${SELBTN('pri')}</div>
   ${isNative()?`<button class="btn block" id="remind" type="button" aria-pressed="${remindOn?'true':'false'}">${remindOn?'Daily 7:00 reminder is on':'Remind me daily at 7:00'}</button>`:''}
   <div class="chips" id="psc"></div><div class="chips" id="pcc"></div><div id="list"><div class="empty">Loading…</div></div>
   <button class="btn primary fab pri-fab" data-perm="pri_add" id="add">${ic('plus',20,2.25)}Add priority item</button>`;
  $('#add').onclick=()=>priForm();
  let qt;$('#piq').oninput=e=>{state.piq=e.target.value;clearTimeout(qt);qt=setTimeout(drawPri,150);};
  const chipRow=(id,kind,key)=>{$(id).onclick=e=>{if(e.target.closest('[data-edit]'))return listEditor(kind,priorityPage);const b=e.target.closest('.chip');if(!b)return;state[key]=b.dataset.v;drawPri();};};
  chipRow('#psc','pri_status','pstat');chipRow('#pcc','pri_category','pcat');
  await loadLists();
  try{pitems=await api('/priority');}catch(e){if(gateErr(e))return;const el=$('#list');if(el)el.innerHTML=`<div class="empty">${esc(e.message)}</div>`;return;}
  if($('#remind'))$('#remind').onclick=async()=>{try{if(LS.ff_pri_remind==='1'){LS.removeItem('ff_pri_remind');await syncPriorityReminder(pitems,false);toast('Daily reminder off');}else{LS.ff_pri_remind='1';const ok=await syncPriorityReminder(pitems,true);if(!ok){LS.removeItem('ff_pri_remind');toast('Notifications were not allowed');}else toast('Daily reminder on at 7:00');}priorityPage();}catch(x){toast(x.message||'Could not set a reminder');}};
  drawPri();
}
function drawPri(){if(!$('#psc'))return;
  if(state.pstat!=='all'&&!LISTS.pri_status.includes(state.pstat))state.pstat='all';if(state.pcat!=='all'&&!LISTS.pri_category.includes(state.pcat))state.pcat='all';
  const row=(el,arr,key,allLbl,kind)=>{$(el).innerHTML=['all',...arr].map(v=>`<button class="chip ${state[key]===v?'on':''}" aria-pressed="${state[key]===v?'true':'false'}" data-v="${esc(v)}">${v==='all'?allLbl:esc(v)}</button>`).join('')+editChip(kind);};
  row('#psc',LISTS.pri_status,'pstat','All status','pri_status');row('#pcc',LISTS.pri_category,'pcat','All category','pri_category');
  const q=state.piq.trim().toLowerCase();
  const rows=pitems.filter(t=>(state.pstat==='all'||t.status===state.pstat)&&(state.pcat==='all'||t.category===state.pcat)&&
    (!q||[t.title,t.notes,t.category,t.equipment_name,t.equipment_unit,t.author].some(x=>x&&String(x).toLowerCase().includes(q))))
   .sort((a,b)=>piDone(a)-piDone(b)||(a.due_date||'9999').localeCompare(b.due_date||'9999')||b.created_at.localeCompare(a.created_at));
  const open=pitems.filter(t=>!piDone(t)).length,od=pitems.filter(t=>!piDone(t)&&t.due_date&&t.due_date<today()).length;setPriCount(open);
  if(isNative()&&LS.ff_pri_remind==='1')syncPriorityReminder(pitems,false).catch(()=>{});
  $('#list').innerHTML=`<div class="mini">${rows.length} of ${pitems.length} priority items · ${open} open${od?` · <b style="color:var(--red)">${od} overdue</b>`:''}</div>`+
   (rows.length?rows.map(t=>`<div class="tcard pcard ${piDone(t)?'done':''}" data-sel="priority" data-id="${t.id}">${X('priority',t.id,t.title)}
     <button class="tcheck" data-done="${t.id}" aria-label="${piDone(t)?'Mark not done':'Mark done'}">${piDone(t)?ic('check',16,3):''}</button>
     <div class="main"><div class="name">${esc(t.title)}</div>
      <div class="sub">${t.category?`<span class="badge b-pri">${esc(t.category)}</span>`:''}<span class="badge b-td">${esc(t.status||'')}</span>${t.due_date?`<span class="due ${!piDone(t)&&t.due_date<today()?'late':''}">${!piDone(t)&&t.due_date<today()?'Overdue':'Due'} ${fmtDate(t.due_date)}</span>`:''}</div>
      ${t.equipment_id&&t.equipment_name?`<button class="eqlink" data-eq="${t.equipment_id}">${ic('truck',15)} ${esc(t.equipment_name)}${t.equipment_unit?' · #'+esc(t.equipment_unit):''}</button>`:''}</div>
     <div class="chev">${ic('chevron-right',20)}</div></div>`).join(''):`<div class="empty">${pitems.length?'No priority items match.':(can('pri_add')?'No priority items. Tap “Add priority item” for safety issues or breakdowns.':'No priority items. Ask your shop admin to add priority items.')}</div>`);
  $('#list').onclick=e=>{const d=e.target.closest('[data-done]');if(d)return priDone(pitems.find(t=>t.id===+d.dataset.done));
    const q=e.target.closest('[data-eq]');if(q){location.hash='#/eq/'+q.dataset.eq;return;}
    const c=e.target.closest('.tcard');if(c)priDetail(pitems.find(t=>t.id===+c.dataset.id));};
}
async function priDone(t,after){try{const r=await api(`/priority/${t.id}/done`,{method:'PUT',body:{done:!piDone(t)}});t.status=r.status;t.done_at=piDone(t)?new Date().toISOString():null;
  toast(piDone(t)?'Marked done':'Reopened');await loadLists();if(after)after();else drawPri();}catch(x){toast(x.message);}}
function priDetail(t){
  const kv=(k,v)=>`<div class="kv"><b>${k}</b><span>${v||'—'}</span></div>`;
  modal(`<h2><span class="pri-ic">!</span> ${esc(t.title)}</h2><div class="sub" style="margin-bottom:8px">${t.category?`<span class="badge b-pri">${esc(t.category)}</span>`:''}<span class="badge b-td">${esc(t.status)}</span></div>
   ${t.notes?`<div class="item"><div class="body" style="white-space:pre-wrap">${esc(t.notes)}</div></div>`:''}
   <div class="grid">${kv('Due',t.due_date?fmtDate(t.due_date):'')}${kv('Machine',t.equipment_name?esc(t.equipment_name):'')}${kv('Added by',esc(t.author))}${kv('Added',fmtTime(t.created_at))}${kv('Updated',fmtTime(t.updated_at))}${t.done_at?kv('Done',fmtTime(t.done_at)):''}</div>
   <button class="btn ${piDone(t)?'':'primary'} block" id="dn" style="margin-top:12px">${piDone(t)?'Reopen':'Mark done'}</button>
   ${t.equipment_id&&t.equipment_name?`<button class="btn block" id="oe" style="margin-top:8px">${ic('truck',18)} Open ${esc(t.equipment_name)}</button>`:''}
   <div class="row" style="margin-top:8px"><button class="btn" id="x">Close</button><button class="btn" id="ed">Edit</button></div>`);
  $('#x').onclick=close;$('#ed').onclick=()=>priForm(t);
  $('#dn').onclick=()=>priDone(t,()=>{drawPri();priDetail(t);});
  if($('#oe'))$('#oe').onclick=()=>{close();location.hash='#/eq/'+t.equipment_id;};
}
async function priForm(t){
  const isNew=!t;t=t||{status:roleVal('pri_status','open')||LISTS.pri_status[0]};
  let eqs=[];try{eqs=await api('/equipment');}catch(e){}
  modal(`<h2>${isNew?'Add Priority Item':'Edit Priority Item'}</h2>
   <label for="pi_title">What’s urgent? *</label><input id="pi_title" value="${esc(t.title)}" placeholder="e.g. Loader brakes soft – do not run">
   <label for="pi_notes">Details</label><textarea id="pi_notes" placeholder="What happened, what’s needed…">${esc(t.notes)}</textarea>
   <div class="row">${pickField('pi_status','Status','pri_status',t.status)}${pickField('pi_category','Category','pri_category',t.category)}</div>
   <label for="pi_eq">Machine (optional)</label><select id="pi_eq"><option value="">— none —</option>${eqs.map(e=>`<option value="${e.id}" ${+t.equipment_id===e.id?'selected':''}>${esc(e.name)}${e.unit?' · #'+esc(e.unit):''}</option>`).join('')}</select>
   <label for="pi_due">Due date (optional)</label><input id="pi_due" type="date" value="${esc(t.due_date)}">
   <div class="mini" style="margin-top:8px">${isNew?`Added by <b>${esc(store.name)}</b>`:`Added by <b>${esc(t.author||'—')}</b> · ${fmtTime(t.created_at)}`}</div>
   <div class="row" style="margin-top:16px"><button class="btn" id="x">Cancel</button><button class="btn primary" id="s">Save</button></div>
   ${isNew?'':'<button class="btn danger block" data-perm="pri_delete" id="del" style="margin-top:22px">Delete priority item</button>'}`);
  $('#x').onclick=close;
  $('#s').onclick=async()=>{const b={title:$('#pi_title').value.trim(),notes:$('#pi_notes').value.trim(),status:pickVal('pi_status'),category:pickVal('pi_category'),equipment_id:$('#pi_eq').value||null,due_date:$('#pi_due').value||null,author:store.name};
    if(!b.title)return toast('Title is required');
    try{if(isNew)await api('/priority',{method:'POST',body:b});else await api('/priority/'+t.id,{method:'PUT',body:b});close();toast(isNew?'Priority item added':'Saved');priorityPage();}catch(x){toast(x.message);}};
  if(!isNew)$('#del').onclick=()=>adminConfirm(`Delete “${esc(t.title)}”?`,'This permanently removes this priority item. This cannot be undone.','Delete',async()=>{await api('/priority/'+t.id,{method:'DELETE'});close();toast('Deleted');priorityPage();});
}
// ---------- v14: ✕ delete on cards + Select / mass delete ----------
const XK={equipment:{path:'/equipment/',perm:'eq_delete',one:'machine'},loose:{path:'/loose/',perm:'parts_delete',one:'part'},parts:{path:'/parts/',perm:'parts_delete',one:'part'},
  todos:{path:'/todos/',perm:'todo_delete',one:'to-do'},priority:{path:'/priority/',perm:'pri_delete',one:'priority item'},notes:{path:'/notes/',perm:'records_delete',one:'note'},
  service:{path:'/service/',perm:'records_delete',one:'service record'},checklists:{path:'/checklists/',perm:'records_delete',one:'checklist'},
  inspections:{path:'/inspections/',perm:'records_delete',one:'inspection'},docs:{path:'/docs/',perm:'records_delete',one:'document'}};
const EQ_NOTE='Its notes, service records, parts, checklists, inspections and manuals are deleted too. Linked to-dos and priority items are kept (just unlinked).';
// ✕ is a span (cards are <button>s, and buttons can't hold buttons)
const X=(k,id,nm)=>`<span class="xdel" role="button" tabindex="0" data-perm="${XK[k].perm}" data-xk="${k}" data-id="${id}" data-nm="${esc(nm||'')}" aria-label="Delete ${esc(nm||XK[k].one)}">${ic('x',18)}</span>`;
const SELPERM={eq:'eq_delete',parts:'parts_delete',todo:'todo_delete',pri:'pri_delete'};
const SELBTN=pg=>`<div class="seltools" data-perm="${SELPERM[pg]}"><button class="btn selbtn" id="selbtn" onclick="selStart()" aria-label="Select items to delete">${ic('square-check',18)}<span class="btn-label">Select</span></button></div>`;
const SEL={on:false,set:new Set()};
async function bulkDelete(items){const by={};items.forEach(s=>{const [k,id]=s.split(':');(by[k]=by[k]||[]).push(+id);});
  for(const k in by){if(isDemo()){for(const id of by[k])await api(XK[k].path+id,{method:'DELETE'});}else await api('/bulk-delete',{method:'POST',body:{kind:k,ids:by[k]}});}}
function selCards(){return [...document.querySelectorAll('#app [data-sel]')];}
function selStart(){SEL.on=true;SEL.set.clear();document.body.classList.add('selmode');selDraw();}
function selStop(){SEL.on=false;SEL.set.clear();document.body.classList.remove('selmode');const b=$('#selbar');if(b)b.remove();selCards().forEach(c=>c.classList.remove('sel'));}
function selDraw(){if(!SEL.on)return;const vis=selCards(),keys=vis.map(c=>c.dataset.sel+':'+c.dataset.id);
  for(const s of [...SEL.set])if(!keys.includes(s))SEL.set.delete(s); // only what's on screen (after filters/search)
  vis.forEach(c=>c.classList.toggle('sel',SEL.set.has(c.dataset.sel+':'+c.dataset.id)));
  let b=$('#selbar');if(!b){b=document.createElement('div');b.id='selbar';document.body.appendChild(b);}
  const n=SEL.set.size,all=n&&n===vis.length;
  const html=`<div class="selcount"><b>${n}</b> selected · ${vis.length} shown</div><div class="row"><button class="btn" id="selall">${all?'Clear all':`Select all (${vis.length})`}</button><button class="btn danger" id="seldel" ${n?'':'disabled'}>Delete (${n})</button></div><button class="btn block" id="seldone">Done</button>`;
  if(b.innerHTML!==html)b.innerHTML=html;
  $('#selall').onclick=()=>{if(all)SEL.set.clear();else keys.forEach(k=>SEL.set.add(k));selDraw();};
  $('#seldone').onclick=selStop;
  $('#seldel').onclick=()=>{const items=[...SEL.set];if(!items.length)return;const eq=items.some(s=>s.startsWith('equipment:'));
    adminConfirm(`Delete ${items.length} item${items.length>1?'s':''}?`,`This can’t be undone.${eq?' '+EQ_NOTE:''}`,`Delete (${items.length})`,async()=>{await bulkDelete(items);close();toast(`Deleted ${items.length}`);selStop();route();});};
}
new MutationObserver(()=>{if(SEL.on)selDraw();}).observe(document.getElementById('app'),{childList:true,subtree:true});
document.addEventListener('click',e=>{
  const x=e.target.closest('.xdel');
  if(x){e.preventDefault();e.stopPropagation();const k=x.dataset.xk,K=XK[k],nm=x.dataset.nm||('this '+K.one);
    adminConfirm(`Delete “${esc(nm)}”?`,`This can’t be undone.${k==='equipment'?' '+EQ_NOTE:''}`,'Delete',async()=>{await api(K.path+x.dataset.id,{method:'DELETE'});close();toast('Deleted');route();});return;}
  if(SEL.on){const c=e.target.closest('#app [data-sel]');if(c){e.preventDefault();e.stopPropagation();const key=c.dataset.sel+':'+c.dataset.id;SEL.set.has(key)?SEL.set.delete(key):SEL.set.add(key);selDraw();}}
},true);
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.classList&&e.target.classList.contains('xdel')){e.preventDefault();e.target.click();}},true);
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;const m=$('#modal');if(!m||m.hidden)return;e.preventDefault();askClose();});
// ---------- People & permissions (v11) ----------
let ME=null;try{ME=JSON.parse(LS.ff_me||'null');}catch(e){}
const DEMO_ME={user:{id:1,name:'Demo User',role:'admin',is_owner:true},perms:{eq_add:1,eq_delete:1,parts_add:1,parts_delete:1,todo_add:1,todo_delete:1,pri_add:1,pri_delete:1,records_add:1,records_delete:1,lists_edit:1}};
const isAdmin=()=>isDemo()||(ME&&ME.user.role==='admin');
const can=p=>isDemo()||!!(ME&&(ME.user.role==='admin'||ME.perms[p]));
async function loadMe(){if(isDemo())return;try{ME=await api('/me');LS.ff_me=JSON.stringify(ME);store.name=ME.user.name;}catch(e){}}
// anything marked data-perm="x" is hidden for people without permission x (the server also refuses)
const gate=()=>document.querySelectorAll('[data-perm]').forEach(el=>{const ok=can(el.dataset.perm);if(el.hidden===ok)el.hidden=!ok;});
new MutationObserver(gate).observe(document.body,{childList:true,subtree:true});
async function peopleSheet(){
  let d;try{d=await api('/people');}catch(x){return toast(x.message);}
  const L=d.labels,mp=d.member_perms;
  modal(`<h2>People & permissions</h2>
   ${shopCodeBlock()}
   <div class="mini">Everyone signs in with their <b>name + PIN</b>. Admins can do everything. Members can do what’s switched on below.</div>
   <div class="sec-h">People (${d.people.length})</div>
   ${d.people.map(u=>`<div class="person" data-id="${u.id}"><div class="pmain"><b>${esc(u.name)}</b>${u.is_owner?'<span class="badge b-owner">Owner</span>':''}
     <div class="mini">${u.role==='admin'?'Admin – full access':'Member'}</div></div>
     ${u.is_owner?'':`<select class="prole" aria-label="Role for ${esc(u.name)}"><option value="member" ${u.role==='member'?'selected':''}>Member</option><option value="admin" ${u.role==='admin'?'selected':''}>Admin</option></select>
     <div class="row pbtns"><button class="btn ppin">Reset PIN</button><button class="btn danger prm">Remove</button></div>`}</div>`).join('')}
   <button class="btn primary block" id="addper" style="margin-top:10px">Add person</button>
   <div class="sec-h" style="margin-top:20px">What members can do</div>
   <div class="mini">Members can always view and edit everything. These switches control adding and deleting.</div>
   ${Object.keys(L).map(k=>`<label class="toggle"><span>${esc(L[k])}</span><input type="checkbox" data-k="${k}" ${mp[k]?'checked':''}><i></i></label>`).join('')}
   <button class="btn block" id="x" style="margin-top:16px">Done</button>`);
  wireShopCode();
  $('#x').onclick=close;$('#addper').onclick=()=>personForm();
  const M=$('#modal');
  M.querySelectorAll('.toggle input').forEach(c=>c.onchange=async()=>{try{await api('/permissions',{method:'PUT',body:{[c.dataset.k]:c.checked}});toast('Saved');}catch(x){c.checked=!c.checked;toast(x.message);}});
  M.querySelectorAll('.person').forEach(row=>{const id=+row.dataset.id,u=d.people.find(p=>p.id===id);if(u.is_owner)return;
    row.querySelector('.prole').onchange=async ev=>{try{await api('/people/'+id,{method:'PUT',body:{role:ev.target.value}});toast(u.name+' is now '+(ev.target.value==='admin'?'an Admin':'a Member'));await loadMe();peopleSheet();}catch(x){toast(x.message);peopleSheet();}};
    row.querySelector('.ppin').onclick=()=>personForm(u);
    row.querySelector('.prm').onclick=()=>adminConfirm(`Remove ${esc(u.name)}?`,'They won’t be able to sign in any more. Their notes and records stay.','Remove',async()=>{await api('/people/'+id,{method:'DELETE'});toast('Removed');peopleSheet();});});
}
function personForm(u){
  modal(`<h2>${u?'Reset PIN – '+esc(u.name):'Add Person'}</h2>
   ${u?'':'<label for="pn">Name (how they sign in)</label><input id="pn" autocomplete="off" placeholder="e.g. Mike Jones">'}
   <label for="pp">${u?'New':''} PIN (4–8 numbers)</label><input id="pp" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off" placeholder="e.g. 4821">
   ${u?'<div class="mini">They’ll be signed out and need the new PIN.</div>':`<label for="pr">Role</label><select id="pr"><option value="member">Member (default)</option><option value="admin">Admin – full access</option></select>`}
   <div class="mini" style="margin-top:8px">Send them the shop code${(ME&&ME.shop&&ME.shop.code)?' <b>'+esc(ME.shop.code)+'</b>':''}, their name and PIN. They sign in once and this device remembers them.</div>
   <button class="btn block" id="sharejoin" type="button" style="margin-top:8px">Share shop code, name and PIN</button>
   <div class="err" id="er"></div><div class="row" style="margin-top:14px"><button class="btn" id="x">Cancel</button><button class="btn primary" id="s">Save</button></div>`);
  $('#x').onclick=peopleSheet;
  $('#sharejoin').onclick=async()=>{const code=(ME&&ME.shop&&ME.shop.code)||'';const name=u?u.name:($('#pn')&&$('#pn').value.trim());const pin=$('#pp').value.trim();
    try{await shareText('Fleet Files sign-in','Shop code: '+code+'\nName: '+(name||'')+'\nPIN: '+pin);}catch(x){if(x&&x.name==='AbortError')return;toast((x&&x.message)||'Could not share');}};
  $('#s').onclick=async()=>{const pin=$('#pp').value.trim();if(!/^\d{4,8}$/.test(pin))return $('#er').textContent='PIN must be 4–8 numbers.';
    try{if(u)await api('/people/'+u.id,{method:'PUT',body:{pin}});else{const name=$('#pn').value.trim();if(!name)return $('#er').textContent='Enter a name.';await api('/people',{method:'POST',body:{name,pin,role:$('#pr').value}});}
      toast(u?'PIN reset':'Person added');peopleSheet();}catch(x){$('#er').textContent=x.message;}};
}
function privacySheet(){
  const demo=isDemo();
  modal(`<h2>Privacy &amp; Data</h2>
   <p class="mini">What Fleet Files stores to run the app:</p>
   <div class="item"><b>Your account</b><div class="mini">Your name, your role, and your PIN (saved only as a scrambled hash, never the PIN itself).</div></div>
   <div class="item"><b>Your shop’s records</b><div class="mini">Equipment, service records, notes, parts, checklists, inspections, to-dos and priority items, with the name of who added them.</div></div>
   <div class="item"><b>Photos and files</b><div class="mini">Photos and documents you add. Everyone in your shop can see them.</div></div>
   <p class="mini" style="margin-top:12px">No ads, no tracking, no analytics. We don’t collect your location, contacts, email or phone number, and we don’t sell your information. Data is sent over an encrypted connection.${demo?' In demo mode everything stays on this phone.':' Delete My Account removes your sign-in. Your name is taken off notes and records you wrote. Equipment, parts, and shop history stay.'}</p>
   <a class="btn block" href="${PRIVACY_URL}" target="_blank" rel="noopener" style="margin-top:10px;text-align:center;text-decoration:none;color:var(--text)">Read the Privacy Policy</a>
   ${demo?'':'<button class="btn block" id="delme" style="margin-top:10px;color:var(--red)">Delete My Account</button>'}
   ${(!demo&&ME&&ME.user&&ME.user.is_owner&&ME.shop&&Number(ME.shop.id)!==1)?'<button class="btn danger block" id="delshop" type="button" style="margin-top:10px">Delete shop and all data</button>':''}
   <button class="btn block" id="x" style="margin-top:10px">Close</button>`);
  $('#x').onclick=close;
  if($('#delme'))$('#delme').onclick=deleteAccount;
  if($('#delshop'))$('#delshop').onclick=deleteShopSheet;
}
function deleteShopSheet(){
  modal(`<h2>Delete shop and all data?</h2>
   <p>This permanently deletes this shop, its people, and every equipment, parts, to-do, priority, inspection and document record. This can’t be undone.</p>
   <p>Deleting the shop doesn’t cancel the Apple subscription. Cancel that in Settings &gt; Apple ID &gt; Subscriptions.</p>
   <label for="sp">Enter your PIN</label><input id="sp" type="password" inputmode="numeric" autocomplete="off">
   <div class="err" id="er"></div>
   <div class="row" style="margin-top:12px"><button class="btn" id="x" type="button">Cancel</button><button class="btn danger" id="y" type="button">Delete shop</button></div>`);
  $('#x').onclick=privacySheet;
  $('#y').onclick=async()=>{const pin=$('#sp').value.trim();if(!pin)return $('#er').textContent='Enter your PIN.';
    try{await api('/shop',{method:'DELETE',body:{pin}});toast('Shop deleted');signOutLocal();}catch(x){$('#er').textContent=x.message;}};
}
async function credits(){const c=window.FF_CREDITS||await fetch('/photos/credits.json').then(r=>r.json()).catch(()=>({}));
  modal(`<h2>Photo credits</h2><p class="mini">Photos from Wikimedia Commons, used under their licenses. Resized or cropped, and manufacturer marks removed where they showed.</p>${Object.entries(c).map(([k,v])=>`<div class="item"><b style="text-transform:capitalize">${esc(k.replace('-',' '))}</b><div class="mini">${esc(v.author)} · ${esc(v.license)}</div><a href="${esc(v.page)}" target="_blank" rel="noopener" style="word-break:break-all;font-size:14px">${esc(v.page)}</a></div>`).join('')}<button class="btn block" id="x">Close</button>`);$('#x').onclick=close;}
new MutationObserver(()=>document.querySelectorAll('img').forEach(img=>{const src=img.getAttribute('src')||'';if(img.dataset.authdone||src.indexOf('/api/')<0||src.indexOf('/photo')<0)return;img.dataset.authdone='1';fetch(src,{headers:{'x-session':store.token||''},credentials:'include'}).then(r=>r.ok?r.blob():null).then(b=>{if(b)img.src=URL.createObjectURL(b);}).catch(()=>{});})).observe(document.body,{childList:true,subtree:true});
try{if('serviceWorker' in navigator&&location.protocol!=='file:'&&!window.FF_STANDALONE&&!isNative())navigator.serviceWorker.register('/sw.js').catch(function(){});}catch(e){}
bootNative();
route();
window.FF_STARTED=true;document.querySelectorAll('.ffstatic-note').forEach(n=>n.remove());
