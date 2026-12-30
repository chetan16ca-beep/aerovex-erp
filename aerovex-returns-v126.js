/* Aerovex V126: item-wise return / credit & debit note DRAFT assistant.
 * Source bill tax, discount and item specification are authoritative.
 * Drafts only, stored separately on this device. Never update invoice/purchase,
 * stock, balances, vouchers, GST returns, or allocate a statutory note number.
 */
(function(root){
'use strict';
const S=v=>String(v??'').trim(),L=v=>S(v).toLowerCase().replace(/\s+/g,' '),E=v=>S(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const arr=(d,k)=>Array.isArray(d?.[k])?d[k]:[];
const active=x=>!!x&&!x.isDeleted&&!x.deleted&&!x.voided&&!x.archived&&!x.draft&&!['deleted','cancelled','canceled','void','voided','draft','archived','preview'].includes(L(x.status));
const num=(v,scale)=>{let s=S(v).replace(/,/g,'');if(!/^-?\d+(?:\.\d+)?$/.test(s))return null;const n=Number(s)*scale;return Number.isSafeInteger(Math.round(n))&&Math.abs(n-Math.round(n))<0.00001?Math.round(n):null};
const P=v=>num(v,100),Q=v=>num(v,1000),M=n=>n==null?'—':'₹'+(n/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}),F=n=>n==null?'—':(n/1000).toLocaleString('en-IN',{maximumFractionDigits:3});
const party=x=>S(x.party||x.supplierName||x.customerName||x.name),ref=x=>S(x.documentNo||x.invoiceNo||x.no||x.supplierInvoice||x.supplierBillNo||x.supplierInvoiceNo||x.billNo||x.ref||x.id);
const supplierRef=x=>S(x.supplierInvoice||x.supplierBillNo||x.supplierInvoiceNo||x.billNo);
const date=x=>{let s=S(x.date||x.invoiceDate||x.billDate||x.documentDate).slice(0,10),m=s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);if(m)s=m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return '';const d=new Date(s+'T00:00:00Z');return !Number.isNaN(+d)&&d.toISOString().slice(0,10)===s?s:''};
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const absRound=n=>Math.round((n+Number.EPSILON)*100);
const prorate=(amount,quantity,total)=>{
 if(!Number.isSafeInteger(amount)||!Number.isSafeInteger(quantity)||!Number.isSafeInteger(total)||amount<0||quantity<0||quantity>total||total<=0)throw Error('Invalid pro-rata calculation');
 // Exact integer round half-up; avoid floating point and intermediate overflow.
 return Number((BigInt(amount)*BigInt(quantity)*2n+BigInt(total))/(BigInt(total)*2n));
};
function sources(d,kind){
 if(!['sale','purchase'].includes(kind))throw Error('Choose sales or purchase return.');
 const k=kind==='sale'?'invoices':'purchases',valid=arr(d,k).filter(active),counts=new Map(),supplierCounts=new Map();
 for(const x of valid){
  const id=(kind==='purchase'?L(party(x))+'|':'')+L(ref(x));counts.set(id,(counts.get(id)||0)+1);
  if(kind==='purchase'&&supplierRef(x)){const y=L(party(x))+'|'+L(supplierRef(x));supplierCounts.set(y,(supplierCounts.get(y)||0)+1)}
 }
 const out=[],warnings=[];
 for(const x of valid){
  const r=ref(x),p=party(x),id=(kind==='purchase'?L(p)+'|':'')+L(r),sy=L(p)+'|'+L(supplierRef(x));
  if(!r||!p||!date(x)){warnings.push('Source bill without verified number, party or date excluded.');continue}
  if(counts.get(id)>1||(kind==='purchase'&&supplierRef(x)&&supplierCounts.get(sy)>1)){warnings.push('Duplicate bill '+r+' · '+p+' excluded.');continue}
  out.push({key:JSON.stringify([kind,L(r),L(p)]),kind,ref:r,party:p,date:date(x),supplierRef:supplierRef(x),row:x});
 }
 return {rows:out.sort((a,b)=>b.date.localeCompare(a.date)||a.ref.localeCompare(b.ref)),warnings:[...new Set(warnings)]};
}
function sourceLines(s){
 const x=s?.row;if(!x||!arr(x,'items').length)throw Error('Original bill has no verified item lines; review source before return.');
 const hbase=P(x.taxable),htax=P(x.gst??x.gstAmount),header=P(x.total??x.grandTotal??x.invoiceTotal??x.amount),off=P(x.roundOff??0);
 if(hbase===null||htax===null||header===null||off===null||hbase<0||htax<0||header<0||hbase+htax+off!==header)throw Error('Original bill totals are incomplete or do not reconcile (including round-off).');
 const tt=L(x.taxType).replace(/\s/g,'');
 if(!['igst','cgst+sgst','exempt'].includes(tt))throw Error('Original bill GST type is not recorded or supported; no current tax rate will be assumed.');
 if(tt==='exempt'&&htax!==0)throw Error('Exempt bill has nonzero saved GST.');
 let lines=arr(x,'items').map((item,i)=>{
  const desc=S(item.description||item.productName||item.name),unit=S(item.unit),qty=Q(item.qty??item.quantity),rate=P(item.rate),discount=P(item.discount??0),hsn=S(item.hsn);
  if(!desc||!unit||qty===null||qty<=0||rate===null||rate<0||discount===null||discount<0||discount>10000)throw Error('Line '+(i+1)+' original item, quantity, unit, rate or discount is incomplete.');
  const derived=absRound(qty/1000*rate/100*(1-discount/10000)),stored=P(item.taxable),base=stored===null?derived:stored;
  if(base<0||Math.abs(base-derived)>1)throw Error('Line '+(i+1)+' taxable amount differs from original quantity/rate/discount.');
  let gst=P(item.gst??item.gstAmount),gstRate=P(item.gstRate);
  if(gstRate!==null&&(gstRate<0||gstRate>10000))throw Error('Line '+(i+1)+' invalid historical GST rate.');
  if(gst===null&&tt==='exempt')gst=0;
  if(gst===null&&gstRate!==null)gst=prorate(base,gstRate,10000);
  if(gst===null||gst<0)throw Error('Line '+(i+1)+' has no saved GST amount/rate. Verify historic tax first.');
  if(gstRate!==null&&Math.abs(gst-prorate(base,gstRate,10000))>1)throw Error('Line '+(i+1)+' saved GST is inconsistent.');
  if(tt==='exempt'&&gst)throw Error('Line '+(i+1)+' exempt tax is inconsistent.');
  const knownReturned=item.returnedQty??item.returnQty;
  const prior=knownReturned==null?0:Q(knownReturned);
  if(prior===null||prior<0||prior>qty)throw Error('Line '+(i+1)+' invalid recorded returned quantity.');
  return {index:i,description:desc,unit,moc:S(item.moc),micron:S(item.micron),size:S(item.size),hsn,qty,rate,discount,base,gst,gstRate,knownReturned:prior};
 });
 if(lines.reduce((a,b)=>a+b.base,0)!==hbase||lines.reduce((a,b)=>a+b.gst,0)!==htax)throw Error('Original item totals do not match bill taxable / GST. Do not guess a return amount.');
 // Allocate only a verified stored GST component split, preserving historical paise.
 const cg=P(x.cgst),sg=P(x.sgst),ig=P(x.igst);
 let verifiedSplit=tt==='exempt'||tt==='igst'&&(ig===null||ig===htax)&&(!cg&&!sg)||tt==='cgst+sgst'&&cg!==null&&sg!==null&&cg>=0&&sg>=0&&cg+sg===htax&&!ig;
 if(tt==='igst'&&!verifiedSplit)throw Error('Original IGST components disagree with saved GST.');
 if(tt==='cgst+sgst'&&(cg!==null||sg!==null||ig!==null)&&!verifiedSplit)throw Error('Original CGST/SGST components disagree with saved GST.');
 let cumulative=0;
 lines=lines.map(line=>{
  let cgst=null,sgst=null,igst=null;
  if(verifiedSplit){
   if(tt==='igst'){igst=line.gst;cgst=sgst=0}
   else if(tt==='exempt'){igst=cgst=sgst=0}
   else {cgst=htax?prorate(cg,cumulative+line.gst,htax)-prorate(cg,cumulative,htax):0;sgst=line.gst-cgst;igst=0}
  }
  cumulative+=line.gst;
  return {...line,cgst,sgst,igst,fingerprint:JSON.stringify([line.description,line.unit,line.moc,line.micron,line.size,line.hsn,line.qty,line.rate,line.discount,line.base,line.gst,line.gstRate,cgst,sgst,igst])};
 });
 return {lines,taxType:tt,verifiedSplit,roundOff:off};
}
function reservations(s,lines,drafts){
 const match=(Array.isArray(drafts)?drafts:[]).filter(d=>d?.sourceKey===s.key&&d.status==='DRAFT'),by=new Map();
 for(const d of match){
  if(!Array.isArray(d.items)||!d.items.length)throw Error('Draft register is inconsistent; review saved drafts.');
  const seen=new Set();
  for(const item of d.items){
   const l=lines[item.index];if(!l||l.fingerprint!==item.fingerprint)throw Error('Original source line changed since a draft was saved; cancel that draft before preparing a new one.');
   if(seen.has(item.index)||!Number.isSafeInteger(item.quantity)||item.quantity<=0||!Number.isSafeInteger(item.prior)||item.prior<0)throw Error('Draft register contains invalid quantities.');
   seen.add(item.index);
   let p=by.get(item.index)||{quantity:0,prior:item.prior};
   if(p.prior!==item.prior)throw Error('Prior return quantity differs across drafts. Review and cancel overlapping drafts.');
   p.quantity+=item.quantity;by.set(item.index,p);
   if(p.prior+p.quantity>l.qty||p.prior<l.knownReturned)throw Error('Draft quantities no longer agree with source return balance.');
  }
 }
 return by;
}
function prepare(d,kind,key,requested,drafts=[],reason=''){
 const s=sources(d,kind).rows.find(x=>x.key===key);if(!s)throw Error('Original bill is unavailable or not unique.');
 if(!S(reason))throw Error('Enter a return reason.');
 const info=sourceLines(s),reserved=reservations(s,info.lines,drafts),items=[],seen=new Set();
 for(const r of requested||[]){
  const index=r.index,l=info.lines[index],q=Q(r.qty),prior=Q(r.prior);
  if(!Number.isInteger(index)||!l||seen.has(index))throw Error('Select each original bill line once.');
  seen.add(index);
  if(q===0)continue;
  if(q===null||q<=0||prior===null||prior<l.knownReturned)throw Error('Line '+(index+1)+': enter valid qty and verified prior returns (0 only if none).');
  const priorDraft=reserved.get(index);if(priorDraft&&priorDraft.prior!==prior)throw Error('Line '+(index+1)+': use the same verified prior return quantity as the existing draft(s), or cancel them first.');
  const before=prior+(priorDraft?.quantity||0),after=before+q;
  if(prior>l.qty||after>l.qty)throw Error('Line '+(index+1)+': return quantity exceeds available source balance.');
  const portion=amount=>amount===null?null:prorate(amount,after,l.qty)-prorate(amount,before,l.qty);
  const taxable=portion(l.base),gst=portion(l.gst);
  // Split the returned GST using the original allocated component, never live HSN rates.
  let cgst=null,sgst=null,igst=null;
  if(l.cgst!==null){
   const part=(c,aggregate)=>aggregate===0?0:prorate(c,prorate(aggregate,after,l.qty),aggregate)-prorate(c,prorate(aggregate,before,l.qty),aggregate);
   cgst=part(l.cgst,l.gst);igst=part(l.igst,l.gst);sgst=gst-cgst-igst;
  }
  items.push({...l,quantity:q,prior,reserved:priorDraft?.quantity||0,remaining:l.qty-after,taxable,returnGST:gst,returnCGST:cgst,returnSGST:sgst,returnIGST:igst,total:taxable+gst});
 }
 if(!items.length)throw Error('Enter at least one positive return quantity.');
 const sum=k=>items.reduce((n,y)=>n+y[k],0);
 return {status:'DRAFT',kind,noteType:kind==='sale'?'Sales Return / Credit Note':'Purchase Return / Debit Note',sourceKey:s.key,sourceRef:s.ref,sourceParty:s.party,sourceDate:s.date,supplierRef:s.supplierRef,reason:S(reason),taxType:info.taxType,verifiedSplit:info.verifiedSplit,sourceRoundOff:info.roundOff,items,taxable:sum('taxable'),gst:sum('returnGST'),cgst:info.verifiedSplit?sum('returnCGST'):null,sgst:info.verifiedSplit?sum('returnSGST'):null,igst:info.verifiedSplit?sum('returnIGST'):null,total:sum('total')};
}
root.AerovexReturnsV126={version:126,sources,sourceLines,reservations,prepare,prorate};
if(typeof document==='undefined'||typeof db==='undefined'||typeof show!=='function')return;
const STORE='aerovex-return-drafts-local-v126',get=()=>{const raw=localStorage.getItem(STORE);if(raw===null)return [];const a=JSON.parse(raw);if(!Array.isArray(a)||a.some(x=>!x||!x.id||!['DRAFT','CANCELLED'].includes(x.status)))throw Error('Saved draft register unavailable; do not create another return until reviewed.');return a};
const put=a=>{const raw=JSON.stringify(a);localStorage.setItem(STORE,raw);if(localStorage.getItem(STORE)!==raw)throw Error('Local draft save not verified.')};
const $=id=>document.getElementById(id),table=(h,rows)=>'<div class="axRTScroll"><table><thead><tr>'+h.map(x=>'<th>'+E(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+E(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
function preview(p){
 return '<h3>'+E(p.noteType)+' · DRAFT ONLY — NOT ISSUED</h3><p>Draft reference: '+E(p.id||'Unsaved preview')+' · Original bill: '+E(p.sourceRef)+(p.supplierRef?' · Supplier bill: '+E(p.supplierRef):'')+' · '+E(p.sourceDate)+'</p><p><b>Party:</b> '+E(p.sourceParty)+' · <b>Reason:</b> '+E(p.reason)+'</p>'+
 table(['Original line','Product / specification','HSN','Unit','Return qty','Original rate','Taxable','GST','Gross'],p.items.map(l=>[l.index+1,[l.description,l.moc,l.micron,l.size].filter(Boolean).join(' · '),l.hsn||'—',l.unit,F(l.quantity),M(l.rate),M(l.taxable),M(l.returnGST),M(l.total)]))+
 '<p>Taxable: '+M(p.taxable)+' · GST: '+M(p.gst)+' · <b>Proposed total: '+M(p.total)+'</b></p>'+
 (p.verifiedSplit?'<p>CGST '+M(p.cgst)+' · SGST '+M(p.sgst)+' · IGST '+M(p.igst)+'</p>':'<p>Historic CGST/SGST split not verified; aggregate GST only. CA must confirm component split.</p>')+
 (p.sourceRoundOff?'<p>Original bill round-off '+M(p.sourceRoundOff)+' excluded from this item-wise calculation; CA review required.</p>':'')+
 '<p>Commercial review draft only. No statutory note number, tax filing, physical return, stock movement, journal, or financial adjustment has been created. Confirm actual returned goods and prior notes including other devices before issuing a statutory document.</p>';
}
function open(){
 let shown=null;
 show('Returns / Credit Debit Notes','<section class="axRT"><p>Prepare sales return credit note or purchase return debit note from the saved itemised bill. Original tax rates and discounts retained. Device-only drafts; no statutory issue or stock/account posting.</p><label>Type <select id="axRTKind"><option value="sale">Sales return / credit note</option><option value="purchase">Purchase return / debit note</option></select></label> <input id="axRTQ" type="search" placeholder="Find bill / party"> <select id="axRTSource"></select><div id="axRTWarnings"></div><div id="axRTLines"></div><p><label>Return reason <input id="axRTReason" placeholder="e.g. Incorrect specification"></label></p><button id="axRTReview" type="button">Review draft</button><button id="axRTSave" type="button" disabled>Confirm & save local draft</button><button id="axRTPrint" type="button" disabled>Print A4 draft</button><div id="axRTPreview"></div><h3>Local draft register (not statutory notes)</h3><div id="axRTRegister"></div></section>');
 const fail=e=>{$('axRTPreview').textContent=e?.message||String(e);shown=null;$('axRTSave').disabled=true;$('axRTPrint').disabled=true};
 const reset=()=>{shown=null;$('axRTPreview').innerHTML='';$('axRTSave').disabled=true;$('axRTPrint').disabled=true};
 const options=()=>{
  const kind=$('axRTKind').value,q=L($('axRTQ').value),u=sources(db,kind),cur=$('axRTSource').value;
  $('axRTSource').innerHTML='<option value="">Select original bill</option>'+u.rows.filter(s=>!q||L([s.ref,s.party,s.supplierRef,s.date].join(' ')).includes(q)).map(s=>'<option value="'+E(s.key)+'">'+E(s.date+' · '+s.ref+' · '+s.party+(s.supplierRef?' · '+s.supplierRef:''))+'</option>').join('');
  if([...$('axRTSource').options].some(o=>o.value===cur))$('axRTSource').value=cur;
  $('axRTWarnings').textContent=u.warnings.join(' · ');drawLines();
 };
 const drawLines=()=>{
  reset();$('axRTLines').innerHTML='';const kind=$('axRTKind').value,s=sources(db,kind).rows.find(s=>s.key===$('axRTSource').value);if(!s)return;
  try{
   const {lines}=sourceLines(s),r=reservations(s,lines,get());
   $('axRTLines').innerHTML='<p>Prior returns: confirm all earlier actual return/issued-note quantities not already represented by the drafts below. Enter 0 only if checked across other devices and records.</p><div class="axRTScroll"><table><thead><tr><th>Line / item</th><th>Original qty</th><th>Local drafts reserved</th><th>Verified prior returns</th><th>New return qty</th></tr></thead><tbody>'+lines.map(l=>'<tr><td>'+E((l.index+1)+'. '+[l.description,l.moc,l.micron,l.size].filter(Boolean).join(' · '))+'</td><td>'+E(F(l.qty)+' '+l.unit)+'</td><td>'+E(F(r.get(l.index)?.quantity||0))+'</td><td><input aria-label="Verified prior returns line '+(l.index+1)+'" type="number" step="0.001" min="'+l.knownReturned/1000+'" max="'+l.qty/1000+'" id="axRTP'+l.index+'" value="'+E(r.has(l.index)?r.get(l.index).prior/1000:'')+'" placeholder="Verify" '+(r.has(l.index)?'readonly':'')+'></td><td><input aria-label="Return quantity line '+(l.index+1)+'" type="number" min="0" max="'+(l.qty-(r.get(l.index)?.quantity||0))/1000+'" step="0.001" id="axRTN'+l.index+'" value="0"></td></tr>').join('')+'</tbody></table></div>';
   $('axRTLines').querySelectorAll('input').forEach(el=>el.oninput=reset);
  }catch(e){fail(e)}
 };
 const compute=()=>{const kind=$('axRTKind').value,key=$('axRTSource').value,s=sources(db,kind).rows.find(s=>s.key===key);if(!s)throw Error('Select the original bill.');const lines=sourceLines(s).lines;return prepare(db,kind,key,lines.map(l=>({index:l.index,qty:$('axRTN'+l.index).value,prior:$('axRTP'+l.index).value})),get(),$('axRTReason').value)};
 const print=p=>root.axPrintSafe?root.axPrintSafe({html:'<article style="font:12px Arial;color:#173b31"><h1>AEROVEX FILTRATION</h1>'+preview(p)+'</article>',title:'Return draft (not issued)',landscape:true}):alert('Print module unavailable. Reload ERP.');
 function register(){
  try{
   const a=get();$('axRTRegister').innerHTML=a.length?'<div class="axRTScroll"><table><thead><tr><th>Draft ref</th><th>Source · party</th><th>Proposed total</th><th>Status</th><th>Action</th></tr></thead><tbody>'+a.map((p,i)=>'<tr><td>'+E(p.id)+'</td><td>'+E(p.sourceRef+' · '+p.sourceParty)+'</td><td>'+M(p.total)+'</td><td>'+E(p.status)+'</td><td><button type="button" data-print="'+i+'">View / print</button> '+(p.status==='DRAFT'?'<button type="button" data-cancel="'+i+'">Cancel draft</button>':'')+'</td></tr>').join('')+'</tbody></table></div>':'No saved return drafts on this device.';
   $('axRTRegister').querySelectorAll('[data-print]').forEach(el=>el.onclick=()=>{try{const p=get()[+el.dataset.print];if(p?.status==='DRAFT')print(p);else alert('Cancelled draft cannot be printed as active.')}catch(e){fail(e)}});
   $('axRTRegister').querySelectorAll('[data-cancel]').forEach(el=>el.onclick=()=>{try{const list=get(),p=list[+el.dataset.cancel];if(p?.status!=='DRAFT')return;if(!confirm('Cancel this local draft and release its reservation? No posted records change.'))return;put(list.map(x=>x.id===p.id?{...x,status:'CANCELLED',cancelledAt:new Date().toISOString()}:x));drawLines();register()}catch(e){fail(e)}});
  }catch(e){$('axRTRegister').textContent=e.message}
 }
 $('axRTKind').onchange=options;$('axRTQ').oninput=options;$('axRTSource').onchange=drawLines;$('axRTReason').oninput=reset;
 $('axRTReview').onclick=()=>{try{shown=compute();$('axRTPreview').innerHTML=preview(shown);$('axRTSave').disabled=false;$('axRTPrint').disabled=false}catch(e){fail(e)}};
 $('axRTSave').onclick=()=>{if(!shown)return;try{
  const p=compute();if(JSON.stringify(p)!==JSON.stringify(shown))throw Error('Source or draft register changed. Review again.');
  if(!confirm('Save this draft locally? It reserves quantities on this device only. No legal note, GST, stock or accounting posting.'))return;
  const prior=get(),fresh=compute();if(JSON.stringify(fresh)!==JSON.stringify(p))throw Error('Draft register changed. Review again.');
  const id='DRAFT-'+today().replace(/-/g,'')+'-'+(root.crypto?.randomUUID?.()||Date.now().toString(36)).slice(-8),saved={...fresh,id,createdAt:new Date().toISOString()};
  if(prior.some(x=>x.id===id))throw Error('Draft number collision; retry.');
  put([...prior,saved]);drawLines();shown=saved;$('axRTPreview').innerHTML=preview(saved);$('axRTPrint').disabled=false;$('axRTSave').disabled=true;register();
 }catch(e){fail(e)}};
 $('axRTPrint').onclick=()=>{if(shown)print(shown)};options();register();
}
const style=document.createElement('style');style.textContent='.axRT{font:13px system-ui;color:#173b31}.axRT p{margin:8px 0}.axRT input,.axRT select,.axRT button{padding:8px;margin:4px;max-width:100%;border-radius:7px}.axRT select{max-width:98%}.axRT input[type=number]{width:95px}.axRTScroll{overflow:auto;max-height:55vh}.axRTScroll table{border-collapse:collapse;width:100%;min-width:640px;font-size:12px}.axRTScroll td,.axRTScroll th{border:1px solid #c7ddd0;padding:6px;vertical-align:top}.axRTScroll th{background:#e5f4eb}.axRT button:disabled{opacity:.5}';document.head.append(style);
const previous=root.openModule;root.openModule=function(name){if(name==='Returns / Credit Debit Notes')return open();return previous.apply(this,arguments)};
root.axReturnsV126={open};
})(typeof window!=='undefined'?window:globalThis);
