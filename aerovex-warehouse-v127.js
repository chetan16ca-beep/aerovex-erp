/* V127 | Warehouse & Transfers — explicit opening allocation and internal transfer register.
 * Does not alter purchases, challans, invoices, V124 stock ledger or raw SRL balances.
 * No opening allocation is guessed; completion requires current verified source stock and known source/destination.
 * Any unallocated external movement after the opening date holds the applicable warehouse quantities.
 */
(function(root){
'use strict';
const S=v=>String(v??'').trim(),L=v=>S(v).toLowerCase().replace(/\s+/g,' '),E=v=>S(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const arr=(d,k)=>Array.isArray(d?.[k])?d[k]:[];
const active=x=>!!x&&!x.isDeleted&&!x.deleted&&!x.voided&&!x.archived&&!x.draft&&!['deleted','cancelled','canceled','void','voided','draft','archived','preview'].includes(L(x.status));
const q=v=>{if(v==null||S(v)==='')return null;const n=Number(S(v).replace(/,/g,''));return Number.isFinite(n)&&n>=0&&Number.isSafeInteger(Math.round(n*1e6))&&Math.abs(Math.round(n*1e6)/1e6-n)<1e-10?n:null};
const round=n=>Math.round((n+Number.EPSILON)*1e6)/1e6;
const date=v=>{const s=S(v),m=s.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T| )/),n=s.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/),a=m?m.slice(1,4).join('-'):n?[n[3],n[2],n[1]].join('-'):'';if(!a)return '';const dt=new Date(a+'T00:00:00Z');return !Number.isNaN(+dt)&&dt.toISOString().slice(0,10)===a?a:''};
const dayOf=t=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t));
const today=()=>dayOf(Date.now());
const setupField='aerovexWarehouseSetupV127',transferField='aerovexWarehouseTransfersV127';
const fields=['description','moc','micron','size','hsn','unit'];
const normalized=x=>Object.fromEntries(fields.map(k=>[k,S(k==='description'?x?.description||x?.productName||x?.name:x?.[k])]));
const key=x=>{const a=Object.values(normalized(x));return a[0]&&a[5]&&!a.some(v=>v.includes('|'))?a.map(L).join('|'):null};
const label=x=>Object.values(normalized(x)).slice(0,5).filter(Boolean).join(' · ');
const whId=name=>'warehouse:'+L(name);
function validSetup(input){
 if(!input||input.confirmed!==true||!date(input.openingDate)||date(input.openingDate)!==input.openingDate||!Array.isArray(input.warehouses)||!Array.isArray(input.openings)||!input.openings.length||input.warehouses.length<2)return null;
 const ids=new Set(),wh=[];
 for(const x of input.warehouses){const name=S(x?.name),id=whId(name);if(!name||name.includes('|')||x.id!==id||ids.has(id))return null;ids.add(id);wh.push({id,name});}
 const pairs=new Set(),rows=[];
 for(const x of input.openings){const k=key(x),qty=q(x?.qty),id=S(x?.warehouseId),pair=JSON.stringify([id,k]);if(!ids.has(id)||!k||qty===null||pairs.has(pair))return null;pairs.add(pair);rows.push({...normalized(x),warehouseId:id,key:k,qty});}
 return {openingDate:input.openingDate,warehouses:wh,openings:rows};
}
function parseSetup(names,statement,openingDate){
 const n=S(names).split(/\r?\n/).map(S).filter(Boolean),warehouses=n.map(name=>({id:whId(name),name}));
 const openings=S(statement).split(/\r?\n/).map(S).filter(Boolean).map(line=>{
  const parts=line.split(line.includes('\t')?'\t':'|').map(S);
  if(parts.length!==8)throw Error('Use Warehouse | Description | MOC | Micron | Size | HSN | Unit | Qty.');
  const [name,...rest]=parts,qty=q(rest.pop());return {warehouseId:whId(name),...Object.fromEntries(fields.map((k,i)=>[k,rest[i]])),qty};
 });
 const result={confirmed:true,openingDate,warehouses,openings};
 if(!validSetup(result)||openingDate>today())throw Error('At least two unique warehouses, valid as-of date, unique exact item/warehouse and nonnegative opening quantities required.');
 return result;
}
function stockSnapshot(d,asOf=today(),books=root.AerovexAutoBooks){
 if(!date(asOf)||asOf!==date(asOf))throw Error('Choose a valid date.');
 const setup=validSetup(d?.[setupField]),warnings=[],rows=[],transfers=[];
 if(!setup||setup.openingDate>asOf)return {asOf,setup:null,rows,transfers,warnings:['No verified warehouse opening for this date. Global ERP stock is not assigned to warehouses automatically.']};
 if(typeof books?.stockLedger!=='function')throw Error('Stock Ledger unavailable; reload ERP.');
 const opening=books.stockLedger(d,setup.openingDate),current=books.stockLedger(d,asOf),groups=new Map(),byWarehouse=new Map(setup.warehouses.map(w=>[w.id,w])),mapStock=rows=>new Map(rows.map(r=>[key(r),r]));
 const atStart=mapStock(opening.rows),atNow=mapStock(current.rows);
 for(const o of setup.openings){
  const g=groups.get(o.key)||{key:o.key,...normalized(o),label:label(o),qtyByWarehouse:new Map(),reason:[],openingTotal:0};
  g.qtyByWarehouse.set(o.warehouseId,o.qty);g.openingTotal=round(g.openingTotal+o.qty);groups.set(o.key,g);
 }
 // Unallocated or zero-unconfirmed destination remains unknown, never inferred as zero.
 for(const g of groups.values()){
  const start=atStart.get(g.key),now=atNow.get(g.key);
  if(g.qtyByWarehouse.size!==setup.warehouses.length)g.reason.push('Explicit opening required for every warehouse, including zero.');
  if(!opening.opening||start?.closing==null)g.reason.push('V124 book opening/closing not verified.');
  else if(round(start.closing)!==g.openingTotal)g.reason.push('Warehouse opening sum differs from V124 booked closing.');
  if(now?.closing==null||!current.opening)g.reason.push('Current V124 stock requires review.');
  else if(round(now.closing)!==g.openingTotal)g.reason.push('Current V124 total differs from opening allocation.');
  if(now?.events?.some(e=>e.date>setup.openingDate&&e.date<=asOf))g.reason.push('External movement after warehouse opening is not warehouse-allocated.');
 }
 const all=arr(d,transferField),seen=new Map(),times=new Map();
 for(const t of all){const id=L(t?.id);if(id)seen.set(id,(seen.get(id)||0)+1);if(t?.status==='completed'&&t.completedAt&&date(t.completedDate)<=asOf){const k=JSON.stringify([t.key,t.completedAt]);times.set(k,(times.get(k)||0)+1);}}
 const completed=[];let orphanCompleted=false;
 for(const t of all){
  const id=S(t?.id),g=groups.get(S(t?.key)),qty=q(t?.qty),validDate=date(t?.plannedDate),status=L(t?.status);
  let reason='';
  if(!id||seen.get(L(id))!==1)reason='Missing or duplicate transfer ID';
  else if(!g||!byWarehouse.has(t.from)||!byWarehouse.has(t.to)||t.from===t.to||qty===null||qty<=0||!validDate||validDate<=setup.openingDate||t.setupOpeningDate!==setup.openingDate)reason='Item, warehouse, quantity or opening reference invalid';
  else if(!['draft','completed','cancelled'].includes(status))reason='Unknown transfer status';
  if(status==='completed'){
   const cd=date(t?.completedDate),stamp=S(t?.completedAt),ts=Date.parse(stamp);
   if(cd&&cd>asOf)continue;
   if(!reason&&(!cd||cd<=setup.openingDate||cd<validDate||!Number.isFinite(ts)||dayOf(ts)!==cd||times.get(JSON.stringify([t.key,stamp]))>1||t.confirmed!==true))reason='Completion date, time or explicit confirmation invalid';
   if(!reason&&cd>asOf)continue;
   if(!reason)completed.push({t,g,qty,ts});
   else if(g)g.reason.push(id+': '+reason);
   else{orphanCompleted=true;warnings.push((id||'Unnumbered transfer')+': '+reason);}
  }
  transfers.push({id,key:S(t?.key),item:g?.label||S(t?.key),from:byWarehouse.get(t?.from)?.name||S(t?.from),to:byWarehouse.get(t?.to)?.name||S(t?.to),fromId:t?.from,toId:t?.to,qty,status:reason?'Review':status,reason,plannedDate:S(t?.plannedDate),completedDate:S(t?.completedDate),unit:g?.unit||''});
 }
 completed.sort((a,b)=>a.t.completedDate.localeCompare(b.t.completedDate)||a.ts-b.ts||S(a.t.id).localeCompare(S(b.t.id)));
 for(const x of completed){
  const {t,g,qty}=x;
  if(g.reason.length)continue; // no reliable allocation when any validation is unresolved
  const balance=g.qtyByWarehouse.get(t.from),dest=g.qtyByWarehouse.get(t.to);
  if(balance==null||dest==null||round(balance)<qty){g.reason.push(t.id+': historical completed transfer exceeds source stock or destination unknown');continue;}
  g.qtyByWarehouse.set(t.from,round(balance-qty));g.qtyByWarehouse.set(t.to,round(dest+qty));
 }
 for(const g of groups.values()){
  const known=!g.reason.length;
  for(const w of setup.warehouses)rows.push({warehouseId:w.id,warehouse:w.name,key:g.key,...normalized(g),item:g.label,opening:setup.openings.find(o=>o.key===g.key&&o.warehouseId===w.id)?.qty??null,qty:known?g.qtyByWarehouse.get(w.id):null,status:known?'Verified opening + completed transfers only':'Review',reason:g.reason.join(' ')});
  if(!known)warnings.push(g.label+' ('+g.unit+'): '+g.reason.join(' '));
 }
 // An orphan completed transfer with unknown product identity can be any inventory item.
 // Hold all allocations so missing SKU cannot silently misstate current warehouse stock.
 if(orphanCompleted){
  for(const r of rows){r.qty=null;r.status='Review';r.reason=(r.reason+' Unassigned completed transfer.').trim();}
 }
 for(const x of current.rows){const k=key(x);if(k&&!groups.has(k)){rows.push({warehouse:'Unallocated',warehouseId:null,key:k,...normalized(x),item:label(x),opening:null,qty:null,status:'Review',reason:'No warehouse opening for this booked product.'});warnings.push(label(x)+' ('+S(x.unit)+'): warehouse opening not supplied.');}}
 return {asOf,setup,rows,transfers,warnings:[...new Set(warnings)]};
}
function addDraft(d,input,asOf=today()){
 const setup=validSetup(d?.[setupField]);if(!setup)throw Error('Confirm a warehouse opening before planning transfers.');
 const warehouses=new Set(setup.warehouses.map(w=>w.id)),source=input?.from,dest=input?.to,k=S(input?.key),qty=q(input?.qty),plannedDate=date(input?.plannedDate),id=S(input?.id);
 if(!id||arr(d,transferField).some(x=>L(x.id)===L(id))||!warehouses.has(source)||!warehouses.has(dest)||source===dest||!setup.openings.some(x=>x.key===k)||qty===null||qty<=0||!plannedDate||plannedDate<=setup.openingDate||plannedDate<asOf)throw Error('Choose two distinct warehouses, an exact opening item, unique ID, positive quantity and a planned date after opening.');
 // A draft is only a plan. It reserves or issues no actual stock.
 return [...arr(d,transferField),{id,key:k,from:source,to:dest,qty,plannedDate,setupOpeningDate:setup.openingDate,status:'draft'}];
}
function complete(d,id,completionDate,stamp,books=root.AerovexAutoBooks){
 if(!date(completionDate)||date(completionDate)!==completionDate||!Number.isFinite(Date.parse(stamp))||dayOf(Date.parse(stamp))!==completionDate)throw Error('Invalid completion date/time.');
 const all=arr(d,transferField),matches=all.filter(t=>L(t.id)===L(id));
 if(matches.length!==1||matches[0].status!=='draft')throw Error('Only one valid draft may be completed once.');
 const t=matches[0],report=stockSnapshot(d,completionDate,books),view=report.transfers.find(x=>x.id===id);
 if(!report.setup||view?.status!=='draft'||date(t.plannedDate)>completionDate||completionDate<=report.setup.openingDate)throw Error('Transfer plan or opening needs review.');
 const from=report.rows.find(x=>x.key===t.key&&x.warehouseId===t.from),to=report.rows.find(x=>x.key===t.key&&x.warehouseId===t.to),qty=q(t.qty);
 if(qty===null||qty<=0||from?.qty==null||to?.qty==null||round(from.qty)<qty)throw Error('Source/destination stock unknown or insufficient; no transfer posted.');
 const result=all.map(x=>x===t?{...x,status:'completed',confirmed:true,completedDate:completionDate,completedAt:stamp}:x);
 const next=stockSnapshot({...d,[transferField]:result},completionDate,books);
 const after=next.rows.find(x=>x.key===t.key&&x.warehouseId===t.from),afterTo=next.rows.find(x=>x.key===t.key&&x.warehouseId===t.to);
 if(after?.qty==null||afterTo?.qty==null||after.qty!==round(from.qty-qty)||afterTo.qty!==round(to.qty+qty))throw Error('Transfer validation failed; no transfer posted.');
 return result;
}
function cancelDraft(d,id){
 const all=arr(d,transferField),matches=all.filter(t=>L(t.id)===L(id));
 if(matches.length!==1||matches[0].status!=='draft')throw Error('Only a unique draft can be cancelled.');
 return all.map(t=>t===matches[0]?{...t,status:'cancelled'}:t);
}
function batchExpiry(d,asOf=today()){
 if(!date(asOf)||date(asOf)!==asOf)throw Error('Choose a valid date.');
 const rows=[];
 const batch=x=>S(x?.batchNo||x?.batchNumber||x?.batch||x?.lotNo||x?.lotNumber||x?.lot);
 const exp=x=>S(x?.expiryDate||x?.expiry||x?.expirationDate||x?.expDate||x?.expireDate||x?.expiryOn);
 const add=(kind,ref,x)=>{
  const b=batch(x),raw=exp(x),expiry=date(raw),days=expiry?Math.round((Date.parse(expiry+'T00:00:00Z')-Date.parse(asOf+'T00:00:00Z'))/864e5):null;
  rows.push({kind,ref,description:label(x)||[S(x.cloth),S(x.width)&&('Width '+S(x.width))].filter(Boolean).join(' · '),batch:b||null,expiry:expiry||null,expiryRecorded:raw||null,days,qty:q(x.qty??x.quantity??x.opening),unit:S(x.unit)||(kind==='Raw SRL'?'MTR':''),status:days===null?'Expiry unknown / invalid':days<0?'Expired':days<=30?'Within 30 days':'Beyond 30 days'});
 };
 for(const p of arr(d,'purchases').filter(active)){
  const dt=date(p.date||p.invoiceDate||p.billDate);if(dt&&dt>asOf)continue;
  const ref=S(p.documentNo||p.invoiceNo||p.supplierInvoice||p.supplierBillNo||p.no||p.id)||'Unnumbered purchase';
  if(Array.isArray(p.items)&&p.items.length)p.items.forEach((x,i)=>add('Purchase line',ref+' / '+(i+1),x));
  else add('Purchase record',ref,p);
 }
 for(const r of arr(d,'store').filter(active))add('Raw SRL',S(r.srl||r.serial||r.srlNo)||'SRL unknown',r);
 for(const p of arr(d,'products').filter(active))if(batch(p)||exp(p))add('Product master',S(p.code||p.productCode)||'Master record',p);
 return rows.sort((a,b)=>(a.days??Infinity)-(b.days??Infinity)||a.ref.localeCompare(b.ref));
}
root.AerovexWarehouseV127={version:127,key,whId,parseSetup,validSetup,stockSnapshot,addDraft,complete,cancelDraft,batchExpiry};
if(typeof document==='undefined'||typeof db==='undefined'||typeof show!=='function')return;
const $=id=>document.getElementById(id),Q=n=>n===null||n===undefined?'—':Number(n).toLocaleString('en-IN',{maximumFractionDigits:6});
const table=(heads,rows)=>'<div style="overflow:auto;max-height:48vh"><table style="width:100%;min-width:680px;border-collapse:collapse"><thead><tr>'+heads.map(h=>'<th style="background:#e5f4eb;border:1px solid #c7ddd0;padding:7px;text-align:left">'+E(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td style="border:1px solid #c7ddd0;padding:7px">'+E(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const notes=w=>w.length?'<details><summary>Review notes ('+w.length+')</summary><ul>'+w.map(x=>'<li>'+E(x)+'</li>').join('')+'</ul></details>':'';
const print=(title,body)=>typeof root.axPrintSafe==='function'?root.axPrintSafe({html:'<article style="font:12px Arial"><h1>AEROVEX FILTRATION</h1><h2>'+E(title)+'</h2>'+body+'</article>',title,landscape:true}):alert('Print unavailable. Reload ERP.');
function commit(field,value,message){
 const k='aerovex-erp-data-v1',prior=localStorage.getItem(k);
 if(prior===null||!root.AerovexReorderV126?.matchesSaved?.(JSON.parse(prior),db))throw Error('Data changed or is unavailable; reload before saving.');
 const next={...db,[field]:value,auditLog:[...arr(db,'auditLog'),{date:new Date().toISOString(),module:field,action:message}].slice(-400)};
 localStorage.setItem('aerovex-erp-before-warehouse-v127',prior);localStorage.setItem(k,JSON.stringify(next));
 const read=JSON.parse(localStorage.getItem(k));if(JSON.stringify(read[field])!==JSON.stringify(value))throw Error('Local save receipt not verified.');
 db=next;try{render()}catch(_){} // No source stock or accounting changes.
}
function openWarehouse(){
 let r,draft;
 show('Warehouse & Transfers','<section class="axAB"><p><b>Trading stock allocation only.</b> V124 stock ledger and raw SRL balances remain untouched. Commitments/drafts do not reserve or move stock. Verified opening must reconcile to V124 closing and external movements after opening must be allocated before any actual transfer can be completed here.</p><button type="button" id="axWHPrint">Print Warehouse Register</button> <button type="button" id="axWHStock">Open Stock Ledger</button><div id="axWHBody"></div><details><summary>Warehouse setup — verified end-of-day opening</summary><p>One distinct warehouse name per line. Enter exact item opening for every warehouse, including explicit zero. Transfer dates must be after the opening date. Existing transfer history prevents replacing the opening; reconcile before changing.</p><label>Opening date <input type="date" id="axWHOpenDate"></label><label>Warehouse names<textarea id="axWHNames" rows="3" style="width:100%" placeholder="Main Warehouse&#10;Dispatch Warehouse"></textarea></label><label>Warehouse | Description | MOC | Micron | Size | HSN | Unit | Qty<textarea id="axWHOpening" rows="5" style="width:100%" placeholder="Main Warehouse | Item | PP | 5 | 20 inch | 84219900 | Nos | 20"></textarea></label><button type="button" id="axWHReview">Review opening</button><button type="button" id="axWHSave" disabled>Confirm and save opening</button><div id="axWHPreview"></div></details><h3>Plan a stock transfer</h3><label>From <select id="axWHFrom"></select></label> <label>To <select id="axWHTo"></select></label> <label>Exact item <select id="axWHItem"></select></label> <label>Qty <input id="axWHQty" type="number" min="0" step="any"></label> <label>Date <input id="axWHPlanDate" type="date" value="'+E(today())+'"></label><button type="button" id="axWHPlan">Save transfer draft</button><h3>Transfer action</h3><label>Draft <select id="axWHDraft"></select></label><button type="button" id="axWHComplete">Confirm completed actual transfer</button><button type="button" id="axWHCancel">Cancel draft</button><p id="axWHStatus"></p><h3>Batch / expiry review</h3><p>Recorded lot and expiry fields only. Not remaining batch inventory or confirmed expiry status for unrecorded material. Missing/invalid dates or batch IDs stay unknown.</p><label>Search <input type="search" id="axWHBatchSearch" placeholder="Batch / item / ref"></label><button type="button" id="axWHBatchPrint">Print batch review</button><div id="axWHBatch"></div></section>');
 const options=(el,pairs)=>{const old=el.value;el.innerHTML='<option value="">Choose</option>'+pairs.map(([id,title])=>'<option value="'+E(id)+'">'+E(title)+'</option>').join('');if(pairs.some(x=>x[0]===old))el.value=old};
 function drawBatch(){
  const search=L($('axWHBatchSearch').value);const b=batchExpiry(db).filter(x=>!search||L([x.description,x.ref,x.batch,x.expiryRecorded,x.status].join(' ')).includes(search));
  $('axWHBatch').innerHTML=table(['Source / Ref','Item','Batch / lot','Expiry','Days','Recorded qty (not balance)','Status'],b.map(x=>[x.kind+' · '+x.ref,x.description,x.batch||'Unknown',x.expiry||x.expiryRecorded||'Unknown',Q(x.days),Q(x.qty)+' '+x.unit,x.status]));
 }
 function draw(){
  try{r=stockSnapshot(db)}catch(e){$('axWHBody').textContent=e.message;return}
  $('axWHBody').innerHTML='<p>'+E(r.setup?'Confirmed warehouse end-of-day opening: '+r.setup.openingDate:'Warehouse opening not configured.')+'</p>'+table(['Warehouse','Exact item / spec','Unit','Opening','Current allocated quantity','Status'],r.rows.map(x=>[x.warehouse,x.item,x.unit,Q(x.opening),Q(x.qty),x.status+' '+x.reason]))+'<h3>Transfer Register</h3>'+table(['Transfer','Item','From','To','Qty','Planned date','Completed date','Status'],r.transfers.map(t=>[t.id,t.item,t.from,t.to,Q(t.qty)+' '+t.unit,t.plannedDate,t.completedDate,t.status+' '+t.reason]))+notes(r.warnings);
  const ws=r.setup?.warehouses.map(w=>[w.id,w.name])||[],items=[...new Map((r.setup?.openings||[]).map(o=>[o.key,[o.key,label(o)+' · '+o.unit]])).values()];
  options($('axWHFrom'),ws);options($('axWHTo'),ws);options($('axWHItem'),items);options($('axWHDraft'),r.transfers.filter(t=>t.status==='draft').map(t=>[t.id,t.id+' · '+t.item+' · '+t.from+' → '+t.to+' · '+Q(t.qty)+' '+t.unit]));drawBatch();
 }
 function action(f){try{f();draw()}catch(e){$('axWHStatus').textContent=e.message}}
 $('axWHPrint').onclick=()=>print('Warehouse & Transfers — advisory allocation','<p>V124 stock and raw SRL not altered. Complete actual transfers only on verified allocation.</p>'+$('axWHBody').innerHTML);
 $('axWHStock').onclick=()=>root.openModule('Stock Ledger');$('axWHBatchSearch').oninput=drawBatch;$('axWHBatchPrint').onclick=()=>print('Batch / Expiry Review','<p>Recorded information only; quantities are not remaining batch stock.</p>'+$('axWHBatch').innerHTML);
 const clear=()=>{draft=null;$('axWHSave').disabled=true;$('axWHPreview').textContent=''};['axWHNames','axWHOpenDate','axWHOpening'].forEach(id=>$(id).oninput=clear);
 $('axWHReview').onclick=()=>{try{if(arr(db,transferField).length)throw Error('Transfer history exists. Opening replacement needs reconciliation.');draft=parseSetup($('axWHNames').value,$('axWHOpening').value,$('axWHOpenDate').value);$('axWHPreview').innerHTML=table(['Warehouse','Item','Unit','Qty'],draft.openings.map(x=>[draft.warehouses.find(w=>w.id===x.warehouseId)?.name,label(x),x.unit,Q(x.qty)]));$('axWHSave').disabled=false}catch(e){clear();$('axWHPreview').textContent=e.message}};
 $('axWHSave').onclick=()=>action(()=>{if(!draft||arr(db,transferField).length)throw Error('Opening cannot be saved; review first.');if(!confirm('Confirm this verified warehouse opening statement? V124 stock and documents remain unchanged.'))return;commit(setupField,{...draft,confirmedAt:new Date().toISOString()},'Confirmed warehouse opening');clear();$('axWHStatus').textContent='Opening saved locally; cloud sync verifies independently. Stock will remain held if V124 does not reconcile.'});
 $('axWHPlan').onclick=()=>action(()=>{const id='WH-T-'+Date.now()+'-'+Math.random().toString(36).slice(2,9);const rows=addDraft(db,{id,from:$('axWHFrom').value,to:$('axWHTo').value,key:$('axWHItem').value,qty:$('axWHQty').value,plannedDate:$('axWHPlanDate').value});commit(transferField,rows,'Saved warehouse transfer draft '+id);$('axWHStatus').textContent='Draft saved; no stock movement.'});
 $('axWHComplete').onclick=()=>action(()=>{const id=$('axWHDraft').value,selected=r.transfers.find(t=>t.id===id);if(!selected)throw Error('Choose a valid draft.');if(!confirm('Confirm actual completed transfer of '+Q(selected.qty)+' '+selected.unit+' from '+selected.from+' to '+selected.to+'? Only warehouse allocation changes, no stock ledger or GST posting.'))return;const rows=complete(db,id,today(),new Date().toISOString());commit(transferField,rows,'Confirmed actual warehouse transfer '+id);$('axWHStatus').textContent='Warehouse transfer completed in the verified allocation register; V124 stock unchanged.'});
 $('axWHCancel').onclick=()=>action(()=>{const id=$('axWHDraft').value;if(!id||!confirm('Cancel this draft transfer?'))return;commit(transferField,cancelDraft(db,id),'Cancelled warehouse transfer draft '+id);$('axWHStatus').textContent='Draft cancelled; no stock movement.'});
 draw();
}
const prior=root.openModule;root.openModule=function(name){if(name==='Warehouse & Transfers')return openWarehouse();return prior.apply(this,arguments)};
})(typeof window!=='undefined'?window:globalThis);
