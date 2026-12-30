/* V127: consignment / replacement / claims & local review register.
 * No actual transfer/dispatch/receipt, financial adjustment, role permission,
 * external notification or statutory document is created by this assistant.
 */
(function(root){
'use strict';
const S=v=>String(v??'').trim(),L=v=>S(v).toLowerCase().replace(/\s+/g,' '),E=v=>S(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const arr=(d,k)=>Array.isArray(d?.[k])?d[k]:[],active=x=>x&&!x.deleted&&!x.isDeleted&&!x.archived&&!x.voided&&!x.draft&&!['deleted','cancelled','canceled','void','voided','archived','draft','preview'].includes(L(x.status));
const num=(v,scale)=>{const s=S(v).replace(/,/g,'');if(!/^\d+(?:\.\d+)?$/.test(s))return null;const x=Number(s)*scale;return Number.isSafeInteger(Math.round(x))&&Math.abs(x-Math.round(x))<0.00001?Math.round(x):null};
const P=v=>num(v,100),Q=v=>num(v,1000),M=n=>n==null?'—':'₹'+(n/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}),F=n=>n==null?'—':(n/1000).toLocaleString('en-IN',{maximumFractionDigits:3});
const party=x=>S(x.party||x.supplierName||x.customerName||x.name),docRef=x=>S(x.documentNo||x.orderNo||x.poNo||x.no||x.invoiceNo||x.ref||x.id);
const dt=x=>{let s=S(x.date||x.orderDate||x.documentDate).slice(0,10),m=s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);if(m)s=m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return '';const z=new Date(s+'T00:00:00Z');return !Number.isNaN(+z)&&z.toISOString().slice(0,10)===s?s:''};
const types={
 issue:{title:'Consignment outward issue',key:'salesOrders',basis:'Sales Order',group:'issue'},
 receive:{title:'Consignment inward receipt',key:'purchaseOrders',basis:'Purchase Order',group:'receive'},
 saleReplace:{title:'Customer replacement',key:'invoices',basis:'Sales Invoice',group:'saleRemedy',noteKind:'sale'},
 purchaseReplace:{title:'Supplier replacement',key:'purchases',basis:'Purchase Bill',group:'purchaseRemedy',noteKind:'purchase'},
 saleClaim:{title:'Customer claim',key:'invoices',basis:'Sales Invoice',group:'saleRemedy',noteKind:'sale',claim:true},
 purchaseClaim:{title:'Supplier claim',key:'purchases',basis:'Purchase Bill',group:'purchaseRemedy',noteKind:'purchase',claim:true}
};
const T=type=>{if(!Object.prototype.hasOwnProperty.call(types,type))throw Error('Select supported workflow.');return types[type]};
function sources(d,type,returns=root.AerovexReturnsV126){
 const t=T(type);
 if(t.noteKind){
  if(!returns)throw Error('Return assistant is unavailable; reload ERP.');
  return returns.sources(d,t.noteKind);
 }
 const rows=[],warnings=[],counts=new Map(),raw=arr(d,t.key).filter(active);
 for(const x of raw){const k=JSON.stringify([L(docRef(x)),L(party(x))]);counts.set(k,(counts.get(k)||0)+1)}
 for(const x of raw){const p=party(x),r=docRef(x),date=dt(x),id=JSON.stringify([L(r),L(p)]);
  if(!p||!r||!date||counts.get(id)>1){warnings.push(t.basis+' '+(r||'without reference')+' excluded: incomplete or duplicate identity.');continue}
  if(['closed','completed','fulfilled','dispatched','received','delivered','billed'].includes(L(x.status))){warnings.push(t.basis+' '+r+' already closed or fulfilled; no new consignment draft allowed.');continue}
  rows.push({key:JSON.stringify([t.key,L(r),L(p)]),ref:r,party:p,date,row:x});
 }
 return {rows:rows.sort((a,b)=>b.date.localeCompare(a.date)||a.ref.localeCompare(b.ref)),warnings:[...new Set(warnings)]};
}
function lines(s,type,returns=root.AerovexReturnsV126){
 const t=T(type),x=s.row,items=arr(x,'items');
 if(!items.length)throw Error('Original document has no saved item lines.');
 const verified=t.claim?returns.sourceLines(s).lines:null;
 return items.map((a,index)=>{
  const description=S(a.description||a.productName||a.name),unit=S(a.unit),qty=Q(a.qty??a.quantity),hsn=S(a.hsn),moc=S(a.moc),micron=S(a.micron),size=S(a.size);
  if(!description||!unit||qty===null||qty<=0)throw Error('Original line '+(index+1)+' missing item, unit or quantity.');
  // Explicitly saved prior fulfilled/returned quantities act as lower bounds only.
  const aliases=t.group==='issue'?['dispatchedQty','dispatchQty','deliveredQty','issuedQty']:t.group==='receive'?['receivedQty','receiptQty','acceptedQty']:['returnedQty','returnQty','replacementQty','replacedQty','claimedQty'];
  const known=aliases.filter(k=>a[k]!==undefined&&a[k]!==null&&S(a[k])!=='').map(k=>Q(a[k]));
  if(known.some(v=>v===null||v>qty))throw Error('Invalid saved prior quantity on line '+(index+1));
  // Several saved fields may be mirrors; never sum them. User must verify true total.
  const knownPrior=Math.max(0,...known);
  const historical=verified?.[index],claimCap=historical?historical.base+historical.gst:null;
  return {index,description,unit,qty,knownPrior,hsn,moc,micron,size,claimCap, fingerprint:JSON.stringify([description,unit,qty,hsn,moc,micron,size])};
 });
}
const reserve=(type,s,ls,register=[])=>{
 const t=T(type),map=new Map();
 for(const d of register){
  if(!d||d.sourceKey!==s.key||!['DRAFT','REVIEWED'].includes(d.status)||!Object.prototype.hasOwnProperty.call(types,d.type)||T(d.type).group!==t.group)continue;
  if(!Array.isArray(d.items)||!d.items.length)throw Error('Local workflow register inconsistent; review before new drafts.');
  const seen=new Set();
  for(const i of d.items){
   const line=ls[i.index];
   if(!line||i.fingerprint!==line.fingerprint||seen.has(i.index)||!Number.isSafeInteger(i.quantity)||i.quantity<=0||!Number.isSafeInteger(i.prior)||i.prior<0)throw Error('Original source changed or draft register inconsistent; cancel affected draft.');
   seen.add(i.index);
   const m=map.get(i.index)||{quantity:0,prior:i.prior,amount:0};
   if(m.prior!==i.prior)throw Error('Prior quantity differs between local drafts; reconcile before continuing.');
   m.quantity+=i.quantity;
   if(T(d.type).claim){
    if(!Number.isSafeInteger(i.amount)||i.amount<=0)throw Error('Saved claim amount invalid.');
    m.amount+=i.amount;
    if(line.claimCap!==null&&i.claimCap!==line.claimCap)throw Error('Original historic amount changed; cancel affected claim draft.');
   }
   if(m.prior<line.knownPrior||m.prior+m.quantity>line.qty)throw Error('Source quantity no longer agrees with active draft reservations.');
   map.set(i.index,m);
  }
 }
 return map;
};
function returnReservations(d,s,ls,returnDrafts){
 // V126 returns share an original sale/purchase source identity. Count active
 // device return drafts alongside remedy drafts so an item cannot be promised twice.
 const m=new Map();
 for(const r of returnDrafts||[]){
  if(!r||r.sourceKey!==s.key||r.status!=='DRAFT')continue;
  if(!Array.isArray(r.items)||!r.items.length)throw Error('Return register needs reconciliation.');
  for(const i of r.items){
   const l=ls[i.index];if(!l||i.description!==l.description||i.unit!==l.unit||i.qty!==l.qty||i.hsn!==l.hsn||i.moc!==l.moc||i.micron!==l.micron||i.size!==l.size||!Number.isSafeInteger(i.quantity)||i.quantity<=0||!Number.isSafeInteger(i.prior)||i.prior<0)throw Error('Original line changed or return draft is inconsistent.');
   const a=m.get(i.index)||{quantity:0,prior:i.prior};if(a.prior!==i.prior)throw Error('Return draft prior quantities differ.');a.quantity+=i.quantity;m.set(i.index,a);
  }
 }
 return m;
}
function prepare(d,type,key,requested,register=[],reason='',confirmed=false,returnDrafts=[],returns=root.AerovexReturnsV126){
 const t=T(type),s=sources(d,type,returns).rows.find(s=>s.key===key);if(!s)throw Error('Select a valid, unique original document.');
 if(confirmed!==true||!S(reason))throw Error('Confirm prior actual quantities and enter a reason/reference.');
 const ls=lines(s,type,returns),rs=reserve(type,s,ls,register),rr=t.noteKind?returnReservations(d,s,ls,returnDrafts):new Map(),items=[],seen=new Set();
 for(const r of requested||[]){
  const i=r.index,l=ls[i],q=Q(r.qty),prior=Q(r.prior);if(!Number.isInteger(i)||!l||seen.has(i))throw Error('Use each source row once.');
  seen.add(i);if(q===0)continue;
  if(q===null||q<=0||prior===null||prior<l.knownPrior)throw Error('Line '+(i+1)+': enter valid quantity and verified prior quantity (0 only if none).');
  const e=rs.get(i),ret=rr.get(i);
  if((e&&e.prior!==prior)||(ret&&ret.prior!==prior))throw Error('Line '+(i+1)+': prior quantity must match existing local drafts; reconcile if actual prior changed.');
  const reserved=(e?.quantity||0)+(ret?.quantity||0),before=prior+reserved,after=before+q;
  if(after>l.qty)throw Error('Line '+(i+1)+': new and prior quantities exceed source balance.');
  let amount=null,amountCap=null;
  if(t.claim){
   amount=P(r.amount);
   // Historical gross of this newly selected quantity, cumulative integer paise.
   // Unused cap on earlier drafts cannot be reclaimed automatically.
   amountCap=returns.prorate(l.claimCap,after,l.qty)-returns.prorate(l.claimCap,before,l.qty);
   if(amount===null||amount<=0||amount>amountCap)throw Error('Line '+(i+1)+': claimed amount must be positive and no more than historical gross allocation '+M(amountCap)+'.');
   if((e?.amount||0)+amount>returns.prorate(l.claimCap,after,l.qty))throw Error('Line '+(i+1)+': cumulative claim amount exceeds source.');
  }
  items.push({...l,quantity:q,prior,reserved,remaining:l.qty-after,amount,amountCap});
 }
 if(!items.length)throw Error('Enter at least one positive workflow quantity.');
 return {status:'DRAFT',type,title:t.title,basis:t.basis,sourceKey:s.key,sourceRef:s.ref,sourceParty:s.party,sourceDate:s.date,supplierRef:s.supplierRef||'',reason:S(reason),confirmedPrior:true,items,totalClaim:t.claim?items.reduce((n,x)=>n+x.amount,0):null};
}
function transition(entry,status,actor,remark,at=new Date().toISOString()){
 if(!entry||!['DRAFT','REVIEWED'].includes(entry.status)||!['REVIEWED','CANCELLED'].includes(status)||(entry.status==='REVIEWED'&&status==='REVIEWED'))throw Error('Invalid internal review status change.');
 if(!S(actor)||!S(remark))throw Error('Enter reviewer name and review/cancellation remark.');
 return {...entry,status,reviewHistory:[...(Array.isArray(entry.reviewHistory)?entry.reviewHistory:[]),{from:entry.status,to:status,actor:S(actor),remark:S(remark),at}]};
}
root.AerovexOperationsV127={version:127,types,sources,lines,reserve,prepare,transition};
if(typeof document==='undefined'||typeof db==='undefined'||typeof show!=='function')return;
const STORAGE='aerovex-operations-drafts-local-v127',RET='aerovex-return-drafts-local-v126',get=(key=STORAGE)=>{let x=localStorage.getItem(key);if(x===null)return [];let a=JSON.parse(x);if(!Array.isArray(a)||a.some(x=>!x||!x.id||!['DRAFT','REVIEWED','CANCELLED'].includes(x.status)))throw Error('Local draft register could not be verified.');return a};
const put=a=>{const text=JSON.stringify(a);localStorage.setItem(STORAGE,text);if(localStorage.getItem(STORAGE)!==text)throw Error('Local draft save not verified.')};
const $=id=>document.getElementById(id),today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const table=(headers,rows)=>'<div style="overflow:auto"><table class="axOPTable"><thead><tr>'+headers.map(h=>'<th>'+E(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+E(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
function preview(p){
 return '<h3>'+E(p.title)+' · '+E(p.status)+' (LOCAL WORKFLOW ONLY)</h3><p>Ref: '+E(p.id||'Unsaved preview')+' · '+E(p.basis)+' '+E(p.sourceRef)+(p.supplierRef?' · Supplier bill '+E(p.supplierRef):'')+' · '+E(p.sourceDate)+'</p><p>Party: '+E(p.sourceParty)+' · Reason / reference: '+E(p.reason)+'</p>'+
 table(['Original line','Exact item','Unit','Original qty','Prior verified','Reserved locally','New qty','Remaining cap','Claim ceiling','Requested claim'],p.items.map(l=>[l.index+1,[l.description,l.moc,l.micron,l.size,l.hsn].filter(Boolean).join(' · '),l.unit,F(l.qty),F(l.prior),F(l.reserved),F(l.quantity),F(l.remaining),M(l.amountCap),M(l.amount)]))+
 (p.totalClaim!==null?'<p><b>Proposed claim: '+M(p.totalClaim)+'</b>. Historical gross cap only; not a credit/debit note or an agreed settlement.</p>':'')+
 ((p.reviewHistory||[]).length?table(['Date','Internal status','Reviewer (entered)','Remark'],p.reviewHistory.map(r=>[r.at,r.from+' → '+r.to,r.actor,r.remark])):'')+
 '<p><b>Not issued or posted:</b> no actual material movement, stock reservation, dispatch/receipt, invoice, journal, GST filing, claim settlement or external communication. Internal review is a recorded device-local annotation, not authenticated role authorization. Check actual physical status, prior claims/replacements and other devices.</p>';
}
function open(){
 let p=null;
 show('Consignment & Claims','<section class="axOP"><p>Source-linked local workflow drafts. Consignment issue/receipt require a saved sales/purchase order; replacements and claims require the original invoice/bill. Quantity limits are based on source documents and explicitly verified prior quantities, not physical stock.</p><label>Workflow <select id="axOPType">'+Object.entries(types).map(([k,t])=>'<option value="'+E(k)+'">'+E(t.title)+'</option>').join('')+'</select></label><input id="axOPFind" type="search" placeholder="Search original reference / party"><select id="axOPSource"></select><div id="axOPWarn"></div><div id="axOPLines"></div><p><label>Reason / detail <input id="axOPReason"></label></p><label><input type="checkbox" id="axOPConfirm"> I checked prior actual movements/returns/replacements/claims across all records/devices; 0 means none verified.</label><p><button type="button" id="axOPReview">Review draft</button><button type="button" id="axOPSave" disabled>Confirm & save local draft</button><button type="button" id="axOPPrint" disabled>Print A4</button></p><div id="axOPPreview"></div><h3>Local internal review register</h3><p>Reviewed is an internal notation, never actual issuance or server-controlled approval.</p><div id="axOPRegister"></div></section>');
 const clear=()=>{p=null;$('axOPPreview').innerHTML='';$('axOPSave').disabled=true;$('axOPPrint').disabled=true},fail=e=>{clear();$('axOPPreview').textContent=e.message};
 const getSource=()=>sources(db,$('axOPType').value).rows.find(s=>s.key===$('axOPSource').value);
 function drawLines(){
  clear();$('axOPLines').innerHTML='';$('axOPConfirm').checked=false;const s=getSource();if(!s)return;
  try{const type=$('axOPType').value,t=T(type),ls=lines(s,type),rs=reserve(type,s,ls,get()),rret=t.noteKind?returnReservations(db,s,ls,get(RET)):new Map();
   $('axOPLines').innerHTML='<div style="overflow:auto"><table class="axOPTable"><thead><tr><th>Original line / product</th><th>Original qty</th><th>Local draft qty</th><th>Verified actual prior qty</th><th>New draft qty</th>'+(t.claim?'<th>Original gross cap (₹)</th><th>Proposed claim (₹)</th>':'')+'</tr></thead><tbody>'+ls.map(l=>{const a=rs.get(l.index),b=rret.get(l.index),prior=a?.prior??b?.prior,res=(a?.quantity||0)+(b?.quantity||0);return '<tr><td>'+E((l.index+1)+'. '+[l.description,l.moc,l.micron,l.size].filter(Boolean).join(' · '))+'</td><td>'+E(F(l.qty)+' '+l.unit)+'</td><td>'+F(res)+'</td><td><input type="number" min="'+l.knownPrior/1000+'" max="'+l.qty/1000+'" step="0.001" id="axOPP'+l.index+'" aria-label="Verified prior qty line '+(l.index+1)+'" placeholder="Verify" value="'+(prior===undefined?'':prior/1000)+'" '+(prior!==undefined?'readonly':'')+'></td><td><input type="number" min="0" max="'+Math.max(0,l.qty-res)/1000+'" step="0.001" aria-label="New qty line '+(l.index+1)+'" id="axOPN'+l.index+'" value="0"></td>'+(t.claim?'<td>'+M(l.claimCap)+'</td><td><input type="number" min="0" step="0.01" id="axOPA'+l.index+'" aria-label="Requested amount line '+(l.index+1)+'"></td>':'')+'</tr>'}).join('')+'</tbody></table></div>';
   $('axOPLines').querySelectorAll('input').forEach(e=>e.oninput=clear);
  }catch(e){fail(e)}
 }
 function options(){const type=$('axOPType').value,u=sources(db,type),q=L($('axOPFind').value),cur=$('axOPSource').value;
  $('axOPSource').innerHTML='<option value="">Select original '+E(T(type).basis)+'</option>'+u.rows.filter(s=>!q||L([s.ref,s.party,s.supplierRef,s.date].join(' ')).includes(q)).map(s=>'<option value="'+E(s.key)+'">'+E(s.ref+' · '+s.party+' · '+s.date)+'</option>').join('');
  if([...$('axOPSource').options].some(x=>x.value===cur))$('axOPSource').value=cur;$('axOPWarn').textContent=u.warnings.join(' · ');drawLines();
 }
 function calc(){const type=$('axOPType').value,s=getSource();if(!s)throw Error('Select original document.');return prepare(db,type,s.key,lines(s,type).map(l=>({index:l.index,prior:$('axOPP'+l.index).value,qty:$('axOPN'+l.index).value,amount:$('axOPA'+l.index)?.value})),get(),$('axOPReason').value,$('axOPConfirm').checked,get(RET))}
 const print=x=>root.axPrintSafe?root.axPrintSafe({title:'Local workflow draft',html:'<article style="font:12px Arial;color:#183b30"><h2>AEROVEX FILTRATION</h2>'+preview(x)+'</article>',landscape:true}):alert('Print module unavailable.');
 function register(){
  try{const rows=get();$('axOPRegister').innerHTML=rows.length?'<div style="overflow:auto"><table class="axOPTable"><thead><tr><th>Reference</th><th>Source / party</th><th>Workflow</th><th>Claim</th><th>Local status</th><th>Action</th></tr></thead><tbody>'+rows.map((x,i)=>'<tr><td>'+E(x.id)+'</td><td>'+E(x.sourceRef+' · '+x.sourceParty)+'</td><td>'+E(x.title)+'</td><td>'+M(x.totalClaim)+'</td><td>'+E(x.status)+'</td><td><button type="button" data-view="'+i+'">View / print</button> '+(x.status==='DRAFT'?'<button type="button" data-review="'+i+'">Mark internally reviewed</button>':'')+(['DRAFT','REVIEWED'].includes(x.status)?' <button type="button" data-cancel="'+i+'">Cancel local draft</button>':'')+'</td></tr>').join('')+'</tbody></table></div>':'No local workflows saved.';
   $('axOPRegister').querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{try{const x=get()[+b.dataset.view];if(x){p=x;$('axOPPreview').innerHTML=preview(x);$('axOPSave').disabled=true;$('axOPPrint').disabled=false}}catch(e){fail(e)}});
   const mark=(b,attr,status)=>{try{const x=get()[+b.dataset[attr]];if(!x)throw Error('Draft not found.');const actor=prompt('Reviewer name (entered locally, not authenticated role)');if(actor===null)return;const remark=prompt(status==='REVIEWED'?'Review evidence or remark:':'Cancellation reason:');if(remark===null)return;if(!confirm('Save local '+status+' status only? No ledger, stock or external action.'))return;
    const a=get(),fresh=a.find(y=>y.id===x.id);if(!fresh||fresh.status!==x.status)throw Error('Draft status changed. Reopen register.');
    if(status==='REVIEWED'){
     const s=sources(db,fresh.type).rows.find(y=>y.key===fresh.sourceKey);if(!s)throw Error('Original source no longer valid; cannot mark reviewed.');
     const again=prepare(db,fresh.type,fresh.sourceKey,fresh.items.map(i=>({index:i.index,qty:String(i.quantity/1000),prior:String(i.prior/1000),amount:i.amount===null?'':String(i.amount/100)})),a.filter(y=>y.id!==fresh.id),fresh.reason,true,get(RET));
     if(again.items.some((i,j)=>i.fingerprint!==fresh.items[j].fingerprint||i.claimCap!==fresh.items[j].claimCap||i.amount!==fresh.items[j].amount))throw Error('Original item or value changed; cancel and remake draft.');
    }
    put(a.map(y=>y.id===fresh.id?transition(fresh,status,actor,remark):y));drawLines();register();
   }catch(e){fail(e)}};
   $('axOPRegister').querySelectorAll('[data-review]').forEach(b=>b.onclick=()=>mark(b,'review','REVIEWED'));
   $('axOPRegister').querySelectorAll('[data-cancel]').forEach(b=>b.onclick=()=>mark(b,'cancel','CANCELLED'));
  }catch(e){$('axOPRegister').textContent=e.message}
 }
 $('axOPType').onchange=options;$('axOPFind').oninput=options;$('axOPSource').onchange=drawLines;$('axOPConfirm').onchange=clear;$('axOPReason').oninput=clear;
 $('axOPReview').onclick=()=>{try{p=calc();$('axOPPreview').innerHTML=preview(p);$('axOPSave').disabled=false;$('axOPPrint').disabled=false}catch(e){fail(e)}};
 $('axOPSave').onclick=()=>{if(!p)return;try{const n=calc();if(JSON.stringify(n)!==JSON.stringify(p))throw Error('Source or local register changed; review again.');if(!confirm('Save a device-local draft only? No actual transaction or notice.'))return;const a=get(),fresh=calc();if(JSON.stringify(fresh)!==JSON.stringify(n))throw Error('Register changed; review again.');
  const id='OP-'+today().replace(/-/g,'')+'-'+(root.crypto?.randomUUID?.()||Date.now().toString(36)).slice(-8);if(a.some(y=>y.id===id))throw Error('Local draft ID collision.');
  const saved={...fresh,id,createdAt:new Date().toISOString(),reviewHistory:[]};put([...a,saved]);drawLines();p=saved;$('axOPPreview').innerHTML=preview(saved);$('axOPPrint').disabled=false;register()}catch(e){fail(e)}};
 $('axOPPrint').onclick=()=>{if(p)print(p)};options();register();
}
const css=document.createElement('style');css.textContent='.axOP{font:13px system-ui;color:#183b30}.axOP input,.axOP select,.axOP button{margin:4px;padding:8px;max-width:95%;border-radius:6px}.axOP input[type=number]{width:100px}.axOPTable{border-collapse:collapse;min-width:670px;width:100%;font:12px Arial}.axOPTable th,.axOPTable td{border:1px solid #c7ddd0;padding:6px;vertical-align:top}.axOPTable th{background:#e5f4eb}.axOP button:disabled{opacity:.55}';document.head.append(css);
const prev=root.openModule;root.openModule=function(name){if(name==='Consignment & Claims')return open();return prev.apply(this,arguments)};
root.axOperationsV127={open};
})(typeof window!=='undefined'?window:globalThis);
