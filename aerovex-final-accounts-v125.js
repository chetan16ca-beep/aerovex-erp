/* Aerovex V125: read-only final accounts and statement reconciliation.
 * Never infer opening balances, closing inventory value or actual bank settlement.
 * Statement stays in browser memory; no ledger posting, sync or external API.
 */
(function(root){
'use strict';
const S=v=>String(v??'').trim(),L=v=>S(v).toLowerCase().replace(/\s+/g,' '),E=v=>S(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const list=(d,k)=>Array.isArray(d?.[k])?d[k]:[];
const P=v=>{const s=S(v).replace(/[₹,\s]/g,'');if(!/^-?\d+(?:\.\d{1,2})?$/.test(s))return null;const n=Math.round(Number(s)*100);return Number.isSafeInteger(n)?n:null};
const M=n=>n==null?'—':'₹'+(n/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const dt=v=>{let s=S(v),m=s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);if(m)s=m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return '';let d=new Date(s+'T00:00:00Z');return !Number.isNaN(+d)&&d.toISOString().slice(0,10)===s?s:''};
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const fy=s=>String(Number(s.slice(0,4))-(s.slice(5,7)<'04'?1:0))+'-04-01';
const A=()=>root.AerovexAutoBooks;
function category(account){
 const s=L(account);
 if(s==='sales'||s==='sales — other recorded charges')return 'income';
 if(s==='purchase'||s==='purchase — other recorded charges')return 'purchase';
 if(s.startsWith('expense as recorded: '))return 'expense';
 if(s==='round off')return 'round';
 if(s==='cash'||s==='bank / upi (recorded)')return 'cashbank';
 if(s.startsWith('party: '))return 'party';
 if(s.startsWith('output gst'))return 'tax';
 if(s.startsWith('purchase gst (itc unverified)')||s==='gst payment clearing')return 'clearing';
 if(['opening stock','inventory','stock','stock in hand','raw material inventory','finished goods inventory','work in progress'].includes(s))return 'inventory';
 if(['capital','owner capital','proprietor capital','retained earnings','opening profit / loss','drawings'].includes(s))return 'equity';
 if(['fixed assets','plant and machinery','furniture','equipment','computer equipment','security deposits','loan receivable'].includes(s))return 'asset';
 if(['loan payable','bank loan','secured loan','unsecured loan','expenses payable','tax payable'].includes(s))return 'liability';
 return 'unknown';
}
function profitLoss(d,from,to,values={}){
 if(!dt(from)||!dt(to)||from>to)throw Error('Choose a valid date range.');
 const j=A().autoJournal(d),t=A().trialBalance(d,to),opening=t.opening;const start=opening&&opening>from?opening:from;
 const postings=j.postings.filter(p=>p.date>=start&&p.date<=to),sums={income:0,purchase:0,expense:0,round:0},unknown=new Set(),detail=new Map(),manualInventory=[];
 for(const p of postings)for(const l of p.lines){
  const k=category(l.account),n=l.credit-l.debit;
  if(k==='unknown')unknown.add(l.account);
  if(p.kind==='journal'&&k==='inventory')manualInventory.push(p.ref);
  if(Object.hasOwn(sums,k)){sums[k]+=n;detail.set(l.account,(detail.get(l.account)||0)+n)}
 }
 const val=(v)=>Number.isSafeInteger(v)&&v>=0?v:null;
 const openingRow=t.opening===from?t.rows.filter(r=>category(r.account)==='inventory'&&(r.openingDebit||r.openingCredit)):[];
 const autoOpening=openingRow.length?val(openingRow.reduce((v,r)=>v+r.openingDebit-r.openingCredit,0)):null;
 const open=val(values.opening)??autoOpening,close=val(values.closing),purchases=-sums.purchase,expense=-sums.expense;
 const inventoryKnown=open!==null&&close!==null&&!manualInventory.length;
 const cogs=inventoryKnown?open+purchases-close:null;
 const warnings=[...j.warnings];
 if(!opening)warnings.push('Verified account opening is missing.');
 if(opening&&opening>from)warnings.push('Account opening starts after the requested period; earlier transactions are not included.');
 if(!inventoryKnown)warnings.push('Opening and closing inventory values (raw, WIP and finished) must be verified; purchases are not automatically cost of goods sold.');
 if(manualInventory.length)warnings.push('Inventory journal entries exist; stock adjustment requires accounting review to avoid double counting.');
 if(cogs!==null&&cogs<0)warnings.push('Calculated cost of sales is negative; check inventory valuation.');
 if(sums.expense)warnings.push('Expenses are classified as recorded; review inventory/capital items.');
 if(unknown.size)warnings.push('Unclassified accounts: '+[...unknown].join(', '));
 const net=cogs===null||cogs<0?null:sums.income-cogs-expense+sums.round;
 return {from,to,start,opening,sales:sums.income,purchases,expense,round:sums.round,open,close,cogs,gross:net===null?null:sums.income-cogs,net,bookMovement:sums.income-purchases-expense+sums.round,detail:[...detail].sort(),warnings:[...new Set(warnings)],count:postings.length,provisional:true};
}
function balanceSheet(d,to,closing=null){
 if(!dt(to))throw Error('Choose a valid statement date.');
 const t=A().trialBalance(d,to),groups={assets:[],liabilities:[],equity:[],review:[]},warnings=[...t.warnings];let result=0,bookInventory=0,hasInventory=false;
 const add=(g,a,n)=>{if(n)groups[g].push({account:a,amount:n})};
 const incomeTypes=['income','purchase','expense','round'];
 for(const r of t.rows){
  const n=r.balanceDebit-r.balanceCredit,k=category(r.account);if(!n)continue;
  if(incomeTypes.includes(k)){result-=n;continue}
  if(k==='inventory'){bookInventory+=n;hasInventory=true;add('assets',r.account,n);continue}
  if(k==='equity'){add('equity',r.account,-n);continue}
  if(k==='clearing'||k==='unknown'){add('review',r.account,n);continue}
  if(k==='asset'){add('assets',r.account,n);continue}
  if(k==='liability'){add('liabilities',r.account,-n);continue}
  if(k==='cashbank'||k==='party'||k==='tax')add(n>0?'assets':'liabilities',r.account+(k==='cashbank'&&n<0?' (negative recorded balance — review)':''),Math.abs(n));
 }
 const manualInventory=A().autoJournal(d).postings.some(p=>p.date<=to&&(!t.opening||p.date>=t.opening)&&p.kind==='journal'&&p.lines.some(l=>category(l.account)==='inventory'));
 if(Number.isSafeInteger(closing)&&closing>=0&&t.opening&&!manualInventory){
  // Revalue the identified inventory ledger, not historic purchase entries.
  const adjustment=closing-bookInventory;
  add('assets','Closing inventory adjustment (report only)',adjustment);result+=adjustment;
 }else warnings.push('Verified opening and closing inventory needed for a complete balance sheet. Stock value not inferred.');
 add('equity','Recorded result / retained movement (provisional)',result);
 const totals=Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,v.reduce((s,x)=>s+x.amount,0)]));
 const difference=totals.assets+totals.review-totals.liabilities-totals.equity;
 if(!t.opening)warnings.push('Opening assets, liabilities and owner capital not confirmed.');
 if(groups.review.length)warnings.push('Review balances shown separately; do not treat unverified ITC or unknown accounts as assets.');
 if(manualInventory)warnings.push('Existing inventory journals require review before applying closing valuation.');
 if(groups.liabilities.some(x=>x.account.includes('negative recorded')))warnings.push('Negative book cash/bank balance: review missing opening or payments.');
 warnings.push('Unaudited ledger-derived view. Tax eligibility, expense classification and complete source records require verification.');
 return {asOf:to,opening:t.opening,groups,totals,difference,balanced:difference===0&&t.balanced,bookInventory:hasInventory?bookInventory:null,provisional:true,warnings:[...new Set(warnings)]};
}
function csv(input){
 const s=S(input).replace(/^\uFEFF/,'');if(s.length>4000000)throw Error('Maximum statement size is 4 MB.');
 const first=s.split(/\r?\n/)[0],sep=first.includes('\t')?'\t':',';
 let rows=[],r=[],c='',q=false;
 for(let i=0;i<s.length;i++){const v=s[i];if(v==='"'){if(q&&s[i+1]==='"'){c+='"';i++}else q=!q}else if(!q&&v===sep){r.push(c);c=''}else if(!q&&(v==='\n'||v==='\r')){r.push(c);if(r.some(x=>S(x)))rows.push(r);r=[];c='';if(v==='\r'&&s[i+1]==='\n')i++}else c+=v}
 if(q)throw Error('Unclosed quote.');r.push(c);if(r.some(x=>S(x)))rows.push(r);
 if(rows.length<2||rows.length>20001)throw Error('Need a header and 1–20,000 transactions.');
 const key=v=>L(v).replace(/[^a-z0-9]/g,''),h=rows.shift().map(key);
 if(new Set(h).size!==h.length)throw Error('Duplicate column headings.');
 const ix=(...names)=>names.map(key).map(x=>h.indexOf(x)).find(x=>x>=0)??-1;
 const date=ix('date','transaction date','txn date','value date','posting date'),desc=ix('description','narration','particulars','transaction remarks','remarks'),type=ix('type','transaction type','dr cr','cr dr'),amt=ix('amount','transaction amount'),dr=ix('debit','withdrawal','withdrawals','withdrawal amount','debit amount','debit amount inr','withdrawal amt'),cr=ix('credit','deposit','deposits','deposit amount','credit amount','credit amount inr','deposit amt'),ref=ix('utr','reference','bank ref','reference no','cheque no','chq ref number','transaction reference','transaction id');
 if(date<0||((dr<0||cr<0)&&(type<0||amt<0)))throw Error('Need Date + Debit and Credit columns, or Type and Amount.');
 return rows.map((v,i)=>{
  if(v.length!==h.length)throw Error('Column count mismatch on row '+(i+2));
  const get=j=>j<0?'':S(v[j]),d=dt(get(date));let direction,n;
  if(dr>=0&&cr>=0){const x=get(dr)?P(get(dr)):0,y=get(cr)?P(get(cr)):0;if(x===null||y===null||x<0||y<0||(!x&&!y)||(x&&y))throw Error('Invalid debit/credit row '+(i+2));direction=x?'Debit':'Credit';n=x||y}
  else{const t=L(get(type));direction=['cr','credit','c'].includes(t)?'Credit':['dr','debit','d'].includes(t)?'Debit':'';n=P(get(amt))}
  if(!d||!direction||n===null||n<=0)throw Error('Invalid date, direction or amount on row '+(i+2));
  return {date:d,desc:get(desc),direction,amount:n,ref:get(ref),id:i+2};
 });
}
const normRef=v=>L(v).replace(/\s+/g,'');
function bankBooks(d){
 const j=A().autoJournal(d);const out=[];
 for(const p of j.postings){
  const lines=p.lines.filter(l=>l.account==='Bank / UPI (recorded)');if(lines.length!==1)continue;
  const k={receipt:'receipts',payment:'payments',expense:'expenses'}[p.kind];
  if(!k)continue;
  const x=list(d,k).find(x=>L(x.no||x.receiptNo||x.paymentNo||x.voucherNo||x.documentNo||x.id||x.ref)===L(p.ref));
  if(!x)continue;
  const ref=S(x.utr||x.UTR||x.bankRef||x.reference||x.ref);
  const l=lines[0];out.push({doc:p.ref,date:p.date,party:p.party,ref,direction:l.debit?'Credit':'Debit',amount:l.debit||l.credit});
 }
 return {rows:out,warnings:j.warnings};
}
function reconcile(d,statement,from,to){
 if(!dt(from)||!dt(to)||from>to)throw Error('Choose the statement coverage dates.');
 const bank=bankBooks(d),books=bank.rows.filter(x=>x.date>=from&&x.date<=to),rows=statement.filter(x=>x.date>=from&&x.date<=to);
 const count=(xs,key)=>{let m=new Map();for(const x of xs){const k=key(x);if(k)m.set(k,(m.get(k)||0)+1)}return m};
 const rk=x=>normRef(x.ref),bc=count(books,rk),sc=count(rows,rk),dup=count(rows,x=>[x.date,x.direction,x.amount,rk(x),L(x.desc)].join('|'));
 const used=new Set(),result=[];
 const bookRef=new Map(),bookDay=new Map();
 for(const b of books){const k=rk(b),day=[b.date,b.direction,b.amount].join('|');if(k){let a=bookRef.get(k)||[];a.push(b);bookRef.set(k,a)}let a=bookDay.get(day)||[];a.push(b);bookDay.set(day,a)}
 for(const r of rows){
  const key=rk(r),same=key?(bookRef.get(key)||[]):[],f=[r.date,r.direction,r.amount,key,L(r.desc)].join('|');
  const exact=same.filter(b=>b.direction===r.direction&&b.amount===r.amount&&Math.abs(Date.parse(b.date)-Date.parse(r.date))<=7*86400000);
  let status,match=null;
  if(dup.get(f)>1||key&&((sc.get(key)||0)>1||(bc.get(key)||0)>1))status='Duplicate / ambiguous — review';
  else if(exact.length===1&&!used.has(exact[0].doc+'|'+exact[0].direction)){match=exact[0];used.add(match.doc+'|'+match.direction);status='Exact reference & amount — review'}
  else if(same.length)status='Reference found; amount/date/direction differs';
  else status='No exact match';
  result.push({...r,status,match:match?.doc||''});
 }
 // Only propose amount/date candidates after reserving all exact references.
 for(const r of result.filter(r=>r.status==='No exact match')){
  const candidates=(bookDay.get([r.date,r.direction,r.amount].join('|'))||[]).filter(b=>!used.has(b.doc+'|'+b.direction)&&!(rk(r)&&rk(b)&&rk(r)!==rk(b)));
  if(candidates.length===1){r.status='Possible same-date amount — verify';r.match=candidates[0].doc}else if(candidates.length>1)r.status='Multiple amount candidates — review';
 }
 const bookOnly=books.filter(b=>!used.has(b.doc+'|'+b.direction));
 const net=xs=>xs.reduce((s,x)=>s+(x.direction==='Credit'?x.amount:-x.amount),0);
 return {from,to,result,bookOnly,bookCount:books.length,matched:result.filter(r=>r.status.startsWith('Exact')).length,statementNet:net(rows),bookNet:net(books),difference:net(rows)-net(books),excluded:statement.length-rows.length,warnings:bank.warnings};
}
root.AerovexFinalAccounts={version:125,profitLoss,balanceSheet,csv,reconcile,bankBooks,category};
if(typeof document==='undefined'||typeof db==='undefined'||typeof show!=='function')return;
const $=id=>document.getElementById(id),table=(h,r)=>'<div class="axABScroll"><table><thead><tr>'+h.map(x=>'<th>'+E(x)+'</th>').join('')+'</tr></thead><tbody>'+r.map(a=>'<tr>'+a.map(x=>'<td>'+E(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const warn=w=>w.length?'<details class="axABWarn" open><summary>Review before relying on totals ('+w.length+')</summary><ul>'+w.map(x=>'<li>'+E(x)+'</li>').join('')+'</ul></details>':'';
const print=(title)=>root.axPrintSafe?.({html:'<article style="font:12px Arial"><h1>AEROVEX FILTRATION</h1><h2>'+E(title)+'</h2>'+$('axFAResult').innerHTML+'</article>',title,landscape:true});
const inputDate=(id,v)=>'<input type="date" id="'+id+'" value="'+E(v)+'">';
const val=id=>{const s=$(id).value;return s===''?null:P(s)};
function pl(){
 show('Profit & Loss — Final Accounts','<section class="axAB"><p>Auto from saved invoices and journals. Actual cost of goods sold requires verified inventory valuation. Values below affect this report only.</p><label>From '+inputDate('axFAFrom',fy(today()))+'</label> <label>To '+inputDate('axFATo',today())+'</label><p><label>Verified opening inventory ₹ <input id="axFAOpen" type="number" min="0" step="0.01" placeholder="Not confirmed"></label> <label>Verified closing inventory ₹ <input id="axFAClose" type="number" min="0" step="0.01" placeholder="Not confirmed"></label></p><button id="axFAPrint">Print A4</button><div id="axFAResult"></div></section>');
 const draw=()=>{try{
  const r=profitLoss(db,$('axFAFrom').value,$('axFATo').value,{opening:val('axFAOpen'),closing:val('axFAClose')});
  $('axFAResult').innerHTML='<p><b>Period: '+E(r.from)+' to '+E(r.to)+' · '+r.count+' source journals · PROVISIONAL</b></p>'+table(['Account','Amount'],[['Net sales (before GST)',M(r.sales)],['Purchases as booked (before GST)',M(r.purchases)],['Opening inventory',M(r.open)],['Closing inventory',M(r.close)],['Cost of goods sold',M(r.cogs)],['Gross profit',M(r.gross)],['Expenses as recorded',M(r.expense)],['Round-off net',M(r.round)],['Net profit / loss (provisional)',M(r.net)],['Sales less booked purchases & expenses (not profit)',M(r.bookMovement)]])+ '<details><summary>Source account breakdown</summary>'+table(['Account','Net credit / (debit)'],r.detail.map(x=>[x[0],M(x[1])]))+'</details>'+warn(r.warnings);
 }catch(e){$('axFAResult').textContent=e.message}};
 ['axFAFrom','axFATo','axFAOpen','axFAClose'].forEach(id=>$(id).oninput=draw);$('axFAPrint').onclick=()=>print('Profit & Loss — provisional');draw();
}
function bs(){
 show('Balance Sheet — Final Accounts','<section class="axAB"><p>Auto grouping from Trial Balance. Unknown balances are kept separate; book balances are not physical verification.</p><label>As of '+inputDate('axFATo',today())+'</label> <label>Verified closing inventory ₹ <input id="axFAClose" type="number" min="0" step="0.01" placeholder="Not confirmed"></label><button id="axFAPrint">Print A4</button><div id="axFAResult"></div></section>');
 const draw=()=>{try{const r=balanceSheet(db,$('axFATo').value,val('axFAClose'));
 const g=(k,title)=>'<h3>'+title+'</h3>'+table(['Account','Amount'],[...r.groups[k].map(x=>[x.account,M(x.amount)]),['TOTAL',M(r.totals[k])]]);
 $('axFAResult').innerHTML='<p><b>As of '+E(r.asOf)+' · '+E(r.opening?'Opening '+r.opening:'Verified opening missing')+' · PROVISIONAL</b></p>'+g('assets','Assets')+g('liabilities','Liabilities')+g('equity','Owner equity / provisional result')+g('review','Unclassified / clearing (signed debit)')+'<p><b>Ledger equation difference: '+M(r.difference)+'</b> · '+(r.balanced?'Included journals balance; not proof of completeness.':'Mismatch — review')+'</p>'+warn(r.warnings);
 }catch(e){$('axFAResult').textContent=e.message}};
 $('axFATo').oninput=draw;$('axFAClose').oninput=draw;$('axFAPrint').onclick=()=>print('Balance Sheet — provisional');draw();
}
function bank(){
 let rows=null;show('Bank Reconciliation — Automatic Match','<section class="axAB"><p>Import exported bank CSV (Date, Debit, Credit, optional Description and UTR; or Date, Type, Amount). No bank login, upload to server or automatic posting. Use one account statement at a time; ERP has a combined Bank/UPI ledger.</p><input id="axFAFile" type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values"><p><label>Statement from '+inputDate('axFAFrom','')+'</label> <label>To '+inputDate('axFATo','')+'</label></p><button id="axFAPrint">Print A4</button><div id="axFAResult">Upload a statement to compare recorded receipts, payments and expenses.</div></section>');
 const draw=()=>{if(!rows)return;try{const r=reconcile(db,rows,$('axFAFrom').value,$('axFATo').value);
 $('axFAResult').innerHTML='<p><b>'+E(r.from)+' to '+E(r.to)+' · '+r.result.length+' statement rows · '+r.bookCount+' ERP bank entries</b></p>'+table(['Statement net','ERP recorded net','Difference','Exact reference candidates'],[[M(r.statementNet),M(r.bookNet),M(r.difference),r.matched]])+'<p>Exact-reference candidates still require review. Same-day amount alone is not proof. '+r.excluded+' statement rows outside coverage. Net comparison is not a confirmed bank balance.</p>'+table(['Date','Narration','Direction','Amount','Bank reference','ERP voucher','Match'],r.result.map(x=>[x.date,x.desc,x.direction,M(x.amount),x.ref,x.match,x.status]))+'<h3>ERP entries without an exact match</h3>'+table(['Date','Voucher','Party','Direction','Amount','Reference'],r.bookOnly.map(x=>[x.date,x.doc,x.party,x.direction,M(x.amount),x.ref]))+warn(r.warnings);
 }catch(e){$('axFAResult').textContent=e.message}};
 $('axFAFile').onchange=async ev=>{rows=null;const f=ev.target.files?.[0],target=ev.target;if(!f)return;try{if(f.size>4000000)throw Error('Maximum file size 4 MB.');const parsed=csv(await f.text());if(!target.isConnected||target.files?.[0]!==f)return;rows=parsed;const ds=rows.map(x=>x.date).sort();$('axFAFrom').value=ds[0];$('axFATo').value=ds.at(-1);draw()}catch(e){rows=null;if($('axFAResult'))$('axFAResult').textContent='Import rejected: '+e.message}};
 $('axFAFrom').oninput=draw;$('axFATo').oninput=draw;$('axFAPrint').onclick=()=>print('Bank Reconciliation — review only');
}
const views={'Profit & Loss':pl,'Balance Sheet':bs,'Bank Reconciliation':bank};const old=root.openModule;
root.openModule=function(n){if(views[n])return views[n]();return old.apply(this,arguments)};
if(root.axAerovexReconciliation)root.axAerovexReconciliation.openBank=bank;
if($('axBankMatchOpen'))$('axBankMatchOpen').onclick=bank;
root.axFinalAccountsV125={open:n=>views[n]?.()};
})(typeof window!=='undefined'?window:globalThis);
