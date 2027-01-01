/* Aerovex V129 — order/dispatch/invoice control. Read-only register; confirmed,
   append-only, cloud-CAS conversions. No historical record changes. */
(function(root){
'use strict';
const S=x=>String(x??'').trim(), N=x=>x===null||x===undefined||S(x)===''?NaN:Number(x), U=x=>S(x).toUpperCase().replace(/\s+/g,' '), A=(d,k)=>Array.isArray(d?.[k])?d[k]:[], L=x=>A(x,'items');
const eps=1e-6, round=x=>Math.round((x+Number.EPSILON)*1e6)/1e6, clone=x=>JSON.parse(JSON.stringify(x));
const no=x=>S(x?.documentNo||x?.orderNo||x?.challanNo||x?.invoiceNo||x?.no), party=x=>U(x?.party||x?.billToName);
const voided=x=>!!(x?.voided||x?.cancelled||x?.deleted||['VOID','VOIDED','CANCELLED','CANCELED','DELETED'].includes(U(x?.status)));
const active=x=>!!x&&!voided(x), closed=x=>['CLOSED','COMPLETED','DELIVERED','DISPATCHED'].includes(U(x?.status));
const spec=x=>[x?.description,x?.moc,x?.micron,x?.size,x?.hsn,x?.unit].map(U).join('|');
const batch=x=>S(x?.batchNo||x?.batchNumber||x?.batch||x?.lotNo||x?.lotNumber||x?.lot);
const same=(a,b)=>spec(a)===spec(b)&&(!S(a.productCode)||!S(b.productCode)||U(a.productCode)===U(b.productCode))&&(!S(a.itemNo)||!S(b.itemNo)||U(a.itemNo)===U(b.itemNo))&&(!S(a.customerClothCode)||!S(b.customerClothCode)||U(a.customerClothCode)===U(b.customerClothCode))&&(!batch(a)||!batch(b)||batch(a)===batch(b));
function unique(d,key,num){const matches=A(d,key).filter(x=>U(no(x))===U(num));return matches.length===1&&active(matches[0])?matches[0]:null}
function link(doc,source,kind,index){const field=kind==='order'?'sourceSalesOrder':'sourceChallan';return S(doc[field])?U(doc[field])===U(no(source)):Number.isInteger(doc[field+'Index'])&&doc[field+'Index']===index}
function relatedAmbiguous(doc,src,kind){const field=kind==='order'?'sourceSalesOrder':'sourceChallan';if(S(doc[field])||Number.isInteger(doc[field+'Index']))return false;if(kind==='challan')return U(doc.ref)===U(no(src))||U(doc.ref).startsWith(U(no(src))+' /');return party(doc)===party(src)&&L(doc).some(l=>L(src).some(s=>same(l,s)))}
function consume(data,src,kind) {
 const sKey=kind==='order'?'salesOrders':'challans',dKey=kind==='order'?'challans':'invoices',index=A(data,sKey).indexOf(src),orig=L(src),used=orig.map(()=>0),errors=[],docs=[];
 if(!src||!no(src)||!party(src)||index<0||unique(data,sKey,no(src))!==src)errors.push('Source missing, cancelled or duplicate number');
 if(!orig.length||orig.some(x=>!S(x.description)||!S(x.unit)||!Number.isFinite(N(x.qty))||N(x.qty)<=0))errors.push('Missing source item / unit / valid quantity');
 const all=A(data,dKey).filter(active);
 const linked=all.filter(x=>link(x,src,kind,index));
 if(all.some(x=>relatedAmbiguous(x,src,kind)))errors.push('Unlinked historical document may overlap; verify in register');
 if(kind==='order'&&A(data,'invoices').some(x=>active(x)&&U(x.sourceSalesOrder)===U(no(src))&&!S(x.sourceChallan)&&!Number.isInteger(x.sourceChallanIndex)))errors.push('Direct historical invoice linked to order; verify before dispatch');
 for(const d of linked){
  docs.push(no(d));
  if(!no(d)||unique(data,dKey,no(d))!==d||party(d)!==party(src)||!L(d).length){errors.push('Unverified linked document '+no(d));continue}
  if(kind==='challan'&&S(src.sourceSalesOrder)&&S(d.sourceSalesOrder)&&U(src.sourceSalesOrder)!==U(d.sourceSalesOrder)){errors.push('Order link mismatch '+no(d));continue}
  for(const l of L(d)){
   const q=N(l.qty); const matches=orig.map((o,j)=>same(o,l)?j:-1).filter(j=>j>=0); const n=N(l.sourceLine);
   const j=Number.isInteger(n)&&matches.includes(n)?n:matches.length===1?matches[0]:-1;
   if(j<0||!Number.isFinite(q)||q<=0){errors.push('Item mismatch in '+no(d)+': '+S(l.description));continue}
   used[j]+=q;
  }
 }
 if(kind==='challan'&&all.some(x=>U(no(x))===U(src.ref)&&!linked.includes(x)))errors.push('Challan references an existing invoice; verify before billing');
 if(kind==='challan'&&linked.length>1)errors.push('More than one bill against challan; verify legacy records');
 const rows=orig.map((item,j)=>({item,j,total:N(item.qty),used:round(used[j]),pending:round(N(item.qty)-used[j])}));
 if(rows.some(r=>r.pending < -eps))errors.push('Converted quantity exceeds source');
 if(kind==='order'&&closed(src)&&rows.some(r=>r.pending>eps))errors.push('Closed order has pending quantity; review');
 if(kind==='challan'&&linked.length&&rows.some(r=>r.pending>eps))errors.push('Historical partial invoice; review before further billing');
 return {rows,errors:[...new Set(errors)],docs,linked};
}
function register(d){
 return A(d,'salesOrders').filter(active).map(o=>{
  const ledger=consume(d,o,'order'),billing=ledger.linked.map(c=>({c,...consume(d,c,'challan')}));
  const errors=[...ledger.errors,...billing.flatMap(b=>b.errors)];
  const rows=ledger.rows.map(r=>{let billed=0;for(const b of billing){for(const line of b.rows){const j=N(line.item.sourceLine);const matches=ledger.rows.filter(x=>same(x.item,line.item));const at=Number.isInteger(j)&&matches.some(m=>m.j===j)?j:matches.length===1?matches[0].j:-1;if(at===r.j)billed+=line.used;else if(at<0)errors.push('Cannot reconcile billed item '+no(b.c))}}return {...r,billed:round(billed),toBill:round(r.used-billed)}});
  if(rows.some(r=>r.toBill < -eps))errors.push('Billed exceeds dispatched');
  return {order:o,rows,errors:[...new Set(errors)],challans:billing,status:errors.length?'REVIEW':rows.some(r=>r.pending>eps)?'PENDING DISPATCH':rows.some(r=>r.toBill>eps)?'PENDING BILL':'COMPLETE'};
 });
}
function next(d,k,prefix){let max=0;const re=new RegExp('^'+prefix+'/(\\d+)$','i');for(const o of A(d,k)){const m=no(o).match(re);if(m)max=Math.max(max,Number(m[1]))}return prefix+'/'+String(max+1).padStart(3,'0')}
function build(d,request,taxFn){
 const kind=request.kind, sk=kind==='bill'?'challans':'salesOrders',src=unique(d,sk,request.source);
 if(!src)throw Error('Source document unavailable or duplicate');
 if(kind==='bill'){if(S(src.sourceSalesOrder)){const o=unique(d,'salesOrders',src.sourceSalesOrder);if(!o)throw Error('Linked sales order missing');const b=consume(d,o,'order');if(b.errors.length)throw Error(b.errors.join('; '));}}
 const st=consume(d,src,kind==='bill'?'challan':'order');
 if(st.errors.length)throw Error(st.errors.join('; '));
 if(!['dispatch','bill','both'].includes(kind))throw Error('Invalid action');
 const qty=request.qty||{},entries=Object.entries(qty);
 const selected=st.rows.filter(r=>N(qty[r.j])>eps);
 if(!selected.length||entries.some(([j,q])=>!/^\d+$/.test(j)||!st.rows.some(r=>r.j===Number(j))||!Number.isFinite(N(q))||N(q)<0||N(q)>st.rows[Number(j)].pending+eps))throw Error('Select valid pending quantities');
 if(kind==='bill'&&st.rows.some(r=>r.pending>eps&&Math.abs(N(qty[r.j])-r.pending)>eps||r.pending>eps&&!Number.isFinite(N(qty[r.j]))))throw Error('One invoice per challan: bill the full remaining challan. Split dispatches on the Sales Order.');
 const taxType=request.taxType;
 if(!['CGST+SGST','IGST','Exempt'].includes(taxType))throw Error('Confirm GST type');
 if(!S(src.gstin)&&!S(src.billToGstin)&&kind!=='dispatch'&&!request.unregistered)throw Error('GSTIN not recorded. Confirm unregistered customer before billing.');
 const sourceLines=selected.map(r=>{
  const stored=batch(r.item),entered=S(request.batches?.[r.j]);
  if(stored&&entered&&stored!==entered)throw Error('Batch/lot differs from source line');
  if(kind==='bill'&&entered&&!stored)throw Error('Batch not recorded on challan; verify original dispatch before correction.');
  if(entered.length>100||/[\r\n]/.test(entered))throw Error('Invalid batch / lot number');
  return {...clone(r.item),...(stored||entered?{batchNo:stored||entered}:{}),qty:round(N(qty[r.j])),sourceLine:r.j,...(kind==='bill'?{sourceSalesOrderLine:r.item.sourceLine??null}:{})};
 });
 if(sourceLines.some(l=>!Number.isFinite(N(l.rate))||N(l.rate)<0))throw Error('Item rate missing or invalid');
 const tax=taxFn(sourceLines,taxType);
 if(!tax?.ok)throw Error(tax?.error||'GST calculation failed');
 const result=clone(d),made=[];
 const date=request.date;if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Select document date');
 function base(source,number,lines,totalTax){
  const o={...clone(source),documentNo:number,date,items:lines,taxType,gstRate:totalTax.gstRate,gstBreakup:totalTax.gstBreakup,cgst:totalTax.cgst,sgst:totalTax.sgst,igst:totalTax.igst,taxable:totalTax.taxable,gst:totalTax.gst,total:totalTax.total,amount:totalTax.amount,axFlowVersion:129};
  for(const k of ['invoiceNo','orderNo','challanNo','no','status','voided','cancelled','deleted','sourceChallan','sourceChallanIndex','sourceSalesOrderIndex','sourceSalesOrderDate'])delete o[k];
  return o;
 }
 let dc=src;
 if(kind!=='bill'){
  const dcNo=next(result,'challans','AFX/DC');dc={...base(src,dcNo,tax.items,tax),sourceSalesOrder:no(src),sourceSalesOrderDate:src.date||'',ref:src.ref||no(src)};
  result.challans=[...A(result,'challans'),dc];made.push({key:'challans',no:dcNo});
 }
 if(kind!=='dispatch'){
  const invoiceLines=kind==='both'?tax.items.map((x,i)=>({...x,sourceSalesOrderLine:x.sourceLine,sourceLine:i})):tax.items;
  const invNo=next(result,'invoices','AFX/INV');
  const inv={...base(dc,invNo,invoiceLines,tax),invoiceNo:invNo,sourceChallan:no(dc),sourceSalesOrder:dc.sourceSalesOrder||'',ref:dc.ref||no(dc)};
  result.invoices=[...A(result,'invoices'),inv];
  if(A(result,'vouchers').some(v=>U(v.type)==='SALES'&&U(v.no)===U(invNo)))throw Error('Sales voucher number already used');
  result.vouchers=[...A(result,'vouchers'),{type:'Sales',no:invNo,date,party:inv.party||'',debit:inv.total,credit:0,narration:'Invoice against Delivery Challan '+no(dc)}];
  made.push({key:'invoices',no:invNo});
 }
 return {payload:result,made,tax};
}
const api={no,party,active,unique,same,consume,register,build,next};root.AerovexSalesFlowV129=api;
if(typeof document==='undefined')return;
const E=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=x=>Number.isFinite(x)?x.toLocaleString('en-IN',{maximumFractionDigits:3}):'—';
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const style='<style>.axV129{font:14px Arial;color:#12372f}.axV129 .box{background:#f2f8f5;border:1px solid #c5ddd2;border-radius:10px;padding:12px;margin:10px 0}.axV129 .bad{color:#9d2222}.axV129 .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px}.axV129 table{width:100%;border-collapse:collapse}.axV129 th,.axV129 td{border-bottom:1px solid #d8e5df;padding:8px;text-align:left}.axV129 th{background:#e1efe7}.axV129 button{margin:4px 4px 4px 0}.axV129 input,.axV129 select{max-width:100%;box-sizing:border-box}.axV129 .scroll{overflow-x:auto}.axV129 small{display:block}</style>';
let busy=false;
function dashboard(which,index){
 const orders=register(db),unlinked=A(db,'challans').filter(c=>active(c)&&!S(c.sourceSalesOrder)&&!Number.isInteger(c.sourceSalesOrderIndex));
 const summary=['PENDING DISPATCH','PENDING BILL','COMPLETE','REVIEW'].map(s=>'<div class="box"><small>'+s+'</small><b>'+orders.filter(o=>o.status===s).length+'</b></div>').join('');
 const rows=orders.map(o=>{const i=A(db,'salesOrders').indexOf(o.order);return '<tr data-ax-row="'+E([no(o.order),o.order.party,o.order.ref,o.status].join(' '))+'"><td><b>'+E(no(o.order))+'</b><small>'+E(o.order.party)+'</small><small>PO/Ref: '+E(o.order.ref||'Not recorded')+'</small></td><td>'+E(o.status)+'<small class="bad">'+E(o.errors.join('; '))+'</small></td><td>'+o.rows.map(r=>E(r.item.description)+' '+E(r.item.size||'')+' '+E(r.item.micron||'')+'<small>Order '+fmt(r.total)+' | Dispatch '+fmt(r.used)+' | Billed '+fmt(r.billed)+' | Pending '+fmt(r.pending)+' '+E(r.item.unit)+'</small>').join('<hr>')+'</td><td><button data-order="'+i+'">Open</button></td></tr>'}).join('');
 show('Sales Order → Dispatch → GST Bill','<div class="axV129">'+style+'<p>One order, exact quantities, PO tracking, dispatch and invoice. Original records remain intact. All new conversions require verified Cloud Sync.</p><div class="grid">'+summary+'</div><button id="axV129new">＋ New Sales Order</button><input id="axV129search" placeholder="Search party, order, PO, status" style="width:100%;margin:8px 0"><div class="scroll"><table><thead><tr><th>Order / Party</th><th>Status</th><th>Quantity reconciliation</th><th>Action</th></tr></thead><tbody>'+rows+'</tbody></table></div><div class="box"><b>All Delivery Challans</b><div id="axV129dc">'+A(db,'challans').filter(active).map(c=>{const i=A(db,'challans').indexOf(c),s=consume(db,c,'challan');return '<p><button data-challan="'+i+'">'+E(no(c))+' — '+E(c.party)+'</button><small>'+E(s.errors.length?'REVIEW: '+s.errors.join('; '):s.linked.length?'Billed: '+s.docs.join(', '):'Pending bill')+'</small><small>SO: '+E(c.sourceSalesOrder||'Not linked')+'</small></p>'}).join('')+'</div></div><div id="axV129detail"></div></div>');
 document.getElementById('axV129new').onclick=()=>root.axDetailedDocument('Sales Order / PO');
 document.getElementById('axV129search').oninput=e=>document.querySelectorAll('[data-ax-row]').forEach(r=>r.hidden=!U(r.dataset.axRow).includes(U(e.target.value)));
 document.querySelectorAll('[data-order]').forEach(b=>b.onclick=()=>detail('order',Number(b.dataset.order)));
 document.querySelectorAll('[data-challan]').forEach(b=>b.onclick=()=>detail('challan',Number(b.dataset.challan)));
 if(Number.isInteger(index))detail(which==='challan'?'challan':'order',index);
}
function detail(kind,index){
 const key=kind==='order'?'salesOrders':'challans',src=A(db,key)[index];if(!src)return;
 const st=consume(db,src,kind),area=document.getElementById('axV129detail');if(!area)return;
 const taxType=S(src.taxType).replace(/\s+/g,'');const defaultTax=taxType==='CGST+SGST'?'CGST+SGST':taxType==='IGST'?'IGST':taxType.toLowerCase()==='exempt'?'Exempt':'';
 const pending=st.rows.filter(r=>r.pending>eps),error=st.errors.length||!pending.length;
 area.innerHTML='<div class="box"><h3>'+E(no(src))+' | '+E(src.party)+'</h3><p>PO / Ref: '+E(src.ref||'Not recorded')+'</p><p class="bad">'+E(st.errors.join('; '))+'</p><div class="scroll"><table><tr><th>Product / specification</th><th>Original</th><th>Processed</th><th>Pending</th><th>Qty now</th><th>Batch / lot</th><th>Rate</th></tr>'+st.rows.map(r=>'<tr><td>'+E(r.item.description)+'<small>'+E([r.item.moc,r.item.size,r.item.micron,r.item.customerClothCode,r.item.hsn,r.item.unit].filter(Boolean).join(' · '))+'</small></td><td>'+fmt(r.total)+'</td><td>'+fmt(r.used)+'</td><td>'+fmt(r.pending)+'</td><td>'+(r.pending>eps?'<input class="axV129qty" data-line="'+r.j+'" type="number" min="0" max="'+r.pending+'" step="any" '+(kind==='challan'?'readonly':'')+' value="'+r.pending+'" style="width:85px">':'—')+'</td><td>'+(kind==='order'&&r.pending>eps?'<input class="axV130batch" data-line="'+r.j+'" placeholder="Actual batch / lot" value="'+E(batch(r.item)||'')+'" '+(batch(r.item)?'readonly':'')+'>':E(batch(r.item)||'Not recorded'))+'</td><td>'+E(r.item.rate)+'</td></tr>').join('')+'</table></div><p>Linked: '+E(st.docs.join(', ')||'None')+'</p><button id="axV129print">Print source document</button>'+(error?'':'<div class="grid"><label>Document date<input type="date" id="axV129date" value="'+today()+'"></label><label>GST type<select id="axV129gst"><option value="">Confirm tax type</option>'+['CGST+SGST','IGST','Exempt'].map(t=>'<option '+(defaultTax===t?'selected':'')+'>'+t+'</option>').join('')+'</select></label></div><label><input type="checkbox" id="axV129unregistered"> Customer unregistered (only if GSTIN not applicable)</label><small>One invoice per challan. For partial delivery choose dispatch quantities on order. For invoice with dispatch, both documents are generated together.</small><button id="axV129confirm" class="primary">'+(kind==='order'?'Preview & make challan':'Preview & make GST bill')+'</button>'+(kind==='order'?'<button id="axV129both">Preview & make challan + bill</button>':''))+'<div role="status" id="axV129status"></div></div>';
 document.getElementById('axV129print').onclick=()=>root.axDocPreview(kind==='order'?'Sales Order / PO':'Delivery Challan',index);
 const click=action=>async()=>{if(busy)return;const request={kind:action,source:no(src),qty:Object.fromEntries([...area.querySelectorAll('.axV129qty')].map(e=>[e.dataset.line,e.value])),batches:Object.fromEntries([...area.querySelectorAll('.axV130batch')].map(e=>[e.dataset.line,e.value])),taxType:document.getElementById('axV129gst').value,date:document.getElementById('axV129date').value,unregistered:document.getElementById('axV129unregistered')?.checked===true};
 const status=document.getElementById('axV129status');let preview;try{preview=build(db,request,root.axHSNApplyLines);const desc=preview.made.map(x=>x.no).join(' + ');if(!confirm('Create '+desc+'?\nParty: '+src.party+'\nPO/ref: '+(src.ref||'Not recorded')+'\nTaxable: ₹'+preview.tax.taxable+'\nGST: ₹'+preview.tax.gst+'\nTotal: ₹'+preview.tax.total+'\nOnly confirm after checking quantities, delivery, rates and GST.'))return;
 busy=true;status.textContent='Verifying against live Cloud…';const r=await root.axCommitSalesFlowV129(request,preview);
 status.textContent=r.message;if(!r.ok)return;
 const last=r.made.at(-1),i=A(db,last.key).findIndex(x=>no(x)===last.no);if(i>=0)root.axDocPreview(last.key==='invoices'?'Sales Invoice':'Delivery Challan',i);
 }catch(e){status.textContent='Not saved: '+e.message}finally{busy=false}};
 const main=document.getElementById('axV129confirm'),both=document.getElementById('axV129both');if(main)main.onclick=click(kind==='order'?'dispatch':'bill');if(both)both.onclick=click('both');area.scrollIntoView({block:'start',behavior:'smooth'});
}
root.axOpenSalesBilling=dashboard;root.axBillFromChallan=i=>dashboard('challan',i);root.axFromSalesOrder=i=>dashboard('order',i);
const prior=root.openModule;root.openModule=function(name){if(name==='Sales Billing Flow'||name==='Sales Order to Bill')return dashboard();return prior.apply(this,arguments)};
function install(){const quick=document.getElementById('quick');if(!quick||document.getElementById('axV129button'))return;const b=document.createElement('button');b.id='axV129button';b.type='button';b.textContent='🧾 Order → Dispatch → GST Bill';b.onclick=()=>dashboard();quick.prepend(b)}
const old=root.render;if(typeof old==='function')root.render=function(){const r=old.apply(this,arguments);install();return r};install();
})(typeof window==='undefined'?globalThis:window);
