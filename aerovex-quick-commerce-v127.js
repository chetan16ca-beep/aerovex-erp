/* Quick billing and payment follow-up drafts; existing native invoice save
 * remains authoritative. No auto receipt, rate, tax or communication. */
(function(root){
'use strict';
const S=v=>String(v??'').trim(),N=v=>S(v).toUpperCase(),E=v=>S(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const M=n=>'₹'+(n/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function selectProduct(d,code,master,api=root.AerovexAdvancedCenter){
 const r=api.exactLookup(d,code,master);if(r.length!==1||r[0].ambiguous||r[0].kind!=='Product master'||!r[0].name)throw Error('Exact unique saved product code required. Cloth SRL is not a sales item.');
 const p=r[0];return {code:p.code,description:p.name,size:p.size||'',micron:p.micron||''};
}
function reminder(d,k,as=today(),api=root.AerovexCreditControl){
 const r=api.report(d,as),p=r.parties.find(x=>x.key===k);if(!p||p.openP<=0)throw Error('No recorded positive outstanding for this party.');
 const exact=!r.globalReview&&!p.issues.length&&!p.unallocatedP&&!p.reviewCreditP&&!p.excessP&&p.netP===p.openP&&p.netP>0;
 const lines=['Dear '+p.party+',','Greetings from Aerovex Filtration.'];
 if(exact){lines.push('As per our ERP records on '+as+', the outstanding amount is '+M(p.openP)+'.');const bills=p.rows.filter(x=>x.openP>0);if(bills.length&&bills.length<=12)lines.push(...bills.map(x=>'• '+x.ref+' — '+M(x.openP)));if(p.overdueP>0)lines.push('Recorded past due: '+M(p.overdueP)+'.');}
 else lines.push('We are reconciling the payment and invoice records. Could you please share the current payment status and any recent remittance details?');
 lines.push(exact?'Kindly confirm the payment status or share details of payments already made. Thank you.':'Thank you.','Aerovex Filtration');
 return {party:p.party,exact,text:lines.join('\n'),openP:p.openP};
}
root.AerovexQuickCommerce={version:127,selectProduct,reminder};
if(typeof document==='undefined'||typeof db==='undefined'||typeof show!=='function')return;
const $=id=>document.getElementById(id);
function billing(){
 const master=root.axAFXCodeMaster?.rows||[],products=root.AerovexAdvancedCenter.catalog(db,master).filter(x=>x.kind==='Product master'&&!x.ambiguous);
 show('Quick Barcode Billing — Native invoice draft','<section class="axAB"><p>Scan or choose exact internal product code to open the existing sales invoice with product description prefilled. Quantity, final technical details, rate and applicable tax must be verified before native Save & Preview.</p><input id="axQBCode" placeholder="Scan / enter AFX code" list="axQBList"><datalist id="axQBList">'+products.map(x=>'<option value="'+E(x.code)+'">'+E(x.name)+'</option>').join('')+'</datalist><button id="axQBCheck">Check product</button><button id="axQBOpen" disabled>Open invoice draft</button><p id="axQBResult"></p></section>');
 let candidate=null;const check=()=>{try{candidate=selectProduct(db,$('axQBCode').value,master);$('axQBResult').textContent=candidate.code+' · '+candidate.description;$('axQBOpen').disabled=false}catch(e){candidate=null;$('axQBOpen').disabled=true;$('axQBResult').textContent=e.message}};
 $('axQBCode').oninput=()=>{candidate=null;$('axQBOpen').disabled=true};$('axQBCheck').onclick=check;$('axQBCode').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();check()}};
 $('axQBOpen').onclick=()=>{if(!candidate)return;const p=selectProduct(db,candidate.code,master);root.openModule('Sales Invoice');const row=document.querySelector('#axDocLines .axDocLine');
 if(!row){alert('Native invoice open. Product: '+p.code+' · '+p.description+' (entry form differs; confirm manually). No saved entry.');return}
 const set=(name,value)=>{const el=row.querySelector('[data-field="'+name+'"]');if(el){el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))}};
 set('description',p.description);if(p.size)set('size',p.size);if(p.micron)set('micron',p.micron);
 root.axAFXCodeMaster?.bind?.();set('productCode',p.code);
 const note=document.createElement('p');note.textContent='Barcode: '+p.code+' · Product only prefilled. Confirm all missing specs, qty, rate, HSN, GST and payment terms. No automatic save.';note.style.cssText='padding:8px;background:#e6f6ec';row.prepend(note);
 };
}
function collection(){
 let draft='';
 show('Collection Reminder — Draft only','<section class="axAB"><p>Choose the party; draft is generated from recorded invoices and receipts. If allocation is uncertain, no amount is demanded. Nothing is sent automatically.</p><label>As of <input id="axCRDate" type="date" value="'+E(today())+'"></label> <label>Customer <select id="axCRParty"></select></label><button id="axCRCopy" disabled>Copy message</button><p id="axCRStatus"></p><textarea id="axCRText" readonly rows="9" style="width:100%"></textarea></section>');
 const redraw=()=>{try{draft='';$('axCRCopy').disabled=true;$('axCRText').value='';const r=root.AerovexCreditControl.report(db,$('axCRDate').value),before=$('axCRParty').value;
 $('axCRParty').innerHTML='<option value="">Choose a party</option>'+r.parties.filter(x=>x.openP>0).map(p=>'<option value="'+E(p.key)+'">'+E(p.party)+'</option>').join('');$('axCRParty').value=before;
 if(!before){$('axCRStatus').textContent='Select party';return}const x=reminder(db,before,$('axCRDate').value);draft=x.text;$('axCRText').value=draft;$('axCRCopy').disabled=false;$('axCRStatus').textContent=x.exact?'Recorded outstanding; verify before sending.':'Unallocated or review items: payment status request only.';
 }catch(e){$('axCRStatus').textContent=e.message}};
 $('axCRDate').oninput=redraw;$('axCRParty').onchange=redraw;$('axCRCopy').onclick=async()=>{if(!draft)return;try{await navigator.clipboard.writeText(draft);$('axCRStatus').textContent='Copied. No message sent.'}catch(e){$('axCRText').select();$('axCRStatus').textContent='Select and copy text. No message sent.'}};redraw();
}
const old=root.openModule;root.openModule=function(n){if(n==='Quick Barcode Billing')return billing();if(n==='Collection Reminder')return collection();return old.apply(this,arguments)};
})(typeof window!=='undefined'?window:globalThis);
