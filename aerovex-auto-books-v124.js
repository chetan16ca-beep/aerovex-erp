/* V124 | automatic journal projection + transaction trial balance + stock ledger.
 * Documents remain the only posting source. Mirrored one-sided vouchers never count twice.
 * No write occurs while reading reports. Opening setup is an explicit owner-confirmed action.
 * Physical inventory, ITC eligibility, asset classification and unrecorded openings are never guessed.
 */
(function(root){
'use strict';
const S=v=>String(v??'').trim(),L=v=>S(v).toLowerCase().replace(/\s+/g,' '),E=v=>S(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const arr=(d,k)=>Array.isArray(d?.[k])?d[k]:[];
const active=x=>!!x&&!x.isDeleted&&!x.deleted&&!x.voided&&!x.archived&&!x.draft&&!['deleted','cancelled','canceled','void','voided','draft','archived','preview'].includes(L(x.status));
const rawNum=v=>v==null||S(v)===''?null:Number.isFinite(Number(S(v).replace(/,/g,'')))?Number(S(v).replace(/,/g,'')):null;
const P=v=>{const n=rawNum(v);return n!==null&&Number.isSafeInteger(Math.round(n*100))?Math.round(n*100):null};
const M=p=>p==null?'—':'₹'+(p/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const Q=q=>q==null?'—':Number(q).toLocaleString('en-IN',{maximumFractionDigits:3});
const dt=v=>{const s=S(v);let y=s.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T| )/);if(!y){const x=s.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);if(x)y=[x[0],x[3],x[2],x[1]]}if(!y)return '';const a=y.slice(1,4).join('-'),d=new Date(a+'T00:00:00Z');return Number.isNaN(d.valueOf())||d.toISOString().slice(0,10)!==a?'':a};
const date=x=>dt(x?.date||x?.invoiceDate||x?.billDate||x?.documentDate||x?.voucherDate);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const ref=(x,k)=>S(['receipts','payments','expenses','vouchers','journal'].includes(k)?
 x?.no||x?.receiptNo||x?.paymentNo||x?.voucherNo||x?.documentNo||x?.id||x?.ref:
 x?.documentNo||x?.invoiceNo||x?.no||x?.id||(k==='purchases'?x?.supplierBillNo||x?.supplierInvoiceNo||x?.supplierInvoice||x?.billNo:null)||x?.ref);
const owner=x=>S(x?.party||x?.supplierName||x?.customerName||x?.accountName);
const identity=(x,k)=>k==='purchases'&&!S(x.documentNo||x.invoiceNo||x.no||x.id)?L(owner(x))+'|'+L(ref(x,k)):L(ref(x,k));
const partyAccount=x=>'Party: '+owner(x);
const specs=[['invoices','Sales Invoice','sales'],['purchases','Purchase Bill','purchase'],['receipts','Receipt','receipt'],['payments','Payment','payment'],['expenses','Expense','expense']];
const line=(account,debit=0,credit=0)=>({account,debit,credit});
function unique(d,k,label){
 const groups=new Map(),issues=[],rows=[];
 for(const x of arr(d,k).filter(active)){
  const n=ref(x,k);if(!n){issues.push(label+': missing internal reference');continue}
  const key=identity(x,k);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(x);
 }
 for(const [k,b] of groups){if(b.length===1)rows.push(b[0]);else issues.push(label+' '+ref(b[0],k)+': duplicate reference excluded')}
 // Separate suppliers may use the same number; identical supplier+bill is a duplicate.
 if(k==='purchases'){
  const supp=new Map();
  for(const x of rows){const no=S(x.supplierInvoice||x.supplierBillNo||x.supplierInvoiceNo);if(!no||!owner(x))continue;const v=L(owner(x))+'|'+L(no);if(!supp.has(v))supp.set(v,[]);supp.get(v).push(x)}
  for(const b of supp.values())if(b.length>1){issues.push('Purchase '+S(b[0].supplierInvoice||b[0].supplierBillNo||b[0].supplierInvoiceNo)+': same supplier bill repeated, excluded');for(const x of b)rows.splice(rows.indexOf(x),1)}
 }
 return {rows,issues};
}
function moneyMode(x){const m=L(x.mode||x.paymentMode);return m==='cash'?'Cash':m==='bank'||m==='neft'||m==='rtgs'||m==='imps'||m==='cheque'||m==='upi'?'Bank / UPI (recorded)':null}
function invoiceLines(x,kind,notes){
 const total=P(x.total??x.grandTotal??x.invoiceTotal),taxable=P(x.taxable),gst=P(x.gst??x.gstAmount),sale=kind==='sales';
 if(!owner(x)||total===null||taxable===null||gst===null||[total,taxable,gst].some(n=>n<0)||total<=0)throw Error('party, taxable, GST or gross amount missing/invalid');
 const residual=total-taxable-gst,round=P(x.roundOff??x.round)??0,other=P(x.other??x.freight)??0;
 // If the taxable already incorporates freight, never add it again.
 if(residual!==round&&residual!==round+other&&residual!==0)throw Error('gross amount differs from recorded taxable/GST/round-off');
 const r=residual===0?0:round,o=residual-r;
 const taxPrefix=sale?'Output GST':'Purchase GST (ITC unverified)';
 const out=sale?[line(partyAccount(x),total),line('Sales',0,taxable)]:[line('Purchase',taxable),line(partyAccount(x),0,total)];
 const put=(account,n)=>{if(n>0)out.push(sale?line(account,0,n):line(account,n));else if(n<0)out.push(sale?line(account,-n):line(account,0,-n))};
 if(gst){
  const cg=P(x.cgst),sg=P(x.sgst),ig=P(x.igst),parts=[cg,sg,ig].map(v=>v??0),t=L(x.taxType).replace(/\s+/g,'');
  if([cg,sg,ig].some(v=>v!==null)&&parts.every(v=>v>=0)&&parts.reduce((a,b)=>a+b,0)===gst){['CGST','SGST','IGST'].forEach((a,i)=>put(taxPrefix+' — '+a,parts[i]))}
  else if(t==='igst')put(taxPrefix+' — IGST',gst);
  else if(t.includes('cgst')&&t.includes('sgst')&&gst%2===0){put(taxPrefix+' — CGST',gst/2);put(taxPrefix+' — SGST',gst/2)}
  else{put(taxPrefix+' — Unallocated',gst);notes.push('GST component split not explicit; aggregate kept without inventing tax allocation.')}
 }
 put(sale?'Sales — other recorded charges':'Purchase — other recorded charges',o);put('Round off',r);
 return out.filter(y=>y.debit||y.credit);
}
function transactionLines(x,kind,notes){
 if(kind==='sales'||kind==='purchase')return invoiceLines(x,kind,notes);
 const q=P(x.amount),mode=moneyMode(x);if(q===null||q<=0||!owner(x))throw Error('party / head or amount missing');
 if(!mode)throw Error('cash/bank mode unconfirmed; held out of automatic posting');
 if(kind==='receipt')return [line(mode,q),line(partyAccount(x),0,q)];
 if(kind==='payment'){
  if(/\bgst\b/.test(L(owner(x)))){notes.push('GST payment clearing; CA allocation needed.');return [line('GST payment clearing',q),line(mode,0,q)]}
  return [line(partyAccount(x),q),line(mode,0,q)];
 }
 notes.push('Expense classification as recorded; capital/stock reclassification is not inferred.');
 return [line('Expense as recorded: '+owner(x),q),line(mode,0,q)];
}
function balanced(lines){return lines.every(x=>S(x.account)&&Number.isSafeInteger(x.debit)&&x.debit>=0&&Number.isSafeInteger(x.credit)&&x.credit>=0&&!(x.debit&&x.credit))&&lines.reduce((s,x)=>s+x.debit-x.credit,0)===0}
function autoJournal(d){
 const postings=[],warnings=[],primary=new Map(),allSources=new Set();
 for(const [k,label,kind] of specs){
  for(const x of arr(d,k))if(ref(x,k))allSources.add(kind+'|'+identity(x,k));
  const u=unique(d,k,label);warnings.push(...u.issues);
  for(const x of u.rows){
   const n=ref(x,k),date0=date(x),key=kind+'|'+identity(x,k),notes=[];
   if(!date0){warnings.push(label+' '+n+': valid date missing; not posted');continue}
   try{
    const lines=transactionLines(x,kind,notes);
    if(!balanced(lines))throw Error('debit-credit totals disagree');
    postings.push({key,kind,type:label,ref:n,date:date0,party:owner(x),lines,notes});
    const amt=kind==='sales'||kind==='purchase'?P(x.total??x.grandTotal??x.invoiceTotal):P(x.amount);
    primary.set(key,amt);
   }catch(e){warnings.push(label+' '+n+': '+e.message)}
  }
 }
 // Vouchers are legacy mirror rows, not full independent accounting entries.
 // Flag orphan or mismatched mirror rows; do not manufacture a counterparty.
 for(const v of arr(d,'vouchers').filter(active)){
  const kind=L(v.type).replace(/\s+/g,''),n=ref(v,'vouchers'),key=kind+'|'+L(n),amt=(P(v.debit)??0)+(P(v.credit)??0);
  if(primary.has(key)){if(primary.get(key)!==amt)warnings.push('Voucher '+n+': mirror amount differs from source; primary document used once');continue}
  if(allSources.has(key)){if(!primary.has(key))warnings.push('Voucher '+n+': source is excluded or unconfirmed; not posted');continue}
  warnings.push('Voucher '+(n||'(unnumbered)')+': orphan / one-sided voucher held for reconciliation');
 }
 // Existing explicit balanced accounting adjustments, if ever supplied.
 for(const j of arr(d,'aerovexJournalEntriesV124').filter(active)){
  const n=ref(j,'journal'),date0=date(j),ls=arr(j,'lines').map(x=>line(S(x.account),P(x.debit),P(x.credit)));
  if(!n||!date0||j.confirmed!==true||ls.length<2||!balanced(ls)||postings.some(p=>p.key==='journal|'+L(n))||ls.reduce((a,x)=>a+x.debit,0)<=0){warnings.push('Manual journal '+(n||'(unnumbered)')+': invalid, duplicate or not confirmed');continue}
  postings.push({key:'journal|'+L(n),kind:'journal',type:'Journal',ref:n,date:date0,party:'',lines:ls,notes:[]});
 }
 if(arr(d,'ledger').length)warnings.push('Legacy ledger entries are not independent balanced journals; verify before including.');
 if(arr(d,'invoiceCommissionLedger').length)warnings.push('Commission ledger excluded from automatic journal until accrual/expense policy is confirmed.');
 return {postings:postings.sort((a,b)=>a.date.localeCompare(b.date)||a.ref.localeCompare(b.ref)),warnings:[...new Set(warnings)]};
}
function openingAccounts(d,asOf){
 const x=d?.aerovexAccountOpeningV124;
 if(!x||x.confirmed!==true||!dt(x.date)||x.date>asOf||!Array.isArray(x.rows)||!x.rows.length)return null;
 const used=new Set(),rows=[];
 for(const r of x.rows){
  const account=S(r.account),dr=P(r.debit),cr=P(r.credit),key=L(account);
  if(!account||used.has(key)||dr===null||cr===null||dr<0||cr<0||(dr&&cr))return null;
  used.add(key);rows.push(line(account,dr,cr));
 }
 if(!balanced(rows))return null;
 return {date:dt(x.date),rows};
}
function trialBalance(d,asOf=today()){
 const j=autoJournal(d),opening=openingAccounts(d,asOf),map=new Map();
 const add=(x,opening0=false)=>{const key=L(x.account),old=map.get(key)||{account:x.account,openingDebit:0,openingCredit:0,debit:0,credit:0};
  if(opening0){old.openingDebit+=x.debit;old.openingCredit+=x.credit}else{old.debit+=x.debit;old.credit+=x.credit}map.set(key,old)};
 if(opening)opening.rows.forEach(x=>add(x,true));
 const used=j.postings.filter(x=>x.date<=asOf&&(!opening||x.date>=opening.date));
 for(const p of used)for(const x of p.lines)add(x);
 const rows=[...map.values()].map(x=>{const n=x.openingDebit-x.openingCredit+x.debit-x.credit;return {...x,balanceDebit:Math.max(n,0),balanceCredit:Math.max(-n,0)}}).sort((a,b)=>a.account.localeCompare(b.account));
 const totals=rows.reduce((r,x)=>{for(const k of Object.keys(r))r[k]+=x[k];return r},{openingDebit:0,openingCredit:0,debit:0,credit:0,balanceDebit:0,balanceCredit:0});
 return {asOf,opening:opening?.date||null,rows,totals,balanced:totals.balanceDebit===totals.balanceCredit&&totals.debit===totals.credit,warnings:j.warnings,count:used.length};
}
const productKey=r=>[r.description,r.moc,r.micron,r.size,r.hsn,r.unit].map(L).join('|');
function openingStock(d,asOf){
 const x=d?.aerovexStockOpeningV124;if(!x||x.confirmed!==true||!dt(x.date)||x.date>asOf||!Array.isArray(x.rows))return null;
 const map=new Map();
 for(const r of x.rows){const k=productKey(r),q=rawNum(r.qty);if(!S(r.description)||!S(r.unit)||q===null||q<0||map.has(k))return null;map.set(k,{...r,qty:q})}
 return {date:dt(x.date),map};
}
function stockLedger(d,asOf=today(),desk=root.AerovexBusinessDesk){
 const m=desk?.movement?.(d);if(!m)throw Error('Business Desk movement unavailable');
 const opening=openingStock(d,asOf),groups=new Map(),warnings=[...m.warnings];
 if(opening)for(const [k,r] of opening.map)groups.set(k,{...r,key:k,opening:r.qty,events:[],inward:0,challanOut:0,directBilled:0});
 for(const e of m.events||[]){
  if(!e.date||e.date>asOf||opening&&e.date<opening.date)continue;
  const r=groups.get(e.key)||{...e,opening:opening?.map.get(e.key)?.qty??null,events:[],inward:0,challanOut:0,directBilled:0};
  r.events.push(e);r[e.kind]+=e.qty;groups.set(e.key,r);
 }
 const rows=[...groups.values()].map(r=>{
  const net=r.inward-r.challanOut-r.directBilled,running=r.opening==null?null:r.opening+net;
  // Negative / unresolved movement is a review condition, never a verified closing quantity.
  if(running!==null&&running<0)warnings.push(r.description+' · '+r.unit+': negative book stock, reconcile');
  return {...r,net,closing:running!==null&&running>=0&&!m.warnings.length?running:null};
 }).sort((a,b)=>a.description.localeCompare(b.description));
 const raw=arr(d,'store').filter(active).map(x=>{
  const opening=rawNum(x.opening),balance=rawNum(x.balance),valid=opening!==null&&balance!==null&&opening>=0&&balance>=0&&balance<=opening;
  if(!valid)warnings.push('SRL '+S(x.srl)+': opening/balance needs review');
  return {srl:S(x.srl),cloth:S(x.cloth),width:S(x.width),opening,balance:valid?balance:null,issued:valid?opening-balance:null};
 });
 return {asOf,opening:opening?.date||null,rows,raw,warnings:[...new Set(warnings)]};
}
function parseOpening(text,type){
 const rows=S(text).split(/\r?\n/).map(x=>x.trim()).filter(Boolean).map(x=>x.split(x.includes('\t')?'\t':'|').map(S)),used=new Set(),out=[];
 for(const row of rows){
  if(type==='account'){
   if(row.length!==3)throw Error('Use Account | Debit | Credit, one row per account.');
   const [account,dr0,cr0]=row,dr=P(dr0),cr=P(cr0),key=L(account);if(!account||dr===null||cr===null||dr<0||cr<0||(dr&&cr)||used.has(key))throw Error('Invalid or duplicate account: '+account);used.add(key);out.push({account,debit:dr/100,credit:cr/100});
  }else{
   if(row.length!==7)throw Error('Use Description | MOC | Micron | Size | HSN | Unit | Qty.');
   const [description,moc,micron,size,hsn,unit,v]=row,qty=rawNum(v),r={description,moc,micron,size,hsn,unit,qty},key=productKey(r);
   if(!description||!unit||qty===null||qty<0||used.has(key))throw Error('Invalid or duplicate product: '+description);used.add(key);out.push(r);
  }
 }
 if(!out.length)throw Error('Enter a verified opening statement first.');
 if(type==='account'&&!balanced(out.map(x=>line(x.account,P(x.debit),P(x.credit)))))throw Error('Opening debit and credit must match exactly.');
 return out;
}
root.AerovexAutoBooks={version:124,autoJournal,trialBalance,stockLedger,parseOpening,invoiceLines,balanced};
if(typeof document==='undefined'||typeof db==='undefined'||typeof show!=='function')return;
const $=id=>document.getElementById(id);
function table(h,rows){return '<div class="axABScroll"><table><thead><tr>'+h.map(x=>'<th>'+E(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+E(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'}
function warnings(xs){return xs.length?'<details class="axABWarn" open><summary>Reconciliation / review ('+xs.length+')</summary><ul>'+xs.map(x=>'<li>'+E(x)+'</li>').join('')+'</ul></details>':''}
function print(title,body){return typeof root.axPrintSafe==='function'?root.axPrintSafe({html:'<article style="font:12px Arial;color:#173b31"><h1>AEROVEX FILTRATION</h1><h2>'+E(title)+'</h2>'+body+'</article>',title,landscape:true}):alert('Print module unavailable. Reload ERP.')}
function openJournal(){
 const draw=()=>{
  const j=autoJournal(db),q=L($('axABSearch').value),rows=j.postings.filter(p=>!q||L([p.ref,p.party,p.type,p.date,...p.lines.map(x=>x.account)].join(' ')).includes(q));
  $('axABBody').innerHTML=table(['Date','Voucher / source','Ledger account','Debit','Credit'],rows.flatMap(p=>p.lines.map(x=>[p.date,p.type+' · '+p.ref,x.account,M(x.debit),M(x.credit)])))+warnings(j.warnings);
  $('axABCount').textContent=rows.length+' document journals • source-derived, no duplicate posting';
 };
 show('Automatic Journal — Double Entry','<section class="axAB"><p>Every verified source transaction creates matching debit and credit automatically. No mirror vouchers are posted twice.</p><input type="search" id="axABSearch" placeholder="Search document, party or ledger"><button type="button" id="axABPrint">Print A4</button><p id="axABCount"></p><div id="axABBody"></div></section>');
 $('axABSearch').oninput=draw;$('axABPrint').onclick=()=>print('Automatic Journal',$('axABBody').innerHTML);draw();
}
function openTrial(){
 const draw=()=>{
  const t=trialBalance(db,$('axABAsOf').value||today()),a=t.totals;
  $('axABBody').innerHTML='<p><b>'+E(t.opening?'Verified opening '+t.opening:'Transaction Trial Balance — opening not confirmed')+'</b> · '+E(t.count)+' source journals</p>'+
   table(['Account','Opening Dr','Opening Cr','Period Dr','Period Cr','Balance Dr','Balance Cr'],[...t.rows.map(r=>[r.account,t.opening?M(r.openingDebit):'—',t.opening?M(r.openingCredit):'—',M(r.debit),M(r.credit),M(r.balanceDebit),M(r.balanceCredit)]),['TOTAL',t.opening?M(a.openingDebit):'—',t.opening?M(a.openingCredit):'—',M(a.debit),M(a.credit),M(a.balanceDebit),M(a.balanceCredit)]])+
   '<p class="axABMatch">'+(t.balanced?'✓ Included postings balance exactly':'Debit and credit mismatch')+'</p><p>Not an audited balance sheet. Excluded, legacy or unverified documents remain in reconciliation.</p>'+warnings(t.warnings);
 };
 show('Trial Balance','<section class="axAB"><label>As of <input type="date" id="axABAsOf" value="'+E(today())+'"></label> <button id="axABPrint" type="button">Print A4</button><div id="axABBody"></div></section>');
 $('axABAsOf').onchange=draw;$('axABPrint').onclick=()=>print('Trial Balance (transaction-derived)',$('axABBody').innerHTML);draw();
}
function openStock(){
 const draw=()=>{
  const r=stockLedger(db,$('axABAsOf').value||today()),q=L($('axABSearch').value),rows=r.rows.filter(x=>L([x.description,x.moc,x.micron,x.size,x.hsn,x.unit].join(' ')).includes(q));
  const summary=table(['Product / exact spec','Unit','Opening','Purchase IN','Challan OUT','Direct billed','Net movement','Book closing'],rows.map(x=>[[x.description,x.moc,x.micron,x.size,x.hsn].filter(Boolean).join(' · '),x.unit,Q(x.opening),Q(x.inward),Q(x.challanOut),Q(x.directBilled),Q(x.net),Q(x.closing)]));
  const events=table(['Date','Product / spec','Ref','Movement','Qty','Unit'],rows.flatMap(x=>x.events.map(e=>[e.date,[e.description,e.moc,e.micron,e.size].filter(Boolean).join(' · '),e.ref,({inward:'Purchase IN',challanOut:'Challan OUT',directBilled:'Direct invoice booked'})[e.kind],Q(e.qty),e.unit])));
  const raw=table(['SRL','Cloth','Width','Saved opening MTR','Recorded difference','Saved balance MTR'],r.raw.filter(x=>L(x.srl+' '+x.cloth+' '+x.width).includes(q)).map(x=>[x.srl,x.cloth,x.width,Q(x.opening),Q(x.issued),Q(x.balance)]));
  $('axABBody').innerHTML='<h3>Trading stock ledger</h3><p>'+E(r.opening?'Verified opening date: '+r.opening:'Opening not confirmed; net movement only, closing is not guessed.')+'</p>'+summary+'<details><summary>Document-wise movement register</summary>'+events+'</details><h3>Raw cloth / SRL ledger</h3><p>Current saved SRL values; not a fresh physical measurement.</p>'+raw+warnings(r.warnings);
 };
 show('Stock Ledger — Automatic Book Movements','<section class="axAB"><label>As of <input type="date" id="axABAsOf" value="'+E(today())+'"></label> <input type="search" id="axABSearch" placeholder="Product / SRL / cloth"> <button id="axABPrint" type="button">Print A4</button><div id="axABBody"></div></section>');
 $('axABAsOf').onchange=draw;$('axABSearch').oninput=draw;$('axABPrint').onclick=()=>print('Stock Ledger',$('axABBody').innerHTML);draw();
}
function openSetup(){
 let draft=null;
 const draw=()=>{
  const type=$('axABType').value,saved=type==='account'?'aerovexAccountOpeningV124':'aerovexStockOpeningV124';
  $('axABHint').textContent=type==='account'?'Account | Debit | Credit — use the exact account names in Trial Balance. Debit and credit totals must match.':'Description | MOC | Micron | Size | HSN | Unit | Qty — supply actual verified opening stock, not estimates.';
  $('axABExisting').textContent=db[saved]?.confirmed?'Existing confirmed opening dated '+db[saved].date:'No confirmed opening saved.';
  draft=null;$('axABSave').disabled=true;$('axABPreview').textContent='';
 };
 show('Opening Balance Setup — One-time verified statement','<section class="axAB"><p>Paste the verified opening statement (pipe-separated or Excel tab-separated, no header). Opening is at the beginning of the selected date. No default zero opening is assumed.</p><label>Type <select id="axABType"><option value="account">Accounts</option><option value="stock">Trading stock</option></select></label><label> Opening date <input type="date" id="axABOpenDate"></label><p id="axABExisting"></p><p id="axABHint"></p><textarea id="axABPaste" rows="6" style="width:100%" placeholder="Paste your verified opening statement"></textarea><p><button type="button" id="axABReview">Review opening</button> <button type="button" id="axABSave" disabled>Confirm and save</button></p><div id="axABPreview"></div></section>');
 $('axABType').onchange=draw;$('axABOpenDate').oninput=()=>{draft=null;$('axABSave').disabled=true};$('axABPaste').oninput=()=>{draft=null;$('axABSave').disabled=true};
 $('axABReview').onclick=()=>{try{const type=$('axABType').value,date0=dt($('axABOpenDate').value);if(!date0||date0>today())throw Error('Choose an actual opening date.');const rows=parseOpening($('axABPaste').value,type);draft={type,date:date0,rows};$('axABPreview').innerHTML=type==='account'?table(['Account','Debit','Credit'],rows.map(x=>[x.account,M(P(x.debit)),M(P(x.credit))])):table(['Product','MOC','Micron','Size','HSN','Unit','Qty'],rows.map(x=>[x.description,x.moc,x.micron,x.size,x.hsn,x.unit,Q(x.qty)]));$('axABSave').disabled=false}catch(e){draft=null;$('axABSave').disabled=true;$('axABPreview').textContent=e.message}};
 $('axABSave').onclick=()=>{if(!draft)return;const key=draft.type==='account'?'aerovexAccountOpeningV124':'aerovexStockOpeningV124';if(!confirm((db[key]?'Replace saved opening statement? ':'Save verified opening statement? ')+'Existing invoices, receipts, stock and vouchers are unchanged.'))return;
  const field={date:draft.date,confirmed:true,rows:draft.rows,confirmedAt:new Date().toISOString()};
  const storageKey='aerovex-erp-data-v1',next={...db,[key]:field,auditLog:[...arr(db,'auditLog'),{date:new Date().toISOString(),module:key,action:'Owner verified opening statement saved'}].slice(-400)};
  try{const original=localStorage.getItem(storageKey);if(original===null)throw Error('Current ERP data unavailable. Reload before saving.');
   localStorage.setItem('aerovex-erp-before-opening-v124',original);localStorage.setItem(storageKey,JSON.stringify(next));
   const read=JSON.parse(localStorage.getItem(storageKey)||'{}');if(JSON.stringify(read[key])!==JSON.stringify(field))throw Error('Local receipt not verified. Reload before retrying.');
  }catch(e){$('axABPreview').textContent='Opening save not confirmed: '+e.message;return}
  db=next;$('axABPreview').textContent='Opening saved on this device. Cloud Sync verifies it independently.';$('axABSave').disabled=true;draft=null;try{render()}catch(_){}
 };
 draw();
}
const css=document.createElement('style');css.textContent='.axAB{color:#174534;font:13px system-ui}.axAB p{margin:8px 0}.axAB input,.axAB select,.axAB textarea{border:1px solid #b4d7c5;border-radius:7px;padding:8px;box-sizing:border-box;color:#174534}.axAB button{margin:6px;min-height:36px}.axABScroll{overflow:auto;max-height:50vh;margin:10px 0}.axABScroll table{border-collapse:collapse;min-width:650px;width:100%;font:12px Arial}.axABScroll th,.axABScroll td{border:1px solid #c7ddd0;padding:7px;vertical-align:top;white-space:normal}.axABScroll th{background:#e5f4eb;position:sticky;top:0}.axABWarn{background:#fff8e8;color:#805016;border:1px solid #efcd95;border-radius:7px;padding:9px}.axABWarn summary{font-weight:700}.axABMatch{font-weight:800;color:#147644}';
document.head.append(css);
const prior=root.openModule,views={'Automatic Journal':openJournal,'Trial Balance':openTrial,'Stock Ledger':openStock,'Opening Balance Setup':openSetup};
root.openModule=function(name){if(views[name])return views[name]();return prior.apply(this,arguments)};
root.axAutoBooksV124={open:name=>views[name]?.()};
})(typeof window!=='undefined'?window:globalThis);
