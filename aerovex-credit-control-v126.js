/* V126 | Customer credit control: explicit invoice links, parties, terms and policies.
 * Read-only reporting. Optional owner-confirmed, append-only credit policy setup.
 * No auto receipt allocation, no document changes, no invoice block or collection send.
 */
(function(root){
'use strict';
const FIELD='aerovexCreditPoliciesV126',STORE='aerovex-erp-data-v1';
const S=v=>String(v??'').trim(), L=v=>S(v).toLowerCase().replace(/\s+/g,' '),
 E=v=>S(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const A=(d,k)=>Array.isArray(d?.[k])?d[k]:[],
 active=x=>!!x&&!x.isDeleted&&!x.deleted&&!x.isDemo&&!x.voided&&!x.archived&&!x.draft&&!x.cancelled&&!x.canceled&&!['void','voided','invalid','cancelled','canceled','deleted','reversed','archived','draft','preview','demo'].includes(L(x.status));
const party=x=>S(x?.party||x?.customerName||x?.companyName||x?.name||x?.f0),
 gst=x=>S(x?.gstin||x?.GSTIN||x?.gstNo).toUpperCase().replace(/\s/g,'');
function money(v){const t=S(v).replace(/,/g,'');if(!/^\d+(?:\.\d{1,2})?$/.test(t))return null;const n=Math.round(Number(t)*100);return Number.isSafeInteger(n)?n:null}
function days(v){const t=S(v);return /^\d+$/.test(t)&&Number(t)<=3650?Number(t):null}
function date(v){
 const s=S(v);let m=s.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T| )/);
 if(!m){const n=s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);if(n)m=[n[0],n[3],n[2].padStart(2,'0'),n[1].padStart(2,'0')]}
 if(!m)return '';const a=m.slice(1,4).join('-'),d=new Date(a+'T00:00:00Z');
 return Number.isNaN(+d)||d.toISOString().slice(0,10)!==a?'':a;
}
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const docDate=x=>date(x.date||x.invoiceDate||x.billDate||x.documentDate||x.receiptDate||x.voucherDate);
const diff=(a,b)=>Math.round((Date.parse(a+'T00:00:00Z')-Date.parse(b+'T00:00:00Z'))/86400000);
const addDays=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+86400000*n).toISOString().slice(0,10);
const invRef=x=>S(x.documentNo||x.invoiceNo||x.no||x.id);
const recRef=x=>S(x.no||x.receiptNo||x.voucherNo||x.documentNo||x.id);
const uniqueValues=vals=>[...new Set(vals.map(S).filter(Boolean))];
function aliases(x){
 // An explicit invoice number/document number is stable; record id is accepted separately as another exact alias.
 return uniqueValues([x.documentNo,x.invoiceNo,x.no,x.id]).map(L);
}
function knownPolicy(list,key,on){
 const rows=list.filter(x=>x?.confirmed===true&&L(x.party)===key&&date(x.effectiveDate)&&date(x.effectiveDate)<=on);
 if(!rows.length)return {policy:null,conflict:false};rows.sort((a,b)=>date(b.effectiveDate).localeCompare(date(a.effectiveDate)));
 const top=rows.filter(x=>date(x.effectiveDate)===date(rows[0].effectiveDate));
 if(top.length!==1)return {policy:null,conflict:true};
 const row=top[0],limit=row.limit==null?null:money(row.limit),creditDays=row.creditDays==null?null:days(row.creditDays);
 return ((row.limit!=null&&limit===null)||(row.creditDays!=null&&creditDays===null))?{policy:null,conflict:true}:{policy:{...row,limitP:limit,days:creditDays},conflict:false};
}
function dueFor(x,on,policies,key,identityConflict){
 const d=docDate(x);if(!d)return {due:'',source:'Invoice date missing'};
 const explicit=uniqueValues([x.dueDate,x.paymentDueDate,x.invoiceDueDate]);
 if(explicit.length){
  const ds=[...new Set(explicit.map(date))];if(ds.length!==1||!ds[0]||ds[0]<d)return {due:'',source:'Conflicting / invalid due date'};
  return {due:ds[0],source:'Recorded invoice due date'};
 }
 const term=uniqueValues([x.creditDays,x.paymentDays,x.paymentTermDays]);
 if(term.length){const n=[...new Set(term.map(days))];if(n.length!==1||n[0]===null)return {due:'',source:'Conflicting / invalid invoice credit days'};
  return {due:addDays(d,n[0]),source:'Recorded invoice credit days'};}
 if(!identityConflict){
  const p=knownPolicy(policies,key,d);
  if(p.conflict)return {due:'',source:'Conflicting credit policy'};
  if(p.policy?.days!=null)return {due:addDays(d,p.policy.days),source:'Confirmed policy effective '+date(p.policy.effectiveDate)};
 }
 return {due:'',source:'Credit terms unknown'};
}
const bucket=(due,asOf)=>!due?'Terms unknown':due>=asOf?'Not overdue':diff(asOf,due)<=30?'1–30 days':diff(asOf,due)<=60?'31–60 days':diff(asOf,due)<=90?'61–90 days':'90+ days';
const BUCKETS=['Not overdue','1–30 days','31–60 days','61–90 days','90+ days','Terms unknown'];
function report(d,asOf=today()){
 const as=date(asOf);if(!as)throw Error('Choose a valid report date.');
 const parties=new Map(),warnings=[],receiptReview=[],invoiceReview=[],policies=A(d,FIELD);
 const ensure=(name,g='')=>{
  const key=L(name);if(!key)return null;
  if(!parties.has(key))parties.set(key,{key,party:S(name),gstins:new Set(),grossP:0,receivedP:0,unallocatedP:0,reviewCreditP:0,excessP:0,linkedPaidP:0,openP:0,overdueP:0,termsUnknownP:0,issues:[],rows:[],buckets:Object.fromEntries(BUCKETS.map(k=>[k,0]))});
  const p=parties.get(key);if(g)p.gstins.add(g);return p;
 };
 function issue(p,msg){warnings.push(msg);if(p)p.issues.push(msg)}
 for(const x of A(d,'parties').filter(active))ensure(party(x),gst(x));
 for(const x of [...A(d,'invoices'),...A(d,'receipts')].filter(active)){
  // Undated records count as review; future documents do not contribute to historical reporting.
  if(!docDate(x)||docDate(x)<=as)ensure(party(x),gst(x));
 }
 for(const p of parties.values())if(p.gstins.size>1)issue(p,p.party+': same party name with multiple GSTINs; credit limit / policy withheld.');
 const ia=A(d,'invoices'),idx=new Map(),allInv=ia.map((x,index)=>({x,index})).filter(o=>active(o.x));
 for(const o of allInv)for(const id of aliases(o.x)){if(!idx.has(id))idx.set(id,[]);idx.get(id).push(o)}
 const invoicesByIndex=new Map();
 for(const o of allInv){
  const x=o.x,p=parties.get(L(party(x))),id=invRef(x),dt=docDate(x),gross=money(x.total??x.grandTotal??x.invoiceTotal);
  if(dt&&dt>as)continue;
  let reason=!id?'Missing invoice identifier':aliases(x).some(a=>idx.get(a)?.length!==1)?'Duplicate / ambiguous invoice identifier':!p?'Missing party':!dt?'Missing / invalid date':gross===null||gross<=0?'Gross invoice amount unverified':'';
  if(reason){const msg='Invoice '+(id||'(unnumbered)')+': '+reason+' — excluded';invoiceReview.push({ref:id,party:party(x),date:dt,amountP:gross,reason});issue(p,msg);continue}
  const terms=dueFor(x,as,policies,p.key,p.gstins.size>1);
  const row={ref:id,party:p.party,date:dt,invoiceIndex:o.index,grossP:gross,paidP:0,openP:gross,due:terms.due,termsSource:terms.source,bucket:bucket(terms.due,as)};
  p.grossP+=gross;p.rows.push(row);invoicesByIndex.set(o.index,row);
 }
 const rec=A(d,'receipts').map((x,index)=>({x,index})).filter(o=>active(o.x)),counts=new Map(),signatures=new Map();
 const signature=x=>{const ref=L(x.utr||x.bankRef||x.bankReference||x.ref);return ref&&party(x)&&docDate(x)&&money(x.amount)!==null?[ref,L(party(x)),docDate(x),money(x.amount)].join('|'):''};
 for(const {x} of rec){const id=L(recRef(x)),s=signature(x);if(id)counts.set(id,(counts.get(id)||0)+1);if(s)signatures.set(s,(signatures.get(s)||0)+1)}
 for(const {x} of rec){
  const id=recRef(x),dt=docDate(x),p=parties.get(L(party(x))),amount=money(x.amount);
  if(dt&&dt>as)continue;
  function review(reason,partyCredit=false,others=[]){
   receiptReview.push({ref:id,party:party(x),date:dt,amountP:amount,invoice:uniqueValues([x.invoiceNo,x.invoice,x.billNo,x.invoiceId]).join(' / '),reason});
   const m='Receipt '+(id||'(unnumbered)')+': '+reason;
   issue(p,m);for(const q of others)if(q&&q!==p&&!q.issues.includes(m))q.issues.push(m);
   if(p&&partyCredit)p.reviewCreditP+=amount;
  }
  if(!id||counts.get(L(id))!==1||signature(x)&&signatures.get(signature(x))!==1){review('Missing or duplicate receipt/payment reference — not counted');continue}
  if(!p||!dt||amount===null||amount<=0){review('Party, date or amount invalid — not counted');continue}
  if(x.confirmed===false||['pending','unconfirmed','unverified'].includes(L(x.status))){review('Receipt explicitly pending / unconfirmed — not counted');continue}
  const refs=uniqueValues([x.invoiceNo,x.invoice,x.billNo,x.invoiceId]).map(L);
  const indexSet=x.invoiceIndex!==undefined&&x.invoiceIndex!==null&&S(x.invoiceIndex)!=='';
  if(!refs.length){
   if(indexSet){review('Invoice index without a stable invoice reference — not allocated',true);continue}
   p.receivedP+=amount;p.unallocatedP+=amount;continue;
  }
  const matches=refs.map(ref=>idx.get(ref)||[]);
  const targets=[...new Set(matches.flat().map(o=>o.index))],others=targets.map(i=>parties.get(L(party(ia[i]))));
  if(matches.some(m=>m.length!==1)||targets.length!==1){review('Unmatched or ambiguous explicit invoice reference — not allocated',true,others);continue}
  const original=ia[targets[0]],target=invoicesByIndex.get(targets[0]);
  if(!target||L(party(original))!==p.key||(gst(x)&&gst(original)&&gst(x)!==gst(original))||
     (indexSet&&(!/^\d+$/.test(S(x.invoiceIndex))||Number(x.invoiceIndex)!==targets[0]))){
   review('Invoice party, date, record index or document conflict — not allocated',true,others);continue;
  }
  p.receivedP+=amount;target.paidP+=amount;
 }
 const globalReview=receiptReview.some(x=>!L(x.party))||invoiceReview.some(x=>!L(x.party));
 const summary=[];
 for(const p of parties.values()){
  for(const r of p.rows){
   if(r.paidP>r.grossP){p.excessP+=r.paidP-r.grossP;issue(p,'Invoice '+r.ref+': linked receipts exceed gross; excess held separately, not assigned to another invoice.')}
   r.openP=Math.max(0,r.grossP-r.paidP);p.linkedPaidP+=Math.min(r.paidP,r.grossP);p.openP+=r.openP;p.buckets[r.bucket]+=r.openP;
   if(r.openP>0&&r.due&&r.due<as)p.overdueP+=r.openP;
   else if(r.openP>0&&!r.due)p.termsUnknownP+=r.openP;
  }
  const pol=knownPolicy(policies,p.key,as);
  if(pol.conflict)issue(p,p.party+': conflicting / invalid confirmed policies; limit withheld.');
  const masters=A(d,'parties').filter(active).filter(x=>L(party(x))===p.key);
  const md=masters.flatMap(x=>uniqueValues([x.creditLimit,x.creditLimitAmount]));
  const masterLimits=[...new Set(md.map(money))];
  if(masterLimits.length>1||masterLimits.includes(null))issue(p,p.party+': conflicting / invalid credit limit in party master.');
  let limitP=p.gstins.size>1||pol.conflict?null:pol.policy?pol.policy.limitP:masterLimits.length===1?masterLimits[0]:null;
  const net=p.grossP-p.receivedP;
  const incomplete=globalReview||p.issues.length>0;
  const status=incomplete?'Review records':limitP===null?'Limit not configured':net>limitP?'Over limit (booked net)':'Within limit (booked net)';
  const {gstins,...same}=p;
  summary.push({...same,gstins:[...gstins],limitP,netP:net,availableP:incomplete||limitP===null?null:limitP-Math.max(0,net),
   policyDays:pol.conflict||p.gstins.size>1?null:pol.policy?.days??null,
   policyEffective:pol.policy?date(pol.policy.effectiveDate):'',status});
 }
 summary.sort((a,b)=>b.overdueP-a.overdueP||b.openP-a.openP||a.party.localeCompare(b.party));
 const totals={};for(const k of ['grossP','receivedP','unallocatedP','reviewCreditP','excessP','linkedPaidP','openP','overdueP','termsUnknownP','netP'])totals[k]=summary.reduce((sum,p)=>sum+p[k],0);
 return {asOf:as,parties:summary,rows:summary.flatMap(p=>p.rows),totals,receiptReview,invoiceReview,warnings:[...new Set(warnings)],globalReview};
}
function policyDraft(d,name,effective,limit,terms,confirmedAt=new Date().toISOString()){
 const key=L(name),dt=date(effective),p=report(d,today()).parties.find(x=>x.key===key);
 if(!p||p.gstins.length>1)throw Error('Choose an unambiguous customer.');
 if(!dt||dt>today())throw Error('Choose an actual effective date (today or earlier).');
 if(S(limit)===''&&S(terms)==='')throw Error('Enter verified credit limit or credit days.');
 const limitP=S(limit)===''?null:money(limit),n=S(terms)===''?null:days(terms);
 if((S(limit)!==''&&limitP===null)||(S(terms)!==''&&n===null))throw Error('Limit must be a non-negative amount, days an integer from 0 to 3650.');
 if(A(d,FIELD).some(x=>x.confirmed===true&&L(x.party)===key&&date(x.effectiveDate)===dt))throw Error('A confirmed policy already exists for this customer and date. Review it before adding another date.');
 return {id:'CREDIT-'+confirmedAt+'-'+key,party:p.party,effectiveDate:dt,limit:limitP===null?null:limitP/100,creditDays:n,confirmed:true,confirmedAt};
}
root.AerovexCreditControl={version:126,report,policyDraft,dueFor,BUCKETS};
if(typeof document==='undefined'||typeof db==='undefined'||typeof show!=='function')return;
const $=id=>document.getElementById(id),M=v=>v==null?'Not confirmed':'₹'+(v/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}),
 table=(h,r)=>'<div class="axABScroll"><table><thead><tr>'+h.map(x=>'<th>'+E(x)+'</th>').join('')+'</tr></thead><tbody>'+r.map(row=>'<tr>'+row.map(c=>'<td>'+E(c)+'</td>').join('')+'</tr>').join('')+(r.length?'':'<tr><td colspan="'+h.length+'">No rows.</td></tr>')+'</tbody></table></div>';
function draw(){
 const r=report(db,$('axCCDate').value),key=$('axCCParty').value,p=r.parties.filter(x=>!key||x.key===key),
  inv=p.flatMap(x=>x.rows).filter(x=>x.openP||$('axCCAll')?.checked),revs=r.receiptReview.filter(x=>!key||L(x.party)===key),irevs=r.invoiceReview.filter(x=>!key||L(x.party)===key);
 const sum=k=>p.reduce((s,x)=>s+x[k],0);
 const checks=key?p.flatMap(x=>x.issues):r.warnings;
 $('axCCReport').innerHTML='<p><strong>As of '+E(r.asOf)+' · Recorded transactions only</strong></p>'+
  table(['Invoice outstanding','Past due (document terms)','Terms unknown','Unallocated party credits','Receipt allocation review','Recorded net (invoice − receipts)'],[[M(sum('openP')),M(sum('overdueP')),M(sum('termsUnknownP')),M(sum('unallocatedP')),M(sum('reviewCreditP')),M(sum('netP'))]])+
  '<p>'+ (r.globalReview?'Some source records lack party attribution; all credit alerts require review. ':'') +'Invoice balances use explicit receipt links only. Unallocated receipts reduce recorded party net but not invoice age. Review receipts and unresolved records are held out of net. Opening balances, unposted adjustments and real collections are not inferred.</p>'+
  '<h3>Customer credit limits</h3>'+table(['Customer','Gross invoices','Recorded receipts','Booked net','Credit limit','Headroom','Credit control'],p.map(x=>[x.party,M(x.grossP),M(x.receivedP),M(x.netP),M(x.limitP),M(x.availableP),x.status]))+
  '<h3>Due-date ageing buckets</h3>'+table(['Customer',...BUCKETS],p.map(x=>[x.party,...BUCKETS.map(k=>M(x.buckets[k]))]))+
  '<h3>Invoice-level outstanding</h3>'+table(['Customer','Invoice','Invoice date','Due date','Terms source','Gross','Linked receipts','Open','Age'],inv.map(x=>[x.party,x.ref,x.date,x.due||'Unknown',x.termsSource,M(x.grossP),M(x.paidP),M(x.openP),x.openP?x.bucket:'Paid by linked receipt']))+
  '<h3>Unmatched / ambiguous receipt review</h3>'+table(['Receipt','Customer','Date','Amount','Invoice ref','Issue'],revs.map(x=>[x.ref||'—',x.party||'—',x.date||'—',M(x.amountP),x.invoice||'—',x.reason]))+
  '<h3>Invoice records needing review</h3>'+table(['Invoice','Customer','Date','Gross','Issue'],irevs.map(x=>[x.ref||'—',x.party||'—',x.date||'—',M(x.amountP),x.reason]))+
  (checks.length?'<details class="axABWarn" open><summary>Review notes ('+checks.length+')</summary><ul>'+[...new Set(checks)].map(x=>'<li>'+E(x)+'</li>').join('')+'</ul></details>':'')+
  '<p>Advisory only: no automatic invoice rejection, posting, collection message or payment allocation.</p>';
}
function savePolicy(draft){
 const field=FIELD,original=localStorage.getItem(STORE);
 if(original==null)throw Error('Current ERP data unavailable. Reload before saving.');
 const stored=JSON.parse(original),old=A(stored,field),aud=A(stored,'auditLog');
 if(JSON.stringify(old)!==JSON.stringify(A(db,field))||JSON.stringify(aud)!==JSON.stringify(A(db,'auditLog')))throw Error('Credit policy/audit data changed. Reload and review before saving.');
 if(stored[field]!=null&&!Array.isArray(stored[field]))throw Error('Credit policies have an unexpected format. No changes made.');
 if(stored.auditLog!=null&&!Array.isArray(stored.auditLog))throw Error('Audit history has an unexpected format. No changes made.');
 const nextPolicies=[...old,draft],nextAudit=[...aud,{date:draft.confirmedAt,module:field,action:'Owner confirmed credit policy for '+draft.party+' effective '+draft.effectiveDate}],next={...stored,[field]:nextPolicies,auditLog:nextAudit};
 localStorage.setItem('aerovex-erp-before-credit-v126',original);
 localStorage.setItem(STORE,JSON.stringify(next));
 if(localStorage.getItem(STORE)!==JSON.stringify(next))throw Error('Local save is not verified. Reload before retrying.');
 db={...db,[field]:nextPolicies,auditLog:nextAudit};
}
function open(){
 const options=report(db,today()).parties.map(p=>'<option value="'+E(p.key)+'">'+E(p.party)+'</option>').join('');
 show('Credit Control — Customer Ageing','<section class="axAB"><p>Automatic invoice ageing and credit alerts. No guessed due dates, allocations or limits.</p><label>As of <input id="axCCDate" type="date" value="'+E(today())+'"></label> <label>Customer <select id="axCCParty"><option value="">All customers</option>'+options+'</select></label> <label><input type="checkbox" id="axCCAll"> Show paid invoices</label><p><button type="button" id="axCCPrint">Print A4 / PDF</button></p><div id="axCCReport"></div><details><summary><strong>One-time verified customer credit policy (optional)</strong></summary><p>Set the agreed limit and/or payment credit days. A policy applies only to invoices on or after its effective date, unless the invoice itself states its own terms. Empty limit or days stays unknown; 0 is explicit. Changes are recorded separately and do not alter old invoices.</p><label>Customer <select id="axCCPolicyParty"><option value="">Choose customer</option>'+options+'</select></label> <label>Effective date <input type="date" id="axCCEffective" value="'+E(today())+'"></label><p><label>Verified credit limit ₹ <input id="axCCLimit" type="number" min="0" step=".01" placeholder="Unknown"></label> <label>Verified credit days <input id="axCCDays" type="number" min="0" max="3650" step="1" placeholder="Unknown"></label></p><button id="axCCSave" type="button">Review & confirm policy</button><p id="axCCNotice" role="status"></p></details></section>');
 const refresh=()=>{try{draw()}catch(e){$('axCCReport').textContent=e.message}};
 ['axCCDate','axCCParty','axCCAll'].forEach(id=>$(id).onchange=refresh);
 $('axCCPrint').onclick=()=>root.axPrintSafe?.({html:'<article style="font:12px Arial"><h1>AEROVEX FILTRATION</h1><h2>Customer Credit Control</h2>'+$('axCCReport').innerHTML+'</article>',title:'Customer Credit Control — provisional',landscape:true});
 $('axCCSave').onclick=()=>{try{
  const draft=policyDraft(db,$('axCCPolicyParty').value,$('axCCEffective').value,$('axCCLimit').value,$('axCCDays').value);
  if(!confirm('Confirm verified credit policy for '+draft.party+' from '+draft.effectiveDate+'?\nLimit: '+M(draft.limit===null?null:money(draft.limit))+'\nCredit days: '+(draft.creditDays??'Unknown')+'\nOnly policy metadata and audit entry will be saved.'))return;
  savePolicy(draft);$('axCCNotice').textContent='Policy saved on this device. Existing documents unchanged. Cloud Sync verifies independently.';refresh();
 }catch(e){$('axCCNotice').textContent='Policy not confirmed: '+e.message}};
 refresh();
}
const old=root.openModule;root.openModule=function(n){if(n==='Credit Control')return open();return old.apply(this,arguments)};root.axCreditControlV126={open};
})(typeof window!=='undefined'?window:globalThis);
