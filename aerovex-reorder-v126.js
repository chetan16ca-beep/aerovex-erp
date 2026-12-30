/* V126 | Marg-style Auto Reorder: exact-spec book stock + current raw SRL balances.
 * No purchase order, receipt, stock or accounting record is created by this report.
 * Reorder levels are explicit owner settings; never assume a minimum, an opening, or a unit conversion.
 */
(function(root){
'use strict';
const S=v=>String(v??'').trim(),L=v=>S(v).toLowerCase().replace(/\s+/g,' '),E=v=>S(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const arr=(d,k)=>Array.isArray(d?.[k])?d[k]:[],N=v=>v==null||S(v)===''?null:Number.isFinite(Number(S(v).replace(/,/g,'')))?Number(S(v).replace(/,/g,'')):null;
const round=n=>Math.round((n+Number.EPSILON)*1e6)/1e6;
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const date=v=>{const s=S(v),m=s.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T| )/),n=s.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);const a=m?m.slice(1,4).join('-'):n?[n[3],n[2],n[1]].join('-'):'';if(!a)return '';const dt=new Date(a+'T00:00:00Z');return !Number.isNaN(+dt)&&dt.toISOString().slice(0,10)===a?a:''};
const active=x=>!!x&&!x.isDeleted&&!x.deleted&&!x.voided&&!x.archived&&!x.draft&&!['deleted','cancelled','canceled','void','voided','draft','archived','preview'].includes(L(x.status));
const terminal=x=>['closed','completed','complete','received','fully received','fullyreceived','fulfilled'].includes(L(x.status));
const policyField='aerovexReorderPoliciesV126';
const productDesc=x=>S(x?.description||x?.productName||x?.name);
const spec=x=>[productDesc(x),S(x?.moc),S(x?.micron),S(x?.size),S(x?.hsn),S(x?.unit)];
const tradeKey=x=>{const v=spec(x);return v[0]&&v[5]?'trade:'+v.map(L).join('|'):null};
const rawKey=x=>S(x?.cloth)&&S(x?.width)?'raw:'+JSON.stringify([L(x.cloth),L(x.width),'mtr']):null;
const rawPO=x=>{const unit=L(x?.unit);return S(x?.cloth)&&S(x?.width)&&unit==='mtr'?rawKey(x):null};
const tradeLabel=x=>spec(x).slice(0,5).filter(Boolean).join(' · ');
const ref=x=>S(x?.documentNo||x?.poNo||x?.no||x?.id);
const policyPair=x=>{const min=N(x?.min??x?.reorderMin??x?.minStock??x?.minimumStock??x?.reorderLevel),target=N(x?.target??x?.reorderTarget??x?.targetStock??x?.maximumStock??x?.maxStock);return min!==null&&target!==null&&min>=0&&target>=min&&target>0?{min,target}:null};
// The app hydrates a blank object with persisted records. Key order and newly
// initialized empty arrays may differ; actual persisted values must still agree.
function matchesSaved(stored,current){
 const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,canonical(v[k])])):v;
 if(!stored||typeof stored!=='object'||Array.isArray(stored)||!current||typeof current!=='object')return false;
 if(!Object.keys(stored).every(k=>JSON.stringify(canonical(stored[k]))===JSON.stringify(canonical(current[k]))))return false;
 return Object.keys(current).every(k=>Object.prototype.hasOwnProperty.call(stored,k)||current[k]===undefined||Array.isArray(current[k])&&current[k].length===0);
}
function setupPolicy(d,key,min,target){
 const pair=policyPair({min,target});
 if(!/^(trade:|raw:)/.test(S(key))||!pair)throw Error('Set minimum ≥ 0 and target ≥ minimum (target must be positive).');
 const prior=arr(d,policyField);
 const row={id:key,key,...pair,confirmed:true},idx=prior.findIndex(x=>x?.key===key);
 return idx<0?[...prior,row]:prior.map((x,i)=>i===idx?row:x).filter((x,i)=>x?.key!==key||i===idx);
}
function policyFor(d,key,masters){
 const saved=arr(d,policyField).filter(x=>x?.key===key);
 if(saved.length){const pair=saved.length===1&&saved[0].confirmed===true?policyPair(saved[0]):null;return pair?{...pair,source:'Owner levels'}:{min:null,target:null,source:'Policy needs review'}}
 const matches=masters.filter(x=>tradeKey(x)===key||rawPO(x)===key).filter(x=>x.reorderMin!=null||x.minStock!=null||x.minimumStock!=null||x.reorderLevel!=null||x.reorderTarget!=null||x.targetStock!=null||x.maximumStock!=null||x.maxStock!=null);
 if(matches.length===1){const pair=policyPair(matches[0]);if(pair)return {...pair,source:'Product master'};}
 return {min:null,target:null,source:matches.length?'Master levels need review':'Levels not set'};
}
function pendingPO(d,asOf=today()){
 const rows=[],warnings=[],unassigned=[];
 const orders=arr(d,'purchaseOrders').filter(active),receipts=arr(d,'purchaseOrderReceipts').filter(active);
 const refs=new Map(),ids=new Map();
 for(const x of orders){const no=L(ref(x)),id=L(x.id);if(no)refs.set(no,(refs.get(no)||0)+1);if(id)ids.set(id,(ids.get(id)||0)+1)}
 function warn(x,reason){const msg=(ref(x)||'Unnumbered PO')+': '+reason;warnings.push(msg);unassigned.push({ref:ref(x)||'Unnumbered PO',party:S(x.party||x.supplierName),description:S(x.description)||arr(x,'items').map(productDesc).join(' / '),reason})}
 const knownIds=new Set(orders.filter(x=>S(x.id)).map(x=>L(x.id)));
 const orphan=receipts.filter(x=>!knownIds.has(L(x.poId))&&(!date(x.date)||date(x.date)<=asOf));
 if(orphan.length){warnings.push('Unlinked purchase receipt records: '+orphan.length+'; outstanding commitments need review.');unassigned.push({ref:'Unlinked receipts',party:'',description:'Purchase receiving',reason:'Cannot assign receipts to a saved PO'})}
 for(const x of orders){
  const dt=date(x.date||x.orderDate||x.documentDate);
  if(dt&&dt>asOf)continue;
  if(terminal(x))continue; // explicit closed/completed PO is not an open commitment
  const no=ref(x),id=L(x.id);
  if(!no||refs.get(L(no))!==1||id&&ids.get(id)!==1||!dt){warn(x,'duplicate/missing PO identity or date');continue}
  const lines=Array.isArray(x.items)&&x.items.length?x.items:[x],parsed=[];
  for(const line of lines){
   const k=rawPO(line)||tradeKey(line),q=N(line.qty??line.quantity);
   if(!k||q===null||q<=0){warn(x,'line lacks exact product specification, unit or quantity');continue}
   parsed.push({key:k,qty:q,ref:no,party:S(x.party||x.supplierName)});
  }
  if(parsed.length!==lines.length)continue;
  const grns=id?receipts.filter(r=>L(r.poId)===id):[];
  let used=0,bad=false;const seen=new Set();
  for(const r of grns){const rd=date(r.date),qid=L(r.id||r.no||r.receiptNo),q=N(r.qty??r.quantity);
   if(rd&&rd>asOf)continue;
   if(!rd||!qid||seen.has(qid)||q===null||q<=0){bad=true;continue}
   seen.add(qid);used=round(used+q);
  }
  // Native receiving tracks PO ID only. Multi-line receipt has no verified line allocation.
  // Do not spread a received total across multiple specifications.
  if(bad||used>0&&parsed.length!==1||parsed.length===1&&used>parsed[0].qty){warn(x,'received quantity/line allocation cannot be verified');continue}
  for(const p of parsed){const pending=round(p.qty-(parsed.length===1?used:0));if(pending>0)rows.push({...p,pending});}
 }
 return {rows,warnings:[...new Set(warnings)],unassigned};
}
function snapshot(d,asOf=today(),books=root.AerovexAutoBooks){
 if(!date(asOf)||date(asOf)!==asOf)throw Error('Invalid report date.');
 if(typeof books?.stockLedger!=='function')throw Error('Stock Ledger module unavailable. Reload ERP.');
 const stock=books.stockLedger(d,asOf),po=pendingPO(d,asOf),rows=[],warnings=[...stock.warnings,...po.warnings],masters=arr(d,'products').filter(active),entries=new Map();
 for(const x of stock.rows){
  const key=tradeKey(x);if(!key)continue;
  entries.set(key,{key,kind:'Trading',label:tradeLabel(x),unit:S(x.unit),qty:stock.opening&&x.opening!==null&&x.closing!==null?round(x.closing):null,source:stock.opening&&x.opening!==null&&x.closing!==null?'Verified opening + booked movements':'Opening / movement needs review'});
 }
 // Product master entries themselves are not stock. Never manufacture zero when absent from opening.
 for(const x of masters){const key=tradeKey(x);if(key&&!entries.has(key))entries.set(key,{key,kind:'Trading',label:tradeLabel(x),unit:S(x.unit),qty:null,source:'No verified stock for exact item'});}
 const groups=new Map(),seen=new Map();let unknownRaw=false;
 for(const x of stock.raw)if(S(x.srl)){const k=L(x.srl);seen.set(k,(seen.get(k)||0)+1);}
 for(const x of stock.raw){
  const key=rawKey(x);
  if(!key){unknownRaw=true;warnings.push('SRL '+(S(x.srl)||'without number')+': cloth/width missing; excluded');continue}
  const g=groups.get(key)||{key,kind:'Raw cloth',label:S(x.cloth)+' · Width '+S(x.width),unit:'MTR',qty:0,rolls:0,bad:false};
  if(!S(x.srl)||seen.get(L(x.srl))!==1||x.balance===null){g.bad=true;warnings.push('SRL '+(S(x.srl)||'without number')+': duplicate/incomplete balance; raw group needs review')}
  else{g.qty=round(g.qty+x.balance);g.rolls++}
  groups.set(key,g);
 }
 for(const g of groups.values())entries.set(g.key,{...g,qty:g.bad||unknownRaw||asOf!==today()?null:g.qty,source:g.bad||unknownRaw?'SRL balance needs review':asOf!==today()?'Historical SRL balances unavailable':'Current saved SRL balance only'});
 // Pending orders for products not in ledger still need visibility; stock is unknown, not zero.
 for(const p of po.rows)if(!entries.has(p.key))entries.set(p.key,{key:p.key,kind:p.key.startsWith('raw:')?'Raw cloth':'Trading',label:p.key.startsWith('raw:')?JSON.parse(p.key.slice(4)).slice(0,2).join(' · Width '):p.key.slice(6).split('|').slice(0,5).filter(Boolean).join(' · '),unit:p.key.startsWith('raw:')?'MTR':p.key.split('|').at(-1),qty:null,source:'No verified stock for exact PO item'});
 for(const x of entries.values()){
  const levels=policyFor(d,x.key,masters),matching=po.rows.filter(p=>p.key===x.key),ordered=round(matching.reduce((s,p)=>s+p.pending,0)),known=x.qty!==null&&levels.min!==null&&levels.target!==null;
  const atMin=known&&x.qty<=levels.min;
  const gross=known?atMin?round(Math.max(0,levels.target-x.qty)):0:null;
  // Pending is a recorded commitment only, not inventory. For ambiguous receipts/PO lines, hold the net recommendation.
  const recommend=gross===null?null:!atMin?0:po.unassigned.length?null:round(Math.max(0,gross-ordered));
  const status=x.qty===null?'Stock needs review':levels.min===null?'Set levels':!atMin?'Stock above minimum':gross===0?'At target':po.unassigned.length?'PO / receipt review':recommend>0?'Reorder suggested':'Covered by recorded PO';
  rows.push({...x,stockSource:x.source,min:levels.min,target:levels.target,policySource:levels.source,pending:ordered,poRefs:[...new Set(matching.map(p=>p.ref))],gross,recommend,status});
 }
 rows.sort((a,b)=>Number(b.status==='Reorder suggested')-Number(a.status==='Reorder suggested')||a.kind.localeCompare(b.kind)||a.label.localeCompare(b.label));
 return {asOf,opening:stock.opening,rows,unassignedPO:po.unassigned,warnings:[...new Set(warnings)]};
}
root.AerovexReorderV126={version:126,snapshot,pendingPO,setupPolicy,matchesSaved,tradeKey,rawKey};
root.AerovexReorder=root.AerovexReorderV126;
if(typeof document==='undefined'||typeof db==='undefined'||typeof show!=='function')return;
const $=id=>document.getElementById(id),Q=n=>n===null||n===undefined?'—':Number(n).toLocaleString('en-IN',{maximumFractionDigits:6});
const table=(heads,rows)=>'<div style="overflow:auto;max-height:50vh"><table style="width:100%;min-width:850px;border-collapse:collapse"><thead><tr>'+heads.map(h=>'<th style="background:#e5f4eb;border:1px solid #c7ddd0;padding:7px;text-align:left">'+E(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td style="border:1px solid #c7ddd0;padding:7px">'+E(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const notes=w=>w.length?'<details><summary>Review notes ('+w.length+')</summary><ul>'+w.map(x=>'<li>'+E(x)+'</li>').join('')+'</ul></details>':'';
function openReorder(){
 let report;
 show('Auto Reorder — Stock Requirement','<section class="axAB"><p><b>Advisory only.</b> Trading closing requires verified exact-spec opening and movements. Raw cloth uses current saved SRL balance, not a new physical count. PO commitments never increase stock; pending PO uses documented receiving links only. Verify actual deliveries before ordering.</p><label>Search <input id="axROSearch" type="search" placeholder="Product / cloth / width"></label> <label>Filter <select id="axROFilter"><option value="">All</option><option value="Reorder suggested">Reorder suggested</option><option value="Stock needs review">Stock needs review</option><option value="Set levels">Set levels</option><option value="PO / receipt review">PO / receipt review</option></select></label><button type="button" id="axROPrint">Print requirement A4</button> <button type="button" id="axROOpen">Open Purchase Order</button> <button type="button" id="axROSetup">Opening Stock Setup</button><p id="axROCounts"></p><div id="axROBody"></div><h3>Set exact item reorder levels</h3><p>Saved minimum and target must use the item unit. No assumed minimum. Settings only; stock and POs unchanged.</p><label>Item <select id="axROItem"></select></label> <label>Minimum <input id="axROMin" type="number" min="0" step="any"></label> <label>Target <input id="axROTarget" type="number" min="0" step="any"></label><button type="button" id="axROSave">Confirm levels</button><p id="axROStatus"></p></section>');
 const select=$('axROItem');
 const draw=()=>{
  try{report=snapshot(db)}catch(e){$('axROBody').textContent=e.message;return}
  const q=L($('axROSearch').value),f=$('axROFilter').value,rows=report.rows.filter(r=>(!q||L(r.label+' '+r.kind+' '+r.unit+' '+r.status).includes(q))&&(!f||r.status===f));
  $('axROCounts').textContent=report.asOf+' · '+report.rows.filter(r=>r.status==='Reorder suggested').length+' reorder suggestions · '+report.rows.filter(r=>r.status==='Stock needs review'||r.status==='PO / receipt review').length+' stock/PO reviews · '+report.rows.filter(r=>r.status==='Set levels').length+' need levels';
  $('axROBody').innerHTML='<p>'+E(report.opening?'Verified trading opening: '+report.opening:'Trading opening not confirmed — stock suggestions withheld.')+'</p>'+table(['Type / exact item','Unit','Book / saved stock','Min','Target','Gross need','Recorded pending PO','Net suggestion','Status / source'],rows.map(r=>[r.kind+' · '+r.label,r.unit,Q(r.qty),Q(r.min),Q(r.target),Q(r.gross),Q(r.pending)+(r.poRefs.length?' · '+r.poRefs.join(', '):''),Q(r.recommend),r.status+' · '+r.stockSource+' · '+r.policySource]))+
   (report.unassignedPO.length?'<h3>POs requiring reconciliation (net suggestions held)</h3>'+table(['PO','Supplier','Description','Reason'],report.unassignedPO.map(p=>[p.ref,p.party,p.description,p.reason])):'')+notes(report.warnings);
  const old=select.value;select.innerHTML='<option value="">Select exact item</option>'+report.rows.map(r=>'<option value="'+E(r.key)+'">'+E(r.kind+' · '+r.label+' · '+r.unit)+'</option>').join('');
  if(report.rows.some(r=>r.key===old))select.value=old;
 };
 function selectLevels(){const r=report?.rows.find(x=>x.key===select.value);$('axROMin').value=r?.min??'';$('axROTarget').value=r?.target??'';$('axROStatus').textContent='';}
 $('axROSearch').oninput=draw;$('axROFilter').onchange=draw;select.onchange=selectLevels;
 $('axROOpen').onclick=()=>root.openModule('Purchase Order');
 $('axROSetup').onclick=()=>root.openModule('Opening Balance Setup');
 $('axROPrint').onclick=()=>typeof root.axPrintSafe==='function'?root.axPrintSafe({html:'<article style="font:12px Arial;color:#173b31"><h1>AEROVEX FILTRATION</h1><h2>Auto Reorder — Stock Requirement</h2><p>'+E($('axROCounts').textContent)+'</p><p>Advisory only. Verify deliveries, stock and levels before ordering; no stock or PO posting.</p>'+$('axROBody').innerHTML+'</article>',title:'Auto Reorder — Stock Requirement',landscape:true}):alert('Print unavailable; reload ERP.');
 $('axROSave').onclick=()=>{
  try{
   const key=select.value,r=report?.rows.find(x=>x.key===key);if(!r)throw Error('Select an exact item.');
   const rows=setupPolicy(db,key,$('axROMin').value,$('axROTarget').value);
   if(!confirm('Save reorder levels for '+r.label+' ('+r.unit+')? No purchase order or stock change.'))return;
   const k='aerovex-erp-data-v1',prior=localStorage.getItem(k);
   if(prior===null||!matchesSaved(JSON.parse(prior),db))throw Error('ERP data changed or is unavailable. Reload before saving.');
   const next={...db,[policyField]:rows,auditLog:[...arr(db,'auditLog'),{date:new Date().toISOString(),module:policyField,action:'Confirmed reorder levels: '+r.label}].slice(-400)};
   localStorage.setItem('aerovex-erp-before-reorder-v126',prior);
   localStorage.setItem(k,JSON.stringify(next));
   if(JSON.stringify(JSON.parse(localStorage.getItem(k))[policyField])!==JSON.stringify(rows))throw Error('Local settings receipt not verified. Reload before retrying.');
   db=next;draw();selectLevels();$('axROStatus').textContent='Levels saved on this device. Existing cloud sync verifies them independently.';try{render()}catch(_){}
  }catch(e){$('axROStatus').textContent=e.message}
 };
 draw();selectLevels();
}
const prior=root.openModule;root.openModule=function(name){if(name==='Auto Reorder')return openReorder();return prior.apply(this,arguments)};
})(typeof window!=='undefined'?window:globalThis);
