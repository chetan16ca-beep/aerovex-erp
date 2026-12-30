/* V126 document readiness and recorded audit review. Read-only; no portal claims, credentials, writes or filing. */
(function(root){
'use strict';
const S=v=>typeof v==='string'||typeof v==='number'||typeof v==='boolean'?String(v).trim():'';
const L=v=>S(v).toLowerCase().replace(/\s+/g,' '),E=v=>S(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const A=(d,k)=>Array.isArray(d?.[k])?d[k]:[];
const N=v=>{const s=S(v);return s&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s.replace(/,/g,''))&&Number.isFinite(Number(s.replace(/,/g,'')))?Number(s.replace(/,/g,'')):null};
const P=v=>{const n=N(v);return n!==null&&Number.isSafeInteger(Math.round(n*100))?Math.round(n*100):null};
const M=n=>n===null?'—':'₹'+(n/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function date(v){const s=S(v);let m=s.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T| )/);if(!m){const t=s.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);if(t)m=[t[0],t[3],t[2],t[1]]}if(!m)return '';const x=m.slice(1,4).join('-'),d=new Date(x+'T00:00:00Z');return !Number.isNaN(+d)&&d.toISOString().slice(0,10)===x?x:''}
const docDate=x=>date(x?.date||x?.invoiceDate||x?.billDate||x?.documentDate||x?.voucherDate);
function excluded(x){return !x||x.deleted||x.isDeleted||x.voided||x.cancelled===true||x.archived||x.draft||['deleted','void','voided','cancelled','canceled','archived','draft','preview'].includes(L(x.status))}
const ref=x=>S(x?.documentNo||x?.invoiceNo||x?.quotationNo||x?.no||x?.id||x?.workNo||x?.receiptNo||x?.paymentNo||x?.voucherNo||x?.challanNo||x?.srl||x?.ref);
const party=x=>S(x?.party||x?.customerName||x?.supplierName||x?.name);
const bill=x=>S(x?.supplierInvoice||x?.supplierInvoiceNo||x?.supplierBillNo||x?.billNo);
const gstin=x=>S(x?.gstin||x?.gstNo||x?.gstNumber||x?.supplierGSTIN||x?.customerGSTIN).replace(/\s/g,'').toUpperCase();
const gstinSyntax=s=>/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(S(s).toUpperCase());
const hsnSyntax=s=>/^(?:\d{4}|\d{6}|\d{8})$/.test(S(s));
const taxType=x=>S(x?.taxType).replace(/\s/g,'').toUpperCase();
const fy=d=>{if(!d)return '';const y=Number(d.slice(0,4));return String(Number(d.slice(5,7))>=4?y:y-1)};
function range(from,to){if(from&&!date(from)||to&&!date(to)||from&&to&&from>to)throw Error('Choose a valid date range.')}
const inRange=(d,from,to)=>!d||(!from||d>=from)&&(!to||d<=to);
function readiness(d,from='',to=''){
 range(from,to);
 const all=[];
 for(const [key,kind] of [['invoices','Sales'],['purchases','Purchase']]){
  for(const x of A(d,key).filter(z=>!excluded(z))){
   const day=docDate(x),number=kind==='Sales'?ref(x):bill(x),internal=ref(x),name=party(x),g=gstin(x),tax=P(x.taxable),gst=P(x.gst??x.gstAmount),total=P(x.total??x.grandTotal??x.invoiceTotal),t=taxType(x);
   const issues=[],reviews=[],gstParts=[P(x.cgst),P(x.sgst),P(x.igst)];
   if(!day)issues.push('Missing or invalid bill date — included in review regardless of date filter');
   if(!number)issues.push(kind==='Sales'?'Missing invoice number':'Missing supplier invoice number');
   if(!name)issues.push('Missing party');
   if(g&&!gstinSyntax(g))issues.push('GSTIN syntax invalid');
   if(!g){if(kind==='Purchase'&&gst!==null&&gst>0||kind==='Sales'&&['b2b','registered'].includes(L(x.gstRegistrationType||x.registrationType||x.customerType)))issues.push('GSTIN required for recorded registered-party/charged purchase; verify source');else reviews.push('GSTIN not recorded — verify party registration, do not infer B2B/B2C')}
   if(!['CGST+SGST','IGST','EXEMPT'].includes(t))issues.push('Missing or unsupported tax type');
   if([tax,gst,total].some(v=>v===null||v<0))issues.push('Missing or invalid taxable, GST or gross amount');
   if(tax!==null&&gst!==null&&total!==null){
    const r=P(x.roundOff??x.round),o=P(x.other??x.freight);
    if((x.roundOff!=null||x.round!=null)&&r===null||(x.other!=null||x.freight!=null)&&o===null)issues.push('Invalid freight/round-off amount');
    const residual=total-tax-gst,options=[0,r??0,(r??0)+(o??0)];
    if(!options.some(a=>Math.abs(residual-a)<=1))issues.push('Gross amount differs from saved taxable/GST/round-off');
   }
   if(t==='EXEMPT'&&gst!==null&&gst!==0)issues.push('Exempt tax type but non-zero GST recorded');
   const provided=['cgst','sgst','igst'].some(k=>x[k]!=null&&S(x[k])!=='');
   if(provided){
    const values=gstParts.map((v,i)=>v??(['cgst','sgst','igst'][i] in x&&S(x[['cgst','sgst','igst'][i]])!==''?NaN:0));
    if(values.some(n=>!Number.isSafeInteger(n)||n<0))issues.push('Invalid GST component');
    else{
     if(gst!==null&&values.reduce((a,b)=>a+b,0)!==gst)issues.push('CGST/SGST/IGST total differs from saved GST');
     if(t==='IGST'&&(values[0]||values[1])||t==='CGST+SGST'&&values[2]||t==='EXEMPT'&&values.some(Boolean))issues.push('GST components conflict with saved tax type');
     if(t==='CGST+SGST'&&Math.abs(values[0]-values[1])>1)issues.push('CGST/SGST component totals differ');
    }
   }else if(gst!==null&&gst>0)reviews.push('GST component split not explicitly saved');
   const lines=Array.isArray(x.items)&&x.items.length?x.items:[x];
   const lineAmounts=lines.map((z,i)=>{
    const line=i+1,h=S(z.hsn),qty=N(z.qty),rate=N(z.rate),disc=S(z.discount)===''?0:N(z.discount),percent=N(z.gstRate??z.gstPercent),base=P(z.taxable),lineGST=P(z.gst??z.gstAmount);
    if(!S(z.description||z.item||z.name))issues.push('Item '+line+': description missing');
    if(!h)issues.push('Item '+line+': HSN/SAC missing');
    else if(!hsnSyntax(h))issues.push('Item '+line+': HSN/SAC syntax invalid');
    if(qty===null||qty<=0||rate===null||rate<0||disc===null||disc<0||disc>100)issues.push('Item '+line+': quantity/rate/discount missing or invalid');
    if(!S(z.unit))issues.push('Item '+line+': unit missing');
    if(percent===null||percent<0||percent>100)issues.push('Item '+line+': GST rate missing or invalid');
    if(base===null||lineGST===null||base<0||lineGST<0)issues.push('Item '+line+': taxable/GST breakup missing or invalid');
    if(base!==null&&qty!==null&&rate!==null&&disc!==null&&Math.abs(base-Math.round(qty*rate*(1-disc/100)*100))>1)reviews.push('Item '+line+': taxable differs from qty × rate less discount; check charges/adjustment');
    if(base!==null&&lineGST!==null&&percent!==null&&Math.abs(lineGST-Math.round(base*percent/100))>1)issues.push('Item '+line+': GST rate and saved amount differ');
    return {base,gst:lineGST,hsn:h,rate:percent};
   });
   if(lines.length>1||lines[0]!==x){
    if(tax!==null&&lineAmounts.every(z=>z.base!==null)&&Math.abs(lineAmounts.reduce((a,z)=>a+z.base,0)-tax)>1)reviews.push('Line taxable sum differs from document taxable; check bill-level adjustments');
    if(gst!==null&&lineAmounts.every(z=>z.gst!==null)&&Math.abs(lineAmounts.reduce((a,z)=>a+z.gst,0)-gst)>1)issues.push('Line GST sum differs from document GST');
   }
   if(!S(x.place||x.placeOfSupply||x.state))reviews.push('Place of supply not explicitly recorded — verify');
   const dueRaw=S(x.dueDate||x.paymentDueDate),due=date(dueRaw);
   if(!dueRaw)reviews.push('Payment due date not recorded (commercial tracking only)');
   else if(!due||day&&due<day)reviews.push('Payment due date invalid or earlier than bill date');
   const irn=S(x.irn||x.IRN||x.eInvoiceIRN),ewb=S(x.ewayBillNo||x.eWayBillNo||x.ewbNo||x.ewayNo);
   if(kind==='Purchase'){
    if(!S(x.itcEligible)||!['yes','no'].includes(L(x.itcEligible)))reviews.push('ITC eligibility not reviewed');
    if(L(x.gstr2bStatus)!=='matched')reviews.push('GSTR-2B match not recorded/confirmed');
    if(L(x.itcEligible)==='yes'&&L(x.gstr2bStatus)!=='matched')issues.push('ITC marked Yes without recorded GSTR-2B match — CA review');
   }
   all.push({kind,date:day,number,internal,party:name,gstin:g,hsn:[...new Set(lineAmounts.map(z=>z.hsn).filter(Boolean))].join(', '),taxable:tax,gst,total,taxType:t,due,irn,ewb,issues,reviews,duplicate:false});
  }
 }
 // Compare active source documents across the full dataset before date filtering.
 const groups=new Map();
 for(const r of all){
  let k='';
  if(r.kind==='Sales'&&r.number)k='S|'+fy(r.date)+'|'+L(r.number);
  if(r.kind==='Purchase'&&r.number&&(r.gstin||r.party))k='P|'+fy(r.date)+'|'+(r.gstin||L(r.party))+'|'+L(r.number);
  if(k){const a=groups.get(k)||[];a.push(r);groups.set(k,a)}
 }
 for(const g of groups.values())if(g.length>1)g.forEach(r=>{r.duplicate=true;r.issues.push('Possible repeated bill number for same financial year / party — excluded from working totals')});
 const docs=all.filter(r=>inRange(r.date,from,to)).map(r=>({...r,state:r.issues.length?'Fix data':r.reviews.length?'Review':'No detected data gaps'})).sort((a,b)=>b.date.localeCompare(a.date)||a.number.localeCompare(b.number));
 const totals={};for(const kind of ['Sales','Purchase']){
  const scoped=docs.filter(r=>r.kind===kind&&r.date&&!r.duplicate&&[r.taxable,r.gst,r.total].every(n=>n!==null&&n>=0));
  totals[kind]={count:docs.filter(r=>r.kind===kind).length,included:scoped.length,taxable:scoped.reduce((a,r)=>a+r.taxable,0),gst:scoped.reduce((a,r)=>a+r.gst,0),gross:scoped.reduce((a,r)=>a+r.total,0)};
 }
 return {docs,totals,unknownDates:docs.filter(r=>!r.date).length,reviewCount:docs.filter(r=>r.state!=='No detected data gaps').length};
}
const modules=[['quotations','Quotation'],['salesOrders','Sales order'],['purchaseOrders','Purchase order'],['workOrders','Work order'],['challans','Delivery challan'],['invoices','Sales invoice'],['purchases','Purchase invoice'],['receipts','Receipt'],['payments','Payment'],['expenses','Expense'],['store','Store roll'],['cutting','Cutting'],['departmentWork','Department work'],['packing','Packing'],['dispatchTracking','Dispatch'],['parties','Party master'],['suppliers','Supplier master'],['products','Product master'],['aerovexJournalEntriesV124','Journal']];
function auditTrail(d,from='',to=''){
 range(from,to);const events=[],documents=[];
 const add=(event)=>{if(inRange(event.date,from,to))events.push(event)};
 for(const x of A(d,'auditLog')){
  if(!x||typeof x!=='object')continue;
  const day=date(x.date||x.at||x.createdAt);
  add({date:day,time:S(x.date||x.at||x.createdAt),module:S(x.module)||'Unspecified module',ref:S(x.ref||x.documentNo||x.no),source:'Recorded audit log',action:S(x.action||x.event)||'Action not recorded',actor:S(x.actor||x.userName||x.operator)||'Not recorded',details:''});
 }
 for(const [k,label] of modules){
  for(const x of A(d,k)){
   if(!x||typeof x!=='object')continue;
   const no=ref(x)||bill(x)||S(x.name||x.description),day=docDate(x);
   if(inRange(day,from,to))documents.push({date:day,module:label,ref:no,party:party(x),status:S(x.status)||(excluded(x)?'Inactive':'Not recorded'),edits:A(x,'editHistory').length,createdAt:S(x.createdAt),updatedAt:S(x.updatedAt)});
   for(const e of A(x,'editHistory')){
    if(!e||typeof e!=='object')continue;
    // Retain event identity, explicit changed field labels only; never reveal full previous snapshots or arbitrary data.
    const fields=[];
    if(S(e.field))fields.push(S(e.field));
    if(e.before&&typeof e.before==='object')Object.keys(e.before).filter(k=>/^(itcEligible|gstr2bStatus|supplierInvoice|date|qty|rate|total|taxable|gst|status|party|gstin|description|items|address|place)$/i.test(k)).forEach(k=>fields.push(k));
    add({date:date(e.at||e.date||e.updatedAt),time:S(e.at||e.date||e.updatedAt),module:label,ref:no,source:'Recorded document history',action:S(e.action)||(S(e.field)?'Field change':'Saved edit snapshot'),actor:S(e.actor||e.userName||e.operator)||'Not recorded',details:fields.length?'Fields: '+[...new Set(fields)].join(', '):'Prior snapshot retained in source if recorded; values not exposed'});
   }
  }
 }
 const sort=(a,b)=>b.date.localeCompare(a.date)||S(b.time).localeCompare(S(a.time))||a.module.localeCompare(b.module);
 return {events:events.sort(sort),documents:documents.sort(sort),recordedAuditEntries:A(d,'auditLog').length,unknownEventDates:events.filter(x=>!x.date).length};
}
function csv(rows){
 return '\uFEFF'+rows.map(r=>r.map(v=>{let s=S(v);if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}).join(',')).join('\r\n');
}
root.AerovexGstAudit={version:126,readiness,auditTrail,gstinSyntax,hsnSyntax,date,csv};
if(typeof document==='undefined'||typeof db==='undefined'||typeof show!=='function')return;
const $=id=>document.getElementById(id),table=(heads,rows)=>'<div class="axABScroll" style="overflow:auto"><table class="report" style="width:100%;min-width:740px"><thead><tr>'+heads.map(v=>'<th>'+E(v)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(a=>'<tr>'+a.map(v=>'<td>'+E(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const D=(id,value='')=>'<input type="date" id="'+id+'" value="'+E(value)+'">';
const escSearch=(list,q)=>list.filter(r=>Object.values(r).some(v=>L(Array.isArray(v)?v.join(' '):v).includes(q)));
function download(filename,rows){
 const url=URL.createObjectURL(new Blob([csv(rows)],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500)
}
const print=(title)=>root.axPrintSafe?.({html:'<article style="font:12px Arial"><h1>AEROVEX FILTRATION</h1><h2>'+E(title)+'</h2>'+$('axGAVResult').innerHTML+'</article>',title,landscape:true});
const toolbar=(start,end,choices)=>'<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end"><label>From '+D('axGAVFrom',start)+'</label><label>To '+D('axGAVTo',end)+'</label><label>Search <input id="axGAVSearch" type="search" placeholder="Party, invoice, issue"></label>'+choices+'</div>';
function gst(){
 let out=[],result=null;const title='GST Readiness — document review';
 const heads=['Kind','Date','Bill / invoice','Internal ref','Party','GSTIN','HSN/SAC','Taxable','GST','Gross','Tax type','Due date','IRN recorded','E-way no. recorded','Status / data checks','Review notes'];
 const body=r=>[r.kind,r.date||'Unknown',r.number,r.internal,r.party,r.gstin,r.hsn,M(r.taxable),M(r.gst),M(r.total),r.taxType,r.due||'Unknown',r.irn||'Not recorded',r.ewb||'Not recorded',r.state+(r.issues.length?': '+r.issues.join('; '):''),r.reviews.join('; ')];
 show(title,'<section class="axAB"><p><b>Review saved documents before CA export.</b> These are data checks only: no portal verification, statutory filing, e-invoice or e-way bill generation, GST due calculation or legal compliance determination. Applicability must be confirmed separately.</p>'+toolbar(today().slice(0,7)+'-01',today(),'<label>Show <select id="axGAVKind"><option value="">All</option><option>Sales</option><option>Purchase</option><option>Fix data</option><option>Review</option></select></label>')+'<p><button id="axGAVExport">Export visible review CSV</button> <button id="axGAVPrint">Print / PDF</button> <button id="axGAVCA">GST &amp; CA Export</button> <button id="axGAV2B">GSTR-2B CSV Matching</button></p><div id="axGAVResult"></div></section>');
 const draw=()=>{try{
   result=readiness(db,$('axGAVFrom').value,$('axGAVTo').value);const k=$('axGAVKind').value,q=L($('axGAVSearch').value);
   out=escSearch(result.docs.filter(r=>!k||r.kind===k||r.state===k),q).map(body);
   const sums=Object.entries(result.totals).map(([kind,z])=>[kind,z.count,z.included,M(z.taxable),M(z.gst),M(z.gross)]);
   $('axGAVResult').innerHTML='<p>Report period: '+E($('axGAVFrom').value||'All')+' to '+E($('axGAVTo').value||'All')+' • '+result.reviewCount+' need attention • '+result.unknownDates+' unknown dates • '+out.length+' visible rows</p>'+table(['Period source','Documents','Included in working gross totals','Taxable','Recorded GST','Gross'],sums)+'<p>Working gross totals include valid dated numeric documents excluding suspected duplicates; may still include flagged data. Missing GSTIN does not determine legal registration. GST payable, ITC and returns are not inferred. Undated records remain visible regardless of selected date range.</p>'+table(heads,out);
 }catch(e){result=null;out=[];$('axGAVResult').textContent=e.message}};
 for(const id of ['axGAVFrom','axGAVTo','axGAVSearch','axGAVKind'])$(id).oninput=draw;
 $('axGAVPrint').onclick=()=>{if(result)print(title)};
 $('axGAVExport').onclick=()=>{if(result)download('Aerovex-GST-readiness-'+today()+'.csv',[heads,...out])};
 $('axGAVCA').onclick=()=>root.openModule('GST & CA Accounting');
 $('axGAV2B').onclick=()=>root.axAerovexReconciliation?.openGST?.()??undefined;
 draw()
}
function audit(){
 let eRows=[],dRows=[],valid=false;const title='Audit Trail — recorded history';
 const eHeads=['Recorded time','Module','Reference','Source','Action','Actor recorded','Details'];
 const dHeads=['Document date','Module','Reference','Party','Current status','Recorded edits','Created timestamp','Updated timestamp'];
 show(title,'<section class="axAB"><p>Read-only review of saved audit log and document edit history. Actor, time and before-values are not reconstructed. Missing history cannot establish who changed a record; old audit entries may have been truncated. Current document register is not an audit event log.</p>'+toolbar('','', '<label>Display <select id="axGAVKind"><option value="both">Both</option><option value="events">Recorded events</option><option value="docs">Current record trace</option></select></label>')+'<p><button id="axGAVExport">Export recorded events CSV</button> <button id="axGAVDocs">Export current trace CSV</button> <button id="axGAVPrint">Print / PDF</button></p><div id="axGAVResult"></div></section>');
 const draw=()=>{try{
  const r=auditTrail(db,$('axGAVFrom').value,$('axGAVTo').value),q=L($('axGAVSearch').value),k=$('axGAVKind').value;
  eRows=escSearch(r.events,q).map(e=>[e.time||e.date||'Unknown',e.module,e.ref,e.source,e.action,e.actor,e.details]);
  dRows=escSearch(r.documents,q).map(d=>[d.date||'Unknown',d.module,d.ref,d.party,d.status,d.edits,d.createdAt||'Not recorded',d.updatedAt||'Not recorded']);
  valid=true;$('axGAVResult').innerHTML='<p>Period: '+E($('axGAVFrom').value||'All')+' to '+E($('axGAVTo').value||'All')+' • '+eRows.length+' visible recorded events • '+dRows.length+' current records • '+r.unknownEventDates+' undated events (included in review)</p>'+
  (k!=='docs'?'<h3>Recorded events — not complete historical proof</h3>'+table(eHeads,eRows):'')+(k!=='events'?'<h3>Current document trace (status as recorded now)</h3>'+table(dHeads,dRows):'');
 }catch(e){valid=false;eRows=[];dRows=[];$('axGAVResult').textContent=e.message}};
 for(const id of ['axGAVFrom','axGAVTo','axGAVSearch','axGAVKind'])$(id).oninput=draw;
 $('axGAVPrint').onclick=()=>{if(valid)print(title)};
 $('axGAVExport').onclick=()=>{if(valid)download('Aerovex-Recorded-Audit-'+today()+'.csv',[eHeads,...eRows])};
 $('axGAVDocs').onclick=()=>{if(valid)download('Aerovex-Current-Record-Trace-'+today()+'.csv',[dHeads,...dRows])};
 draw()
}
const previous=root.openModule;
root.openModule=function(name){if(name==='GST Readiness')return gst();if(name==='Audit Trail')return audit();return previous.apply(this,arguments)};
root.axGstAuditV126={openGST:gst,openAudit:audit};
})(typeof window==='undefined'?globalThis:window);
