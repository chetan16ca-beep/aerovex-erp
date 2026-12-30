import test from 'node:test';import assert from 'node:assert/strict';
import '../aerovex-smart-sales-v1.js';
import '../aerovex-business-desk-v123.js';
import '../aerovex-auto-books-v124.js';
import '../aerovex-final-accounts-v125.js';
import '../aerovex-credit-control-v126.js';
import '../aerovex-reorder-v126.js';
import '../aerovex-gst-audit-v126.js';
import '../aerovex-approval-review-v127.js';
const a=globalThis.AerovexApprovalReviewV127, from='2026-12-01',end='2026-12-30';
const row={documentNo:'I-1',date:'2026-12-01',party:'Customer',gstin:'24ABCDE1234F1Z9',taxable:1000,gst:180,total:1180,taxType:'IGST',igst:180,place:'Gujarat',items:[{description:'Bag',qty:2,rate:500,unit:'Nos',taxable:1000,gstRate:18,gst:180,hsn:'59119090'}]};
const blank=()=>({books:{trialBalance:()=>({opening:null,balanced:true,warnings:[]})},final:{balanceSheet:()=>({balanced:true,groups:{review:[]}}),profitLoss:()=>({net:null})},credit:{report:()=>({parties:[],receiptReview:[],invoiceReview:[],warnings:[]})},reorder:{snapshot:()=>({opening:null,rows:[],unassignedPO:[],warnings:[]})},gst:{readiness:()=>({docs:[]})},smart:{snapshot:()=>({pending:[],followups:[]})}});
test('real module integration derives review without changing saved records; no approval or role enforcement',()=>{
 const d={invoices:[row,{...row}],receipts:[{no:'R1',date:end,party:'Customer',invoiceNo:'missing',amount:100,mode:'Bank'}]};
 const before=JSON.stringify(d),r=a.desk(d,from,end,undefined,end);
 assert.equal(JSON.stringify(d),before);assert.ok(r.items.some(x=>x.category==='Data integrity'&&x.issue.includes('share this reference')));assert.ok(r.items.some(x=>x.category==='GST'));assert.ok(r.items.some(x=>x.category==='Credit'));assert.match(r.authorization,/Not connected/);
 assert.equal(Object.values(r.counts).reduce((n,x)=>n+x,0),r.items.length);
 assert.ok(r.items.every(x=>x.module&&typeof x.issue==='string'))
});
test('scope labels prevent historical snapshots of current pending sales',()=>{
 const dep=blank();let called=0;dep.smart.snapshot=()=>{called++;return {pending:[{no:'SO1',party:'A',problem:true}],followups:[]}};
 const old=a.desk({},'2026-12-01','2026-12-10',dep,end);assert.equal(called,0);assert.equal(old.orderSnapshotIncluded,false);
 const now=a.desk({},from,end,dep,end);assert.equal(called,1);assert.equal(now.orderSnapshotIncluded,true);assert.ok(now.items.some(x=>x.category==='Orders'&&x.severity==='Urgent'&&x.scope.includes('Current snapshot')))
});
test('source-wide warning not concealed by date filter; duplicate can straddle date range',()=>{
 const dep=blank();dep.books.trialBalance=()=>({opening:null,balanced:true,warnings:['historical missing debit']});
 const d={invoices:[row,{...row,date:'2026-11-01'}, {...row,documentNo:'NoDate',date:''}],purchases:[{documentNo:'P1',supplierInvoice:'S-1',party:'Supplier',date:'2026-11-28'},{documentNo:'P2',supplierInvoice:'S-1',party:'Supplier',date:'2026-12-05'}]};
 const r=a.desk(d,from,end,dep,end);
 assert.ok(r.items.some(x=>x.reference==='I-1'&&x.scope.includes('Source-wide')));
 assert.ok(r.items.some(x=>x.reference==='S-1'&&x.category==='Data integrity'));
 assert.ok(r.items.some(x=>x.reference==='NoDate'&&x.scope==='Undated source'));
 assert.ok(r.items.some(x=>x.issue==='historical missing debit'&&x.scope.includes('not period-specific')))
});
test('unverified stock, unassigned PO, configured reorder, unknown credit terms and explicit over-limit status are distinct',()=>{
 const dep=blank();dep.reorder.snapshot=()=>({opening:'2026-11-01',rows:[{label:'Bag',unit:'Nos',status:'Reorder suggested',qty:3,min:5,target:10,pending:2,recommend:5},{label:'Cloth',status:'Stock needs review',stockSource:'No verified stock'},{label:'Other',status:'Set levels'}],unassignedPO:[{ref:'PO-1',party:'Vendor',reason:'No exact receipt link'}],warnings:[]});
 dep.credit.report=()=>({parties:[{party:'Customer',status:'Over limit (booked net)',netP:100000,limitP:50000,overdueP:20000,termsUnknownP:10000},{party:'Other',status:'Limit not configured',grossP:1000,openP:1000}],receiptReview:[{ref:'R1',party:'Customer',reason:'Unmatched receipt'}],warnings:[]});
 const r=a.desk({},from,end,dep,end);
 for(const [ref,severity] of [['Bag','Review'],['Cloth','Review'],['Other','Setup'],['PO-1','Urgent'],['Credit limit','Urgent'],['Payment terms','Setup'],['Invoice ageing','Review'],['R1','Urgent']])assert.ok(r.items.some(x=>x.reference===ref&&x.severity===severity),ref);
 assert.ok(!r.items.some(x=>x.reference==='Trading opening'))
});
test('duplicate/inactive references and current unmatched challan links handled conservatively',()=>{
 const d={salesOrders:[{documentNo:'SO1',date:end,party:'A'},{documentNo:'SO1',date:end,party:'A',status:'Cancelled'}],challans:[{documentNo:'DC1',date:end,party:'B',sourceSalesOrder:'SO1'}]};
 const r=a.desk(d,from,end,blank(),end);assert.ok(r.items.some(x=>x.reference==='DC1'&&x.issue.includes('mismatches party')));assert.ok(!r.items.some(x=>x.reference==='SO1'&&x.issue.includes('share this reference')))
});
test('missing dependency is visible rather than green/readiness proof',()=>{
 const r=a.desk({},from,end,{},end);assert.ok(r.items.some(x=>x.category==='Module availability'&&x.module==='GST Readiness'));assert.ok(r.items.some(x=>x.category==='Module availability'&&x.module==='Credit Control'));assert.match(r.authorization,/no backend role\/session enforcement/)
});
test('reject future/bad periods',()=>{
 assert.throws(()=>a.desk({},'2026-12-31',end,blank(),end));assert.throws(()=>a.desk({},from,'2026-02-30',blank(),end));assert.throws(()=>a.desk({},from,'2026-12-31',blank(),end))
});
test('route handles owner review and native links, escapes printed data, no posting action',async()=>{
 const {readFileSync}=await import('node:fs'),{runInNewContext}=await import('node:vm'),source=readFileSync(new URL('../aerovex-approval-review-v127.js',import.meta.url),'utf8');
 const elements=new Map(),links=[],mock=blank();mock.gst.readiness=()=>({docs:[{number:'I-<x>',party:'<script>unsafe</script>',date:end,issues:['Missing HSN'],reviews:[]}]});
 const node=()=>({style:{},children:[],textContent:'',append(...xs){this.children.push(...xs)},replaceChildren(){this.children=[]}});
 let html,printed;
 const ctx={db:{},Intl,Date,show(t,h){html=h;elements.clear();for(const m of h.matchAll(/<[^>]*\sid="([^"]+)"[^>]*>/g))elements.set(m[1],{...node(),value:m[0].match(/\svalue="([^"]*)"/)?.[1]||'',innerHTML:''})},document:{getElementById:id=>elements.get(id),createElement:node},openModule:n=>links.push(n),axPrintSafe:p=>{printed=p},AerovexAutoBooks:mock.books,AerovexFinalAccounts:mock.final,AerovexCreditControl:mock.credit,AerovexReorderV126:mock.reorder,AerovexGstAudit:mock.gst,AerovexSmartSales:mock.smart};
 runInNewContext(source,ctx);ctx.openModule('Approval & Exception Desk');assert.match(html,/not connected/);
 const cards=elements.get('axARList').children;assert.ok(cards.length>0);cards.find(c=>c.children[0]?.textContent?.includes('I-<x>')).children.at(-1).onclick();assert.ok(links.includes('GST Readiness'));
 elements.get('axARPrint').onclick();assert.match(printed.html,/&lt;script&gt;unsafe&lt;\/script&gt;/);assert.ok(!printed.html.includes('<script>unsafe</script>'));
 elements.get('axARAudit').onclick();assert.ok(links.includes('Audit Trail'));ctx.openModule('Native');assert.ok(links.includes('Native'));
});
