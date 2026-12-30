import test from 'node:test';import assert from 'node:assert/strict';
import '../aerovex-smart-sales-v1.js';import '../aerovex-business-desk-v123.js';import '../aerovex-auto-books-v124.js';
const a=globalThis.AerovexAutoBooks,I={description:'Cartridge',moc:'SS316L',micron:'5',size:'20"',hsn:'84219900',unit:'Nos',qty:10};
const fixture=()=>({invoices:[{documentNo:'I1',party:'Customer',date:'2026-12-30',taxable:1000,gst:180,total:1180,taxType:'CGST+SGST',sourceChallan:'C1',items:[{...I,qty:4}]}],purchases:[{documentNo:'P1',supplierInvoice:'S-1',party:'Vendor',date:'2026-12-30',taxable:500,gst:90,total:590,taxType:'CGST+SGST',items:[I]}],receipts:[{id:'R1',party:'Customer',date:'2026-12-30',amount:600,mode:'Bank'}],payments:[{no:'pay1',party:'Vendor',date:'2026-12-30',amount:200,mode:'Bank'}],expenses:[{no:'exp1',party:'Packing',date:'2026-12-30',amount:50,mode:'Cash'}],vouchers:[{type:'Sales',no:'I1',debit:1180,credit:0},{type:'Purchase',no:'P1',debit:0,credit:590}],challans:[{documentNo:'C1',party:'Customer',date:'2026-12-30',items:[{...I,qty:4}]}],store:[{srl:'SR1',cloth:'938 AS',width:50,opening:40,balance:32}]});
test('one source becomes one balanced journal; mirror vouchers do not double count',()=>{
 const d=fixture(),before=JSON.stringify(d),j=a.autoJournal(d);assert.equal(j.postings.length,5);assert.equal(j.warnings.length,0);assert.ok(j.postings.every(p=>a.balanced(p.lines)));
 const t=a.trialBalance(d,'2026-12-30');assert.equal(t.balanced,true);assert.equal(t.count,5);assert.equal(t.opening,null);
 const row=t.rows.find(x=>x.account==='Party: Customer');assert.equal(row.balanceDebit,58000);
 assert.equal(t.totals.debit,t.totals.credit);assert.equal(JSON.stringify(d),before);
});
test('orphan and mismatched mirror and unconfirmed cash/bank source held out',()=>{
 const d=fixture();d.vouchers[0].debit=1200;d.vouchers.push({type:'Sales',no:'OLD',debit:1500,credit:0});d.payments.push({no:'GST',party:'GST Payment',date:'2026-12-30',mode:'Unconfirmed',amount:723});
 const j=a.autoJournal(d);assert.equal(j.postings.length,5);assert.ok(j.warnings.some(x=>x.includes('mirror amount differs')));assert.ok(j.warnings.some(x=>x.includes('orphan')));assert.ok(j.warnings.some(x=>x.includes('mode unconfirmed')));
});
test('roundoff is explicitly balanced; odd paise GST kept aggregate instead of guessing',()=>{
 const d=fixture();d.purchases[0]={...d.purchases[0],taxable:685,gst:123.3,total:808,roundOff:-.3};d.invoices[0]={...d.invoices[0],taxable:1235,gst:61.75,total:1296.75};
 const j=a.autoJournal(d);assert.ok(j.postings.every(p=>a.balanced(p.lines)));
 const p=j.postings.find(x=>x.kind==='purchase');assert.ok(p.lines.some(x=>x.account==='Round off'&&x.credit===30));
 const s=j.postings.find(x=>x.kind==='sales');assert.ok(s.lines.some(x=>x.account.includes('Unallocated')&&x.credit===6175));
});
test('inconsistent tax totals and duplicate purchase invoice excluded, not silently balanced',()=>{
 const d=fixture();d.invoices[0].total=1200;d.purchases.push({...d.purchases[0],documentNo:'P2'});const j=a.autoJournal(d);assert.equal(j.postings.length,3);assert.ok(j.warnings.some(x=>x.includes('gross amount differs')));assert.ok(j.warnings.some(x=>x.includes('same supplier bill')));
});
test('verified balanced opening appears once, excludes earlier transactions from period',()=>{
 const d=fixture();d.aerovexAccountOpeningV124={date:'2026-12-30',confirmed:true,rows:[{account:'Cash',debit:1000,credit:0},{account:'Capital',debit:0,credit:1000}]};
 let t=a.trialBalance(d,'2026-12-30');assert.equal(t.opening,'2026-12-30');assert.equal(t.rows.find(x=>x.account==='Cash').balanceDebit,95000);assert.equal(t.balanced,true);
 d.aerovexAccountOpeningV124.rows[1].credit=999;t=a.trialBalance(d,'2026-12-30');assert.equal(t.opening,null);
 assert.throws(()=>a.parseOpening('Bank|1000|0\nCapital|0|999','account'),/match exactly/);
});
test('raw saved stock balance and issue separate from trading; unconfirmed opening never zero',()=>{
 const d=fixture(),s=a.stockLedger(d,'2026-12-30');assert.equal(s.raw[0].issued,8);assert.equal(s.raw[0].balance,32);assert.equal(s.rows[0].net,6);assert.equal(s.rows[0].opening,null);assert.equal(s.rows[0].closing,null);
 d.aerovexStockOpeningV124={date:'2026-12-30',confirmed:true,rows:[{...I,qty:5}]};
 const r=a.stockLedger(d,'2026-12-30');assert.equal(r.rows[0].closing,11);assert.equal(r.rows[0].events.length,2);
});
test('ambiguous movement blocks closing despite a confirmed opening',()=>{
 const d=fixture();d.aerovexStockOpeningV124={date:'2026-12-30',confirmed:true,rows:[{...I,qty:5}]};delete d.invoices[0].sourceChallan;
 const r=a.stockLedger(d,'2026-12-30');assert.equal(r.rows[0].closing,null);assert.ok(r.warnings.length);
});
test('opening paste validation preserves units and exact spec, rejects duplicate rows',()=>{
 const s='Cartridge|316L|5|20 inch|84219900|Nos|5';const r=a.parseOpening(s,'stock');assert.equal(r[0].qty,5);assert.throws(()=>a.parseOpening(s+'\n'+s,'stock'),/duplicate/);
 assert.deepEqual(a.parseOpening('Cash|100|0\nCapital|0|100','account'),[{account:'Cash',debit:100,credit:0},{account:'Capital',debit:0,credit:100}]);
});
test('two receipts against same invoice retain separate voucher identities and mirror payment matches',()=>{
 const d=fixture();d.receipts[0].invoiceNo='I1';d.receipts.push({...d.receipts[0],id:'R2',amount:80});d.payments[0].invoiceNo='P1';d.vouchers.push({type:'Payment',no:'pay1',debit:200,credit:0});
 const r=a.autoJournal(d);assert.equal(r.postings.filter(x=>x.kind==='receipt').length,2);assert.equal(r.postings.find(x=>x.kind==='payment').ref,'pay1');assert.equal(r.warnings.length,0);
 const b=globalThis.AerovexBusinessDesk.dayBook(d,'2026-12-30');assert.equal(b.totals.receipts.count,2);assert.equal(b.totals.receipts.amount,680);
});
test('legacy supplier bill reference can identify a purchase without guessing internal number',()=>{
 const d=fixture();d.purchases=[{...d.purchases[0],documentNo:undefined,supplierInvoice:undefined,billNo:'42'},{...d.purchases[0],party:'Other vendor',documentNo:undefined,supplierInvoice:undefined,billNo:'42'}];d.vouchers=[];
 assert.equal(a.autoJournal(d).postings.filter(x=>x.kind==='purchase').length,2);
});
