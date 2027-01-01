import test from 'node:test';
import assert from 'node:assert/strict';
import '../aerovex-sales-flow-v129.js';
import '../aerovex-business-desk-v123.js';
const a=globalThis.AerovexSalesFlowV129;
const item={description:'CF bag',moc:'PP',micron:'5',size:'48"',hsn:'59119090',qty:10,rate:200,unit:'Nos'};
const order={documentNo:'AFX/SO/001',party:'Example Industries',gstin:'24TEST',date:'2027-01-01',ref:'PO-124',taxType:'CGST+SGST',items:[item]};
const base={salesOrders:[order],challans:[],invoices:[],vouchers:[],receipts:[],purchases:[],products:[]};
const tax=(items,type)=>{const lines=items.map(x=>({...x,taxable:x.rate*x.qty,gst:x.rate*x.qty*.05,gstRate:5}));const taxable=lines.reduce((s,x)=>s+x.taxable,0),gst=lines.reduce((s,x)=>s+x.gst,0);return {ok:true,items:lines,taxable,gst,total:taxable+gst,amount:taxable+gst,gstRate:5,gstBreakup:[],cgst:gst/2,sgst:gst/2,igst:0}};
const req=(kind,source='AFX/SO/001',qty={0:4})=>({kind,source,qty,taxType:'CGST+SGST',date:'2027-01-01'});
test('partial dispatch preserves source; split follow-on quantity and full challan invoice',()=>{const before=JSON.stringify(base),d=a.build(base,req('dispatch'),tax);assert.equal(JSON.stringify(base),before);assert.equal(d.payload.challans[0].sourceSalesOrder,order.documentNo);assert.equal(d.payload.challans[0].ref,'PO-124');assert.equal(a.register(d.payload)[0].rows[0].pending,6);const i=a.build(d.payload,req('bill','AFX/DC/001'),tax);assert.equal(i.payload.invoices[0].sourceChallan,'AFX/DC/001');assert.equal(i.payload.invoices[0].total,840);assert.equal(i.payload.vouchers[0].debit,840);assert.equal(a.register(i.payload)[0].rows[0].billed,4);assert.equal(a.register(i.payload)[0].rows[0].pending,6);assert.throws(()=>a.build(i.payload,req('bill','AFX/DC/001'),tax));});
test('combined dispatch and invoice is atomic and does not double count stock',()=>{const r=a.build(base,req('both','AFX/SO/001',{0:10}),tax);assert.equal(r.made.length,2);assert.equal(a.register(r.payload)[0].status,'COMPLETE');assert.equal(r.payload.invoices[0].items[0].sourceLine,0);assert.equal(r.payload.invoices[0].items[0].sourceSalesOrderLine,0);const movement=globalThis.AerovexBusinessDesk.movement(r.payload);assert.equal(movement.rows[0].challanOut,10);assert.equal(movement.rows[0].directBilled,0);});
test('partial bill rejected; multiple dispatches supported; number not reused',()=>{const a1=a.build(base,req('dispatch'),tax).payload;assert.throws(()=>a.build(a1,req('bill','AFX/DC/001',{0:2}),tax),/One invoice/);const a2=a.build(a1,req('dispatch','AFX/SO/001',{0:6}),tax).payload;assert.equal(a2.challans[1].documentNo,'AFX/DC/002');assert.throws(()=>a.build(a2,req('dispatch','AFX/SO/001',{0:1}),tax));a2.challans[1].voided=true;assert.equal(a.next(a2,'challans','AFX/DC'),'AFX/DC/003')});
test('different material, micron, unit or party never matches a linked line',()=>{for(const field of ['moc','micron','unit','size','hsn']){const d=a.build(base,req('dispatch'),tax).payload;d.challans[0].items[0][field]='different';assert.equal(a.register(d)[0].status,'REVIEW');assert.throws(()=>a.build(d,req('dispatch'),tax))}const d=a.build(base,req('dispatch'),tax).payload;d.challans[0].party='Wrong';assert.equal(a.register(d)[0].status,'REVIEW')});
test('historic unlinked same item and invoice reference blocked',()=>{const d=structuredClone(base);d.challans.push({documentNo:'AFX/DC/005',party:order.party,items:[item],ref:'AFX/INV/005'});d.invoices.push({invoiceNo:'AFX/INV/005',party:order.party,items:[item]});assert.equal(a.register(d)[0].status,'REVIEW');assert.throws(()=>a.build(d,req('bill','AFX/DC/005',{0:10}),tax),/existing invoice/)});
test('duplicate numbers, invalid quantities and invalid GST block',()=>{assert.throws(()=>a.build({...base,salesOrders:[order,order]},req('dispatch'),tax));assert.throws(()=>a.build(base,req('dispatch',order.documentNo,{0:99}),tax));assert.throws(()=>a.build(base,{...req('dispatch'),taxType:''},tax));assert.throws(()=>a.build(base,req('dispatch'),()=>({ok:false,error:'HSN missing'})),/HSN missing/);});
test('duplicate lines matched only by sourceLine; invalid legacy data does not modify source',()=>{const d=structuredClone(base);d.salesOrders[0].items.push({...item});d.challans.push({documentNo:'AFX/DC/001',sourceSalesOrder:order.documentNo,party:order.party,items:[{...item,qty:1}]});assert.equal(a.register(d)[0].status,'REVIEW');d.challans[0].items[0].sourceLine=1;const z=a.register(d)[0];assert.equal(z.rows[0].used,0);assert.equal(z.rows[1].used,1)});
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const cloudSource=readFileSync(new URL('../aerovex-cloud-sync.js',import.meta.url),'utf8');
const part=cloudSource.slice(cloudSource.indexOf('window.axCommitSalesFlowV129=async function'),cloudSource.indexOf('\nfunction start(){',cloudSource.indexOf('window.axCommitSalesFlowV129=async function')));
function mockCloud(opts={}){
 const d=structuredClone({...base}); const stamp='2027-01-01T01:00:00Z';let localData=structuredClone(d),remote={payload:structuredClone(d),updated_at:stamp},calls=0,patchPath='';
 const context={window:{AerovexSalesFlowV129:a,axHSNApplyLines:tax},busy:false,online:true,paused:false,session:{user:{id:'MOCK'}},stamp,baseline:JSON.stringify(d),stable:JSON.stringify,local:()=>localData,isLocked:()=>false,cloud:async()=>opts.readbackFailure&&calls?{...remote,payload:d}:structuredClone(remote),send:async(path,method,body)=>{calls++;patchPath=path;if(opts.race)return [];remote={...body};return [{updated_at:body.updated_at}]},setCurrent:async(x)=>{localData=structuredClone(x)},markSynced:async()=>{},status:()=>{}};
 if(opts.stale)remote.updated_at='2027-01-01T01:00:01Z';
 vm.runInNewContext(part,context);
 return {commit:context.window.axCommitSalesFlowV129,get writes(){return calls},get remote(){return remote},get patchPath(){return patchPath}};
}
test('verified cloud CAS commits both docs and voucher exactly once',async()=>{const m=mockCloud(),q=req('both'),p=a.build(base,q,tax),r=await m.commit(q,p);assert.equal(r.ok,true);assert.equal(m.writes,1);assert.match(m.patchPath,/updated_at=eq\./);assert.equal(m.remote.payload.vouchers.length,1);assert.deepEqual(m.remote.payload.salesOrders,base.salesOrders)});
test('stale source and changed reviewed amounts never write',async()=>{const q=req('both'),p=a.build(base,q,tax),m=mockCloud({stale:true});assert.equal((await m.commit(q,p)).ok,false);assert.equal(m.writes,0);const n=mockCloud();p.tax.total=100;assert.equal((await n.commit(q,p)).ok,false);assert.equal(n.writes,0)});
test('CAS conflict and readback failure never count as saved / retry',async()=>{const q=req('both'),p=a.build(base,q,tax);for(const opt of [{race:true},{readbackFailure:true}]){const m=mockCloud(opt),r=await m.commit(q,p);assert.equal(r.ok,false);assert.equal(m.writes,1);}});
test('browser entry points route order, challan and dashboard to the safe workflow',()=>{
 const source=readFileSync(new URL('../aerovex-sales-flow-v129.js',import.meta.url),'utf8');
 let markup='',heading='',quickButton;
 const elements={quick:{prepend(x){quickButton=x}},axV129new:{},axV129search:{},axV129detail:{innerHTML:'',scrollIntoView(){}},axV129print:{},axV129confirm:{},axV129both:{},axV129status:{}};
 const doc={getElementById(id){return id==='axV129button'?quickButton:elements[id]||null},createElement(){return {}},querySelectorAll(){return []}};
 const w={openModule(){},render(){},axDocPreview(){},axDetailedDocument(){}};
 const context={window:w,document:doc,db:structuredClone(base),show(t,h){heading=t;markup=h},Intl,Date,console,confirm(){return false}};
 vm.runInNewContext(source,context);
 assert.match(quickButton.textContent,/Order.*GST Bill/);
 quickButton.onclick();assert.match(heading,/Sales Order.*GST Bill/);assert.match(markup,/AFX\/SO\/001/);assert.match(markup,/PENDING DISPATCH/);
 w.axFromSalesOrder(0);assert.match(elements.axV129detail.innerHTML,/Preview &amp;|Preview & make challan/);assert.match(elements.axV129detail.innerHTML,/PO-124/);
 assert.equal(typeof elements.axV129both.onclick,'function');assert.equal(typeof elements.axV129confirm.onclick,'function');
});
test('customer cloth code survives sales order, partial challan and invoice without inventing',()=>{
 const d=structuredClone(base);d.salesOrders[0].items[0].customerClothCode='AFX-CL-0001';const c=a.build(d,req('dispatch'),tax).payload;assert.equal(c.challans[0].items[0].customerClothCode,'AFX-CL-0001');const i=a.build(c,req('bill','AFX/DC/001'),tax).payload;assert.equal(i.invoices[0].items[0].customerClothCode,'AFX-CL-0001');c.challans[0].items[0].customerClothCode='AFX-CL-0002';assert.equal(a.register(c)[0].status,'REVIEW');
});
test('actual dispatch batch is preserved on invoice; source remains unchanged and mismatch blocked',()=>{
 const d=structuredClone(base);const c=a.build(d,{...req('dispatch'),batches:{0:'LOT-A01'}},tax).payload;
 assert.equal(c.challans[0].items[0].batchNo,'LOT-A01');assert.equal(d.salesOrders[0].items[0].batchNo,undefined);
 const i=a.build(c,req('bill','AFX/DC/001'),tax).payload;assert.equal(i.invoices[0].items[0].batchNo,'LOT-A01');
 assert.throws(()=>a.build(c,{...req('bill','AFX/DC/001'),batches:{0:'WRONG'}},tax),/Batch/);
 i.invoices[0].items[0].batchNo='WRONG';assert.equal(a.register(i)[0].status,'REVIEW');
 const c2=a.build(c,{...req('dispatch','AFX/SO/001',{0:6}),batches:{0:'LOT-B02'}},tax).payload;
 assert.equal(c2.challans[1].items[0].batchNo,'LOT-B02');assert.equal(a.register(c2)[0].rows[0].pending,0);
});
