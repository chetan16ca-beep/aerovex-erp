/* V127 | Pricing & Budget Control. Read-only checks against exact recorded specs,
 * explicit owner-confirmed pricing policies, and source journal period movements.
 * Owner confirmation appends policy/budget metadata only; no quote/invoice/ledger
 * writes, no auto approval, external requests or guessed margin/budget.
 */
(function(root){
'use strict';
const POLICY='aerovexSellingPoliciesV127',BUDGET='aerovexBudgetsV127',STORE='aerovex-erp-data-v1';
const S=v=>String(v??'').trim(),L=v=>S(v).toLowerCase().replace(/\s+/g,' '),E=v=>S(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const A=(d,k)=>Array.isArray(d?.[k])?d[k]:[];
const active=x=>!!x&&!x.isDeleted&&!x.deleted&&!x.voided&&!x.archived&&!x.draft&&!x.isDemo&&!x.cancelled&&!x.canceled&&!['deleted','cancelled','canceled','void','voided','draft','archived','invalid','reversed','preview','demo'].includes(L(x.status));
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function date(v){const s=S(v);let m=s.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T| )/);if(!m){const n=s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);if(n)m=[n[0],n[3],n[2].padStart(2,'0'),n[1].padStart(2,'0')]}if(!m)return '';const d=m.slice(1,4).join('-'),n=new Date(d+'T00:00:00Z');return !Number.isNaN(+n)&&n.toISOString().slice(0,10)===d?d:''}
const docDate=x=>date(x?.date||x?.invoiceDate||x?.billDate||x?.documentDate||x?.createdAt);
function P(v){const s=S(v).replace(/,/g,'');if(!/^\d+(?:\.\d{1,2})?$/.test(s))return null;const p=Math.round(Number(s)*100);return Number.isSafeInteger(p)?p:null}
const pct=v=>{const p=P(v);return p!==null&&p<=10000?p:null};
const roundRatio=(n,d)=>Number((n+d/2n)/d);
const net=(p,b)=>roundRatio(BigInt(p)*BigInt(10000-b),10000n);
const money=p=>p==null?'Not confirmed':'₹'+(p/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const percent=b=>b==null?'Not confirmed':(b/100).toLocaleString('en-IN',{maximumFractionDigits:2})+'%';
const spec=x=>({description:S(x?.description||x?.productName||x?.name||x?.product),moc:S(x?.moc),micron:S(x?.micron),size:S(x?.size),hsn:S(x?.hsn),unit:S(x?.unit)});
const key=x=>JSON.stringify(Object.values(spec(x)).map(L));
const specOK=x=>!!spec(x).description&&!!spec(x).unit;
const specText=x=>Object.values(spec(x)).filter(Boolean).join(' · ');
const party=x=>S(x?.party||x?.customerName||x?.supplierName||x?.name||x?.f0);
const gst=x=>S(x?.gstin||x?.GSTIN||x?.gstNo).toUpperCase().replace(/\s/g,'');
const lines=x=>Array.isArray(x?.items)&&x.items.length?x.items:[x];
const qref=x=>S(x?.documentNo||x?.quotationNo||x?.ref||x?.no||x?.id);
const iref=x=>S(x?.documentNo||x?.invoiceNo||x?.no||x?.id);
const pref=x=>S(x?.documentNo||x?.invoiceNo||x?.no||x?.id||x?.supplierBillNo||x?.supplierInvoiceNo||x?.supplierInvoice||x?.billNo);
const collections={quotations:qref,invoices:iref,purchases:pref};
function docs(d,k){
 const ref=collections[k],rows=A(d,k).filter(active),counts=new Map(),supp=new Map(),warnings=[];
 const id=x=>k==='purchases'&&!S(x.documentNo||x.invoiceNo||x.no||x.id)?L(party(x))+'|'+L(ref(x)):L(ref(x));
 const sid=x=>k==='purchases'&&S(x.supplierBillNo||x.supplierInvoiceNo||x.supplierInvoice)?L(party(x))+'|'+L(x.supplierBillNo||x.supplierInvoiceNo||x.supplierInvoice):'';
 for(const x of rows){let a=id(x),b=sid(x);counts.set(a,(counts.get(a)||0)+1);if(b)supp.set(b,(supp.get(b)||0)+1)}
 return {rows:rows.filter(x=>{
  const r=ref(x),a=id(x),b=sid(x);
  if(!r||counts.get(a)!==1||(b&&supp.get(b)!==1)){warnings.push(k+' '+(r||'(unnumbered)')+': missing or duplicate reference; history excluded');return false}
  if(!docDate(x)||!party(x)){warnings.push(k+' '+r+': invalid date / missing party; history excluded');return false}return true;
 }),warnings};
}
function customerConflict(d,name){if(!L(name))return false;const g=new Set();for(const x of [...A(d,'parties'),...A(d,'invoices'),...A(d,'quotations')].filter(active))if(L(party(x))===L(name)&&gst(x))g.add(gst(x));return g.size>1}
function normalizePolicy(x){
 if(!x||x.confirmed!==true||!date(x.effectiveDate)||!specOK(x.item))return null;
 const minRate=x.minNetRate==null?null:P(x.minNetRate),cap=x.maxDiscount==null?null:pct(x.maxDiscount),cost=x.verifiedCost==null?null:P(x.verifiedCost),margin=x.minMargin==null?null:pct(x.minMargin);
 if((x.minNetRate!=null&&minRate===null)||(x.maxDiscount!=null&&cap===null)||(x.verifiedCost!=null&&cost===null)||(x.minMargin!=null&&margin===null)||
 (cost===null)!==(margin===null)||[minRate,cap,margin].every(v=>v===null)||cost!==null&&cost<=0)return null;
 return {...x,minRateP:minRate,discountBP:cap,costP:cost,marginBP:margin};
}
function policyFor(d,item,customer,on){
 if(customerConflict(d,customer))return {policy:null,issue:'Customer name has multiple GSTINs; customer-specific pricing withheld.'};
 const matching=A(d,POLICY).filter(x=>x?.confirmed===true&&specOK(x.item)&&key(x.item)===key(item)&&date(x.effectiveDate)&&date(x.effectiveDate)<=on);
 const exact=matching.filter(x=>L(x.customer)&&L(x.customer)===L(customer)),general=matching.filter(x=>!L(x.customer));
 const pick=xs=>{
  if(!xs.length)return {policy:null,issue:''};const dates=xs.map(x=>date(x.effectiveDate)).sort(),last=dates.at(-1),rows=xs.filter(x=>date(x.effectiveDate)===last);
  if(rows.length!==1||!normalizePolicy(rows[0]))return {policy:null,issue:'Conflicting / invalid confirmed selling policies on '+last+'; review.'};
  return {policy:normalizePolicy(rows[0]),issue:''};
 };
 return pick(exact.length?exact:general);
}
function history(d,item,customer,on,exclude=''){
 const as=date(on);if(!as||!specOK(item))return {sales:[],purchase:[],warnings:['Exact product description, unit and valid date needed for history.']};
 if(!root.AerovexSmartSales?.rates)return {sales:[],purchase:[],warnings:['Historic rate source unavailable; reload ERP.']};
 const safe={},warnings=[];
 for(const k of Object.keys(collections)){
  const c=docs(d,k);warnings.push(...c.warnings);
  safe[k]=c.rows.filter(x=>docDate(x)<as&&!(k==='quotations'&&L(qref(x))===L(exclude))).flatMap(x=>{
   // SmartSales matches description/MOC/micron/size/unit; first enforce exact HSN and valid explicit discount.
   const valid=lines(x).filter(l=>key(l)===key(item)&&P(l.rate)>0&&pct(l.discount)!==null);
   const rejected=lines(x).some(l=>key(l)===key(item)&&!(P(l.rate)>0&&pct(l.discount)!==null));
   if(rejected)warnings.push(k+' '+collections[k](x)+': rate / discount not explicitly valid; excluded');
   return valid.length?[{...x,documentNo:collections[k](x),party:party(x),date:docDate(x),items:valid.map(l=>({...l,...spec(l),rate:P(l.rate)/100,discount:pct(l.discount)/100}))}]:[];
  });
 }
 const h=root.AerovexSmartSales.rates(safe,spec(item),'');
 const own=(h.sales||[]).filter(x=>L(customer)&&L(x.party)===L(customer)),
  sold=(h.sales||[]).filter(x=>x.type==='Sale'),quoted=(h.sales||[]).filter(x=>x.type==='Quote');
 return {sales:sold,quotes:quoted,ownSales:own.filter(x=>x.type==='Sale'),ownQuotes:own.filter(x=>x.type==='Quote'),purchase:h.purchase||[],warnings:[...new Set(warnings)]};
}
function validate(d,item,customer,on,rate0,discount0,quoteRef=''){
 const dt=date(on),rate=P(rate0),disc=pct(discount0),issues=[],failed=[],rules=[];
 if(!specOK(item))issues.push('Exact description and unit needed.');
 if(!dt)issues.push('Valid quotation date needed.');
 if(rate===null||rate<=0)issues.push('Positive unit rate required.');
 if(disc===null)issues.push('Explicit discount (0–100%) required.');
 const check=specOK(item)&&dt?policyFor(d,item,customer,dt):{policy:null,issue:''},p=check.policy;
 if(check.issue)issues.push(check.issue);
 const netP=rate!==null&&rate>0&&disc!==null?net(rate,disc):null;
 let marginBP=null;
 if(p&&netP!==null){
  if(p.minRateP!==null){rules.push('Floor '+money(p.minRateP));if(netP<p.minRateP)failed.push('Net selling rate below confirmed minimum.')}
  if(p.discountBP!==null){rules.push('Max discount '+percent(p.discountBP));if(disc>p.discountBP)failed.push('Discount exceeds confirmed maximum.')}
  if(p.marginBP!==null){rules.push('Margin target '+percent(p.marginBP)+' on verified unit cost '+money(p.costP));if(netP<=0)failed.push('Zero net price cannot meet a cost-based margin.');else{
   // Integer-paise comparison of gross margin relative to net selling price, not markup.
   const gap=BigInt(netP)-BigInt(p.costP),base=BigInt(netP);
   marginBP=Number(gap*10000n/base);
   if(gap*10000n<BigInt(p.marginBP)*base)failed.push('Margin against confirmed unit cost is below target.');
  }}
 }
 const h=dt&&specOK(item)?history(d,item,customer,dt,quoteRef):{sales:[],quotes:[],ownSales:[],ownQuotes:[],purchase:[],warnings:[]};
 const status=issues.length?'Review inputs / policy':failed.length?'Outside confirmed rules':!p?'Policy not configured':'Meets configured rules (advisory)';
 return {item:spec(item),customer:S(customer),date:dt,rateP:rate,discountBP:disc,netP,marginBP,policy:p,status,issues,failed,rules,history:h};
}
function quoteChecks(d,from,to){
 const start=date(from),end=date(to);if(!start||!end||start>end)throw Error('Choose a valid quotation date range.');
 const q=docs(d,'quotations'),rows=[];
 for(const doc of q.rows.filter(x=>docDate(x)>=start&&docDate(x)<=end))for(const [i,item] of lines(doc).entries()){
  rows.push({...validate(d,item,party(doc),docDate(doc),item.rate,item.discount,qref(doc)),ref:qref(doc),line:i+1});
 }
 return {rows,warnings:q.warnings};
}
const monthOK=m=>/^\d{4}-(0[1-9]|1[0-2])$/.test(S(m));
function monthRange(month,asOf=today()){
 if(!monthOK(month))throw Error('Choose a valid budget month.');
 const m=S(month),as=date(asOf);if(!as)throw Error('Choose a valid report date.');
 const start=m+'-01',next=new Date(start+'T00:00:00Z');next.setUTCMonth(next.getUTCMonth()+1);next.setUTCDate(0);
 const end=next.toISOString().slice(0,10);return {month:m,from:start,to:end<as?end:as,end,elapsed:start<=as};
}
const budgetKeys=['sales','purchase','expense'];
const budgetLabels={sales:'Net sales target (before GST)',purchase:'Booked purchase budget (before GST)',expense:'Recorded expense budget'};
function budgetReport(d,month,asOf=today()){
 const period=monthRange(month,asOf);
 if(!root.AerovexAutoBooks?.autoJournal||!root.AerovexFinalAccounts?.category)throw Error('Source journal projection unavailable. Reload ERP.');
 const j=root.AerovexAutoBooks.autoJournal(d),warnings=[...j.warnings],actual={sales:0,purchase:0,expense:0},unknown=new Set();
 const opening=period.elapsed?root.AerovexAutoBooks.trialBalance(d,period.to).opening:null;
 const start=opening&&opening>period.from?opening:period.from;
 if(opening&&opening>period.from)warnings.push('Verified opening begins after month start; actual omits earlier records.');
 if(!opening&&period.elapsed)warnings.push('Verified account opening absent; only recorded period entries compared.');
 const postings=period.elapsed?j.postings.filter(x=>x.date>=start&&x.date<=period.to):[];
 for(const p of postings)for(const l of p.lines){
  const cat=root.AerovexFinalAccounts.category(l.account),n=l.credit-l.debit;
  if(cat==='income')actual.sales+=n;else if(cat==='purchase'||cat==='expense')actual[cat]-=n;else if(cat==='unknown')unknown.add(l.account);
 }
 if(unknown.size)warnings.push('Unclassified journal accounts excluded: '+[...unknown].join(', '));
 const budgets=A(d,BUDGET).filter(x=>x?.confirmed===true&&S(x.month)===period.month);
 let b=null;
 if(budgets.length>1)warnings.push('Multiple confirmed budgets for this month; no target used.');
 else if(budgets.length===1){
  const row=budgets[0],parsed=Object.fromEntries(budgetKeys.map(k=>[k,row[k]==null?null:P(row[k])]));
  if(budgetKeys.some(k=>row[k]!=null&&parsed[k]===null)||budgetKeys.every(k=>parsed[k]===null))warnings.push('Invalid confirmed month budget; no target used.');else b=parsed;
 }
 const rows=budgetKeys.map(k=>{
  const booked=period.elapsed?actual[k]:null,target=b?.[k]??null;
  const variance=booked===null||target===null?null:k==='sales'?booked-target:target-booked;
  return {key:k,label:budgetLabels[k],actualP:booked,budgetP:target,favourableVarianceP:variance};
 });
 return {...period,start,rows,count:postings.length,warnings:[...new Set(warnings)],provisional:true,notice:!period.elapsed?'Future month; actual not yet available.':period.to<period.end?'Month-to-date versus whole-month confirmed targets; not projected.':'Period-end recorded journal activity only; not audited accounts.'};
}
function policyDraft(d,item,customer,effective,minNetRate,maxDiscount,verifiedCost,minMargin,confirmedAt=new Date().toISOString()){
 if(!specOK(item))throw Error('Choose an exact description and unit.');
 if(customerConflict(d,customer))throw Error('Customer identifier ambiguous; review GSTIN.');
 const dt=date(effective);if(!dt)throw Error('Choose the verified effective date.');
 for(const [label,v,fn] of [['minimum rate',minNetRate,P],['maximum discount',maxDiscount,pct],['unit cost',verifiedCost,P],['minimum margin',minMargin,pct]])if(S(v)!==''&&fn(v)===null)throw Error('Invalid '+label+'. Enter an exact non-negative amount / allowed percent.');
 const row={id:'SELL-'+confirmedAt+'-'+key(item)+'-'+L(customer),item:spec(item),customer:S(customer),effectiveDate:dt,
  minNetRate:S(minNetRate)===''?null:P(minNetRate)/100,maxDiscount:S(maxDiscount)===''?null:pct(maxDiscount)/100,
  verifiedCost:S(verifiedCost)===''?null:P(verifiedCost)/100,minMargin:S(minMargin)===''?null:pct(minMargin)/100,confirmed:true,confirmedAt};
 if(!normalizePolicy(row))throw Error('Enter at least one verified rule. Margin requires a positive verified unit cost and a margin target together.');
 if(A(d,POLICY).some(x=>x?.confirmed===true&&key(x.item)===key(item)&&L(x.customer)===L(customer)&&date(x.effectiveDate)===dt))throw Error('Policy already confirmed for this item/customer/date. Review existing policy before adding another date.');
 return row;
}
function budgetDraft(d,month,sales,purchase,expense,confirmedAt=new Date().toISOString()){
 if(!monthOK(month))throw Error('Choose a valid month.');
 const input={sales,purchase,expense},out={};
 for(const k of budgetKeys){const v=input[k];out[k]=S(v)===''?null:P(v);if(S(v)!==''&&out[k]===null)throw Error('Invalid '+k+' target.')}
 if(budgetKeys.every(k=>out[k]===null))throw Error('Enter at least one verified target; blank stays unknown.');
 if(A(d,BUDGET).some(x=>x?.confirmed===true&&S(x.month)===S(month)))throw Error('Budget already confirmed for this month. Review existing target before changing it.');
 return {id:'BUDGET-'+S(month)+'-'+confirmedAt,month:S(month),...Object.fromEntries(budgetKeys.map(k=>[k,out[k]===null?null:out[k]/100])),confirmed:true,confirmedAt};
}
root.AerovexPricingBudget={version:127,history,validate,quoteChecks,budgetReport,policyDraft,budgetDraft,key,spec};
if(typeof document==='undefined'||typeof db==='undefined'||typeof show!=='function')return;
const $=id=>document.getElementById(id),table=(h,r)=>'<div class="axABScroll"><table><thead><tr>'+h.map(x=>'<th>'+E(x)+'</th>').join('')+'</tr></thead><tbody>'+r.map(row=>'<tr>'+row.map(c=>'<td>'+E(c)+'</td>').join('')+'</tr>').join('')+(r.length?'':'<tr><td colspan="'+h.length+'">No records.</td></tr>')+'</tbody></table></div>',
 warn=w=>w.length?'<details class="axABWarn" open><summary>Review notes ('+w.length+')</summary><ul>'+[...new Set(w)].map(v=>'<li>'+E(v)+'</li>').join('')+'</ul></details>':'';
const names=()=>[...new Map([...A(db,'parties'),...A(db,'invoices'),...A(db,'quotations')].filter(active).filter(x=>party(x)).map(x=>[L(party(x)),party(x)])).values()].sort();
function saveMetadata(field,row){
 if(![POLICY,BUDGET].includes(field))throw Error('Invalid settings category.');
 const original=localStorage.getItem(STORE);if(original==null)throw Error('ERP data unavailable. Reload before saving.');
 const stored=JSON.parse(original),old=A(stored,field),audit=A(stored,'auditLog');
 if(stored[field]!=null&&!Array.isArray(stored[field])||stored.auditLog!=null&&!Array.isArray(stored.auditLog))throw Error('Unexpected policy/audit format; no changes made.');
 if(JSON.stringify(old)!==JSON.stringify(A(db,field))||JSON.stringify(audit)!==JSON.stringify(A(db,'auditLog')))throw Error('Settings changed. Reload and review before saving.');
 const entries=[...old,row],aud=[...audit,{date:row.confirmedAt,module:field,action:field===POLICY?'Owner confirmed selling policy on '+row.effectiveDate:'Owner confirmed month budget '+row.month}],next={...stored,[field]:entries,auditLog:aud};
 localStorage.setItem('aerovex-erp-before-pricing-budget-v127',original);
 localStorage.setItem(STORE,JSON.stringify(next));
 if(localStorage.getItem(STORE)!==JSON.stringify(next))throw Error('Local save not verified. Reload before retrying.');
 db={...db,[field]:entries,auditLog:aud};
}
const field=(id,label,type='text',attr='')=>'<label>'+E(label)+' <input id="'+id+'" type="'+type+'" '+attr+'></label> ';
const opts=ps=>ps.map(x=>'<option value="'+E(x)+'">'+E(x)+'</option>').join('');
function open(){
 const products=[...new Map(Object.keys(collections).flatMap(k=>A(db,k).filter(active).flatMap(lines)).concat(A(db,'products').filter(active)).filter(specOK).map(x=>[key(x),spec(x)])).values()].sort((a,b)=>specText(a).localeCompare(specText(b)));
 const productOptions=products.map((x,i)=>'<option value="'+i+'">'+E(specText(x))+'</option>').join(''),customers=opts(names()),month=today().slice(0,7);
 show('Pricing & Budget Control','<section class="axAB"><p>Verified selling rules, quotation rate check, and budget versus source-journal activity. Advisory only; no pricing or ledger changes are automatic.</p><h3>Proposed quotation check (unsaved)</h3><label>Exact recorded product <select id="axPBProduct"><option value="">Choose existing specification</option>'+productOptions+'</select></label><p>'+
 field('axPBDesc','Description')+field('axPBMOC','MOC')+field('axPBMicron','Micron')+field('axPBSize','Size')+field('axPBHSN','HSN')+field('axPBUnit','Unit')+'</p><p><label>Customer <select id="axPBCustomer"><option value="">General policy / history</option>'+customers+'</select></label> '+field('axPBDate','Quotation date','date','value="'+E(today())+'"')+field('axPBRate','Unit rate before GST ₹','number','min="0" step=".01"')+field('axPBDiscount','Discount %','number','min="0" max="100" step=".01" placeholder="Enter 0 if none"')+'<button id="axPBCheck" type="button">Check quote</button></p><div id="axPBPrice"></div><details><summary><strong>Owner-confirmed selling policy (optional)</strong></summary><p>The exact product/customer above identifies the policy. General policy used only when no customer-specific policy is effective. A new effective date may be entered for changed rules. Blank rules are not inferred. Gross margin needs confirmed unit cost inclusive of actual cost components, exclusive of GST.</p>'+
 field('axPBEffective','Effective date','date','value="'+E(today())+'"')+field('axPBMin','Min net unit price ₹','number','min="0" step=".01"')+field('axPBCap','Max discount %','number','min="0" max="100" step=".01"')+field('axPBCost','Verified unit cost ₹','number','min="0" step=".01"')+field('axPBMargin','Minimum gross margin %','number','min="0" max="100" step=".01"')+'<button id="axPBSavePolicy" type="button">Confirm selling policy</button></details><hr><h3>Monthly budget vs actual</h3>'+
 field('axPBMonth','Month','month','value="'+E(month)+'"')+'<button id="axPBRefresh" type="button">Refresh reports</button><div id="axPBBudget"></div><details><summary><strong>Set confirmed monthly targets (optional)</strong></summary><p>Full-month targets, before GST for sales/purchase. Expense as recorded. Blank = unknown, zero = explicit. Existing budget preserved.</p>'+field('axPBSalesTarget','Sales target ₹','number','min="0" step=".01"')+field('axPBPurchaseTarget','Purchase budget ₹','number','min="0" step=".01"')+field('axPBExpenseTarget','Expense budget ₹','number','min="0" step=".01"')+'<button id="axPBSaveBudget" type="button">Confirm budget</button></details><h3>Saved quotations — selected month</h3><div id="axPBQuotes"></div><p><button id="axPBPrint" type="button">Print A4 / PDF</button></p><p id="axPBStatus" role="status"></p></section>');
 const item=()=>({description:$('axPBDesc').value,moc:$('axPBMOC').value,micron:$('axPBMicron').value,size:$('axPBSize').value,hsn:$('axPBHSN').value,unit:$('axPBUnit').value});
 const val=id=>$(id).value;
 $('axPBProduct').onchange=()=>{const x=products[val('axPBProduct')];if(!x)return;for(const [id,k] of [['axPBDesc','description'],['axPBMOC','moc'],['axPBMicron','micron'],['axPBSize','size'],['axPBHSN','hsn'],['axPBUnit','unit']])$(id).value=x[k]};
 function price(){
  try{const r=validate(db,item(),val('axPBCustomer'),val('axPBDate'),val('axPBRate'),val('axPBDiscount'));
   const h=r.history,rows=[...(h.ownSales||[]).slice(0,3).map(x=>['Same customer sale',x]),...(h.sales||[]).slice(0,3).map(x=>['All sales',x]),...(h.quotes||[]).slice(0,3).map(x=>['Quote only',x]),...(h.purchase||[]).slice(0,3).map(x=>['Purchased rate (not actual cost)',x])];
   $('axPBPrice').innerHTML='<p><strong>'+E(r.status)+'</strong></p>'+table(['Exact spec','Proposed net/unit','Margin on verified cost','Effective configured rules'],[[specText(r.item),money(r.netP),percent(r.marginBP),r.rules.join(' · ')||'Not configured']])+warn([...r.issues,...r.failed,...h.warnings])+
    '<h4>Exact-spec historical rates before GST (earlier dates only)</h4>'+table(['Reference type','Date','Customer / supplier','Reference','Net/unit'],rows.map(([t,x])=>[t,x.date,x.party,x.no,money(P(x.rate))]))+'<p>Historical purchase prices are not a manufacturing cost, confirmed margin or default selling rate. No quotation is saved.</p>';
  }catch(e){$('axPBPrice').textContent=e.message}
 }
 function reports(){
  try{const r=budgetReport(db,val('axPBMonth')),q=quoteChecks(db,r.from,r.end);
   $('axPBBudget').innerHTML='<p><b>'+E(r.month)+' · '+r.count+' included source journals (provisional)</b></p>'+table(['Activity','Month actual as recorded','Confirmed full-month target','Favourable variance'],r.rows.map(x=>[x.label,money(x.actualP),money(x.budgetP),money(x.favourableVarianceP)]))+'<p>'+E(r.notice)+' Purchase budget is not cost of goods sold. Positive variance = favourable (sales above target, purchase/expense below budget).</p>'+warn(r.warnings);
   $('axPBQuotes').innerHTML=table(['Quotation','Date','Party','Item','Discount','Net/unit','Validation','Review'],q.rows.map(x=>[x.ref+' / '+x.line,x.date,x.customer,specText(x.item),percent(x.discountBP),money(x.netP),x.status,[...x.issues,...x.failed].join(' · ')]))+warn(q.warnings);
  }catch(e){$('axPBBudget').textContent=e.message;$('axPBQuotes').textContent=''}
 }
 function commit(field,row,message){if(!confirm(message+'\nOnly confirmed setting metadata and audit entry will be saved. Existing documents stay unchanged.'))return;saveMetadata(field,row);$('axPBStatus').textContent='Saved on this device; Cloud Sync verifies independently.';reports();if(field===POLICY)price()}
 $('axPBCheck').onclick=price;$('axPBRefresh').onclick=reports;$('axPBMonth').onchange=reports;
 $('axPBSavePolicy').onclick=()=>{try{const row=policyDraft(db,item(),val('axPBCustomer'),val('axPBEffective'),val('axPBMin'),val('axPBCap'),val('axPBCost'),val('axPBMargin'));commit(POLICY,row,'Confirm verified pricing policy for '+specText(row.item)+' / '+(row.customer||'General')+' from '+row.effectiveDate+'?\nPrice floor: '+money(row.minNetRate==null?null:P(row.minNetRate))+'; discount cap: '+percent(row.maxDiscount==null?null:pct(row.maxDiscount))+'; verified unit cost: '+money(row.verifiedCost==null?null:P(row.verifiedCost))+'; margin target: '+percent(row.minMargin==null?null:pct(row.minMargin)))}catch(e){$('axPBStatus').textContent=e.message}};
 $('axPBSaveBudget').onclick=()=>{try{const row=budgetDraft(db,val('axPBMonth'),val('axPBSalesTarget'),val('axPBPurchaseTarget'),val('axPBExpenseTarget'));commit(BUDGET,row,'Confirm month budget '+row.month+'?\n'+budgetKeys.map(k=>budgetLabels[k]+': '+money(row[k]==null?null:P(row[k]))).join('\n'))}catch(e){$('axPBStatus').textContent=e.message}};
 $('axPBPrint').onclick=()=>root.axPrintSafe?.({html:'<article style="font:12px Arial"><h1>AEROVEX FILTRATION</h1><h2>Pricing & Budget Control</h2>'+$('axPBPrice').innerHTML+$('axPBBudget').innerHTML+$('axPBQuotes').innerHTML+'</article>',title:'Pricing & Budget Control — provisional',landscape:true});
 reports();
}
const old=root.openModule;root.openModule=function(n){if(n==='Pricing & Budget Control')return open();return old.apply(this,arguments)};root.axPricingBudgetV127={open};
})(typeof window!=='undefined'?window:globalThis);
