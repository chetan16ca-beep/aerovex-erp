import test from 'node:test';
import assert from 'node:assert/strict';
import '../aerovex-smart-sales-v1.js';
import '../aerovex-business-desk-v123.js';
import '../aerovex-auto-books-v124.js';
import '../aerovex-reorder-v126.js';
const a=globalThis.AerovexReorderV126;
const DAY=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const I={description:'Cartridge',moc:'SS316L',micron:'5',size:'20"',hsn:'84219900',unit:'Nos'};
const pol=(key,min,target)=>({key,min,target,confirmed:true});
const fixture=()=>({purchases:[{documentNo:'P1',party:'S',date:DAY,items:[{...I,qty:5}]}],challans:[{documentNo:'D1',party:'C',date:DAY,items:[{...I,qty:8}]}],invoices:[{documentNo:'I1',party:'C',date:DAY,sourceChallan:'D1',items:[{...I,qty:8}]}],aerovexStockOpeningV124:{confirmed:true,date:DAY,rows:[{...I,qty:7}]},aerovexReorderPoliciesV126:[pol(a.tradeKey(I),5,20)],store:[{srl:'S1',cloth:'938 AS',width:'50',opening:50,balance:3},{srl:'S2',cloth:'938 AS',width:'50',opening:50,balance:7}]});
const trade=d=>a.snapshot(d,DAY).rows.find(x=>x.key===a.tradeKey(I));
test('exact trading opening and source movement produce read-only recommendation; linked billing not double-counted',()=>{
 const d=fixture(),before=JSON.stringify(d),r=trade(d);
 assert.equal(r.qty,4);assert.equal(r.gross,16);assert.equal(r.recommend,16);assert.equal(r.status,'Reorder suggested');assert.equal(JSON.stringify(d),before);
});
test('unverified trading opening blocks requirement even with confirmed levels',()=>{
 const d=fixture();delete d.aerovexStockOpeningV124;
 const r=trade(d);assert.equal(r.qty,null);assert.equal(r.gross,null);assert.equal(r.recommend,null);assert.equal(r.status,'Stock needs review');
});
test('missing levels are unknown, not zero or an invented threshold',()=>{
 const d=fixture();delete d.aerovexReorderPoliciesV126;
 const r=trade(d);assert.equal(r.min,null);assert.equal(r.target,null);assert.equal(r.recommend,null);assert.equal(r.status,'Set levels');
});
test('exact spec and units never mix; absent opening for master-only item remains unknown',()=>{
 const d=fixture(),i={...I,micron:'1'},u={...I,unit:'MTR'};
 d.products=[i,u];d.aerovexReorderPoliciesV126.push(pol(a.tradeKey(i),2,10),pol(a.tradeKey(u),2,10));
 const rows=a.snapshot(d,DAY).rows.filter(x=>x.kind==='Trading');assert.equal(rows.length,3);assert.equal(rows.find(x=>x.key===a.tradeKey(i)).qty,null);assert.equal(rows.find(x=>x.key===a.tradeKey(u)).recommend,null);assert.equal(trade(d).qty,4);
});
test('partial PO receipt reduces exact-spec recorded commitment and never changes book stock',()=>{
 const d=fixture();d.purchaseOrders=[{id:'PO1',no:'AFX/PO/1',date:DAY,items:[{...I,qty:15}]}];d.purchaseOrderReceipts=[{id:'R1',poId:'PO1',date:DAY,qty:5}];
 const r=trade(d);assert.equal(r.qty,4);assert.equal(r.pending,10);assert.equal(r.gross,16);assert.equal(r.recommend,6);
});
test('fully received, void, and closed orders are not open; duplicate receipt and ambiguous multi-line allocation hold recommendation',()=>{
 const d=fixture();d.purchaseOrders=[{id:'PO1',no:'1',date:DAY,items:[{...I,qty:15}]},{id:'PO2',no:'2',date:DAY,status:'Closed',items:[{...I,qty:50}]},{id:'PO3',no:'3',date:DAY,voided:true,items:[{...I,qty:50}]}];d.purchaseOrderReceipts=[{id:'R1',poId:'PO1',date:DAY,qty:15}];
 assert.equal(trade(d).pending,0);assert.equal(trade(d).recommend,16);
 d.purchaseOrderReceipts.push({...d.purchaseOrderReceipts[0]});assert.equal(trade(d).recommend,null);
 d.purchaseOrderReceipts.pop();d.purchaseOrderReceipts[0].qty=3;d.purchaseOrders[0].items.push({...I,micron:'1',qty:5});assert.equal(trade(d).recommend,null);
});
test('legacy PO without unit cannot be assigned; net suggestion held, gross need visible',()=>{
 const d=fixture();d.purchaseOrders=[{id:'OLD',no:'OLD',date:DAY,description:'Cartridge',qty:12}];
 const r=trade(d);assert.equal(r.gross,16);assert.equal(r.recommend,null);assert.equal(r.status,'PO / receipt review');assert.equal(a.snapshot(d,DAY).unassignedPO.length,1);
});
test('raw SRL aggregates only cloth+exact width and is separate from trade; duplicate serial holds raw group',()=>{
 const d=fixture(),raw=a.rawKey({cloth:'938 AS',width:'50'});
 d.store.push({srl:'S3',cloth:'938 AS',width:'52',opening:90,balance:80});
 d.aerovexReorderPoliciesV126.push(pol(raw,10,50));
 let r=a.snapshot(d,DAY).rows.find(x=>x.key===raw);assert.equal(r.qty,10);assert.equal(r.recommend,40);assert.equal(r.unit,'MTR');assert.equal(trade(d).qty,4);
 d.store.push({...d.store[0]});r=a.snapshot(d,DAY).rows.find(x=>x.key===raw);assert.equal(r.qty,null);assert.equal(r.recommend,null);
});
test('raw PO uses explicit cloth, width and MTR; cannot silently count a trade-unit PO as raw',()=>{
 const d=fixture(),raw=a.rawKey({cloth:'938 AS',width:'50'});d.aerovexReorderPoliciesV126.push(pol(raw,10,50));
 d.purchaseOrders=[{id:'PO1',no:'1',date:DAY,items:[{cloth:'938 AS',width:'50',unit:'MTR',qty:20}]}];
 const r=a.snapshot(d,DAY).rows.find(x=>x.key===raw);assert.equal(r.qty,10);assert.equal(r.pending,20);assert.equal(r.recommend,20);assert.equal(trade(d).pending,0);
});
test('master levels require exact item, owner levels override, and settings function is immutable',()=>{
 const d=fixture();delete d.aerovexReorderPoliciesV126;d.products=[{...I,minStock:4,targetStock:10}];assert.equal(trade(d).recommend,6);
 const before=JSON.stringify(d);const rows=a.setupPolicy(d,a.tradeKey(I),5,30);assert.equal(JSON.stringify(d),before);assert.equal(rows[0].confirmed,true);d.aerovexReorderPoliciesV126=rows;assert.equal(trade(d).recommend,26);
 assert.throws(()=>a.setupPolicy(d,a.tradeKey(I),'',30),/minimum/);assert.throws(()=>a.setupPolicy(d,a.tradeKey(I),10,8),/target/);
});
test('settings guard tolerates hydrated empty defaults and key order, but not stale persisted business values',()=>{
 assert.equal(a.matchesSaved({store:[{srl:'S1',balance:10}],invoices:[]},{invoices:[],store:[{balance:10,srl:'S1'}],products:[]}),true);
 assert.equal(a.matchesSaved({store:[{srl:'S1',balance:10}]},{store:[{srl:'S1',balance:9}]}),false);
 assert.equal(a.matchesSaved({store:[]},{store:[],products:[{name:'New'}]}),false);
});
