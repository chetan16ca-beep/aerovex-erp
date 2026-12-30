import test from 'node:test';
import assert from 'node:assert/strict';
import '../aerovex-returns-v126.js';
const A=globalThis.AerovexReturnsV126;
const item={description:'Cartridge',moc:'SS316',micron:'5',size:'20 inch',hsn:'84219900',unit:'Nos',qty:3,rate:111.11,discount:10,taxable:300,gst:54,gstRate:18};
const fixture=()=>({
 invoices:[{documentNo:'AFX/INV/001',party:'Buyer',date:'2026-12-29',taxType:'CGST+SGST',items:[item],taxable:300,gst:54,cgst:27,sgst:27,igst:0,total:354}],
 purchases:[{documentNo:'AFX/PUR/010',supplierInvoice:'42',party:'Supplier',date:'2026-12-20',taxType:'IGST',items:[{...item,qty:3}],taxable:300,gst:54,igst:54,cgst:0,sgst:0,total:354}],
 vouchers:[{type:'Sales',no:'AFX/INV/001',debit:354,credit:0}],
 store:[{srl:'SR1',balance:10}]
});
const source=(d,k='sale')=>A.sources(d,k).rows[0];
const make=(d,qty,prior='0',drafts=[],k='sale')=>A.prepare(d,k,source(d,k).key,[{index:0,qty,prior}],drafts,'Defective item');
test('sales credit note draft preserves source discount and tax split, no writes',()=>{
 const d=fixture(),before=JSON.stringify(d),p=make(d,1);
 assert.equal(p.status,'DRAFT');assert.equal(p.kind,'sale');assert.equal(p.total,11800);assert.equal(p.taxable,10000);assert.equal(p.gst,1800);assert.equal(p.cgst,900);assert.equal(p.sgst,900);assert.equal(p.igst,0);assert.equal(p.items[0].discount,1000);assert.equal(JSON.stringify(d),before);
});
test('purchase debit note references vendor bill and original IGST',()=>{
 const d=fixture(),p=make(d,2,'0',[],'purchase');
 assert.equal(p.supplierRef,'42');assert.equal(p.total,23600);assert.equal(p.igst,3600);assert.equal(p.cgst,0);assert.equal(p.sgst,0);assert.match(p.noteType,/Debit Note/);
});
test('quantity cap includes verified prior returns and outstanding device drafts; cancel releases reservation',()=>{
 const d=fixture(),p1=make(d,1,'1');
 assert.throws(()=>make(d,2,'1',[p1]),/exceeds available/);
 assert.throws(()=>make(d,1,'0',[p1]),/same verified prior/);
 assert.equal(make(d,1,'1',[p1]).items[0].remaining,0);
 assert.equal(make(d,2,'1',[{...p1,status:'CANCELLED'}]).items[0].remaining,0);
});
test('explicit verified prior quantity required, saved known prior cannot be reduced',()=>{
 const d=fixture();d.invoices[0].items=[{...item,returnedQty:1}];
 assert.throws(()=>make(d,1,''),/verified prior returns/);assert.throws(()=>make(d,1,'0'),/verified prior returns/);
 assert.equal(make(d,2,'1').items[0].remaining,0);
});
test('repeated draft partial returns never exceed original paise',()=>{
 const d=fixture();d.invoices[0]={...d.invoices[0],taxType:'CGST+SGST',items:[{...item,qty:3,rate:0.01,discount:0,taxable:0.03,gst:0.01,gstRate:18}],taxable:0.03,gst:0.01,cgst:0.01,sgst:0,igst:0,total:0.04};
 const p1=make(d,1),p2=make(d,1,'0',[p1]),p3=make(d,1,'0',[p1,p2]);
 assert.equal(p1.taxable+p2.taxable+p3.taxable,3);
 assert.equal(p1.gst+p2.gst+p3.gst,1);
 assert.equal(p1.cgst+p2.cgst+p3.cgst,1);
 assert.equal(p1.sgst+p2.sgst+p3.sgst,0);
 assert.equal(p1.total+p2.total+p3.total,4);
});
test('historical GST absent or mismatched source total blocks calculation',()=>{
 const d=fixture();d.invoices[0].items=[{...item,gst:undefined,gstRate:undefined}];assert.throws(()=>make(d,1),/no saved GST/);
 d.invoices[0].items=[item];d.invoices[0].total=355;assert.throws(()=>make(d,1),/do not reconcile/);
});
test('missing split is explicitly unverified; roundoff not silently added',()=>{
 const d=fixture();d.invoices[0]={...d.invoices[0],cgst:undefined,sgst:undefined,igst:undefined,roundOff:0.5,total:354.5};const p=make(d,1);
 assert.equal(p.verifiedSplit,false);assert.equal(p.cgst,null);assert.equal(p.gst,1800);assert.equal(p.total,11800);assert.equal(p.sourceRoundOff,50);
});
test('duplicate invoices and duplicate vendor bills excluded; cancellation not a source',()=>{
 const d=fixture();d.invoices.push({...d.invoices[0]});assert.equal(A.sources(d,'sale').rows.length,0);
 d.purchases.push({...d.purchases[0],documentNo:'AFX/PUR/011'});assert.equal(A.sources(d,'purchase').rows.length,0);
 d.purchases[1].status='Cancelled';assert.equal(A.sources(d,'purchase').rows.length,1);
});
test('changed source line invalidates draft reservation rather than allowing overlap',()=>{
 const d=fixture(),p=make(d,1);d.invoices[0].items=[{...item,description:'Changed'}];assert.throws(()=>make(d,1,'0',[p]),/source line changed/);
});
test('negative or repeated line input and missing reason rejected',()=>{
 const d=fixture(),key=source(d).key;assert.throws(()=>make(d,-1),/valid qty/);assert.throws(()=>A.prepare(d,'sale',key,[{index:0,qty:1,prior:0},{index:0,qty:1,prior:0}],[],'Duplicate'),/once/);
 assert.throws(()=>A.prepare(d,'sale',key,[{index:0,qty:1,prior:0}],[],''),/reason/);
});
