import test from 'node:test';
import assert from 'node:assert/strict';
import '../aerovex-purchase-import-v126.js';
const a=globalThis.AerovexPurchaseImport;
const hdr='Supplier,Supplier Bill No,Bill Date,Supplier GSTIN,Tax Type,Description,HSN,Qty,Unit,Rate,Discount %,GST %,Round Off,Printed Bill Total';
const data=(...rows)=>[hdr,...rows].join('\r\n');
test('group mixed GST lines and verify exact printed total without mutating ERP',()=>{
 const p=[],before=JSON.stringify(p);
 const r=a.validate(data('Vendor A,B1,30/12/2026,24ABCDE1234F1Z5,CGST+SGST,"Cloth, 52 inch",5911,20,MTR,10,0,5,0.15,422.55','Vendor A,B1,30/12/2026,24ABCDE1234F1Z5,CGST+SGST,Cartridge,84219900,2,Nos,100,10,18,,','Vendor B,B1,2026-12-30,,IGST,Other,8421,1,Nos,100,0,18,0,118'),p);
 assert.equal(r.groups.length,2);
 assert.deepEqual(r.errors,[]);
 assert.deepEqual(r.groups[0].issues,[]);
 assert.equal(r.groups[0].taxable,380);assert.equal(r.groups[0].gst,42.4);assert.equal(r.groups[0].total,422.55);
 assert.equal(r.groups[0].items[0].description,'Cloth, 52 inch');assert.equal(r.groups[1].total,118);assert.equal(JSON.stringify(p),before);
});
test('Excel TSV preserves leading zero invoice refs and quoted multiline fields',()=>{
 const t=hdr.replaceAll(',','\t')+'\n'+'Vendor\t0001\t2026-12-30\t\tIGST\t"Filter\n20 inch"\t8421\t1\tNos\t"1,000"\t0\t18\t0\t1180';
 const g=a.validate(t).groups[0];assert.equal(g.supplierInvoice,'0001');assert.equal(g.items[0].description,'Filter\n20 inch');assert.equal(g.total,1180);assert.deepEqual(g.issues,[]);
});
test('invalid dates, rate, missing qty do not become zero and block partial import',()=>{
 const r=a.validate(data('Vendor,B1,31/02/2026,,IGST,Thing,8421,1,Nos,,0,18,0,118','Vendor,B2,2026-12-30,,IGST,Thing,8421,1,Nos,100,0,18,0,118'));
 assert.ok(r.errors.some(x=>x.includes('date')));assert.ok(r.errors.some(x=>x.includes('qty')));assert.ok(r.groups[0].issues.some(x=>x.includes('invalid import rows')));
});
test('invoice duplicate checks supplier aliases and GSTIN, not different parties',()=>{
 const f=data('Vendor A,B/1,2026-12-30,24ABCDE1234F1Z5,IGST,Other,8421,1,Nos,100,0,18,0,118');
 assert.ok(a.validate(f,[{party:'Vendor A.',supplierBillNo:'B-1'}]).groups[0].issues.some(x=>x.includes('duplicate')));
 assert.ok(a.validate(f,[{party:'Other name',supplierInvoice:'B1',gstin:'24ABCDE1234F1Z5'}]).groups[0].issues.some(x=>x.includes('duplicate')));
 assert.deepEqual(a.validate(f,[{party:'Vendor B',supplierInvoice:'B1'}]).groups[0].issues,[]);
});
test('duplicate lines, conflicting bill headers, and totals are blocked',()=>{
 const f='Vendor,A1,2026-12-30,,IGST,Part,8421,1,Nos,100,0,18,0,118';
 const g=a.validate(data(f,f.replace('2026-12-30','2026-12-29'))).groups[0];
 assert.ok(g.issues.some(x=>x.includes('conflicting')));assert.ok(g.issues.some(x=>x.includes('repeated')));assert.ok(g.issues.some(x=>x.includes('does not match')));
});
test('printed total, proper amount and explicit GST rate required',()=>{
 const g=a.validate(data('Vendor,B1,2026-12-30,,Exempt,Part,8421,1,Nos,100,0,0,,')).groups[0];assert.ok(g.issues.some(x=>x.includes('required')));
 const r=a.validate(data('Vendor,B2,2026-12-30,,Exempt,Part,8421,1,Nos,100,0,18,,118'));assert.ok(r.errors.length);
 assert.throws(()=>a.parse(data('Vendor,B1,2026-12-30,,IGST,Thing,8421,1,Nos,100,0,18,0,118').replace('GST %','GST')),/Missing required header: gstRate/);
});
test('CSV parser rejects malformed columns, header ambiguity and unmatched quotes',()=>{
 assert.throws(()=>a.parse(data('Vendor,B1')),/expected/);
 assert.throws(()=>a.parse(hdr+',Item\n'+'V,X'),/Duplicate column/);
 assert.throws(()=>a.parse(data('Vendor,"open')),/Unclosed/);
});
test('template example validates; currency decimals and strict dates',()=>{
 assert.deepEqual(a.validate(a.sample).groups[0].issues,[]);
 assert.equal(a.amount('₹1,24,000.25'),124000.25);assert.equal(a.amount(''),null);assert.equal(a.amount('abc123'),null);assert.equal(a.amount('1,2'),null);
 assert.equal(a.iso('29/02/2024'),'2024-02-29');assert.equal(a.iso('29/02/2026'),'');
});
