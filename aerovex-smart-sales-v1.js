/* Aerovex Smart Sales Assistant — zero AI API charges.
 * Read-only analysis, local OCR and unsaved document drafts. Never posts or sends anything. */
(function(root){
'use strict';
const S=v=>String(v??'').trim(), N=v=>v===null||v===undefined||S(v)===''?null:Number.isFinite(Number(S(v).replace(/,/g,'')))?Number(S(v).replace(/,/g,'')):null;
const norm=v=>S(v).toLowerCase().replace(/\s+/g,' '), round=v=>Math.round((v+Number.EPSILON)*100)/100;
const esc=v=>S(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const list=(d,k)=>Array.isArray(d?.[k])?d[k]:[];
const active=x=>!!x&&!x.voided&&!x.cancelled&&!x.isDeleted&&!x.archived&&!x.deleted&&!['void','invalid','cancelled','canceled','deleted','reversed','archived'].includes(norm(x.status));
const party=x=>S(x?.party||x?.name||x?.customerName||x?.f0);
const ident=x=>S(x?.documentNo||x?.quotationNo||x?.invoiceNo||x?.orderNo||x?.challanNo||x?.no);
const lines=x=>Array.isArray(x?.items)&&x.items.length?x.items:[x];
const date=x=>{const s=S(x?.date||x?.invoiceDate||x?.createdAt);const m=s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);return /^\d{4}-\d{2}-\d{2}/.test(s)?s.slice(0,10):m?m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0'):''};
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const money=v=>v===null?'Not recorded':'₹'+round(v).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const total=x=>N(x.total??x.amount)??(N(x.taxable)!==null&&N(x.gst)!==null?round(N(x.taxable)+N(x.gst)):null);
const key=x=>[x.description??x.name??x.product,x.moc,x.micron,x.size,x.unit].map(norm).join('|');
function rates(d,item,customer=''){
 if(!S(item.description)||!S(item.unit))return {sales:[],purchase:[]};
 let rows=[];
 for(const [collection,type] of [['quotations','Quote'],['invoices','Sale'],['purchases','Purchase']]){
  for(const x of list(d,collection).filter(active)){
   for(const l of lines(x)){
    if(key(l)!==key(item)||N(l.rate)===null||N(l.rate)<=0||!date(x))continue;
    const discount=N(l.discount)??0;if(discount<0||discount>100)continue;
    rows.push({type,party:party(x),date:date(x),no:ident(x),rate:round(N(l.rate)*(1-discount/100)),hsn:S(l.hsn)});
   }
  }
 }
 rows.sort((a,b)=>b.date.localeCompare(a.date));
 const sales=rows.filter(x=>x.type!=='Purchase'), purchase=rows.filter(x=>x.type==='Purchase');
 const own=sales.filter(x=>norm(x.party)===norm(customer));
 return {sales:own.length?own:sales,purchase};
}
function uniqueDocs(rows){
 const counts=new Map();for(const x of rows.filter(active)){const id=norm(ident(x));if(id)counts.set(id,(counts.get(id)||0)+1)}
 return rows.filter(x=>active(x)&&ident(x)&&counts.get(norm(ident(x)))===1);
}
function snapshot(d,now=today()){
 const quotes=list(d,'quotations'), validQ=uniqueDocs(quotes), orders=uniqueDocs(list(d,'salesOrders')),
 challans=uniqueDocs(list(d,'challans')), invoices=uniqueDocs(list(d,'invoices')), receipts=uniqueDocs(list(d,'receipts'));
 const names=new Map();for(const k of ['parties','quotations','salesOrders','invoices','receipts'])for(const x of list(d,k)){if(active(x)&&party(x))names.set(norm(party(x)),party(x))}
 const followups=[];
 for(const q of validQ){
  const id=ident(q), fs=list(d,'quotationFollowups').filter(x=>active(x)&&norm(x.quotationNo)===norm(id)).sort((a,b)=>S(b.date).localeCompare(S(a.date)));
  const last=fs[0], st=norm(last?.status||q.status);
  if(['won','lost','closed','converted','on hold'].includes(st))continue;
  const linked=orders.some(o=>norm(o.sourceQuotation||o.quotationNo||o.sourceQuotationNo)===norm(id));
  if(linked)continue;
  const due=S(last?.nextDate); const age=date(q)?Math.floor((Date.parse(now)-Date.parse(date(q)))/86400000):null;
  if(due&&due<=now||!due&&age!==null&&age>=3)followups.push({no:id,party:party(q),date:date(q),due:due||'Suggested: 3+ days',index:quotes.indexOf(q)});
 }
 const outstanding=[];
 for(const [k,p] of names){
  const allI=list(d,'invoices').filter(x=>active(x)&&norm(party(x))===k), allR=list(d,'receipts').filter(x=>active(x)&&norm(party(x))===k);
  const i=invoices.filter(x=>norm(party(x))===k), r=receipts.filter(x=>norm(party(x))===k);
  const valid=i.length===allI.length&&r.length===allR.length&&[...i,...r].every(x=>total(x)!==null&&total(x)>=0);
  if(!allI.length&&!allR.length)continue;
  if(!valid){outstanding.push({party:p,balance:null,note:'Missing/duplicate reference or amount; verify ledger'});continue}
  const bal=round(i.reduce((z,x)=>z+total(x),0)-r.reduce((z,x)=>z+total(x),0));
  if(bal>0)outstanding.push({party:p,balance:bal,note:'Invoice less receipts; verify credits/adjustments'});
 }
 outstanding.sort((a,b)=>(b.balance??-1)-(a.balance??-1));
 const pending=list(d,'salesOrders').filter(x=>active(x)&&!orders.includes(x)&&!['closed','completed','dispatched','delivered'].includes(norm(x.status))).map(x=>({party:party(x),no:ident(x)||'Unnumbered order',index:list(d,'salesOrders').indexOf(x),rows:[],problem:true}));
 for(const o of orders){
  if(['closed','completed','dispatched','delivered'].includes(norm(o.status)))continue;
  const id=ident(o), originals=Array.isArray(o.items)?o.items:[], used=originals.map(()=>0);
  let problem=!originals.length||originals.some(l=>N(l.qty)===null||N(l.qty)<=0);
  const linked=list(d,'challans').filter(x=>active(x)&&norm(x.sourceSalesOrder)===norm(id));
  if(linked.some(x=>!challans.includes(x)))problem=true;
  for(const c of linked){
   if(norm(party(c))!==norm(party(o))||!Array.isArray(c.items)||!c.items.length){problem=true;continue}
   for(const l of c.items){
    const q=N(l.qty), idx=N(l.sourceLine);
    const same=(a,b)=>norm(a.description)===norm(b.description)&&norm(a.size)===norm(b.size)&&norm(a.micron)===norm(b.micron)&&norm(a.moc)===norm(b.moc)&&norm(a.hsn)===norm(b.hsn)&&norm(a.unit)===norm(b.unit);
    const match=originals.map((a,j)=>same(a,l)?j:-1).filter(j=>j>=0);
    const j=Number.isInteger(idx)&&match.includes(idx)?idx:match.length===1?match[0]:-1;
    if(j<0||q===null||q<=0){problem=true;continue}used[j]+=q;
   }
  }
  // No silent closure based on non-linked dispatches; show review, not a fabricated confirmed pending.
  const legacy=list(d,'challans').some(c=>active(c)&&!S(c.sourceSalesOrder)&&((Number.isInteger(c.sourceSalesOrderIndex)&&c.sourceSalesOrderIndex===list(d,'salesOrders').indexOf(o))||norm(party(c))===norm(party(o))));
  if(legacy)problem=true;
  if(originals.some((l,j)=>used[j]>(N(l.qty)??0)+.00001))problem=true;
  const rows=originals.map((l,j)=>({description:S(l.description),qty:Math.max(0,round((N(l.qty)??0)-used[j])),unit:S(l.unit)})).filter(l=>l.qty>0);
  if(problem||rows.length)pending.push({party:party(o),no:id,index:list(d,'salesOrders').indexOf(o),rows,problem});
 }
 const month=now.slice(0,7), monthRows=invoices.filter(x=>date(x).startsWith(month));
 const salesReview=list(d,'invoices').filter(x=>active(x)&&date(x).startsWith(month)).length!==monthRows.length||monthRows.some(x=>total(x)===null);
 return {followups,outstanding,pending,names:[...names.values()].sort(),sales:salesReview?null:round(monthRows.reduce((z,x)=>z+total(x),0)),salesReview};
}
function parse(text,d){
 const raw=S(text), data=raw.split(/\r?\n/).map(S).filter(Boolean), names=snapshot(d).names;
 const exact=data.find(l=>/^(?:customer|party|company|to)\s*[:=-]/i.test(l));
 let customer=exact?exact.replace(/^[^:=-]+[:=-]\s*/,''):'';
 if(!customer){
  const candidates=names.filter(p=>norm(p).length>=3&&norm(raw).includes(norm(p))).sort((a,b)=>b.length-a.length);
  if(candidates.length&&candidates.every(p=>norm(candidates[0]).includes(norm(p))))customer=candidates[0];
 }
 const refLine=data.find(l=>/^(?:PO|RFQ|Enquiry)(?:\s*(?:no\.?|number|ref(?:erence)?))?\s*[:#=-]/i.test(l));
 const ref=refLine?refLine.replace(/^[^:#=-]+[:#=-]\s*/,''):'';
 const items=[];
 for(let line of data){
  if(/^(?:customer|party|company|to|date|gstin|po|rfq|enquiry|address|payment|delivery|total|tax|gst)\s*[:#=-]/i.test(line)||line===refLine)continue;
  if(customer)line=line.replace(new RegExp(customer.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i'),'').replace(/^\s*[-,:]\s*/,'');
  line=line.replace(/^(?:please\s+)?(?:quote\s+(?:for\s+)?|order\s+|item\s*[:=-]\s*)/i,'').trim();
  const q=line.match(/\b(?:qty|quantity)\s*[:=~-]?\s*(\d[\d,]*(?:\.\d+)?)\s*(nos?\b|ns\b|pcs?\b|pieces?\b|mtr\b|meters?\b|sets?\b)?/i)||line.match(/\b(\d[\d,]*(?:\.\d+)?)\s*(nos?\b|ns\b|pcs?\b|pieces?\b|mtr\b|meters?\b|sets?\b)/i);
  if(!q||N(q[1])===null||N(q[1])<=0)continue;
  const rate=line.match(/\b(?:rate|price)\s*[:=~-]?\s*(?:₹|rs\.?\s*)?(\d[\d,]*(?:\.\d+)?)/i)||line.match(/@\s*(?:₹|rs\.?\s*)?(\d[\d,]*(?:\.\d+)?)/i);
  const description=line.replace(q[0],'').replace(rate?.[0]||'','').replace(/^\s*\d+[.)]\s*/,'').replace(/^[\s,;:\-]+|[\s,;:\-]+$/g,'');
  if(!/[a-z]/i.test(description))continue;
  const unit=/^(mtr|meter)/i.test(q[2]||'')?'Mtr':/^set/i.test(q[2]||'')?'Set':q[2]?'Nos':'';
  items.push({description,qty:N(q[1]),unit,rate:rate?N(rate[1]):null});
 }
 return {customer,ref,items,source:raw};
}
root.AerovexSmartSales={snapshot,rates,parse,active,key};
if(typeof document==='undefined'||typeof db==='undefined'||typeof show!=='function')return;
const $=id=>document.getElementById(id);
const panelId='axSmartSalesPanel';
const button=(label,act)=>'<button type="button" data-axsmart="'+act+'">'+esc(label)+'</button>';
const listHtml=(rows,fn,empty)=>rows.length?rows.slice(0,20).map(fn).join(''):'<p class="axSmartMuted">'+esc(empty)+'</p>';
function copy(msg){if(navigator.clipboard?.writeText)navigator.clipboard.writeText(msg).then(()=>alert('Message copied. Nothing sent.')).catch(()=>prompt('Copy message',msg));else prompt('Copy message',msg)}
function openTasks(tab='all'){
 const s=snapshot(db);
 const f=listHtml(s.followups,(x)=>'<div class="axSmartRow"><b>'+esc(x.party)+' · '+esc(x.no)+'</b><small>'+esc(x.due)+'</small>'+button('Copy follow-up','fu:'+x.index)+'</div>','No due or suggested follow-ups recorded.');
 const o=listHtml(s.outstanding,(x,i)=>'<div class="axSmartRow"><b>'+esc(x.party)+' · '+(x.balance===null?'Review':money(x.balance))+'</b><small>'+esc(x.note)+'</small>'+(x.balance===null?'':button('Copy reminder','pay:'+i))+'</div>','No positive customer balance found in invoice/receipt data.');
 const p=listHtml(s.pending,(x)=>'<div class="axSmartRow"><b>'+esc(x.party)+' · '+esc(x.no)+'</b><small>'+esc(x.problem?'Review: missing/conflicting or unlinked dispatch data':x.rows.map(l=>l.description+' — '+l.qty+' '+l.unit).join(' | '))+'</small>'+button('Open billing flow','order:'+x.index)+'</div>','No open linked sales-order lines.');
 show('Smart Sales Assistant • Today','<div class="axSmart">'+(tab==='all'||tab==='fu'?'<h3>Quotation follow-ups ('+s.followups.length+')</h3>'+f:'')+(tab==='all'||tab==='pay'?'<h3>Outstanding customer balances ('+s.outstanding.length+')</h3>'+o:'')+(tab==='all'||tab==='orders'?'<h3>Pending dispatch / review ('+s.pending.length+')</h3>'+p:'')+'<p class="axSmartMuted">This device’s ERP records. Sync first if another device changed entries. No records changed. Reminder drafts are never sent automatically.</p></div>');
 $('modalBody').querySelectorAll('[data-axsmart]').forEach(b=>b.onclick=()=>{
  const [act,i]=b.dataset.axsmart.split(':');
  if(act==='fu'){const x=s.followups.find(x=>x.index===+i);if(x)copy('Hello, following up on Aerovex quotation '+x.no+'. Please let us know whether you require any clarification or would like to proceed. Thank you, Aerovex Filtration.')}
  if(act==='pay'){const x=s.outstanding[+i];if(x)copy('Hello, as per our current records, the outstanding balance is '+money(x.balance)+'. Kindly confirm your payment status, or let us know if any adjustment is required. Thank you, Aerovex Filtration.')}
  if(act==='order')root.axOpenSalesBilling?.('order',+i);
 });
}
let ocrPromise;
async function readPhoto(file,status){
 if(!file||!/^image\//.test(file.type)||file.size>20*1024*1024)throw Error('Choose a photo below 20 MB.');
 if(!root.Tesseract?.createWorker){
  ocrPromise ||= new Promise((resolve,reject)=>{const t=document.createElement('script');t.src='https://cdnjs.cloudflare.com/ajax/libs/tesseract.js/5.1.1/tesseract.min.js';t.onload=()=>root.Tesseract?.createWorker?resolve():reject(Error('OCR unavailable'));t.onerror=()=>reject(Error('OCR download failed. Paste text instead.'));document.head.append(t)}).catch(e=>{ocrPromise=null;throw e});
  await ocrPromise;
 }
 const worker=await root.Tesseract.createWorker('eng',1,{logger:m=>{if(m.status==='recognizing text')status.textContent='Reading photo '+Math.round(m.progress*100)+'%'}});
 try{return (await worker.recognize(file)).data.text}finally{await worker.terminate()}
}
function openDraft(){
 show('Smart enquiry / PO → Draft','<div class="axSmart"><p>Paste customer message, use phone keyboard voice typing, or select a clear PO/enquiry photo. Photo recognition runs in this browser, no paid AI service.</p><label>Document type<select id="axSmartKind"><option value="quotation">Quotation</option><option value="order">Sales Order / PO</option></select></label><label>Photo (optional)<input id="axSmartPhoto" type="file" accept="image/*"></label>'+button('Read photo','ocr')+'<p id="axSmartStatus" aria-live="polite"></p><label>Enquiry / PO text<textarea rows="6" id="axSmartText" placeholder="Company: Example Industries&#10;PO: PO-001&#10;PP pleated cartridge 20 inch 5 micron – 40 Nos @ 250"></textarea></label>'+button('Auto extract draft','extract')+'<div id="axSmartPreview"></div><p class="axSmartMuted">Only explicit quantities/rates are extracted. Free-form text and OCR may be imperfect; review against the original before saving.</p></div>');
 const box=$('modalBody');
 box.querySelector('[data-axsmart="ocr"]').onclick=async(e)=>{const b=e.currentTarget,status=$('axSmartStatus'),target=$('axSmartText');b.disabled=true;status.textContent='Loading free local OCR…';try{const t=await readPhoto($('axSmartPhoto').files[0],status);target.value=t;status.textContent='Text read. Review and tap Auto extract draft.'}catch(e){status.textContent=e.message}finally{b.disabled=false}};
 box.querySelector('[data-axsmart="extract"]').onclick=()=>{
  const d=parse($('axSmartText').value,db), preview=$('axSmartPreview');
  if(!d.items.length){preview.textContent='No explicit quantities detected. Use a line with Qty or Nos; no record saved.';return}
  preview.innerHTML='<div class="axSmartRow"><h3>Review extracted draft</h3><label>Customer<input id="axSmartParty" value="'+esc(d.customer)+'" required></label><label>PO / RFQ reference<input id="axSmartRef" value="'+esc(d.ref)+'"></label>'+d.items.map((it,i)=>{
    const history=rates(db,it,d.customer), last=history.sales[0];const rate=it.rate;
    return '<fieldset class="axSmartLine"><label>Description<textarea data-sm="description">'+esc(it.description)+'</textarea></label><label>Qty<input data-sm="qty" type="number" min=".001" step="any" value="'+it.qty+'"></label><label>Unit<input data-sm="unit" value="'+esc(it.unit)+'"></label><label>Rate (excl. GST)<input data-sm="rate" type="number" min="0" step=".01" value="'+(rate??'')+'"></label>'+(last?'<small>Exact-spec history: '+money(last.rate)+' ('+esc(last.no)+', '+esc(last.date)+', '+esc(last.party)+')</small><button type="button" data-sm-rate="'+last.rate+'">Use previous rate</button>':'<small>Exact-spec rate not found. Enter verified rate if needed.</small>')+'</fieldset>'
  }).join('')+button('Open existing ERP draft','handoff')+'<p class="axSmartMuted">No save yet. Existing ERP master, HSN/GST and number safeguards remain active.</p></div>';
  preview.querySelectorAll('[data-sm-rate]').forEach(b=>b.onclick=()=>b.closest('fieldset').querySelector('[data-sm="rate"]').value=b.dataset.smRate);
  preview.querySelector('[data-axsmart="handoff"]').onclick=()=>{
   const customer=S($('axSmartParty').value),ref=S($('axSmartRef').value),kind=$('axSmartKind').value;
   const items=[...preview.querySelectorAll('fieldset')].map(row=>Object.fromEntries([...row.querySelectorAll('[data-sm]')].map(el=>[el.dataset.sm,el.value])));
   if(!customer||items.some(l=>!S(l.description)||N(l.qty)===null||N(l.qty)<=0||!S(l.unit)))return alert('Verify customer, item, quantity and unit first.');
   const isOrder=kind==='order';
   if(!isOrder&&items.some(l=>N(l.rate)===null||N(l.rate)<0))return alert('Enter verified rates before opening quotation draft.');
   if(isOrder&&ref&&list(db,'salesOrders').some(o=>active(o)&&norm(party(o))===norm(customer)&&[o.ref,o.poRef,o.poNo].some(v=>norm(v)===norm(ref))))return alert('This customer PO/reference is already recorded. Open the existing order to prevent duplicate entry.');
   if(isOrder)root.axDetailedDocument('Sales Order / PO');else root.axCorporateQuotation();
   const form=$(isOrder?'axDocForm':'axMncQuote'), rows=$(isOrder?'axDocLines':'axMncLines');if(!form||!rows)return alert('ERP draft form unavailable. No data saved.');
   for(const [k,v] of [['party',customer],['ref',ref],['poRef',ref]]){const el=form.elements.namedItem(k);if(el&&v){el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}))}}
   rows.replaceChildren();for(const l of items){(isOrder?root.axAddDocLine:root.axAddQuoteLine)();const row=rows.lastElementChild;for(const [k,v] of Object.entries(l)){const el=row?.querySelector('[data-field="'+k+'"]');if(el){el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}}}
   const note=document.createElement('p');note.className='axSmartMuted';note.textContent='Smart draft loaded. Verify specifications, GST, rates and all fields against the original before Save & Preview.';form.prepend(note);
  };
 };
}
function openRates(){
 const known=new Map();
 for(const k of ['quotations','invoices','purchases'])for(const x of list(db,k).filter(active))for(const l of lines(x)){
  if(S(l.description)&&S(l.unit)&&!known.has(key(l)))known.set(key(l),l);
 }
 const products=[...known.values()].sort((a,b)=>S(a.description).localeCompare(S(b.description)));
 show('Smart rate & margin','<div class="axSmart"><p>Exact product specification and unit match only. Past rates are reference, not promised prices.</p><label>Choose recorded product<select id="axSmartHistoryProduct"><option value="">Select or enter details</option>'+products.map((p,i)=>'<option value="'+i+'">'+esc([p.description,p.moc,p.micron,p.size,p.unit].filter(Boolean).join(' · '))+'</option>').join('')+'</select></label><label>Customer (optional)<input id="axSmartRateParty"></label><label>Description<input id="axSmartRateDesc"></label><label>MOC<input id="axSmartRateMoc"></label><label>Micron<input id="axSmartRateMicron"></label><label>Size<input id="axSmartRateSize"></label><label>Unit<input id="axSmartRateUnit" value="Nos"></label><label>Proposed selling rate (excl. GST)<input id="axSmartRateSell" type="number" min="0" step=".01"></label><label>Verified unit cost (optional)<input id="axSmartRateCost" type="number" min="0" step=".01"></label>'+button('Find rates and calculate','rate')+'<div id="axSmartRateResult"></div></div>');
 $('axSmartHistoryProduct').onchange=()=>{
  const value=$('axSmartHistoryProduct').value;if(value==='')return;
  const p=products[Number(value)];if(!p)return;
  for(const [suffix,k] of [['Desc','description'],['Moc','moc'],['Micron','micron'],['Size','size'],['Unit','unit']])$('axSmartRate'+suffix).value=S(p[k]);
  $('modalBody').querySelector('[data-axsmart="rate"]').click();
 };
 $('modalBody').querySelector('[data-axsmart="rate"]').onclick=()=>{
  const item={description:$('axSmartRateDesc').value,moc:$('axSmartRateMoc').value,micron:$('axSmartRateMicron').value,size:$('axSmartRateSize').value,unit:$('axSmartRateUnit').value};
  const hist=rates(db,item,$('axSmartRateParty').value);
  const sell=N($('axSmartRateSell').value),given=N($('axSmartRateCost').value),cost=given??hist.purchase[0]?.rate??null;
  const card=x=>'<div class="axSmartRow"><b>'+money(x.rate)+' · '+esc(x.type)+'</b><small>'+esc(x.party)+' | '+esc(x.no)+' | '+esc(x.date)+'</small></div>';
  $('axSmartRateResult').innerHTML='<h3>Historical selling rates</h3>'+listHtml(hist.sales,card,'No exact recorded selling rate.')+'<h3>Historical purchase rates</h3>'+listHtml(hist.purchase,card,'No exact recorded purchase rate.')+'<h3>Estimated gross unit margin</h3>'+(sell!==null&&sell>0&&cost!==null&&cost>=0?'<strong>'+money(sell-cost)+' / unit · '+round((sell-cost)/sell*100)+'%</strong><p>Cost basis: '+esc(given!==null?'Verified input':'Latest exact purchase rate')+'. Excludes labour, overhead, freight and taxes unless included in verified unit cost.</p>':'<p>Enter a selling rate and verified cost or find exact purchase history.</p>');
 };
}
function mount(){
 const main=document.querySelector('main');if(!main)return;
 let p=$(panelId);if(!p){p=document.createElement('section');p.id=panelId;p.className='panel axSmart';const anchor=$('kpis');main.insertBefore(p,anchor||main.firstChild)}
 const s=snapshot(db);
 p.innerHTML='<div class="axSmartHead"><div><small>ZERO API COST · PRIVATE ERP</small><h2>Smart Sales Assistant</h2><p>Today’s sales and action centre</p></div>'+button('Refresh','refresh')+'</div><div class="axSmartGrid">'+[
 ['Monthly billed sales',s.sales===null?'Review':money(s.sales),'all'],['Follow-ups due',s.followups.length,'fu'],['Customer balances / review',s.outstanding.length,'pay'],['Pending orders / review',s.pending.length,'orders']
 ].map(([label,v,act])=>'<button type="button" class="axSmartMetric" data-axsmart="'+act+'"><small>'+esc(label)+'</small><strong>'+esc(v)+'</strong></button>').join('')+'</div><div class="axSmartActions">'+button('📷 Photo / text → quotation or PO','draft')+button('📊 Rate & margin','rates')+button('📋 Today’s action list','all')+'</div><small class="axSmartMuted">Live from this device after Cloud Sync. No automatic posting or messaging.</small>';
 p.querySelectorAll('[data-axsmart]').forEach(b=>b.onclick=()=>{const a=b.dataset.axsmart;if(a==='refresh')mount();else if(a==='draft')openDraft();else if(a==='rates')openRates();else openTasks(a)});
}
const css=document.createElement('style');css.textContent='.axSmart{color:#163b32}.axSmartHead{display:flex;justify-content:space-between;gap:10px;align-items:center}.axSmartHead h2{font-size:20px;margin:3px 0;color:#136644}.axSmartHead p{margin:3px 0;color:#547268}.axSmartHead small{font-weight:800;font-size:10px;letter-spacing:.8px;color:#16875c}.axSmartGrid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px;margin:12px 0}.axSmart button{border:1px solid #a5cbb6;background:#ecfaf1;color:#145b3c;border-radius:9px;padding:10px;font:700 13px system-ui;min-height:42px;cursor:pointer;white-space:normal}.axSmartMetric{text-align:left;display:flex;flex-direction:column;gap:5px;min-width:0}.axSmartMetric strong{font-size:clamp(15px,2vw,23px);overflow-wrap:anywhere}.axSmartMetric small{font-size:11px;line-height:1.2}.axSmartActions{display:flex;flex-wrap:wrap;gap:7px;margin-bottom:8px}.axSmartMuted{color:#526e64;font-size:12px;line-height:1.5}.axSmartRow,.axSmartLine{border:1px solid #c8ddd2;background:#f5fbf7;padding:10px;margin:8px 0;border-radius:9px;min-width:0;overflow-wrap:anywhere}.axSmartRow small,.axSmartLine small{display:block;margin:4px 0}.axSmart label{display:block;margin:7px 0;font-size:13px;font-weight:600}.axSmart input,.axSmart textarea,.axSmart select{display:block;width:100%;max-width:100%;box-sizing:border-box;padding:9px;border:1px solid #a7c4b0;border-radius:7px;font-size:16px;background:white;color:#193d2d}.axSmartRow button{margin-top:5px}.axSmart h3{margin:14px 0 5px;color:#145b3c}@media(max-width:700px){.axSmartGrid{grid-template-columns:repeat(2,minmax(0,1fr))}.axSmartActions button{flex:1 1 43%}}@media print{#axSmartSalesPanel{display:none!important}}';
document.head.append(css);
const prior=root.render;if(typeof prior==='function')root.render=function(){const r=prior.apply(this,arguments);try{mount()}catch(e){console.warn('Smart Sales display:',e.message)}return r};
root.addEventListener('focus',mount);root.addEventListener('ax-aerovex-owner-ready',mount);root.addEventListener('storage',e=>{if(e.key==='aerovex-erp-data-v1')mount()});
try{mount()}catch(e){console.warn('Smart Sales display:',e.message)}
})(typeof window!=='undefined'?window:globalThis);
