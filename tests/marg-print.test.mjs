import test from 'node:test';import assert from 'node:assert/strict';import '../aerovex-marg-print-v128.js';
const a=globalThis.AerovexMargPrintV128;
const x=()=>({documentNo:'AFX/INV/005',date:'2026-12-29',party:'Pragna',gstin:'GSTIN',address:'Bill address',ref:'AFX/DC/003',place:'Ankleshwar',taxType:'CGST+SGST',taxable:5250,cgst:212.5,sgst:212.5,gst:425,total:5675,items:[{description:'Filter cloth',qty:50,rate:80,unit:'Nos',hsn:'59119090',gstRate:5,taxable:4000,gst:200},{description:'Paper pad',qty:50,rate:25,unit:'Nos',hsn:'48120000',gstRate:18,taxable:1250,gst:225}],gstBreakup:[{hsn:'59119090',rate:5,taxable:4000,gst:200},{hsn:'48120000',rate:18,taxable:1250,gst:225}],remarks:'Confidential remark',payment:'30',delivery:'1-2 Days'});
test('approved invoice format, exact source values, rate wise CGST SGST, no write',()=>{const d=x(),b=JSON.stringify(d),h=a.render('invoice',d,{bankName:'Test Bank',accountNo:'12345'},{copy:'ORIGINAL',print:true});assert.ok(h.includes('TAX INVOICE'));assert.ok(h.includes('ORIGINAL'));assert.ok(!h.includes('Preview generated'));assert.ok(h.includes('5,675.00'));assert.ok(h.includes('5%')&&h.includes('18%'));assert.ok(h.includes('GST RATE-WISE SUMMARY'));assert.ok(h.includes('₹ 100.00')&&h.includes('₹ 112.50'));assert.ok(h.includes('Rupees Five Thousand Six Hundred Seventy Five Only'));assert.ok(h.includes('Address not separately recorded'));assert.equal(JSON.stringify(d),b)});
test('saved price-free order and challan never show rates, amounts, bank, payment or remarks',()=>{for(const t of ['salesOrder','deliveryChallan']){const h=a.render(t,x(),{bankName:'Confidential Bank',accountNo:'CONFIDENTIAL'},{print:true});for(const s of ['5,675.00','4,000.00','25.00','80.00','GST RATE-WISE SUMMARY','Confidential remark','CONFIDENTIAL','Confidential Bank','Payment terms','GRAND TOTAL'])assert.ok(!h.includes(s),t+' exposed '+s);assert.ok(h.includes('Quantity-only'));assert.ok(h.includes('50'));}});
test('quotation and PO use same layout, PO has supplier and own bill-to and ship-to',()=>{const q=a.render('quotation',x(),{},{}),p=a.render('purchaseOrder',x(),{},{});assert.ok(q.includes('SALES QUOTATION')&&q.includes('PREVIEW'));assert.ok(p.includes('PURCHASE ORDER')&&p.includes('SUPPLIER / ORDER TO')&&p.includes('BILL TO'));assert.ok(p.includes('GST RATE-WISE SUMMARY'));});
test('invalid or missing GST component split marked review, never blindly halved',()=>{const d=x();d.cgst=200;d.sgst=225;const r=a.gstSummary(d);assert.ok(r.notes.length);assert.ok(r.rows.every(x=>x.cgst===null&&x.sgst===null));d.gstBreakup[0].gst=199;assert.equal(a.gstSummary(d).valid,false)});
test('derive grouped summary only from recorded per-line GST amount and rates',()=>{const d=x();delete d.gstBreakup;const r=a.gstSummary(d);assert.equal(r.valid,true);assert.equal(r.rows[0].gst,20000);delete d.items[0].gstRate;assert.equal(a.gstSummary(d).valid,false)});
test('IGST split only with verified saved amount',()=>{const d=x();d.taxType='IGST';d.igst=425;delete d.cgst;delete d.sgst;const r=a.gstSummary(d);assert.ok(r.rows.every(x=>x.igst===x.gst));assert.ok(a.render('invoice',d,{},{}).includes('IGST (₹)'))});
test('safe escaping, missing address and no rate guess',()=>{const d=x();d.party='<img onerror=alert(1)>';d.items[0].description='<script>alert(1)</script>';delete d.items[0].rate;delete d.items[0].taxable;const h=a.render('invoice',d);assert.ok(h.includes('&lt;script&gt;'));assert.ok(!h.includes('<script>alert'));assert.ok(h.includes('Not recorded'));assert.ok(h.includes('PREVIEW'));assert.equal(a.words(100000.25),'Rupees One Lakh and Twenty Five Paise Only')});
test('mixed units not added, logo only valid image data',()=>{const d=x();d.items[1].unit='MTR';const h=a.render('invoice',d,{}, {logo:'javascript:alert(1)'});assert.ok(h.includes('Mixed / review'));assert.ok(!h.includes('javascript:alert'));});
test('internal purchase bill keeps supplier bill number and never shows Aerovex payment bank',()=>{let d=x();d.supplierInvoice='SUP-39';const h=a.render('purchaseBill',d,{bankName:'OWN-BANK',accountNo:'OWN-ACCOUNT'},{print:true});assert.ok(h.includes('PURCHASE BILL')&&h.includes('SUP-39')&&h.includes('INTERNAL RECORD')&&h.includes('Internal ERP purchase record'));assert.ok(!h.includes('OWN-BANK')&&!h.includes('OWN-ACCOUNT'));});
test('legacy 0010/0020 item positions and prominent full AFX code restored across sales documents',()=>{
 const rec=x();rec.items[0].productCode='AFX-6000-SFP-19X43';rec.items[0].itemNo='6000';
 rec.items[1].description='Cellulose paper pad';
 for(const t of ['invoice','salesOrder','deliveryChallan','quotation','purchaseOrder']){
  const h=a.render(t,rec,{}, {print:true});
  assert.ok(h.includes('>0010<')&&h.includes('>0020<'));
  assert.ok(h.includes('AFX-6000-SFP-19X43')&&h.includes('CUSTOM ITEM')&&h.includes('Cellulose paper pad')&&h.includes('axM128LineSpec'));
  if(t==='salesOrder'||t==='deliveryChallan')assert.ok(!h.includes('5,675.00')&&!h.includes('Rate (₹)'));
 }
});
test('aliases resolve to master code, recorded full codes take precedence; unknown custom codes are not fabricated',()=>{
 const rec=x();globalThis.axAFXCodeMaster={resolve(l){return l.description==='Filter cloth'?{code:'AFX-6000-SFP-19X43'}:null}};
 try {
  rec.items[0].productCode='AFX-SFP-19X43';assert.ok(a.render('invoice',rec).includes('AFX-6000-SFP-19X43'));
  rec.items[0].productCode='AFX-9999-OLD';const h=a.render('invoice',rec);assert.ok(h.includes('AFX-9999-OLD')&&!h.includes('AFX-6000-SFP-19X43'));
  rec.items[1].productCode='CUSTOM-ABC';assert.ok(a.render('invoice',rec).includes('CUSTOM-ABC'));
 }finally{delete globalThis.axAFXCodeMaster}
});
test('customer-facing cloth code printed without internal source cloth identifiers and no invented code',()=>{
 const rec=x();rec.items[0].customerClothCode='AFX-CL-0001';rec.items[0].cloth='PRIVATE-CLOTH-GRADE';
 for(const t of ['quotation','salesOrder','deliveryChallan','invoice']){
  const h=a.render(t,rec,{}, {print:true});
  assert.ok(h.includes('CLOTH CODE:')&&h.includes('AFX-CL-0001')&&!h.includes('PRIVATE-CLOTH-GRADE'));
  assert.equal((h.match(/CLOTH CODE:/g)||[]).length,1);
 }
});
test('print material and batch fields separately; no supplier reference; missing batch explicit',()=>{
 const d=x();d.items[0].customerClothCode='AFX-FM-PPMF-005-AB12CD34';d.items[0].batchNo='LOT-002';d.items[0].gradeRef='PRIVATE-XYZ';
 const h=a.render('invoice',d,{}, {print:true});assert.match(h,/AFX-FM-PPMF-005-AB12CD34/);assert.match(h,/BATCH\/LOT:<\/b> LOT-002/);assert.match(h,/BATCH\/LOT:<\/b> Not recorded/);assert.ok(!h.includes('PRIVATE-XYZ'));
});
