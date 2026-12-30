import test from 'node:test';
import assert from 'node:assert/strict';
import '../aerovex-smart-sales-v1.js';
const a=globalThis.AerovexSmartSales;
const item={description:'PP Pleated Cartridge',moc:'PP',micron:'5',size:'20"',unit:'Nos',hsn:'84219900',qty:10,rate:200};
const data={parties:[{name:'Example Industries'}],quotations:[
 {quotationNo:'Q1',party:'Example Industries',date:'2026-12-22',items:[item]},
 {quotationNo:'Q2',party:'Example Industries',date:'2026-12-20',voided:true,items:[item]}
],salesOrders:[{documentNo:'SO1',party:'Example Industries',items:[item]}],challans:[{documentNo:'DC1',party:'Example Industries',sourceSalesOrder:'SO1',items:[{...item,sourceLine:0,qty:4}]}],invoices:[{invoiceNo:'INV1',party:'Example Industries',date:'2026-12-23',total:2360,items:[item]}],receipts:[{no:'R1',party:'Example Industries',date:'2026-12-25',amount:1000}],purchases:[{invoiceNo:'P1',party:'Vendor',date:'2026-12-01',items:[{...item,rate:120}]}]};
test('dashboard derives exact pending, receivable and month sales without mutation',()=>{
 const before=JSON.stringify(data),z=a.snapshot(data,'2026-12-30');
 assert.equal(z.pending[0].rows[0].qty,6);assert.equal(z.pending[0].problem,false);
 assert.equal(z.outstanding[0].balance,1360);assert.equal(z.sales,2360);
 assert.equal(z.followups.length,1);assert.equal(JSON.stringify(data),before)
});
test('full dispatch removes order; legacy or invalid matching becomes review',()=>{
 const d=structuredClone(data);d.challans[0].items[0].qty=10;assert.equal(a.snapshot(d,'2026-12-30').pending.length,0);
 d.challans[0].items[0].size='10"';assert.equal(a.snapshot(d,'2026-12-30').pending[0].problem,true);
 d.challans[0].items[0].size='20"';delete d.challans[0].sourceSalesOrder;assert.equal(a.snapshot(d,'2026-12-30').pending[0].problem,true)
});
test('voids, duplicate invoice numbers and duplicate challans cannot silently alter results',()=>{
 const d=structuredClone(data);d.invoices.push({...d.invoices[0]});d.challans.push({...d.challans[0]});
 const s=a.snapshot(d,'2026-12-30');assert.equal(s.outstanding[0].balance,null);assert.equal(s.sales,null);assert.equal(s.pending[0].problem,true)
});
test('exact spec only, historical discount accounted for, void ignored',()=>{
 const z=a.rates(data,item,'Example Industries');assert.equal(z.sales.length,2);assert.equal(z.purchase[0].rate,120);
 assert.equal(a.rates(data,{...item,micron:'10'},'Example Industries').sales.length,0);
 assert.equal(a.rates(data,{...item,unit:'Mtr'},'Example Industries').purchase.length,0)
});
test('extracts customer, PO, quantity and explicit rate without inventing fields',()=>{
 const z=a.parse('Company: Example Industries\nPO: PO-123\nPP pleated cartridge 20 inch 5 micron – 40 Nos @ 250\nCF Bag 48 4 ns',data);
 assert.equal(z.customer,'Example Industries');assert.equal(z.ref,'PO-123');assert.equal(z.items[0].qty,40);assert.equal(z.items[0].rate,250);assert.equal(z.items[1].qty,4);assert.equal(z.items[1].rate,null);
 assert.equal(a.parse('Hello, need filter quote, 5 micron',data).items.length,0)
});
