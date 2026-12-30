/* Aerovex Business Desk V123: integrated transaction navigation and read-only registers.
 * Existing invoices, purchase entries, vouchers, stock, GST and Cloud methods remain authoritative.
 * No duplicate posting, no invented opening inventory, no tax filing, no external API.
 */
(function(root){
'use strict';
const S=v=>String(v??'').trim(),norm=v=>S(v).toLowerCase().replace(/\s+/g,' '),E=v=>S(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const list=(d,k)=>Array.isArray(d?.[k])?d[k]:[],round=v=>Math.round((v+Number.EPSILON)*100)/100;
const N=v=>v==null||S(v)===''?null:Number.isFinite(Number(S(v).replace(/,/g,'')))?Number(S(v).replace(/,/g,'')):null;
const active=x=>!!x&&!x.isDeleted&&!x.deleted&&!x.voided&&!x.archived&&!x.draft&&!['deleted','cancelled','canceled','void','voided','draft','archived','preview'].includes(norm(x.status));
const party=x=>S(x?.party||x?.supplierName||x?.customerName||x?.accountName||x?.name);
const date=x=>{
 const raw=S(x?.date||x?.invoiceDate||x?.billDate||x?.documentDate||x?.voucherDate);
 if(/^\d{4}-\d{2}-\d{2}(?:$|T| )/.test(raw))return raw.slice(0,10);
 const m=raw.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);return m?m[3]+'-'+m[2]+'-'+m[1]:'';
};
const ref=(x,k)=>S(
 ['receipts','payments','expenses'].includes(k)?x?.no||x?.receiptNo||x?.paymentNo||x?.voucherNo||x?.documentNo||x?.id||x?.ref:
 k==='purchases'?x?.documentNo||x?.invoiceNo||x?.no||x?.supplierBillNo||x?.supplierInvoiceNo||x?.supplierInvoice||x?.billNo||x?.ref:
 x?.documentNo||x?.invoiceNo||x?.challanNo||x?.quotationNo||x?.no||x?.ref||x?.id);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const money=n=>n==null?'—':'₹'+Number(n).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const qtyFmt=n=>n==null?'—':Number(n).toLocaleString('en-IN',{maximumFractionDigits:3});
const categories=[
 ['Sales',[['Quotation','Quotation'],['Sales Order / PO','Sales Order / PO'],['Delivery Challan','Delivery Challan'],['Sales Invoice','Sales Invoice'],['Sales Billing Flow','Sales Billing Flow'],['Quotation Follow-up','Quotation Follow-up'],['Credit Control','Credit Control'],['Returns / Credit Debit Notes','Returns / Credit Debit Notes'],['Quick Barcode Billing','Quick Barcode Billing'],['Collection Reminder','Collection Reminder'],['Order Exchange','Order Exchange']]],
 ['Purchase',[['Purchase Order','Purchase Order'],['Purchase Bill','Purchase'],['Purchase Bill Photo','Purchase Bill Photo'],['Purchase Management','Purchase Management'],['Supplier Master','Supplier Master'],['Purchase Import','Purchase Import'],['Auto Reorder','Auto Reorder'],['Order Exchange','Order Exchange'],['Consignment & Claims','Consignment & Claims']]],
 ['Stock',[['Stock Ledger','Stock Ledger'],['Trading Stock Movement','@movement'],['Store / SRL','Store / SRL'],['Product Master','Product Master'],['Pending Orders','@pending'],['Dispatch Tracking','Dispatch Tracking'],['Auto Reorder','Auto Reorder'],['Barcode & Serial','Barcode & Serial'],['Warehouse & Transfers','Warehouse & Transfers'],['BOM & Material Planning','BOM & Material Planning']]],
 ['Accounts',[['Automatic Journal','Automatic Journal'],['Trial Balance','Trial Balance'],['Profit & Loss','Profit & Loss'],['Balance Sheet','Balance Sheet'],['Receipt','Receipt'],['Payment','Payment'],['Party Ledger','Party Ledger'],['Payment & Outstanding','Payment & Outstanding'],['Cash / Bank','Cash / Bank'],['Expenses','Expenses'],['Bank Reconciliation','@bank'],['Credit Control','Credit Control'],['Returns / Credit Debit Notes','Returns / Credit Debit Notes'],['Pricing & Budget Control','Pricing & Budget Control'],['Collection Reminder','Collection Reminder']]],
 ['GST / Reports',[['GST & CA Accounting','GST & CA Accounting'],['Finance Dashboard','Finance Dashboard'],['Day Book','@daybook'],['Voucher Register','Voucher Register'],['Rate & Margin History','Rate & Margin History'],['Print / PDF Center','Print / PDF Center'],['Sales Analytics','Sales Analytics'],['Advanced MIS','Advanced MIS'],['GST Readiness','GST Readiness'],['Audit Trail','Audit Trail'],['Approval & Exception Desk','Approval & Exception Desk']]],
 ['Masters / Settings',[['Opening Balance Setup','Opening Balance Setup'],['Party Master','Party Master'],['Supplier Master','Supplier Master'],['Product Master','Product Master'],['Security & Backup','Security & Backup'],['Commission & Profit','Commission & Profit'],['Business Workspaces','Business Workspaces'],['Audit Trail','Audit Trail']]],
 ['Advanced',[['Advanced ERP Center','Advanced ERP Center'],['Credit Control','Credit Control'],['Auto Reorder','Auto Reorder'],['Purchase Import','Purchase Import'],['Returns / Credit Debit Notes','Returns / Credit Debit Notes'],['GST Readiness','GST Readiness'],['Barcode & Serial','Barcode & Serial'],['Audit Trail','Audit Trail'],['Advanced MIS','Advanced MIS'],['Business Workspaces','Business Workspaces'],['Warehouse & Transfers','Warehouse & Transfers'],['BOM & Material Planning','BOM & Material Planning'],['Consignment & Claims','Consignment & Claims'],['Pricing & Budget Control','Pricing & Budget Control'],['Order Exchange','Order Exchange'],['Approval & Exception Desk','Approval & Exception Desk'],['Quick Barcode Billing','Quick Barcode Billing'],['Collection Reminder','Collection Reminder']]]
];
const defs={invoices:'Sales Invoice',purchases:'Purchase Bill',receipts:'Receipt',payments:'Payment',expenses:'Expense',challans:'Delivery Challan',salesOrders:'Sales Order',quotations:'Quotation',purchaseOrders:'Purchase Order'};
function unique(d,k){
 const all=list(d,k).map((row,index)=>({row,index})).filter(x=>active(x.row));
 const groups=new Map(),warnings=[],rows=[];
 for(const o of all){
  const id=ref(o.row,k);
  if(!id){warnings.push(defs[k]+': missing reference');continue}
  const key=(k==='purchases'?norm(party(o.row))+'|':'')+norm(id);
  if(!groups.has(key))groups.set(key,[]);groups.get(key).push(o);
 }
 for(const a of groups.values()){
  if(a.length===1)rows.push(a[0]);else warnings.push(defs[k]+': duplicate '+ref(a[0].row,k)+' (excluded)');
 }
 if(k==='purchases'){
  const vendorBills=new Map();
  for(const r of rows){const no=S(r.row.supplierInvoice||r.row.supplierBillNo||r.row.supplierInvoiceNo);if(!no||!party(r.row))continue;const id=norm(party(r.row))+'|'+norm(no);if(!vendorBills.has(id))vendorBills.set(id,[]);vendorBills.get(id).push(r)}
  for(const group of vendorBills.values())if(group.length>1){warnings.push('Purchase Bill: duplicate supplier invoice '+S(group[0].row.supplierInvoice||group[0].row.supplierBillNo||group[0].row.supplierInvoiceNo)+' (excluded)');for(const r of group)rows.splice(rows.indexOf(r),1)}
 }
 return {rows,warnings};
}
function amount(x,k){
 if(['receipts','payments','expenses'].includes(k))return N(x.amount);
 const explicit=N(x.total??x.grandTotal??x.invoiceTotal);
 if(explicit!==null)return explicit;
 const t=N(x.taxable),g=N(x.gst??x.gstAmount);
 if(t!==null&&g!==null)return round(t+g);
 return k==='purchases'?N(x.amount):null;
}
function dayBook(d,day=''){
 const rows=[],warnings=[];
 for(const k of ['invoices','purchases','receipts','payments','expenses']){
  const u=unique(d,k);warnings.push(...u.warnings);
  for(const o of u.rows){
   const x=o.row,dt=date(x);
   if(day&&dt!==day){if(!dt)warnings.push(defs[k]+' '+ref(x,k)+': date not recorded');continue}
   const n=amount(x,k);if(n===null||n<0)warnings.push(defs[k]+' '+ref(x,k)+': amount not verified');
   rows.push({type:defs[k],key:k,ref:ref(x,k),party:party(x),date:dt,amount:n!==null&&n>=0?n:null});
  }
 }
 rows.sort((a,b)=>b.date.localeCompare(a.date)||a.type.localeCompare(b.type)||a.ref.localeCompare(b.ref));
 const totals={};
 for(const k of ['invoices','purchases','receipts','payments','expenses']){
  const m=rows.filter(r=>r.key===k);totals[k]={count:m.length,amount:m.some(r=>r.amount===null)?null:round(m.reduce((z,r)=>z+r.amount,0))};
 }
 return {rows,totals,warnings:[...new Set(warnings)]};
}
function movement(d){
 const warnings=[],items=new Map(),events=[],docs={};
 for(const k of ['purchases','challans','invoices']){docs[k]=unique(d,k);warnings.push(...docs[k].warnings)}
 function add(x,k,column){
  if(!Array.isArray(x.items)||!x.items.length){warnings.push(defs[k]+' '+ref(x,k)+': no item quantity recorded');return}
  for(const l of x.items){
   const desc=S(l.description||l.productName||l.name),unit=S(l.unit),q=N(l.qty??l.quantity);
   if(!desc||!unit||q===null||q<=0){warnings.push(defs[k]+' '+ref(x,k)+': incomplete item specification / quantity');continue}
   const moc=S(l.moc),micron=S(l.micron),size=S(l.size),hsn=S(l.hsn),key=[desc,moc,micron,size,hsn,unit].map(norm).join('|');
   const e=items.get(key)||{description:desc,moc,micron,size,hsn,unit,inward:0,challanOut:0,directBilled:0};
   e[column]=round(e[column]+q);items.set(key,e);events.push({key,description:desc,moc,micron,size,hsn,unit,date:date(x),ref:ref(x,k),party:party(x),kind:column,qty:q});if(!date(x))warnings.push(defs[k]+' '+ref(x,k)+': movement date not recorded');
  }
 }
 for(const {row:x} of docs.purchases.rows)add(x,'purchases','inward');
 for(const {row:x} of docs.challans.rows)add(x,'challans','challanOut');
 const allChallans=list(d,'challans').filter(active),verifiedChallans=docs.challans.rows.map(o=>o.row);
 for(const {row:x} of docs.invoices.rows){
  // Invoices generated from a delivery challan must never issue physical stock twice.
  const source=S(x.sourceChallan);
  if(source||Number.isInteger(x.sourceChallanIndex)){
   const matches=source?verifiedChallans.filter(c=>norm(ref(c,'challans'))===norm(source)&&norm(party(c))===norm(party(x))):
    verifiedChallans.filter(c=>list(d,'challans').indexOf(c)===x.sourceChallanIndex&&norm(party(c))===norm(party(x)));
   if(matches.length!==1)warnings.push('Invoice '+ref(x,'invoices')+': linked challan not uniquely verified; excluded');
   continue;
  }
  const so=S(x.sourceSalesOrder);
  const sameItem=(a,b)=>[a.description||a.productName||a.name,a.moc,a.micron,a.size,a.hsn,a.unit].map(norm).join('|')===[b.description||b.productName||b.name,b.moc,b.micron,b.size,b.hsn,b.unit].map(norm).join('|');
  const possible=allChallans.some(c=>norm(party(c))===norm(party(x))&&(
   so&&norm(c.sourceSalesOrder)===norm(so)||!so&&S(x.ref)&&norm(ref(c,'challans'))===norm(x.ref)||
   (!so||!S(c.sourceSalesOrder))&&Array.isArray(x.items)&&Array.isArray(c.items)&&x.items.some(a=>c.items.some(b=>sameItem(a,b)))
  ));
  if(possible){warnings.push('Invoice '+ref(x,'invoices')+': possible challan overlap, excluded');continue}
  // A direct invoice is billing evidence, not proof of physical dispatch.
  add(x,'invoices','directBilled');
 }
 return {rows:[...items.values()].map(x=>({...x,netBooked:round(x.inward-x.challanOut-x.directBilled)})).sort((a,b)=>a.description.localeCompare(b.description)),events:events.sort((a,b)=>a.date.localeCompare(b.date)||a.ref.localeCompare(b.ref)),warnings:[...new Set(warnings)]};
}
function overview(d,day=today(),smart=root.AerovexSmartSales){
 const m=day.slice(0,7),sales=unique(d,'invoices'),purchases=unique(d,'purchases');
 function monthly(rows,k){const x=rows.rows.filter(o=>date(o.row).startsWith(m));return rows.warnings.length||x.some(o=>amount(o.row,k)===null||amount(o.row,k)<0)?null:round(x.reduce((sum,o)=>sum+amount(o.row,k),0))}
 let s=null;try{s=smart?.snapshot?.(d,day)}catch(_){}
 const outstanding=s?.outstanding;
 // Outstanding uses existing invoice-less-receipt view and is labelled accordingly.
 const receivable=Array.isArray(outstanding)&&!outstanding.some(x=>x.balance===null)?round(outstanding.reduce((z,x)=>z+x.balance,0)):null;
 return {sales:monthly(sales,'invoices'),purchase:monthly(purchases,'purchases'),receivable,orderPending:s?.pending?.length??null,followups:s?.followups?.length??null,openRolls:list(d,'store').filter(x=>active(x)&&N(x.balance)>0).length};
}
root.AerovexBusinessDesk={version:'123',unique,dayBook,movement,overview,categories};
if(typeof document==='undefined'||typeof db==='undefined'||typeof show!=='function')return;
const $=id=>document.getElementById(id),id='axBusinessDesk123';
let group='Sales';
function table(headers,rows){return '<div class="axBDScroll"><table><thead><tr>'+headers.map(v=>'<th>'+E(v)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+E(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'}
function notes(xs){return xs.length?'<details class="axBDNotes"><summary>Review notes ('+xs.length+')</summary><ul>'+xs.map(s=>'<li>'+E(s)+'</li>').join('')+'</ul></details>':''}
function print(html,title){
 if(typeof root.axPrintSafe!=='function')return alert('Print module unavailable; reload ERP.');
 return root.axPrintSafe({html:'<article style="font:12px Arial;color:#173d31"><h1>AEROVEX FILTRATION</h1><h2>'+E(title)+'</h2>'+html+'</article>',title,landscape:true});
}
function openDayBook(){
 const draw=day=>{
  const x=dayBook(db,day),body=table(['Date','Transaction','Reference','Party / Head','Amount'],x.rows.map(r=>[r.date||'Not recorded',r.type,r.ref,r.party||'—',money(r.amount)]))+notes(x.warnings);
  $('axBDDayRows').innerHTML='<div class="axBDKpis">'+Object.entries(x.totals).map(([k,v])=>'<div><small>'+E(defs[k])+' ('+v.count+')</small><strong>'+money(v.amount)+'</strong></div>').join('')+'</div>'+body;
  $('axBDDayPrint').onclick=()=>print('<p>Date: '+E(day||'All dates')+'</p>'+$('axBDDayRows').innerHTML,'Day Book');
 };
 show('Day Book — Saved Transactions','<div class="axBDReport"><label>Work date <input type="date" id="axBDDate" value="'+E(today())+'"></label> <button type="button" id="axBDAll">All dates</button> <button type="button" id="axBDDayPrint">Print A4</button><div id="axBDDayRows"></div><p>Original document records only. Duplicate or incomplete references are flagged. No accounting postings.</p></div>');
 $('axBDDate').onchange=()=>draw($('axBDDate').value);$('axBDAll').onclick=()=>{$('axBDDate').value='';draw('')};draw(today());
}
function openMovement(){
 const x=movement(db);
 show('Trading Stock Movement — Recorded Documents','<div class="axBDReport"><p>Purchase bill quantity = booked IN. Saved challan = recorded OUT. Direct invoices shown separately; linked invoice is not counted twice.</p><label>Search product / specification <input type="search" id="axBDMovSearch" placeholder="Cartridge / micron / size"></label> <button type="button" id="axBDMovPrint">Print A4</button><div id="axBDMovRows"></div><p><b>Net booked movement is not physical closing stock.</b> Opening quantity and unrecorded movements are not assumed.</p>'+notes(x.warnings)+'</div>');
 const draw=()=>{
  const q=norm($('axBDMovSearch').value);const rows=x.rows.filter(r=>norm([r.description,r.moc,r.size,r.micron,r.hsn,r.unit].join(' ')).includes(q));
  $('axBDMovRows').innerHTML=table(['Product / spec','Unit','Purchase IN','Challan OUT','Direct billed','Net booked'],rows.map(r=>[[r.description,r.moc,r.micron,r.size,r.hsn].filter(Boolean).join(' · '),r.unit,qtyFmt(r.inward),qtyFmt(r.challanOut),qtyFmt(r.directBilled),qtyFmt(r.netBooked)]));
 };
 $('axBDMovSearch').oninput=draw;$('axBDMovPrint').onclick=()=>print('<p>Booked movement only; physical opening/closing not verified.</p>'+$('axBDMovRows').innerHTML+notes(x.warnings),'Trading Stock Movement');draw();
}
function openPending(){
 const s=root.AerovexSmartSales?.snapshot?.(db,today());
 if(!s)return alert('Pending order module unavailable. Reload ERP.');
 show('Pending Sales Orders','<div class="axBDReport">'+table(['Party','Order','Item / Qty','Status'],s.pending.flatMap(o=>o.rows.length?o.rows.map(r=>[o.party,o.no,r.description+' · '+qtyFmt(r.qty)+' '+r.unit,o.problem?'Review':'Pending']):[[o.party,o.no,'—','Review']]))+'<p>Saved Sales Order and linked challan records. Unverified document links remain Review.</p></div>');
}
function action(route){
 if(route==='@daybook')return openDayBook();
 if(route==='@movement')return openMovement();
 if(route==='@pending')return openPending();
 if(route==='@bank')return root.axAerovexReconciliation?.openBank?.()??undefined;
 if(typeof root.openModule==='function')return root.openModule(route);
 alert('ERP module not ready. Refresh ERP.');
}
function buttons(){
 const box=$('axBDCommands'),q=norm($('axBDFind').value);
 const choices=q?categories.flatMap(([g,arr])=>arr.filter(([name,route])=>norm(g+' '+name+' '+route).includes(q))):categories.find(([g])=>g===group)[1];
 const uniqueChoices=[...new Map(choices.map(a=>[a[1],a])).values()];
 box.replaceChildren(...uniqueChoices.map(([name,route])=>{const b=document.createElement('button');b.type='button';b.textContent=name;b.onclick=()=>action(route);return b}));
 if(!uniqueChoices.length)box.textContent='No matching module.';
}
function update(){
 const p=$(id);if(!p)return;
 const v=overview(db),metrics=[['MONTH SALES',money(v.sales),'Sales Invoice'],['MONTH PURCHASE',money(v.purchase),'Purchase'],['CUSTOMER DUE*',money(v.receivable),'Payment & Outstanding'],['ORDER PENDING',qtyFmt(v.orderPending),'@pending'],['FOLLOW-UP',qtyFmt(v.followups),'Quotation Follow-up'],['OPEN SRL',qtyFmt(v.openRolls),'Store / SRL']];
 const grid=$('axBDMetrics');grid.replaceChildren(...metrics.map(([label,value,route])=>{const b=document.createElement('button');b.type='button';const a=document.createElement('small'),c=document.createElement('strong');a.textContent=label;c.textContent=value;b.append(a,c);b.onclick=()=>action(route);return b}));
}
function mount(){
 if($(id)){update();return}
 const main=document.querySelector('main');if(!main)return;
 const p=document.createElement('section');p.id=id;p.className='panel';p.innerHTML='<div class="axBDHeader"><div><small>🟢 AEROVEX BUSINESS DESK</small><h2>One business. One desk.</h2><p>Sales · Purchase · Stock · Accounts</p></div><div><button id="axBDAdvance" type="button">Advanced ERP</button> <button id="axBDRefresh" type="button">Refresh</button></div></div><div id="axBDMetrics" class="axBDKpis"></div><p class="axBDSub">* Invoice less receipts. Check the party ledger for adjustments. Month totals include GST. — means review / unavailable.</p><div id="axBDTabs" role="group" aria-label="Business modules"></div><input id="axBDFind" type="search" placeholder="Find module: invoice, stock, ledger…" aria-label="Search ERP modules"><div id="axBDCommands"></div>';
 const hero=main.querySelector('.hero');if(hero)hero.after(p);else main.prepend(p);
 const tabs=$('axBDTabs');for(const [g] of categories){const b=document.createElement('button');b.type='button';b.textContent=g;b.setAttribute('aria-pressed',String(g===group));b.onclick=()=>{group=g;$('axBDFind').value='';for(const t of tabs.children)t.setAttribute('aria-pressed',String(t===b));buttons()};tabs.append(b)}
 $('axBDFind').oninput=buttons;$('axBDAdvance').onclick=()=>root.openModule('Advanced ERP Center');$('axBDRefresh').onclick=update;buttons();update();
}
const css=document.createElement('style');css.textContent='#axBusinessDesk123{border:1px solid #bfdacf;border-radius:14px;overflow:hidden;background:#f8fdfb;color:#183f32;padding:12px;box-shadow:0 6px 16px #194f3210}.axBDHeader{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;background:#13483a;color:white;padding:14px;border-radius:10px}.axBDHeader h2{color:white!important;margin:3px 0;font:800 22px system-ui}.axBDHeader small{font:800 10px system-ui;letter-spacing:1px;color:#bbefd8}.axBDHeader p{margin:3px 0;color:#daf4e7;font-size:12px}.axBDHeader>div:last-child{display:flex;gap:5px;flex-wrap:wrap}.axBDHeader button{white-space:nowrap;background:#e6f7ed;color:#164a36;border:0;border-radius:7px;padding:8px;font-weight:750}.axBDKpis{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin:10px 0}.axBDKpis>button,.axBDKpis>div{min-width:0;padding:10px 7px;background:white;border:1px solid #c4dbd0;border-radius:9px;text-align:left;color:#174635}.axBDKpis small{display:block;font-size:9px;font-weight:800;color:#577268;white-space:normal}.axBDKpis strong{font:800 15px system-ui;display:block;margin-top:5px;overflow-wrap:anywhere}.axBDSub{font:11px system-ui;color:#506c5f;margin:5px 0 10px}#axBDTabs{display:flex;gap:5px;flex-wrap:wrap}#axBDTabs button{padding:7px 8px;min-height:36px;background:#eef6f1;color:#204936;border:1px solid #c5ddd0;border-radius:7px;font:700 11px system-ui}#axBDTabs button[aria-pressed=true]{background:#158655;color:white;border-color:#158655}#axBDFind{width:100%;box-sizing:border-box;padding:10px;margin:10px 0;border:1px solid #bad8c9;border-radius:7px}#axBDCommands{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}#axBDCommands button{border:1px solid #c6ddd2;color:#184b38;background:white;border-radius:7px;min-height:44px;text-align:left;padding:8px;font:700 12px system-ui}.axBDScroll{overflow:auto;max-height:65vh}.axBDScroll table{width:100%;min-width:600px;border-collapse:collapse;font:12px Arial}.axBDScroll th,.axBDScroll td{border:1px solid #c5dbd1;padding:7px;vertical-align:top}.axBDScroll th{background:#e5f5ec;position:sticky;top:0}.axBDReport>p{font:12px Arial;color:#48695a}.axBDNotes{color:#8b4c13;padding:8px 0;font-size:12px}@media(min-width:900px){.axBDKpis{grid-template-columns:repeat(6,minmax(0,1fr))}.axBDKpis strong{font-size:20px}#axBDCommands{grid-template-columns:repeat(4,minmax(0,1fr))}}';
document.head.append(css);
const prior=root.render;if(typeof prior==='function')root.render=function(){const r=prior.apply(this,arguments);try{mount()}catch(e){console.warn('Business Desk:',e.message)}return r};
root.addEventListener('focus',mount);root.addEventListener('ax-aerovex-owner-ready',mount);root.addEventListener('storage',e=>{if(e.key==='aerovex-erp-data-v1')mount()});
try{mount()}catch(e){console.warn('Business Desk:',e.message)}
})(typeof window==='undefined'?globalThis:window);
