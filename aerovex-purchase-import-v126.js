/* V126 | local purchase-bill CSV/TSV review, existing native purchase OCR draft.
 * Never auto-post, never infer GST/quantity/rate, no network or paid extraction.
 * Supplier invoice and printed gross amount must reconcile before staging.
 */
(function(root){
'use strict';
const S=v=>String(v??'').trim(), E=v=>S(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const key=v=>S(v).toUpperCase().replace(/[^A-Z0-9]/g,''), word=v=>S(v).replace(/\s+/g,' ');
const round=v=>Math.round((v+Number.EPSILON)*100)/100;
const amount=v=>{
 let s=S(v).replace(/^₹\s*/,'');
 if(!/^-?(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d+)?$/.test(s))return null;
 const n=Number(s.replace(/,/g,''));return Number.isFinite(n)&&Math.abs(n)<=1e10?n:null;
};
function iso(v){
 const s=S(v);let m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/), y,mo,d;
 if(m){[,y,mo,d]=m}else{m=s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);if(!m)return '';[,d,mo,y]=m}
 const f=String(y)+'-'+String(mo).padStart(2,'0')+'-'+String(d).padStart(2,'0');
 if(+y<1900||+y>2100)return '';
 const x=new Date(f+'T00:00:00Z');return Number.isFinite(+x)&&x.toISOString().slice(0,10)===f?f:'';
}
const taxType=v=>({IGST:'IGST',CGSTSGST:'CGST+SGST',CGSTUTGST:null,EXEMPT:'Exempt',NIL:'Exempt'}[key(v)]||'');
const headers={
 party:['supplier','suppliername','party','vendor','vendorname'],supplierInvoice:['supplierbillno','supplierbillnumber','billno','supplierinvoice','supplierinvoiceno','supplierinvoicenumber','invoiceno','invoicenumber'],
 date:['billdate','date','invoicedate'],gstin:['suppliergstin','gstin','vendorgstin'],
 taxType:['taxtype','gsttype'],description:['description','productdescription','itemdescription','product','item'],
 hsn:['hsn','hsncode'],qty:['qty','quantity'],unit:['unit','uom'],rate:['rate','unitrate','ratebeforegst','rateexclgst'],
 discount:['discount','discountpercent','discountpct'],gstRate:['gstrate','gstratepercent','gstpercent','gstpct'],
 roundOff:['roundoff'],ocrTotal:['printedbilltotal','billtotal','billtotalonlyfirstrow','invoicetotal','grandtotal'],
 };
const required=['party','supplierInvoice','date','taxType','description','hsn','qty','unit','rate','gstRate','ocrTotal'];
const heading=v=>S(v).toLowerCase().replace(/[^a-z0-9]/g,'');
const gstOK=v=>!v||/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(v);
function rowsOf(content,delimiter){
 let s=String(content??'').replace(/^\uFEFF/,'');
 if(s.length>2_000_000)throw Error('Maximum import text size is 2 MB.');
 let rows=[],row=[],cell='',quoted=false,closed=false;
 function pushCell(){row.push(cell);cell='';closed=false}
 function pushRow(){pushCell();if(row.some(x=>S(x)))rows.push(row);row=[]}
 for(let i=0;i<s.length;i++){
  const c=s[i];
  if(quoted){if(c==='"'){if(s[i+1]==='"'){cell+='"';i++}else{quoted=false;closed=true}}else cell+=c;continue}
  if(c===delimiter){pushCell();continue}
  if(c==='\r'||c==='\n'){if(c==='\r'&&s[i+1]==='\n')i++;pushRow();continue}
  if(closed){if(c===' ')continue;throw Error('Unexpected character after closing quote at row '+(rows.length+1));}
  if(c==='"'){if(cell)throw Error('Quote inside unquoted cell at row '+(rows.length+1));quoted=true;continue}
  cell+=c;
 }
 if(quoted)throw Error('Unclosed quoted cell.');
 if(row.length||cell)pushRow();
 if(rows.length<2)throw Error('A header row and at least one item row are required.');
 if(rows.length>501)throw Error('Maximum 500 item rows per import.');
 return rows;
}
function parse(content){
 const first=String(content??'').replace(/^\uFEFF/,'').split(/\r?\n/,1)[0];
 const delimiter=first.includes('\t')?'\t':',', rows=rowsOf(content,delimiter), idx={},h=rows[0].map(v=>heading(v)==='gst'&&S(v).includes('%')?'gstpercent':heading(v));
 h.forEach((v,i)=>{const k=Object.keys(headers).find(k=>headers[k].includes(v));if(k){if(k in idx)throw Error('Duplicate column: '+k);idx[k]=i}});
 for(const k of required)if(!(k in idx))throw Error('Missing required header: '+k);
 return rows.slice(1).map((r,i)=>{
  if(r.length!==h.length)throw Error('Row '+(i+2)+': expected '+h.length+' columns, got '+r.length+'.');
  const x={row:i+2};for(const k of Object.keys(headers))x[k]=S(r[idx[k]]);
  return x;
 });
}
function isDuplicate(d,purchases){
 const party=key(d.party), bill=key(d.supplierInvoice), gst=key(d.gstin);
 // Includes legacy alternate field names. Even cancelled/deleted numbers
 // require operator verification rather than creating a second supplier bill.
 return Array.isArray(purchases)&&purchases.some(p=>{
  const b=key(p?.supplierInvoice||p?.supplierBillNo||p?.supplierInvoiceNo||p?.billNo);
  return b&&b===bill&&((gst&&key(p?.gstin||p?.supplierGSTIN)===gst)||(party&&key(p?.party||p?.supplier||p?.supplierName||p?.vendor)===party));
 });
}
function validate(content,purchases=[]){
 const raw=Array.isArray(content)?content:parse(content), groups=[], errors=[];
 for(const r of raw){
  let x={...r,party:word(r.party),supplierInvoice:S(r.supplierInvoice),date:iso(r.date),gstin:S(r.gstin).toUpperCase(),taxType:taxType(r.taxType),
  description:S(r.description),hsn:S(r.hsn),unit:S(r.unit),qty:amount(r.qty),rate:amount(r.rate),gstRate:amount(r.gstRate),
  discount:S(r.discount)===''?0:amount(r.discount),roundOff:S(r.roundOff)===''?null:amount(r.roundOff),ocrTotal:S(r.ocrTotal)===''?null:amount(r.ocrTotal)};
  const err=msg=>errors.push('Row '+r.row+': '+msg);
  let bad=false;const fail=msg=>{bad=true;err(msg)};
  if(!key(x.party)||!key(x.supplierInvoice)||x.supplierInvoice.length>80||x.party.length>180)fail('check supplier and bill number');
  if(!x.date)fail('date must be YYYY-MM-DD or DD/MM/YYYY');
  if(!gstOK(x.gstin))fail('supplier GSTIN invalid');
  if(!x.taxType)fail('tax type must be IGST, CGST+SGST or Exempt');
  if(!x.description||x.description.length>1000||![4,6,8].includes(x.hsn.length)||!/^\d+$/.test(x.hsn))fail('valid description and 4/6/8 digit HSN required');
  if(!x.unit||x.unit.length>35||!(x.qty>0)||x.rate===null||x.rate<0)fail('explicit unit, positive qty and non-negative rate required');
  if(x.discount===null||x.discount<0||x.discount>100)fail('invalid discount %');
  if(x.gstRate===null||x.gstRate<0||x.gstRate>100||(x.taxType==='Exempt'&&x.gstRate!==0))fail('enter printed GST % for each item, zero for Exempt');
  if(S(r.roundOff)!==''&&(x.roundOff===null||Math.abs(x.roundOff)>10000||round(x.roundOff)!==x.roundOff))fail('invalid round off');
  if(S(r.ocrTotal)!==''&&(x.ocrTotal===null||x.ocrTotal<=0||round(x.ocrTotal)!==x.ocrTotal))fail('invalid printed bill total');
  if(bad)continue;
  const same=groups.filter(g=>key(g.supplierInvoice)===key(x.supplierInvoice)&&(key(g.party)===key(x.party)||(x.gstin&&g.gstin===x.gstin)));
  if(same.length>1){fail('supplier/bill identity is ambiguous');continue}
  let g=same[0];
  if(!g){g={type:'aerovex-purchase-draft-v1',party:x.party,supplierInvoice:x.supplierInvoice,date:x.date,gstin:x.gstin,taxType:x.taxType,ocrTotal:x.ocrTotal,roundOff:x.roundOff,items:[],rows:[],issues:[]};groups.push(g)}
  const issue=msg=>g.issues.push('Row '+r.row+': '+msg);
  if(key(g.party)!==key(x.party)||g.date!==x.date||g.taxType!==x.taxType||g.gstin&&x.gstin&&g.gstin!==x.gstin||g.supplierInvoice!==x.supplierInvoice)issue('same invoice has conflicting supplier, bill, GSTIN, date or tax type');
  if(!g.gstin&&x.gstin)g.gstin=x.gstin;
  for(const k of ['ocrTotal','roundOff'])if(x[k]!==null){if(g[k]!==null&&g[k]!==x[k])issue('conflicting '+k+' for same supplier bill');else g[k]=x[k]}
  const item={description:x.description,hsn:x.hsn,qty:x.qty,unit:x.unit,rate:x.rate,discount:x.discount,gstRate:x.gstRate};
  if(g.items.some(y=>JSON.stringify(y)===JSON.stringify(item)))issue('identical item repeated; verify it is not a duplicated imported row');
  if(g.items.length>=100)issue('maximum 100 lines per invoice in native review');
  g.items.push(item);g.rows.push(r.row);
 }
 for(const g of groups){
  const subtotal=g.items.reduce((s,x)=>s+Math.round(round(x.qty*x.rate*(1-x.discount/100))*100),0);
  const gst=g.items.reduce((s,x)=>s+Math.round(round(round(x.qty*x.rate*(1-x.discount/100))*x.gstRate/100)*100),0);
  g.roundOff=g.roundOff??0;g.taxable=subtotal/100;g.gst=gst/100;g.total=(subtotal+gst+Math.round(g.roundOff*100))/100;
  if(g.ocrTotal===null)g.issues.push('Printed bill total is required (enter on first matching item row).');
  else if(g.total<=0||Math.abs(g.total-g.ocrTotal)>0.02000001)g.issues.push('Printed total '+g.ocrTotal.toFixed(2)+' does not match calculated total '+g.total.toFixed(2)+'. Check quantities, GST, discount, round off or charges.');
  if(gst===0&&g.taxType!=='Exempt')g.issues.push('GST is zero on all items; verify the tax type and printed GST.');
  if(isDuplicate(g,purchases))g.issues.push('Supplier bill already recorded in ERP; duplicate blocked.');
 }
 // Do not permit staging a partial file with an invalid item row (it may
 // belong to a seemingly valid bill whose calculated total still matches).
 if(errors.length)for(const g of groups)g.issues.push('Fix invalid import rows before staging any invoice.');
 return {groups,errors};
}
const sample='Supplier,Supplier Bill No,Bill Date,Supplier GSTIN,Tax Type,Description,HSN,Qty,Unit,Rate,Discount %,GST %,Round Off,Printed Bill Total\r\nExample Supplier,EX-001,2026-12-01,,IGST,Example product including size and material,8421,2,Nos,100,0,18,0,236\r\n';
const api={parse,validate,isDuplicate,iso,amount,sample};
root.AerovexPurchaseImport=api;
if(typeof document==='undefined'||typeof db==='undefined'||typeof show!=='function')return;
const $=id=>document.getElementById(id), money=x=>Number(x).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
function download(name,text,mime){
 const url=URL.createObjectURL(new Blob([text],{type:mime}));const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2500);
}
function draftFor(g){
 return {type:'aerovex-purchase-draft-v1',party:g.party,supplierInvoice:g.supplierInvoice,date:g.date,gstin:g.gstin,taxType:g.taxType,roundOff:g.roundOff,ocrTotal:g.ocrTotal,items:g.items,ocrText:'Structured import: verify every field against original supplier invoice. No posting until you confirm.'};
}
function staged(g){
 if(isDuplicate(g,db.purchases))return alert('Supplier bill now exists. Recheck import; no new entry saved.');
 if(typeof root.axPurchaseBillPhoto!=='function')return alert('Native purchase review unavailable. Download reviewed draft and reopen purchase review after refreshing.');
 const payload=JSON.stringify(draftFor(g));root.axPurchaseBillPhoto();
 const input=$('axOCRImport');if(!input)return alert('Native draft import unavailable. No data saved.');
 try{
  const transfer=new DataTransfer();transfer.items.add(new File([payload],'reviewed-purchase-import-draft.json',{type:'application/json'}));input.files=transfer.files;
  // Existing native .json handler performs an editable review. Never
  // submit or save programmatically. Install stricter final recheck.
  const observer=new MutationObserver(()=>{
   const f=$('axOCRPurchaseForm');
   if(!f||!f.elements?.supplierInvoice)return;
   observer.disconnect();
   const note=document.createElement('p');note.textContent='Imported draft only. GST % is the supplied invoice rate. Compare every line with the original supplier bill before Confirm & Save; this does not claim ITC.';note.style.cssText='padding:8px;background:#e7f7ec;border:1px solid #b4dec3';f.prepend(note);
   f.addEventListener('submit',ev=>{
    const total=amount(f.elements.ocrTotal.value);
    const fields=[...f.querySelectorAll('.axOCRLine')].map(l=>Object.fromEntries([...l.querySelectorAll('[data-bill-field]')].map(e=>[e.dataset.billField,e.value])));
    const header={party:f.elements.party.value,supplierInvoice:f.elements.supplierInvoice.value,date:f.elements.date.value,gstin:f.elements.gstin.value,taxType:f.elements.taxType.value,roundOff:f.elements.roundOff.value,ocrTotal:f.elements.ocrTotal.value};
    const checked=validate(fields.map((l,i)=>({...header,...l,row:i+2})),db.purchases);
    const problems=[...checked.errors,...checked.groups.flatMap(b=>b.issues)];
    if(total===null||!checked.groups.length||problems.length){ev.preventDefault();ev.stopImmediatePropagation();alert('Cannot save imported bill: '+(problems.join('; ')||'printed total required'));return}
   },true);
  });
  const box=$('modalBody');observer.observe(box,{childList:true,subtree:true});setTimeout(()=>observer.disconnect(),8000);
  input.dispatchEvent(new Event('change',{bubbles:true}));
 }catch(e){
  download('Aerovex_Purchase_Draft.json',payload,'application/json');
  alert('This browser cannot directly hand over the draft. Choose the downloaded JSON in Import reviewed bill; no entry saved.');
 }
}
const table=(h,rows)=>'<div style="overflow:auto"><table style="width:100%;border-collapse:collapse"><thead><tr>'+h.map(x=>'<th style="background:#e4f3eb;border:1px solid #c6dbcf;padding:7px">'+E(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td style="border:1px solid #c6dbcf;padding:7px;vertical-align:top">'+E(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
function openImport(){
 show('Purchase Bill Import — V126','<section class="axAB"><p><b>Local CSV / Excel import.</b> In Excel, save as CSV UTF-8 or copy/paste the table (tab-separated). One row per item. Repeat supplier, bill number, date and tax type for each item. GST %, qty, unit and rate are mandatory; supplier printed total on first row. No live records are created by import.</p><p><button type="button" id="axPITemplate">Download CSV template</button> <button type="button" id="axPIPhoto">Bill photo / PDF image</button></p><label>Select CSV/TSV file <input id="axPIFile" type="file" accept=".csv,.tsv,.txt,text/csv,text/plain,text/tab-separated-values"></label><label style="display:block">Or paste spreadsheet rows, with header<textarea id="axPIText" rows="6" style="display:block;width:100%;box-sizing:border-box" placeholder="Paste CSV or Excel rows here"></textarea></label><p><button class="primary" type="button" id="axPIValidate">Validate & group bills</button></p><div id="axPIResult" aria-live="polite"></div><details><summary>Supplier PDF / free-form text</summary><p>Native local OCR accepts images, not PDF files. Save an image of the invoice page or take a clear screenshot and choose Bill photo. For selectable PDF text, paste it here to start the editable OCR review. Check every field; free-form text is not a structured import.</p><textarea id="axPIFreeText" rows="4" style="width:100%;box-sizing:border-box" placeholder="Paste text copied from PDF"></textarea><button id="axPIFreeReview" type="button">Open text review</button></details></section>');
 const result=$('axPIResult');let parsed=null;
 const draw=()=>{
  parsed=null;result.replaceChildren();try{
   parsed=validate($('axPIText').value,db.purchases);
   const p=document.createElement('p');p.textContent=parsed.groups.length+' grouped supplier bills · '+parsed.errors.length+' invalid rows · '+parsed.groups.filter(g=>!g.issues.length).length+' ready for native review';result.append(p);
   if(parsed.errors.length){const ul=document.createElement('ul');for(const err of parsed.errors){const li=document.createElement('li');li.textContent=err;ul.append(li)}result.append(ul)}
   for(const g of parsed.groups){
    const card=document.createElement('article');card.style.cssText='border:1px solid #b4d2c0;border-radius:8px;padding:9px;margin:9px 0;overflow-wrap:anywhere';card.innerHTML='<h3>'+E(g.party)+' · '+E(g.supplierInvoice)+'</h3><p>'+E(g.date)+' · '+E(g.taxType)+' · '+g.items.length+' items</p>'+table(['Description','HSN','Qty / unit','Rate','GST %'],g.items.map(x=>[x.description,x.hsn,x.qty+' '+x.unit,money(x.rate),x.gstRate]))+'<p>Taxable ₹'+money(g.taxable)+' · GST ₹'+money(g.gst)+' · Round off ₹'+money(g.roundOff)+' · Total ₹'+money(g.total)+'<br>Printed total: '+(g.ocrTotal===null?'Missing':'₹'+money(g.ocrTotal))+'</p>';
    if(g.issues.length){const ul=document.createElement('ul');ul.style.color='#a32923';for(const err of g.issues){const li=document.createElement('li');li.textContent=err;ul.append(li)}card.append(ul)}
    else{
     const b=document.createElement('button');b.type='button';b.className='primary';b.textContent='Open native review (one bill)';b.onclick=()=>staged(g);card.append(b);
     const dl=document.createElement('button');dl.type='button';dl.textContent='Download reviewed draft JSON';dl.onclick=()=>download('Aerovex_Purchase_Draft.json',JSON.stringify(draftFor(g),null,2),'application/json');card.append(dl);
    }
    result.append(card);
   }
  }catch(e){result.textContent='Import rejected: '+e.message}
 };
 $('axPIValidate').onclick=draw;
 $('axPIText').oninput=()=>{parsed=null;result.textContent='Text changed; validate again before opening review.'};
 $('axPITemplate').onclick=()=>download('Aerovex_Purchase_Import_Template.csv',sample,'text/csv;charset=utf-8');
 $('axPIPhoto').onclick=()=>root.axPurchaseBillPhoto?.();
 $('axPIFile').onchange=async e=>{const target=e.target,f=target.files?.[0];if(!f)return;try{if(f.size>2_000_000)throw Error('Maximum file size 2 MB.');const t=await f.text();if(!target.isConnected||target.files?.[0]!==f)return;$('axPIText').value=t;draw()}catch(error){if(result.isConnected)result.textContent=error.message}};
 $('axPIFreeReview').onclick=()=>{
  const t=S($('axPIFreeText').value);if(!t||t.length>200000)return alert('Paste PDF text up to 200,000 characters.');
  root.axPurchaseBillPhoto?.();const manual=$('axOCRManual');
  if(!manual)return alert('Native OCR review unavailable; use bill screenshot.');
  manual.click();const raw=$('axOCRRaw'),reparse=$('axOCRReparse');
  if(!raw||!reparse)return alert('Use the native manual review or photo instead.');
  raw.value=t;reparse.click();
 };
}
api.open=openImport;
const previous=root.openModule;root.openModule=function(name){if(name==='Purchase Import')return openImport();return previous?.apply(this,arguments)};
})(typeof window!=='undefined'?window:globalThis);
