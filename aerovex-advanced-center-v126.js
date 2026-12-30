/* Aerovex V126 – advanced business centre; local Code39, exact master lookup,
 * source-derived MIS and separated workspaces. No ledger/stock writes.
 */
(function(root){
'use strict';
const S=v=>String(v??'').trim(),N=v=>S(v).toUpperCase(),E=v=>S(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const arr=(d,k)=>Array.isArray(d?.[k])?d[k]:[],active=x=>x&&!x.isDeleted&&!x.deleted&&!x.voided&&!x.archived&&!x.draft&&!['deleted','cancelled','canceled','void','voided','archived','draft','preview'].includes(S(x.status).toLowerCase());
const M=n=>n==null?'—':'₹'+(n/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const dt=v=>{const s=S(v);if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return '';const d=new Date(s+'T00:00:00Z');return isNaN(+d)||d.toISOString().slice(0,10)!==s?'':s};
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const patterns={
'0':'bsbSBsBsb','1':'BsbSbsbsB','2':'bsBSbsbsB','3':'BsBSbsbsb','4':'bsbSBsbsB','5':'BsbSBsbsb','6':'bsBSBsbsb','7':'bsbSbsBsB','8':'BsbSbsBsb','9':'bsBSbsBsb',
'A':'BsbsbSbsB','B':'bsBsbSbsB','C':'BsBsbSbsb','D':'bsbsBSbsB','E':'BsbsBSbsb','F':'bsBsBSbsb','G':'bsbsbSBsB','H':'BsbsbSBsb','I':'bsBsbSBsb','J':'bsbsBSBsb','K':'BsbsbsbSB','L':'bsBsbsbSB','M':'BsBsbsbSb','N':'bsbsBsbSB','O':'BsbsBsbSb','P':'bsBsBsbSb','Q':'bsbsbsBSB','R':'BsbsbsBSb','S':'bsBsbsBSb','T':'bsbsBsBSb','U':'BSbsbsbsB','V':'bSBsbsbsB','W':'BSBsbsbsb','X':'bSbsBsbsB','Y':'BSbsBsbsb','Z':'bSBsBsbsb','-':'bSbsbsBsB','.':'BSbsbsBsb',' ':'bSBsbsBsb','*':'bSbsBsBsb','$':'bSbSbSbsb','/':'bSbSbsbSb','+':'bSbsbSbSb','%':'bsbSbSbSb'};
function barcode(code){
 const s=S(code);if(!s||s.length>40||s.includes('*')||[...s].some(x=>!Object.hasOwn(patterns,x)))throw Error('Code39 supports uppercase A–Z, 0–9 and - . space $ / + %. Use the exact saved code.');
 let x=10,bars=[];for(const [i,c] of [...('*'+s+'*')].entries()){
  for(const el of patterns[c]){const w=el===el.toUpperCase()?3:1;if(el.toLowerCase()==='b')bars.push({x,w});x+=w}
  if(i<s.length+1)x++;
 }
 return {code:s,width:x+10,bars};
}
function svgBarcode(code){
 const b=barcode(code);return '<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Code39 '+E(b.code)+'" width="'+b.width*0.33+'mm" height="18mm" viewBox="0 0 '+b.width+' 54" style="max-width:100%;background:#fff;display:block;margin:auto"><rect width="'+b.width+'" height="54" fill="#fff"/>'+b.bars.map(r=>'<rect x="'+r.x+'" y="0" width="'+r.w+'" height="54" fill="#000"/>').join('')+'</svg>';
}
function catalog(d,masters=[]){
 const groups=new Map(),put=(code,row)=>{
  code=S(code);if(!code)return;const key=N(code);if(!groups.has(key))groups.set(key,[]);groups.get(key).push({...row,code});
 };
 for(const p of masters)put(p.code||p.productCode,{kind:'Product master',name:S(p.name||p.description),category:S(p.category),size:S(p.size),micron:S(p.micron),source:'Approved AFX master'});
 for(const p of arr(d,'products').filter(active)){
  const code=S(p.code||p.productCode);if(!code)continue;
  const duplicate=groups.get(N(code));if(duplicate?.some(r=>r.kind==='Product master'&&N(r.name)===N(p.name||p.description)))continue;
  put(code,{kind:'Product master',name:S(p.name||p.description),category:S(p.category),size:S(p.size),micron:S(p.micron),source:'Saved custom master'});
 }
 for(const r of arr(d,'store').filter(active))put(r.srl||r.serialNo,{kind:'Cloth SRL',name:S(r.cloth||r.quality),size:S(r.width),balance:r.balance,source:'Saved store record'});
 return [...groups].flatMap(([,rows])=>rows.map(r=>({...r,ambiguous:rows.length>1}))).sort((a,b)=>a.code.localeCompare(b.code));
}
function exactLookup(d,code,master=[]){return catalog(d,master).filter(x=>N(x.code)===N(code))}
function analytics(d,from,to,api=root.AerovexAutoBooks){
 if(!dt(from)||!dt(to)||from>to)throw Error('Select a valid period.');
 const j=api.autoJournal(d),byParty=new Map(),byMonth=new Map(),warnings=[...j.warnings];
 const rows=j.postings.filter(x=>x.date>=from&&x.date<=to),summary={sales:0,purchases:0,receipt:0,payment:0,expense:0,invoiceCount:0,purchaseCount:0};
 const add=(map,key,kind,value)=>{if(!map.has(key))map.set(key,{name:key,sales:0,purchases:0,receipt:0,payment:0,expense:0});map.get(key)[kind]+=value};
 for(const p of rows){
  let kind=p.kind==='purchase'?'purchases':p.kind,value=0;if(!['sales','purchases','receipt','payment','expense'].includes(kind))continue;
  if(kind==='sales')value=p.lines.filter(x=>x.account==='Sales'||x.account==='Sales — other recorded charges').reduce((s,x)=>s+x.credit-x.debit,0);
  else if(kind==='purchases')value=p.lines.filter(x=>x.account==='Purchase'||x.account==='Purchase — other recorded charges').reduce((s,x)=>s+x.debit-x.credit,0);
  else if(kind==='receipt'||kind==='payment'||kind==='expense')value=p.lines.filter(x=>x.account==='Cash'||x.account==='Bank / UPI (recorded)').reduce((s,x)=>s+Math.abs(x.debit-x.credit),0);
  summary[kind]+=value;if(kind==='sales')summary.invoiceCount++;if(kind==='purchases')summary.purchaseCount++;
  add(byParty,p.party||'Unspecified',kind,value);add(byMonth,p.date.slice(0,7),kind,value);
 }
 return {from,to,summary,parties:[...byParty.values()].sort((a,b)=>b.sales-a.sales||b.purchases-a.purchases),months:[...byMonth.values()].sort((a,b)=>a.name.localeCompare(b.name)),warnings};
}
// Status is a truthful capability register rather than a claim of complete Marg parity.
const coverage=[
 ['Sales & billing','Available','Quotation, sales order, invoice, challan, repeat quote, GST calculation; existing formats.','Sales Invoice'],
 ['Purchase & vendors','Available','Purchase order, supplier master, purchase bill, bill photo, rate records.','Purchase Management'],
 ['Financial accounts','Review','Automatic journal, trial balance, provisional P&L and balance sheet; opening/valuation required.','Profit & Loss'],
 ['Cash & banking','Review','Receipts, payments, expenses, CSV bank matching; direct bank feeds not connected.','Bank Reconciliation'],
 ['Credit control & ageing','Review','Invoice and party-level matching; credit terms/limit and allocation need verified values.','Credit Control'],
 ['Reorder planning','Review','Verified trading stock and roll balance; reorder settings and unknowns shown.','Auto Reorder'],
 ['Purchase document import','Review','Local import/draft workflow; check mapped items, tax and total before native save.','Purchase Import'],
 ['Returns & adjustment notes','Review','Original-document return calculation and draft; statutory posting requires review.','Returns / Credit Debit Notes'],
 ['GST and compliance','Review','Existing GST reports, readiness and reconciliation; no direct IRP/e-way/GST portal connection.','GST Readiness'],
 ['Product barcode / serial','Available','Code39 print and exact code/SRL lookup; internal labels, not GS1 assignment.','Barcode & Serial'],
 ['Product and party master','Available','Approved AFX codes, custom items, supplier/party records.','Product Master'],
 ['Sales analysis / MIS','Available','Period, month and party reports based on posted source records.','Advanced MIS'],
 ['Order CRM / follow-up','Available','Native quotation follow-up, pending and delivery tracking.','Quotation Follow-up'],
 ['Rate & margin','Review','Historical rate comparison and recorded cost; no guessed cost/actual profit.','Rate & Margin History'],
 ['Print & document exports','Available','PDF center, logos, invoice/challan, printable reports.','Print / PDF Center'],
 ['Business workspaces','Separated','Aerovex and CFM links; distinct sign-in, no account or stock merge.','Business Workspaces'],
 ['Audit trail','Review','Recorded changes only; old changes without history cannot be reconstructed.','Audit Trail'],
 ['Backup and security','Available','Existing authenticated ERP, backup and recovery tools.','Security & Backup'],
 ['Direct bank/payment integration','Setup needed','Bank API/merchant authorization, reconciliation rules and tested secure access.',''],
 ['E-invoice & E-way bill','Setup needed','GST portal/IRP access, applicability and verified account registration.',''],
 ['Multiple godowns / warehouse transfers','Review','Verified split opening, confirmed transfers and batch/expiry review; unknown external movements are held.','Warehouse & Transfers'],
 ['Multi-company shared login','Future','Requires company ownership, account authorization and isolated data access.',''],
 ['Manufacturing BOM / conversion','Review','Confirmed recipe and material demand planning; actual conversion/production posting remains native.','BOM & Material Planning'],
 ['Approval and employee roles','Review','Exception review and local review drafts; backend multi-user role enforcement not yet configured.','Approval & Exception Desk'],
 ['Discount / promotional schemes','Review','Verified party/product rate floor and discount limit; no automatic free-goods promotional scheme.','Pricing & Budget Control'],
 ['Consignment / replacement / claims','Review','Exact source-linked local drafts; actual physical stock and claim settlement remain separate.','Consignment & Claims'],
 ['Batch expiry / retail POS','Review','Warehouse batch/expiry review and exact internal barcode to native billing draft; pharmacy/retail-specific POS not connected.','Quick Barcode Billing'],
 ['ERP-to-ERP / online orders','Review','Validated order exchange CSV and editable native draft; no live counterpart integration.','Order Exchange'],
 ['Automated collection and sales reminders','Review','Create copy-ready payment reminder from reconciled records; no auto-send, channel authorization required.','Collection Reminder'],
 ['Advanced inventory valuation / budget','Review','Monthly budget vs booked actuals with confirmed settings; true valuation/capital needs verified data.','Pricing & Budget Control']
];
root.AerovexAdvancedCenter={version:127,barcode,svgBarcode,catalog,exactLookup,analytics,coverage:coverage.map(x=>x.slice())};
if(typeof document==='undefined'||typeof db==='undefined'||typeof show!=='function')return;
const $=id=>document.getElementById(id);
const table=(h,rows)=>'<div class="axABScroll"><table><thead><tr>'+h.map(x=>'<th>'+E(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+E(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const print=(title,html,landscape=false)=>root.axPrintSafe?.({title,html:'<article style="font:13px Arial;color:#132e29"><h2>AEROVEX FILTRATION</h2><h3>'+E(title)+'</h3>'+html+'</article>',landscape});
function openCenter(){
 show('Marg-style Advanced ERP Center','<section class="axAB"><p>All advanced workstreams in one place. Green = usable; review = partial or verified data needed; future/setup = not live. No paid portal or bank connection has been added.</p><input id="axACFind" type="search" placeholder="Search every feature"><select id="axACFilter"><option value="">All features</option><option>Available</option><option>Review</option><option>Separated</option><option>Setup needed</option><option>Future</option></select><button id="axACPrint">Print feature register</button><div id="axACResult"></div></section>');
 const draw=()=>{const q=N($('axACFind').value),f=$('axACFilter').value,rows=coverage.filter(r=>(!q||N(r.join(' ')).includes(q))&&(!f||r[1]===f));const body=$('axACResult');body.replaceChildren();
 for(const r of rows){const card=document.createElement('div');card.style.cssText='border:1px solid #cfe5d8;border-radius:9px;padding:9px;margin:7px 0;background:#fff';const h=document.createElement('b');h.textContent=r[0];const tag=document.createElement('span');tag.style.cssText='float:right;font-size:11px;font-weight:700;color:'+(r[1]==='Available'?'#12733d':r[1]==='Review'?'#966100':'#627279');tag.textContent=r[1];const p=document.createElement('p');p.textContent=r[2];card.append(h,tag,p);
 if(r[3]){const b=document.createElement('button');b.type='button';b.textContent='Open';b.onclick=()=>root.openModule(r[3]);card.append(b)}body.append(card)}
 };
 $('axACFind').oninput=draw;$('axACFilter').onchange=draw;$('axACPrint').onclick=()=>print('Advanced feature register',table(['Capability','Status','Coverage'],coverage.map(r=>r.slice(0,3))),true);draw();
}
function openBarcode(){
 const masters=root.axAFXCodeMaster?.rows||[];
 show('Barcode & Serial Lookup','<section class="axAB"><p>Search or scan with a keyboard-style scanner. Exact saved codes only. Internal Code39, not a new GS1 identifier; no purchase, stock or billing entry is posted.</p><input id="axBCQ" type="search" placeholder="AFX product code, cloth SRL, product name"><button id="axBCPrint" disabled>Print label</button><div id="axBCResult"></div></section>');
 let selected=null;
 const draw=()=>{selected=null;$('axBCPrint').disabled=true;const q=N($('axBCQ').value),all=catalog(db,masters),exact=all.filter(x=>N(x.code)===q),rs=exact.length?exact:all.filter(x=>!q||N([x.code,x.name,x.kind,x.size].join(' ')).includes(q));const target=$('axBCResult');
 target.innerHTML='<p>'+rs.length+' result(s)'+(exact.length===1?' · Exact match':'')+'</p>';
 for(const r of rs.slice(0,100)){const b=document.createElement('button');b.type='button';b.style.cssText='display:block;text-align:left;width:100%;margin:5px 0;padding:8px';b.textContent=r.code+' · '+r.name+(r.ambiguous?' · DUPLICATE — review':'')+(r.kind==='Cloth SRL'?' · saved '+(r.balance??'unknown')+' MTR':'');b.disabled=r.ambiguous;b.onclick=()=>pick(r);target.append(b)}
 if(exact.length===1&&!exact[0].ambiguous)pick(exact[0]);
 };
 const pick=r=>{try{const svg=svgBarcode(r.code);const old=$('axBCLabel');if(old)old.remove();const x=document.createElement('div');x.id='axBCLabel';x.style.cssText='border:1px solid #ccc;padding:12px;text-align:center;background:white;color:black;margin:12px 0';x.innerHTML='<b>AEROVEX FILTRATION</b><p>'+E(r.name)+'</p>'+svg+'<p>'+E(r.code)+'</p><small>'+E(r.kind)+' · '+E(r.size||'')+'</small>';$('axBCResult').prepend(x);selected=r;$('axBCPrint').disabled=false}catch(e){selected=null;$('axBCPrint').disabled=true;$('axBCResult').prepend(document.createTextNode(e.message))}};
 $('axBCQ').oninput=draw;$('axBCPrint').onclick=()=>{if(selected)print('Internal barcode label',$('axBCLabel').outerHTML)};draw();
}
function openMIS(){
 const t=today();show('Advanced MIS — Business Reports','<section class="axAB"><p>Source-derived turnover before GST and recorded cash/bank movements. No margin or closing balance is guessed.</p><label>From <input id="axMISFrom" type="date" value="'+E(t.slice(0,7)+'-01')+'"></label> <label>To <input id="axMISTo" type="date" value="'+E(t)+'"></label><button id="axMISPrint">Print A4</button><div id="axMISResult"></div></section>');
 const draw=()=>{try{const r=analytics(db,$('axMISFrom').value,$('axMISTo').value),s=r.summary,fmt=x=>[x.name,M(x.sales),M(x.purchases),M(x.receipt),M(x.payment),M(x.expense)],hdr=['Party / month','Sales basic','Purchases basic','Receipts','Payments','Expenses'];
 $('axMISResult').innerHTML='<p><b>'+E(r.from)+' to '+E(r.to)+' · '+s.invoiceCount+' invoices · '+s.purchaseCount+' purchases</b></p>'+table(hdr,[fmt({name:'TOTAL',...s})])+'<h3>Party / expense head</h3>'+table(hdr,r.parties.map(fmt))+'<h3>Month-wise movement</h3>'+table(hdr,r.months.map(fmt))+(r.warnings.length?'<details class="axABWarn"><summary>Source exclusions / review</summary><ul>'+r.warnings.map(x=>'<li>'+E(x)+'</li>').join('')+'</ul></details>':'');
 }catch(e){$('axMISResult').textContent=e.message}};
 $('axMISFrom').oninput=draw;$('axMISTo').oninput=draw;$('axMISPrint').onclick=()=>print('Advanced MIS',$('axMISResult').innerHTML,true);draw();
}
function openWorkspaces(){show('Business Workspaces — separated records','<section class="axAB"><p>Switch business workspaces without merging their data. Each retains its own login, records, stock and security.</p><div style="padding:14px;border:1px solid #b8d9c7;margin:10px;border-radius:10px"><b>🟢 AEROVEX FILTRATION</b><p>Current ERP · sales, purchase, finance</p><button id="axWSHome">Current dashboard</button></div><div style="padding:14px;border:1px solid #b8c9df;margin:10px;border-radius:10px"><b>🔵 CFM Plant ERP</b><p>Separate factory system · work order, cutting, dispatch</p><a rel="noopener noreferrer" target="_blank" href="https://chetan16ca-beep.github.io/cfm-plant-tracker/">Open CFM ERP</a></div><p>Additional workspaces require verified URLs and access. There is no shared login or stock transfer between companies.</p></section>');$('axWSHome').onclick=()=>{if(typeof closeModal==='function')closeModal();document.getElementById('axBusinessDesk123')?.scrollIntoView({behavior:'smooth'})}}
const views={'Advanced ERP Center':openCenter,'Barcode & Serial':openBarcode,'Advanced MIS':openMIS,'Business Workspaces':openWorkspaces},old=root.openModule;
root.openModule=function(name){return views[name]?views[name]():old.apply(this,arguments)};
})(typeof window!=='undefined'?window:globalThis);
