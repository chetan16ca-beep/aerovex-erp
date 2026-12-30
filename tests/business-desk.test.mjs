import test from 'node:test';
import assert from 'node:assert/strict';
import '../aerovex-smart-sales-v1.js';
import '../aerovex-business-desk-v123.js';
const a=globalThis.AerovexBusinessDesk;
const item={description:'Cartridge',moc:'SS316L',micron:'5',size:'20"',hsn:'84219900',unit:'Nos',qty:10};
const fixture=()=>({invoices:[{invoiceNo:'I1',party:'A',date:'2026-12-30',total:118,items:[{...item,qty:4}],sourceChallan:'C1'},{invoiceNo:'I2',party:'B',date:'2026-12-30',total:236,items:[{...item,qty:2}]}],purchases:[{supplierBillNo:'P1',party:'Vendor',date:'30/12/2026',total:1000,items:[item]}],challans:[{documentNo:'C1',party:'A',date:'2026-12-30',items:[{...item,qty:4}]}],receipts:[{no:'R1',party:'A',date:'2026-12-30',amount:50}],payments:[{no:'PAY1',party:'Vendor',date:'2026-12-30',amount:120}],expenses:[{no:'EXP1',date:'2026-12-30',amount:25}],store:[{balance:20},{balance:0}],vouchers:[{type:'Sales',no:'I1',debit:118}]});
test('day book uses original transactions, not duplicate mirrored vouchers; date parsing',()=>{
 const d=fixture(),before=JSON.stringify(d),r=a.dayBook(d,'2026-12-30');
 assert.equal(r.rows.length,6);assert.equal(r.totals.invoices.amount,354);assert.equal(r.totals.purchases.amount,1000);assert.equal(r.totals.receipts.amount,50);
 assert.equal(JSON.stringify(d),before);
});
test('stock movement counts challan and direct billed separately, linked invoice once',()=>{
 const d=fixture(),before=JSON.stringify(d),r=a.movement(d);assert.equal(r.rows.length,1);
 assert.deepEqual([r.rows[0].inward,r.rows[0].challanOut,r.rows[0].directBilled,r.rows[0].netBooked],[10,4,2,4]);
 assert.equal(r.warnings.length,0);assert.equal(JSON.stringify(d),before);
});
test('ambiguous invoice-challan and duplicate references flagged, never silently counted',()=>{
 const d=fixture();delete d.invoices[0].sourceChallan;d.purchases.push({...d.purchases[0]});
 const r=a.movement(d);assert.equal(r.rows[0].inward,0);assert.equal(r.rows[0].directBilled,2);assert.equal(r.warnings.length,2);
 d.invoices[1].voided=true;assert.equal(a.dayBook(d,'2026-12-30').totals.invoices.amount,118)
});
test('supplier bills sharing a number across distinct suppliers do not collide',()=>{
 const d=fixture();d.purchases.push({...d.purchases[0],party:'Second vendor'});assert.equal(a.movement(d).rows[0].inward,20);
});
test('different micron, unit, MOC, HSN and size cannot silently merge quantities',()=>{
 const d=fixture();d.purchases[0].items.push({...item,micron:'1',qty:5},{...item,unit:'Mtr',qty:3});const r=a.movement(d);assert.equal(r.rows.length,3);
});
test('dashboard reads monthly gross, existing outstanding and real open roll count',()=>{
 const d=fixture(),r=a.overview(d,'2026-12-30');assert.equal(r.sales,354);assert.equal(r.purchase,1000);assert.equal(r.receivable,304);assert.equal(r.openRolls,1);
 d.invoices.push({...d.invoices[0]});assert.equal(a.overview(d,'2026-12-30').sales,null);
});
