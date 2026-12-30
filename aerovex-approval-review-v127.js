/* V127 owner-facing Approval & Exception Desk. Read-only operational review, not an authorization gate or approval ledger. */
(function(root){
'use strict';
const S=v=>typeof v==='string'||typeof v==='number'||typeof v==='boolean'?String(v).trim():'',L=v=>S(v).toLowerCase().replace(/\s+/g,' '),E=v=>S(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const A=(d,k)=>Array.isArray(d?.[k])?d[k]:[];
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function date(v){let s=S(v),m=s.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T| )/);if(!m){let x=s.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);if(x)m=[x[0],x[3],x[2],x[1]]}if(!m)return '';const y=m.slice(1,4).join('-'),d=new Date(y+'T00:00:00Z');return !Number.isNaN(+d)&&d.toISOString().slice(0,10)===y?y:''}
const docDate=x=>date(x?.date||x?.invoiceDate||x?.billDate||x?.documentDate||x?.voucherDate);
const active=x=>x&&!x.isDeleted&&!x.deleted&&!x.voided&&!x.archived&&!x.draft&&!x.cancelled&&!['deleted','cancelled','canceled','void','voided','draft','archived','preview'].includes(L(x.status));
const ref=x=>S(x?.documentNo||x?.invoiceNo||x?.quotationNo||x?.no||x?.workNo||x?.receiptNo||x?.paymentNo||x?.voucherNo||x?.challanNo||x?.id||x?.srl||x?.ref);
const party=x=>S(x?.party||x?.supplierName||x?.customerName||x?.name);
const bill=x=>S(x?.supplierInvoice||x?.supplierBillNo||x?.supplierInvoiceNo||x?.billNo);
const money=v=>Number.isFinite(v)?'₹'+(v/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}):'Not confirmed';
const qty=v=>Number.isFinite(v)?v.toLocaleString('en-IN',{maximumFractionDigits:6}):'Unknown';
const fy=d=>d?String(Number(d.slice(0,4))-(Number(d.slice(5,7))<4?1:0)):'Unknown';
const defs=[['invoices','Sales invoice','Sales Invoice'],['purchases','Purchase bill','Purchase Management'],['salesOrders','Sales order','Sales Order / PO'],['purchaseOrders','Purchase order','Purchase Order'],['challans','Delivery challan','Delivery Challan'],['receipts','Receipt','Receipt'],['payments','Payment','Payment'],['expenses','Expense','Expenses'],['quotations','Quotation','Quotation'],['workOrders','Work order','Work Orders'],['store','Store roll','Stock Ledger']];
const defaultDeps=()=>({books:root.AerovexAutoBooks,final:root.AerovexFinalAccounts,credit:root.AerovexCreditControl,reorder:root.AerovexReorderV126,gst:root.AerovexGstAudit,smart:root.AerovexSmartSales});
function desk(d,from='',asOf=today(),deps=defaultDeps(),current=today()){
 if(!date(asOf)||asOf!==date(asOf)||asOf>current||from&&(!date(from)||from!==date(from)||from>asOf))throw Error('Select a valid period ending today or earlier.');
 const items=[],seen=new Set(),scopeCurrent=asOf===current;
 const add=(category,severity,reference,name,when,scope,issue,module)=>{
  const r={category,severity,reference:S(reference)||'—',party:S(name)||'—',date:date(when)||'',scope,issue:S(issue),module};
  if(!r.issue)return;
  const k=[category,severity,L(r.reference),L(r.party),L(r.issue),scope].join('|');if(seen.has(k))return;seen.add(k);items.push(r)
 };
 const use=(key,fn,module)=>{try{if(typeof fn!=='function')throw Error();return fn()}catch(_){add('Module availability','Review',key,'','','Current capability','Report unavailable; open the native screen and reload. No conclusion from absent data.',module);return null}};
 const inside=day=>!day||(!from||day>=from)&&day<=asOf;
 // Current source identity review includes duplicates outside the period; show them only as source-wide warnings.
 for(const [k,label,route] of defs){
  const records=A(d,k).filter(active),map=new Map();
  for(const x of records){
   const day=docDate(x),no=k==='store'?S(x.srl||x.serialNo||x.id):ref(x);
   if(k==='store'&&!scopeCurrent)continue;
   if(!no&&inside(day))add('Data integrity','Urgent',label,party(x),day,'Document period / undated','Missing stable document reference. Review source before posting or matching.',route);
   if(k!=='store'&&!day)add('Data integrity','Review',no||label,party(x),'','Undated source','Document date missing or invalid; cannot assign to reporting period.',route);
   if(no){const key=L(no);let a=map.get(key)||[];a.push(x);map.set(key,a)}
  }
  for(const [no,rows] of map)if(rows.length>1&&rows.some(x=>inside(docDate(x))))add('Data integrity','Urgent',k==='store'?S(rows[0].srl||rows[0].serialNo||rows[0].id):ref(rows[0])||no,party(rows[0]),'','Source-wide duplicate check',label+': '+rows.length+' active records share this reference. Do not assume repeated records are separate transactions.',route)
 }
 // Supplier bill number aliases are preserved and checked separately from the ERP internal number.
 const supplier=new Map();
 for(const x of A(d,'purchases').filter(active)){
  const g=L(x.gstin),n=L(bill(x)),p=L(party(x));if(!n||!p&&!g)continue;
  const key=[g||p,n,fy(docDate(x))].join('|'),rows=supplier.get(key)||[];rows.push(x);supplier.set(key,rows)
 }
 for(const rows of supplier.values())if(rows.length>1&&rows.some(x=>inside(docDate(x))))add('Data integrity','Urgent',bill(rows[0]),party(rows[0]),'','Source-wide duplicate check','Supplier bill number repeated for the same recorded registration/party and financial year. Verify original bill.', 'Purchase Management');
 const gst=use('GST readiness',typeof deps.gst?.readiness==='function'?()=>deps.gst.readiness(d,from,asOf):null,'GST Readiness');
 if(gst)for(const x of gst.docs||[]){
  if(x.issues?.length)add('GST','Urgent',x.number||x.internal,x.party,x.date,'Document period / undated',x.issues.join('; '),'GST Readiness');
  if(x.reviews?.length)add('GST','Review',x.number||x.internal,x.party,x.date,'Document period / undated',x.reviews.join('; '),'GST Readiness')
 }
 const trial=use('Trial balance',typeof deps.books?.trialBalance==='function'?()=>deps.books.trialBalance(d,asOf):null,'Trial Balance');
 if(trial){
  if(!trial.opening)add('Accounts','Setup','Opening accounts','','','Balance as of '+asOf,'Verified opening account statement not available as of report date; balances provisional.','Opening Balance Setup');
  if(trial.balanced!==true)add('Accounts','Urgent','Trial balance','','','Balance as of '+asOf,'Included postings do not balance; do not rely on this report.','Trial Balance');
  for(const w of trial.warnings||[])add('Accounts','Review','Journal reconciliation','','','Source-wide warning (not period-specific)',w,'Automatic Journal')
 }
 const balance=use('Balance sheet',typeof deps.final?.balanceSheet==='function'?()=>deps.final.balanceSheet(d,asOf):null,'Balance Sheet');
 if(balance){
  if(balance.balanced===false)add('Accounts','Urgent','Balance sheet','','','Balance as of '+asOf,'Recorded ledger equation has a difference. Review trial balance and classifications.','Balance Sheet');
  for(const x of balance.groups?.review||[])add('Accounts','Review',x.account,'','','Balance as of '+asOf,'Unclassified / clearing balance '+money(x.amount)+'; not a verified asset or final result.','Balance Sheet');
 }
 const pl=use('Profit & loss',typeof deps.final?.profitLoss==='function'?()=>deps.final.profitLoss(d,from||asOf.slice(0,7)+'-01',asOf):null,'Profit & Loss');
 if(pl&&pl.net===null)add('Accounts','Setup','Inventory valuation','','','Report period','Verified opening/closing inventory values needed; net profit not inferred from purchases.','Profit & Loss');
 const credit=use('Credit control',typeof deps.credit?.report==='function'?()=>deps.credit.report(d,asOf):null,'Credit Control');
 if(credit){
  for(const x of credit.receiptReview||[])add('Credit','Urgent',x.ref,x.party,x.date,'Cumulative through '+asOf,x.reason,'Credit Control');
  for(const x of credit.invoiceReview||[])add('Credit','Urgent',x.ref,x.party,x.date,'Cumulative through '+asOf,x.reason,'Credit Control');
  for(const x of credit.parties||[]){
   if(x.status==='Over limit (booked net)')add('Credit','Urgent','Credit limit',x.party,'','Cumulative through '+asOf,'Booked net '+money(x.netP)+' exceeds recorded credit limit '+money(x.limitP)+'. Verify unapplied receipts/adjustments before extending credit.','Credit Control');
   else if(x.status==='Review records')add('Credit','Review','Credit balance',x.party,'','Cumulative through '+asOf,'Credit availability withheld because source records need review. '+(x.issues||[]).join('; '),'Credit Control');
   else if(x.status==='Limit not configured'&&(x.grossP>0||x.openP>0))add('Credit','Setup','Credit limit',x.party,'','Cumulative through '+asOf,'No verified credit limit configured. Confirm a policy before relying on available credit.','Credit Control');
   if(x.overdueP>0)add('Credit','Review','Invoice ageing',x.party,'','Cumulative through '+asOf,'Recorded open overdue invoices: '+money(x.overdueP)+'. Review allocation before contacting party.','Credit Control');
   if(x.termsUnknownP>0)add('Credit','Setup','Payment terms',x.party,'','Cumulative through '+asOf,'Invoice-level open balance '+money(x.termsUnknownP)+' has unknown due terms.','Credit Control');
  }
  for(const w of credit.warnings||[])add('Credit','Review','Credit integrity','','','Source-wide warning (not period-specific)',w,'Credit Control')
 }
 const st=use('Stock / reorder',typeof deps.reorder?.snapshot==='function'?()=>deps.reorder.snapshot(d,asOf):null,'Auto Reorder');
 if(st){
  if(!st.opening)add('Stock','Setup','Trading opening','','','Balance as of '+asOf,'Verified trading opening quantities missing; do not treat unknown stock as zero.','Opening Balance Setup');
  for(const x of st.rows||[]){
   if(x.status==='Reorder suggested')add('Stock','Review',x.label,'','','Balance as of '+asOf,'Advisory reorder '+qty(x.recommend)+' '+x.unit+'; saved stock '+qty(x.qty)+', minimum '+qty(x.min)+', target '+qty(x.target)+', recorded pending PO '+qty(x.pending)+'. Verify stock and delivery before ordering.','Auto Reorder');
   else if(x.status==='Stock needs review')add('Stock','Review',x.label,'','','Balance as of '+asOf,x.stockSource||'Stock not verified; reorder withheld.','Auto Reorder');
   else if(x.status==='PO / receipt review')add('Stock','Urgent',x.label,'','','Balance as of '+asOf,'PO/receipt links need review; net reorder recommendation withheld.','Auto Reorder');
   else if(x.status==='Set levels')add('Stock','Setup',x.label,'','','Balance as of '+asOf,'Minimum and target not confirmed for exact item and unit.','Auto Reorder')
  }
  for(const x of st.unassignedPO||[])add('Orders','Urgent',x.ref,x.party,'','Balance as of '+asOf,x.reason||'Unassigned purchase order / receipt link.','Purchase Order');
  for(const w of st.warnings||[])add('Stock','Review','Stock reconciliation','','','Source-wide warning (not period-specific)',w,'Stock Ledger')
 }
 // Smart sales pending snapshot uses present data, therefore never present it as historical.
 if(scopeCurrent){
  const orders=use('Current sales order tracking',typeof deps.smart?.snapshot==='function'?()=>deps.smart.snapshot(d,current):null,'Sales Order / PO');
  if(orders){
   for(const x of orders.pending||[])add('Orders',x.problem?'Urgent':'Follow-up',x.no,x.party,'','Current snapshot (not period-specific)',x.problem?'Sales order or linked challan quantities cannot be uniquely matched; verify source and dispatch.':'Recorded pending lines: '+(x.rows||[]).map(r=>S(r.description)+' '+qty(r.qty)+' '+S(r.unit)).join('; '),'Sales Order / PO');
   for(const x of orders.followups||[])add('Orders','Follow-up',x.no,x.party,x.date,'Current snapshot (not period-specific)','Quotation follow-up '+S(x.due)+'. Verify status before customer communication.','Quotation Follow-up')
  }
  const so=A(d,'salesOrders').filter(active);
  for(const c of A(d,'challans').filter(active)){
   const linked=S(c.sourceSalesOrder);
   if(!linked)continue;const target=so.filter(x=>L(ref(x))===L(linked));
   if(target.length!==1||L(party(target[0]))!==L(party(c)))add('Orders','Urgent',ref(c),party(c),docDate(c),'Current source-wide','Challan link to Sales Order '+linked+' is missing, duplicated, or mismatches party. Do not assume fulfilled.','Delivery Challan')
  }
 }
 const ranks={'Urgent':0,Review:1,Setup:2,'Follow-up':3};items.sort((a,b)=>(ranks[a.severity]??9)-(ranks[b.severity]??9)||a.category.localeCompare(b.category)||a.reference.localeCompare(b.reference));
 const counts={Urgent:0,Review:0,Setup:0,'Follow-up':0};for(const x of items)counts[x.severity]++;
 return {from,asOf,current,items,counts,orderSnapshotIncluded:scopeCurrent,authorization:'Not connected: no backend role/session enforcement or approval workflow; this screen only directs owner review. No action is approved here.'}
}
root.AerovexApprovalReviewV127={version:127,desk};
if(typeof document==='undefined'||typeof db==='undefined'||typeof show!=='function')return;
const $=id=>document.getElementById(id);
const heads=['Priority','Area','Reference','Party','Date','Scope','Issue / next review','Open module'];
const values=r=>[r.severity,r.category,r.reference,r.party,r.date||'—',r.scope,r.issue,r.module];
const printable=rows=>'<div style="overflow:auto"><table class="report" style="width:100%;min-width:850px"><thead><tr>'+heads.map(v=>'<th>'+E(v)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+values(r).map(v=>'<td>'+E(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
function open(){
 let report=null,visible=[];
 const title='Approval & Exception Desk';
 show(title,'<section class="axAB"><p><b>Owner review only — no approvals, posting or authority changes.</b> Backend role/session enforcement and maker-checker approvals are not connected. Native modules remain authoritative. This is a navigation and exception list, not approval evidence.</p><div style="display:flex;flex-wrap:wrap;gap:9px"><label>Period from <input id="axARFrom" type="date" value="'+E(today().slice(0,7)+'-01')+'"></label><label>As of <input id="axARTo" type="date" max="'+E(today())+'" value="'+E(today())+'"></label><label>Priority <select id="axARPriority"><option value="">All</option><option>Urgent</option><option>Review</option><option>Setup</option><option>Follow-up</option></select></label><label>Search <input id="axARSearch" type="search" placeholder="Party / reference / issue"></label></div><p><button id="axARPrint" type="button">Print / PDF visible reviews</button> <button id="axARAudit" type="button">Recorded Audit Trail</button> <button id="axARSecurity" type="button">Security &amp; Backup</button></p><div id="axARStatus"></div><div id="axARList"></div></section>');
 const draw=()=>{try{
  report=desk(db,$('axARFrom').value,$('axARTo').value);
  const q=L($('axARSearch').value),p=$('axARPriority').value;
  visible=report.items.filter(r=>(!p||r.severity===p)&&(!q||L(values(r).join(' ')).includes(q)));
  $('axARStatus').innerHTML='<p>Period '+E(report.from||'All available')+' to '+E(report.asOf)+' • '+Object.entries(report.counts).map(([k,v])=>E(k)+': '+v).join(' · ')+' • Visible: '+visible.length+'</p><p>Scope legend: document checks use the date filter (undated remain); credit/stock checks are cumulative as of end date; source warnings are not period-specific. '+(report.orderSnapshotIncluded?'Pending sales order and quotation rows use current records.':'Current order/quotation snapshot omitted for historical dates.')+'</p>';
  const pane=$('axARList');pane.replaceChildren();
  for(const r of visible){const div=document.createElement('div'),h=document.createElement('strong'),txt=document.createElement('p'),meta=document.createElement('small'),b=document.createElement('button');div.style.cssText='border:1px solid #cfe5d8;border-left:4px solid '+(r.severity==='Urgent'?'#a73535':r.severity==='Review'?'#dd9a35':'#6b8c85')+';border-radius:8px;padding:9px;margin:6px 0;background:white;color:#173b31';h.textContent=r.severity+' · '+r.category+' · '+r.reference;txt.textContent=(r.party==='—'?'':r.party+' — ')+r.issue;meta.textContent=(r.date?r.date+' · ':'')+r.scope;b.type='button';b.textContent='Open '+r.module;b.onclick=()=>root.openModule(r.module);div.append(h,txt,meta,document.createElement('br'),b);pane.append(div)}
  if(!visible.length){const txt=document.createElement('p');txt.textContent='No derived rows for this selection. This does not establish approval or absence of errors.';pane.append(txt)}
 }catch(e){report=null;visible=[];$('axARStatus').textContent=e.message;$('axARList').replaceChildren()}};
 for(const id of ['axARFrom','axARTo','axARPriority','axARSearch'])$(id).oninput=draw;
 $('axARAudit').onclick=()=>root.openModule('Audit Trail');$('axARSecurity').onclick=()=>root.openModule('Security & Backup');
 $('axARPrint').onclick=()=>{if(report)root.axPrintSafe?.({title,landscape:true,html:'<article style="font:12px Arial"><h1>AEROVEX FILTRATION</h1><h2>'+E(title)+'</h2><p>'+E(report.authorization)+'</p>'+$('axARStatus').innerHTML+printable(visible)+'</article>'})};
 draw()
}
const prior=root.openModule;root.openModule=function(name){if(name==='Approval & Exception Desk')return open();return prior.apply(this,arguments)};root.axApprovalReviewV127={open};
})(typeof window!=='undefined'?window:globalThis);
