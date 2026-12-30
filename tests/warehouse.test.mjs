import test from 'node:test';import assert from 'node:assert/strict';
import '../aerovex-business-desk-v123.js';import '../aerovex-auto-books-v124.js';import '../aerovex-reorder-v126.js';import '../aerovex-warehouse-v127.js';
const a=globalThis.AerovexWarehouseV127;
const OPEN='2026-12-28',DAY='2026-12-29',STAMP='2026-12-29T06:00:00.000Z';
const I={description:'Cartridge',moc:'SS316L',micron:'5',size:'20"',hsn:'84219900',unit:'Nos'},K=a.key(I),A=a.whId('Main'),B=a.whId('Dispatch');
const setup=()=>({confirmed:true,openingDate:OPEN,warehouses:[{id:A,name:'Main'},{id:B,name:'Dispatch'}],openings:[{...I,warehouseId:A,qty:7},{...I,warehouseId:B,qty:3}]});
const fixture=()=>({aerovexStockOpeningV124:{confirmed:true,date:OPEN,rows:[{...I,qty:10}]},aerovexWarehouseSetupV127:setup(),store:[{srl:'S1',cloth:'938 AS',width:'50',opening:50,balance:40}]});
const draft=(d,qty=4,id='T1',from=A,to=B)=>a.addDraft(d,{id,from,to,key:K,qty,plannedDate:DAY},DAY);
const row=(d,w,date=DAY)=>a.stockSnapshot(d,date).rows.find(x=>x.warehouseId===w&&x.key===K);
test('owner-confirmed explicit unique warehouse opening reconciles with V124 closing and leaves source untouched',()=>{
 const d=fixture(),before=JSON.stringify(d),r=a.stockSnapshot(d,DAY);assert.equal(r.rows.length,2);assert.equal(row(d,A).qty,7);assert.equal(row(d,B).qty,3);assert.deepEqual(r.warnings,[]);assert.equal(JSON.stringify(d),before);
});
test('missing global opening or one warehouse allocation is unknown, not zero',()=>{
 const d=fixture();delete d.aerovexStockOpeningV124;assert.equal(row(d,A).qty,null);assert.equal(row(d,B).qty,null);
 const z=fixture();z.aerovexWarehouseSetupV127.openings.pop();assert.equal(row(z,A).qty,null);assert.equal(row(z,B).opening,null);assert.equal(row(z,B).qty,null);
});
test('opening quantities must reconcile; live external movement including net-zero holds allocation',()=>{
 const d=fixture();d.aerovexWarehouseSetupV127.openings[0].qty=9;assert.equal(row(d,A).qty,null);
 const z=fixture();z.purchases=[{documentNo:'P1',date:DAY,party:'Supplier',items:[{...I,qty:2}]}];z.challans=[{documentNo:'D1',date:DAY,party:'Buyer',items:[{...I,qty:2}]}];
 const r=a.stockSnapshot(z,DAY);assert.equal(row(z,A).qty,null);assert.ok(r.warnings.some(x=>x.includes('External movement')));
});
test('warehouse draft never changes allocation, once confirmed complete moves quantity only inside dedicated register',()=>{
 const d=fixture();d.aerovexWarehouseTransfersV127=draft(d);assert.equal(row(d,A).qty,7);assert.equal(row(d,B).qty,3);
 const before=JSON.stringify(d),rows=a.complete(d,'T1',DAY,STAMP);assert.equal(JSON.stringify(d),before);
 const z={...d,aerovexWarehouseTransfersV127:rows};assert.equal(row(z,A).qty,3);assert.equal(row(z,B).qty,7);assert.equal(row(z,A).qty+row(z,B).qty,10);assert.equal(globalThis.AerovexAutoBooks.stockLedger(z,DAY).rows[0].closing,10);assert.equal(z.store[0].balance,40);
 assert.throws(()=>a.complete(z,'T1',DAY,STAMP),/draft/);
});
test('insufficient, unverified stock, future plan and unknown/identical warehouses cannot complete',()=>{
 const d=fixture();d.aerovexWarehouseTransfersV127=draft(d,8);assert.throws(()=>a.complete(d,'T1',DAY,STAMP),/unknown or insufficient/);
 const z=fixture();z.aerovexWarehouseTransfersV127=draft(z);delete z.aerovexStockOpeningV124;assert.throws(()=>a.complete(z,'T1',DAY,STAMP),/unknown or insufficient/);
 const t=fixture();t.aerovexWarehouseTransfersV127=draft(t);assert.throws(()=>a.complete(t,'T1',OPEN,'2026-12-28T06:00:00.000Z'),/review/);
 assert.throws(()=>draft(fixture(),2,'T3',A,A),/distinct/);assert.throws(()=>draft(fixture(),2,'T3','unknown',B),/distinct/);
});
test('duplicate transfer ID, bad completion chronology, negative historic allocation or orphan completed SKU all hold actual stock',()=>{
 const d=fixture(),r=draft(d)[0],completed={...r,status:'completed',confirmed:true,completedDate:DAY,completedAt:STAMP};
 d.aerovexWarehouseTransfersV127=[completed,completed];assert.equal(row(d,A).qty,null);
 d.aerovexWarehouseTransfersV127=[{...completed,completedAt:'2026-12-28T06:00:00.000Z'}];assert.equal(row(d,A).qty,null);
 d.aerovexWarehouseTransfersV127=[{...completed,qty:8}];assert.equal(row(d,A).qty,null);
 d.aerovexWarehouseTransfersV127=[{...completed,key:'unknown'}];assert.equal(row(d,A).qty,null);
});
test('completed later transfer omitted in historical date, cancel draft never moves, duplicate new draft rejected',()=>{
 const d=fixture();d.aerovexWarehouseTransfersV127=draft(d);assert.throws(()=>draft(d),/unique ID/);
 const c={...d,aerovexWarehouseTransfersV127:a.cancelDraft(d,'T1')};assert.equal(row(c,A).qty,7);assert.throws(()=>a.complete(c,'T1',DAY,STAMP),/draft/);
 const z={...d,aerovexWarehouseTransfersV127:a.complete(d,'T1',DAY,STAMP)};assert.equal(row(z,A,OPEN).qty,7);
});
test('exact product spec and unit not mixed: unallocated distinct product shown unknown',()=>{
 const d=fixture();d.aerovexStockOpeningV124.rows.push({...I,unit:'MTR',qty:20});
 const r=a.stockSnapshot(d,DAY);assert.equal(row(d,A).qty,7);assert.equal(r.rows.find(x=>x.warehouse==='Unallocated').unit,'MTR');assert.equal(r.rows.find(x=>x.warehouse==='Unallocated').qty,null);
});
test('setup paste rejects duplicate warehouse, unknown warehouse, duplicate lines, malformed dates/qty; explicit zero accepted',()=>{
 const s='Main|Cartridge|SS316L|5|20"|84219900|Nos|10\nDispatch|Cartridge|SS316L|5|20"|84219900|Nos|0';assert.equal(a.parseSetup('Main\nDispatch',s,OPEN).openings[1].qty,0);
 assert.throws(()=>a.parseSetup('Main\nmain',s,OPEN),/unique warehouses/);assert.throws(()=>a.parseSetup('Main\nDispatch',s.replace('Dispatch|','Other|'),OPEN),/unique warehouses/);assert.throws(()=>a.parseSetup('Main\nDispatch',s+'\n'+s.split('\n')[0],OPEN),/unique warehouses/);assert.throws(()=>a.parseSetup('Main\nDispatch',s.replace('|0','|-1'),OPEN),/nonnegative/);assert.throws(()=>a.parseSetup('Main\nDispatch',s,'2026-02-30'),/valid as-of/);
});
test('batch/expiry review retains unsupported/missing dates and batch as unknown; recorded quantity not stock',()=>{
 const d=fixture();d.purchases=[{documentNo:'P1',date:OPEN,items:[{...I,batchNo:'B1',expiryDate:'2026-12-28',qty:6},{...I,lotNo:'L2',expiryDate:'2027-01-05',qty:7},{...I,expiryDate:'2026-02-30'}]}];d.products=[{...I,code:'M1',batchNo:'M-B',expiryDate:'2027-06-01'}];
 const r=a.batchExpiry(d,DAY);assert.equal(r.find(x=>x.batch==='B1').status,'Expired');assert.equal(r.find(x=>x.batch==='L2').status,'Within 30 days');assert.equal(r.find(x=>x.batch==='M-B').status,'Beyond 30 days');assert.equal(r.find(x=>x.expiryRecorded==='2026-02-30').expiry,null);assert.equal(r.find(x=>x.kind==='Raw SRL').batch,null);assert.equal(r.find(x=>x.kind==='Raw SRL').unit,'MTR');
});
