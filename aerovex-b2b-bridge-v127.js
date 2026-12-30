/* V127 | private document exchange + incoming PO/RFQ review.
 * One selected, uniquely identified source document; no automatic contact,
 * cloud counterpart access, posting or invented prices. The existing ERP
 * draft/native save and print routes remain the only posting pathways.
 */
(function(root){
'use strict';
const S=v=>String(v??'').trim(),N=v=>{const s=S(v);if(!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d+)?$/.test(s))return null;const n=Number(s.replace(/,/g,''));return Number.isFinite(n)?n:null};
const norm=v=>S(v).toLowerCase().replace(/\s+/g,' '),key=v=>S(v).toUpperCase().replace(/[^A-Z0-9]/g,''),E=v=>S(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const list=(d,k)=>Array.isArray(d?.[k])?d[k]:[];
const types={quotations:'Quotation',salesOrders:'Sales Order / PO',purchaseOrders:'Purchase Order',challans:'Delivery Challan',invoices:'Sales Invoice',purchases:'Purchase'};
const owner='AEROVEX FILTRATION';
const active=x=>!!x&&!x.isDeleted&&!x.deleted&&!x.voided&&!x.archived&&!x.draft&&!x.cancelled&&!['deleted','cancelled','canceled','void','voided','invalid','draft','archived','preview','reversed'].includes(norm(x.status));
const party=x=>S(x?.party||x?.supplierName||x?.customerName||x?.name);
const ident=(x,k)=>S(k==='quotations'?x?.quotationNo||x?.documentNo||x?.no:k==='salesOrders'?x?.documentNo||x?.orderNo||x?.no:k==='purchaseOrders'?x?.documentNo||x?.poNo||x?.orderNo:k==='challans'?x?.documentNo||x?.challanNo||x?.no:x?.documentNo||x?.invoiceNo||x?.no);
const ext=(x,k)=>S(k==='purchases'?x?.supplierInvoice||x?.supplierBillNo||x?.supplierInvoiceNo:x?.ref||x?.poRef||x?.rfqNo);
function date(v){
 const s=S(v);let m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|T| )/),a;
 if(m)a=[m[1],m[2],m[3]];else{m=s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);if(!m)return '';a=[m[3],m[2],m[1]]}
 const f=a.map((n,i)=>i?String(n).padStart(2,'0'):n).join('-'),dt=new Date(f+'T00:00:00Z');
 return Number.isFinite(+dt)&&dt.toISOString().slice(0,10)===f?f:'';
}
const kinds=v=>({PURCHASEORDER:'PO',PO:'PO',CUSTOMERPO:'PO',REQUESTFORQUOTATION:'RFQ',RFQ:'RFQ',ENQUIRY:'RFQ'}[key(v)]||'');
const tx=v=>({IGST:'IGST',CGSTSGST:'CGST+SGST',EXEMPT:'Exempt'}[key(v)]||'');
function lines(x){return list(x,'items').map(l=>({
 description:S(l.description||l.productName||l.name),moc:S(l.moc),micron:S(l.micron),size:S(l.size),hsn:S(l.hsn),qty:N(String(l.qty??l.quantity??'')),unit:S(l.unit),rate:N(l.rate),discount:N(l.discount),gstRate:N(l.gstRate),
 }))}
function sourceIssues(d,k,i){
 const x=list(d,k)[i],issues=[];
 if(!types[k]||!active(x))return ['Document is no longer active.'];
 const id=ident(x,k);
 if(!id||list(d,k).filter(z=>active(z)&&norm(ident(z,k))===norm(id)).length!==1)issues.push('Missing / duplicate document reference.');
 if(!party(x)||!date(x.date||x.invoiceDate||x.billDate||x.documentDate))issues.push('Missing verified party or date.');
 if(k==='purchases'&&ext(x,k)&&list(d,k).filter(z=>active(z)&&key(ext(z,k))===key(ext(x,k))&&(key(party(z))===key(party(x))||S(x.gstin)&&key(z.gstin)===key(x.gstin))).length!==1)issues.push('Duplicate supplier bill reference.');
 const l=lines(x);
 if(!l.length||l.some(z=>!z.description||!z.unit||!(z.qty>0)))issues.push('No complete item rows. Open source for manual review.');
 return issues;
}
function links(d,k,i){
 const source=list(d,k)[i],out=[];if(!source||!active(source))return out;
 // Never derive relationships from same date or similar description.
 function explicit(x,t,id){const a=list(d,t).map((v,j)=>({v,j})).filter(o=>active(o.v)&&norm(ident(o.v,t))===norm(id));
 return id&&a.length===1&&norm(party(a[0].v))===norm(party(x))?{kind:t,index:a[0].j,ref:ident(a[0].v,t),label:types[t]}:null}
 const add=(t,id)=>{const a=explicit(source,t,id);if(a&&!out.some(v=>v.kind===t&&v.index===a.index))out.push(a)};
 if(k==='salesOrders')add('quotations',S(source.sourceQuotation||source.sourceQuotationNo||source.quotationNo));
 if(k==='challans'||k==='invoices')add('salesOrders',S(source.sourceSalesOrder));
 if(k==='invoices')add('challans',S(source.sourceChallan));
 if(k==='purchases')add('purchaseOrders',S(source.sourcePurchaseOrder));
 const id=ident(source,k);
 if(!id)return out;
 for(const [t,fields] of (k==='quotations'?[['salesOrders',['sourceQuotation','sourceQuotationNo','quotationNo']]]:k==='salesOrders'?[['challans',['sourceSalesOrder']],['invoices',['sourceSalesOrder']]]:k==='challans'?[['invoices',['sourceChallan']]]:k==='purchaseOrders'?[['purchases',['sourcePurchaseOrder']]]:[])){
  for(const x of list(d,t).filter(active))if(fields.some(f=>S(x[f])&&norm(x[f])===norm(id))&&norm(party(x))===norm(party(source)))add(t,ident(x,t));
 }
 return out;
}
function records(d){
 return Object.keys(types).flatMap(k=>list(d,k).map((x,index)=>({x,index})).filter(o=>active(o.x)).map(({x,index})=>({kind:k,index,ref:ident(x,k),date:date(x.date||x.invoiceDate||x.billDate||x.documentDate),party:party(x),ext:ext(x,k),issues:sourceIssues(d,k,index)}))).sort((a,b)=>b.date.localeCompare(a.date)||a.kind.localeCompare(b.kind)||a.ref.localeCompare(b.ref));
}
const commercial=k=>!['salesOrders','challans'].includes(k);
// Quote all cells. Prefix dangerous user-controlled spreadsheet formulas;
// no formula is ever evaluated by this app.
const cell=v=>{let s=String(v??'');if(typeof v!=='number'&&(/^[\u0000-\u0020]*[=+@-]/.test(s)||/^[\t\r\n]/.test(s)))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};
const csv=rows=>rows.map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n';
function exportDoc(d,k,i){
 const issues=sourceIssues(d,k,i);if(issues.length)throw Error(issues.join(' '));
 const x=list(d,k)[i],isBill=k==='purchases',sentBy=isBill?party(x):owner,to=isBill?owner:party(x),safeLinks=links(d,k,i).map(l=>l.label+' '+l.ref).join('; ');
 const hs=['Document Type','Document Reference','Document Date','Sender','Recipient','Customer/Supplier Reference','Description','MOC','Micron','Size','HSN','Qty','Unit','Rate','Discount %','GST Rate %','Tax Type','Linked References'];
 const rows=lines(x).map(l=>[types[k],ident(x,k),date(x.date||x.invoiceDate||x.billDate||x.documentDate),sentBy,to,ext(x,k),l.description,l.moc,l.micron,l.size,l.hsn,l.qty,l.unit,commercial(k)?l.rate:'',commercial(k)?l.discount:'',commercial(k)?l.gstRate:'',commercial(k)?S(x.taxType):'',safeLinks]);
 return {text:csv([hs,...rows]),rows,headers:hs,name:ident(x,k).replace(/[^A-Za-z0-9_-]/g,'_')+'_exchange.csv'};
}
function rowsOf(content){
 let s=String(content??'').replace(/^\uFEFF/,'');if(s.length>2_000_000)throw Error('Maximum import file 2 MB.');
 const sep=s.split(/\r?\n/,1)[0].includes('\t')?'\t':',';
 const rows=[];let row=[],field='',q=false,closed=false;
 const finishCell=()=>{row.push(field);field='';closed=false};
 const finishRow=()=>{finishCell();if(row.some(x=>S(x)))rows.push(row);row=[]};
 for(let i=0;i<s.length;i++){
  let c=s[i];
  if(q){if(c==='"'){if(s[i+1]==='"'){field+='"';i++}else{q=false;closed=true}}else field+=c;continue}
  if(c===sep){finishCell();continue}
  if(c==='\r'||c==='\n'){if(c==='\r'&&s[i+1]==='\n')i++;finishRow();continue}
  if(closed){if(c===' ')continue;throw Error('Unexpected character after quote.')}
  if(c==='"'){if(field)throw Error('Quote inside unquoted field.');q=true}else field+=c;
 }
 if(q)throw Error('Unclosed quoted field.');
 if(field||row.length)finishRow();
 if(rows.length<2||rows.length>501)throw Error('Header and 1–500 item rows required.');
 return rows;
}
const aliases={kind:['documenttype','type','kind'],customer:['customer','customername','buyer','buyername','sender'],recipient:['recipient','supplierrecipient'],reference:['customerreference','customerporef','poref','pono','rfqno','documentreference','documentnumber'],sourceDate:['referencedate','podate','rfqdate','documentdate','date'],gstin:['customergstin','buyergstin'],taxType:['taxtype','gsttype'],description:['description','productdescription','itemdescription','product'],moc:['moc','material'],micron:['micron','mesh'],size:['size','drawing'],hsn:['hsn','hsncode'],qty:['qty','quantity'],unit:['unit','uom'],rate:['rate','unitrate','rateexclgst'],discount:['discount','discountpercent'],gstRate:['gstrate','gstratepercent','gstpercent']};
function parse(content){
 const a=rowsOf(content),head=a.shift().map(x=>S(x).toLowerCase().replace(/[^a-z0-9]/g,'')),idx={};
 for(const [i,v] of head.entries()){const k=Object.keys(aliases).find(k=>aliases[k].includes(v));if(k){if(k in idx)throw Error('Duplicate column: '+k);idx[k]=i}}
 for(const k of ['kind','customer','reference','sourceDate','description','qty','unit'])if(!(k in idx))throw Error('Required column missing: '+k);
 return a.map((r,i)=>{if(r.length!==head.length)throw Error('Row '+(i+2)+' column count mismatch.');const x={row:i+2};for(const k of Object.keys(aliases))x[k]=S(r[idx[k]]);return x});
}
function duplicate(d,g){
 const k=g.kind==='PO'?'salesOrders':'quotations';
 return list(d,k).some(x=>key(party(x))===key(g.customer)&&[x.ref,x.poRef,x.customerPO,x.rfqNo].some(v=>key(v)&&key(v)===key(g.reference)));
}
function validate(d,content){
 const raw=Array.isArray(content)?content:parse(content),groups=[],errors=[];
 for(const r of raw){
  const kind=kinds(r.kind),customer=S(r.customer),reference=S(r.reference),recipient=S(r.recipient),sourceDate=date(r.sourceDate),gstin=S(r.gstin).toUpperCase(),taxType=tx(r.taxType),error=[];
  const item={description:S(r.description),moc:S(r.moc),micron:S(r.micron),size:S(r.size),hsn:S(r.hsn),qty:N(r.qty),unit:S(r.unit),rate:N(r.rate),discount:S(r.discount)===''?null:N(r.discount),gstRate:S(r.gstRate)===''?null:N(r.gstRate)};
  if(!kind)error.push('Only customer Purchase Order or RFQ imports allowed.');
  if(!key(customer)||key(customer)===key(owner)||customer.length>180)error.push('Buyer/customer must be an external party, not Aerovex.');
  if(recipient&&key(recipient)!==key(owner))error.push('Recipient is not Aerovex Filtration.');
  if(!key(reference)||reference.length>100||!sourceDate)error.push('Customer reference and valid original reference date required.');
  if(gstin&&!/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(gstin))error.push('Customer GSTIN invalid.');
  if(S(r.taxType)&&!taxType)error.push('Tax type must be IGST, CGST+SGST or Exempt.');
  if(!item.description||item.description.length>1000||!item.unit||!(item.qty>0)||item.qty>1e10)error.push('Complete description, positive quantity, and explicit unit required.');
  if(item.hsn&&!/^(\d{4}|\d{6}|\d{8})$/.test(item.hsn))error.push('Invalid HSN.');
  if(S(r.rate)&&(item.rate===null||item.rate>1e10))error.push('Rate must be non-negative numeric or blank for native review.');
  if(S(r.discount)&&(item.discount===null||item.discount>100))error.push('Invalid discount %.');
  if(S(r.gstRate)&&(item.gstRate===null||item.gstRate>100||taxType==='Exempt'&&item.gstRate!==0))error.push('Invalid printed GST rate.');
  if(error.length){errors.push('Row '+r.row+': '+error.join(' '));continue}
  let g=groups.find(g=>g.kind===kind&&key(g.customer)===key(customer)&&key(g.reference)===key(reference));
  if(!g){g={kind,customer,reference,sourceDate,gstin,taxType,items:[],issues:[]};groups.push(g)}
  if(g.customer!==customer||g.reference!==reference||g.sourceDate!==sourceDate||g.gstin!==gstin||g.taxType!==taxType)g.issues.push('Row '+r.row+': same incoming reference has differing header values.');
  if(g.items.some(x=>JSON.stringify(x)===JSON.stringify(item)))g.issues.push('Row '+r.row+': identical item repeated. Verify original to avoid duplicate quantities.');
  if(g.items.length>=100)g.issues.push('Maximum 100 items in a native draft.');
  g.items.push(item);
 }
 for(const g of groups){if(duplicate(d,g))g.issues.push('Customer reference already exists. Open original instead of duplicating.');if(errors.length)g.issues.push('Fix malformed import rows before staging any group.')}
 return {groups,errors};
}
const sample=csv([['Document Type','Customer','Customer Reference','Reference Date','Customer GSTIN','Tax Type','Description','MOC','Micron','Size','HSN','Qty','Unit','Rate','Discount %','GST Rate %'],['PO','Example Industries','PO-001','2026-12-01','','IGST','Example Cartridge','SS316L','5','20 inch','8421',10,'Nos',100,0,18]]);
const api={active,types,records,links,sourceIssues,exportDoc,cell,csv,date,parse,validate,duplicate,sample};
root.AerovexB2BBridge=api;
if(typeof document==='undefined'||typeof db==='undefined'||typeof show!=='function')return;
const $=id=>document.getElementById(id);
function download(name,text){const u=URL.createObjectURL(new Blob(['\uFEFF'+text],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),2000)}
function copy(text){if(navigator.clipboard?.writeText)navigator.clipboard.writeText(text).then(()=>alert('Reference copied. Nothing sent.')).catch(()=>prompt('Copy reference',text));else prompt('Copy reference',text)}
function preview(k,i){if(sourceIssues(db,k,i).some(x=>/duplicate|no longer active/.test(x)))return alert('Source reference changed or is not unique; refresh exchange.');if(k==='quotations')return root.axQuotationPreview?.(i);return root.axDocPreview?.(types[k],i)}
const table=(h,rs)=>'<div style="overflow:auto"><table class="report" style="width:100%;border-collapse:collapse"><thead><tr>'+h.map(x=>'<th>'+E(x)+'</th>').join('')+'</tr></thead><tbody>'+rs.map(r=>'<tr>'+r.map(v=>'<td>'+E(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
function draft(g){
 if(duplicate(db,g))return alert('Customer reference already exists. No new draft opened.');
 const order=g.kind==='PO';
 if(order)root.axDetailedDocument?.('Sales Order / PO');else root.axCorporateQuotation?.();
 const f=$(order?'axDocForm':'axMncQuote'),rows=$(order?'axDocLines':'axMncLines');
 if(!f||!rows)return alert('Native draft unavailable; no record saved.');
 function set(k,v){const el=f.elements.namedItem(k);if(el&&v!==null&&v!==undefined){el.value=String(v);el.dispatchEvent(new Event('change',{bubbles:true}))}}
 set('party',g.customer);set('ref',g.reference);if(order)set('poRef',g.reference);else set('rfqDate',g.sourceDate);
 if(g.gstin)set('gstin',g.gstin);
 const taxEl=f.elements.namedItem('taxType');
 if(taxEl&&!g.taxType){const o=document.createElement('option');o.value='';o.textContent='Choose verified tax type';taxEl.prepend(o)}
 set('taxType',g.taxType||'');
 set('remarks','Imported customer '+g.kind+' · '+g.reference+' · original date '+g.sourceDate+' (verify against original)');
 rows.replaceChildren();
 for(const item of g.items){
  (order?root.axAddDocLine:root.axAddQuoteLine)?.();
  const row=rows.lastElementChild;
  if(!row)return alert('Native item input failed; do not save.');
  for(const k of ['description','moc','micron','size','hsn','qty','unit','rate','discount']){
   const el=row.querySelector('[data-field="'+k+'"]');if(!el)continue;
   el.value=item[k]??'';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
  }
  // Imported rates are literal customer data; require user to resolve a blank
  // or disagreement with the native HSN tax master before posting.
  if(item.gstRate!==null){
   const note=document.createElement('small');note.textContent='Customer document GST: '+item.gstRate+'% (confirm against HSN master)';
   row.append(note);row.dataset.axExchangeGst=String(item.gstRate);
  }
 }
 const note=document.createElement('p');note.textContent='Unsaved exchange draft. Verify every line, original reference and GST classification. Blank prices/discounts are not assumed. Save only from this existing ERP form.';note.style.cssText='border:1px solid #a0bbab;background:#e9f6ee;padding:10px';f.prepend(note);
 f.addEventListener('submit',event=>{
  const incoming={kind:g.kind,customer:S(f.elements.namedItem('party')?.value),reference:S(f.elements.namedItem('ref')?.value||f.elements.namedItem('poRef')?.value)};
  const problems=[];
  if(!incoming.customer||!incoming.reference||duplicate(db,incoming))problems.push('Customer reference missing or already exists.');
  const tt=f.elements.namedItem('taxType')?.value;
  if(!tx(tt))problems.push('Choose verified tax type.');
  for(const row of rows.children){
   const get=k=>S(row.querySelector('[data-field="'+k+'"]')?.value),rate=N(get('rate')),disc=N(get('discount')),h=get('hsn'),sourceGST=N(row.dataset.axExchangeGst);
   if(!get('description')||!get('unit')||!(N(get('qty'))>0)||rate===null||disc===null||disc>100||!/^(\d{4}|\d{6}|\d{8})$/.test(h))problems.push('Verify each item, unit, rate (including explicit 0 if appropriate), discount and HSN.');
   if(sourceGST!==null&&(tt==='Exempt'?0:Number(root.axHSNLookup?.(h)?.rate))!==sourceGST)problems.push('Customer GST differs from native HSN master. Verify classification before posting; use native review after resolving discrepancy.');
  }
  if(!rows.children.length)problems.push('At least one item required.');
  if(problems.length){event.preventDefault();event.stopImmediatePropagation();alert([...new Set(problems)].join(' '))}
 },true);
}
function open(){
 show('Order Exchange — V127','<section class="axAB"><p><b>ERP-to-ERP file exchange.</b> Download one saved source document or import a customer Purchase Order / RFQ CSV (Excel: save as CSV or copy rows with header). No external counterpart connection, automatic sending, or automatic posting.</p><h3>Export / open saved document</h3><label>Document type <select id="axBXType"><option value="">All</option>'+Object.entries(types).map(([k,v])=>'<option value="'+k+'">'+E(v)+'</option>').join('')+'</select></label> <input id="axBXFilter" placeholder="Search document / party"><div id="axBXDocs"></div><h3>Incoming customer PO / RFQ</h3><p>Use the template; repeat header on each item. Record full item specs. Original date/reference retained in draft notes. Blank commercial values require verification before saving.</p><button id="axBXTemplate" type="button">CSV template (replace example)</button> <label>CSV / TSV file <input id="axBXFile" type="file" accept=".csv,.tsv,.txt,text/csv,text/plain"></label><textarea id="axBXText" rows="6" style="width:100%;box-sizing:border-box" placeholder="Paste CSV or Excel table"></textarea><button id="axBXValidate" type="button" class="primary">Validate incoming documents</button><div id="axBXResult" aria-live="polite"></div></section>');
 const docs=$('axBXDocs');
 const draw=()=>{
  const type=$('axBXType').value,q=norm($('axBXFilter').value);
  let r=records(db).filter(x=>(!type||x.kind===type)&&(!q||norm([x.ref,x.party,x.ext].join(' ')).includes(q)));
  docs.replaceChildren();
  const count=document.createElement('p');count.textContent=r.length+' saved records · showing first 60; narrow the search as needed.';docs.append(count);
  for(const x of r.slice(0,60)){
   const card=document.createElement('article');card.style.cssText='border:1px solid #bdd8c6;padding:8px;margin:7px 0;border-radius:7px;overflow-wrap:anywhere';card.innerHTML='<b>'+E(types[x.kind])+' · '+E(x.ref||'Unnumbered')+'</b><p>'+E(x.party)+' · '+E(x.date)+(x.ext?' · Ref '+E(x.ext):'')+'</p>';
   const sig=()=>{const current=list(db,x.kind)[x.index];return current&&ident(current,x.kind)===x.ref&&party(current)===x.party&&active(current)};
   const btn=(label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>{if(!sig())return alert('Source changed. Refresh the exchange list.');fn()};card.append(b)};
   if(!x.issues.some(v=>/duplicate|no longer active/.test(v)))btn('Open source / print',()=>preview(x.kind,x.index));
   if(x.issues.length){const n=document.createElement('p');n.textContent=x.issues.join(' ');n.style.color='#93491a';card.append(n)}
   else{
    btn(x.kind==='purchases'?'Download internal CSV':'Download document CSV',()=>{try{const d=exportDoc(db,x.kind,x.index);if(confirm('Download only this document? Verify intended recipient before sharing. '+(!commercial(x.kind)?'Rates and tax are withheld.':x.kind==='purchases'?'Supplier purchase rates are commercially sensitive.':'Recorded commercial values are included.')))download(d.name,d.text)}catch(e){alert(e.message)}});
    btn('Copy reference only',()=>copy(types[x.kind]+' '+x.ref+' · '+x.date+' · '+x.party));
   }
   for(const l of links(db,x.kind,x.index))btn('Linked '+l.label+' '+l.ref,()=>{const z=list(db,l.kind)[l.index];if(ident(z,l.kind)!==l.ref||norm(party(z))!==norm(x.party))return alert('Linked source changed; refresh list.');preview(l.kind,l.index)});
   docs.append(card);
  }
 };
 const validateIncoming=()=>{
  const box=$('axBXResult');box.replaceChildren();
  try{
   const r=validate(db,$('axBXText').value);
   const h=document.createElement('p');h.textContent=r.groups.length+' grouped documents · '+r.errors.length+' invalid rows';box.append(h);
   for(const e of r.errors){const p=document.createElement('p');p.textContent=e;p.style.color='#a52e24';box.append(p)}
   for(const g of r.groups){
    const c=document.createElement('article');c.style.cssText='border:1px solid #bdd8c6;padding:8px;margin:7px 0;border-radius:7px';c.innerHTML='<h3>'+E(g.kind)+' '+E(g.reference)+' · '+E(g.customer)+'</h3><p>'+E(g.sourceDate)+' · '+E(g.taxType||'Tax type requires review')+'</p>'+table(['Item / specs','HSN','Qty','Unit','Rate','Discount %'],g.items.map(l=>[[l.description,l.moc,l.micron,l.size].filter(Boolean).join(' · '),l.hsn,l.qty,l.unit,l.rate??'Review',l.discount??'Review']));
    if(g.issues.length){const p=document.createElement('p');p.textContent=g.issues.join(' ');p.style.color='#a52e24';c.append(p)}else{const b=document.createElement('button');b.className='primary';b.type='button';b.textContent='Open unsaved '+(g.kind==='PO'?'Sales Order':'Quotation')+' draft';b.onclick=()=>draft(g);c.append(b)}box.append(c);
   }
  }catch(e){box.textContent='Import rejected: '+e.message}
 };
 $('axBXType').onchange=draw;$('axBXFilter').oninput=draw;$('axBXTemplate').onclick=()=>download('Aerovex_Order_Exchange_Template.csv',sample);
 $('axBXFile').onchange=async e=>{const f=e.target.files?.[0],t=e.target;if(!f)return;try{if(f.size>2_000_000)throw Error('Maximum file size 2 MB.');const text=await f.text();if(t.isConnected&&t.files?.[0]===f){$('axBXText').value=text;validateIncoming()}}catch(error){if(t.isConnected)$('axBXResult').textContent=error.message}};
 $('axBXText').oninput=()=>{$('axBXResult').textContent='Input changed. Validate again.'};$('axBXValidate').onclick=validateIncoming;
 draw();
}
api.open=open;
const previous=root.openModule;root.openModule=function(n){if(n==='Order Exchange')return open();return previous?.apply(this,arguments)};
})(typeof window!=='undefined'?window:globalThis);
