import test from 'node:test';
import assert from 'node:assert/strict';
import '../aerovex-credit-control-v126.js';
const a=globalThis.AerovexCreditControl, day='2026-12-30';
const fixture=()=>({
 parties:[{name:'Alpha'},{name:'Beta',creditLimit:200}],
 invoices:[{documentNo:'I1',party:'Alpha',date:'2026-10-01',total:118,creditDays:30},{invoiceNo:'I2',party:'Alpha',date:'2026-12-01',total:236,dueDate:'2027-01-15'},{invoiceNo:'B1',party:'Beta',date:'2026-12-01',total:250}],
 receipts:[{no:'R1',party:'Alpha',date:'2026-10-30',amount:20,invoiceNo:'I1'},{no:'R2',party:'Alpha',date:'2026-11-30',amount:30},{no:'R3',party:'Beta',date:'2027-01-01',amount:100,invoiceNo:'B1'}],
 vouchers:[{type:'Sales',documentNo:'I1',amount:118},{type:'Receipt',no:'R1',amount:20}]
});
const customer=(r,name)=>r.parties.find(p=>p.party===name);
test('explicit links only; unallocated customer credits never assigned to an invoice; source unchanged',()=>{
 const d=fixture(),snapshot=JSON.stringify(d),r=a.report(d,day),p=customer(r,'Alpha');
 assert.deepEqual([p.grossP,p.linkedPaidP,p.unallocatedP,p.openP,p.netP,p.overdueP],[35400,2000,3000,33400,30400,9800]);
 assert.equal(p.rows[0].bucket,'31–60 days');assert.equal(p.rows[1].bucket,'Not overdue');
 assert.equal(r.totals.grossP,60400);assert.equal(JSON.stringify(d),snapshot);
});
test('unknown payment terms are not assumed overdue; recorded net alert reads confirmed master limit',()=>{
 const b=customer(a.report(fixture(),day),'Beta');assert.equal(b.overdueP,0);assert.equal(b.termsUnknownP,25000);
 assert.equal(b.status,'Over limit (booked net)');assert.equal(b.availableP,-5000);
});
test('duplicate invoices and receipts excluded, ambiguous references and wrong index held out',()=>{
 const d=fixture();d.invoices.push({...d.invoices[0]});d.receipts.push({...d.receipts[0],no:'R9',invoiceNo:'I2',invoiceIndex:0});d.receipts.push({...d.receipts[1]});
 const r=a.report(d,day);assert.equal(r.invoiceReview.length,2);
 const p=customer(r,'Alpha');assert.equal(p.grossP,23600);assert.equal(p.receivedP,0);assert.equal(p.status,'Review records');
 assert.ok(r.receiptReview.some(x=>x.reason.includes('ambiguous')));
 assert.ok(r.receiptReview.some(x=>x.reason.includes('index')));
 assert.equal(r.receiptReview.filter(x=>x.reason.includes('duplicate')).length,2);
});
test('explicit cross-party references not assigned, review marks affected buyer and receipt party',()=>{
 const d=fixture();d.receipts.push({id:'R9',party:'Alpha',date:day,amount:100,invoiceNo:'B1'});
 const r=a.report(d,day);assert.equal(customer(r,'Alpha').reviewCreditP,10000);assert.equal(customer(r,'Beta').status,'Review records');
 assert.equal(customer(r,'Beta').openP,25000);
});
test('invoice-only index unsupported; same reference repeated payment cannot silently reduce debt',()=>{
 const d=fixture();d.receipts.push({id:'X1',party:'Alpha',date:'2026-12-12',amount:55,invoiceIndex:0});
 d.receipts.push({id:'X2',party:'Alpha',date:'2026-12-12',amount:10,invoiceNo:'I1',utr:'UTR-X'},{id:'X3',party:'Alpha',date:'2026-12-12',amount:10,invoiceNo:'I1',utr:'UTR-X'});
 const r=a.report(d,day),p=customer(r,'Alpha');
 assert.equal(p.linkedPaidP,2000);assert.ok(r.receiptReview.some(x=>x.reason.includes('index without')));
 assert.equal(r.receiptReview.filter(x=>x.reason.includes('duplicate')).length,2);
});
test('overpayments are not allocated to other invoices and are explicitly reported',()=>{
 const d=fixture();d.receipts.push({id:'R5',party:'Alpha',date:day,invoiceNo:'I1',amount:120});
 const p=customer(a.report(d,day),'Alpha');assert.equal(p.openP,23600);assert.equal(p.excessP,2200);assert.equal(p.netP,18400);assert.equal(p.status,'Review records');
});
test('policy effective date respects historical invoice issue date and explicit terms take precedence',()=>{
 const d=fixture();d.invoices.push({no:'I3',party:'Alpha',total:100,date:'2026-11-01'},{no:'I4',party:'Alpha',total:100,date:'2026-12-02'});
 const row=a.policyDraft(d,'Alpha','2026-12-01','350','15','2026-12-30T10:00:00Z');
 d.aerovexCreditPoliciesV126=[row];const p=customer(a.report(d,day),'Alpha');
 assert.equal(p.limitP,35000);assert.equal(p.rows.find(x=>x.ref==='I3').due,'');
 assert.equal(p.rows.find(x=>x.ref==='I4').due,'2026-12-17');
 assert.equal(p.rows.find(x=>x.ref==='I2').due,'2027-01-15');
 assert.throws(()=>a.policyDraft(d,'Alpha','2026-12-01','350','20'),/already exists/);
});
test('no policy limit guessed; invalid dates, terms and conflicting GSTINs held for review',()=>{
 const d=fixture();d.invoices[1].dueDate='2026-02-30';d.invoices[0].gstin='ABC';d.invoices[1].gstin='XYZ';
 const p=customer(a.report(d,day),'Alpha');assert.equal(p.limitP,null);assert.equal(p.rows[1].due,'');assert.equal(p.status,'Review records');
 assert.throws(()=>a.policyDraft(d,'Alpha',day,'100','30'),/unambiguous/);
});
test('zero is an explicit immediate payment policy; invalid policy fields rejected',()=>{
 const d=fixture();const p=a.policyDraft(d,'Beta','2026-12-01','0','0');assert.equal(p.limit,0);assert.equal(p.creditDays,0);
 assert.throws(()=>a.policyDraft(d,'Beta','2026-12-01','-2','30'),/non-negative/);
 assert.throws(()=>a.policyDraft(d,'Beta','2026-12-01','100','3.5'),/non-negative/);
});
test('unattributed records hold credit-limit status for review; pending receipt not assumed received',()=>{
 const d=fixture();d.receipts.push({no:'R-X',party:'Beta',date:day,amount:20,invoiceNo:'B1',status:'Unconfirmed'});
 let r=a.report(d,day);assert.equal(customer(r,'Beta').receivedP,0);assert.equal(customer(r,'Beta').status,'Review records');
 d.invoices.push({no:'NO-PARTY',date:day,total:100});r=a.report(d,day);assert.equal(r.globalReview,true);assert.equal(customer(r,'Alpha').status,'Review records');
});
test('Credit Control route renders, only explicit confirmation adds policy/audit to isolated fixture',async()=>{
 const {readFileSync}=await import('node:fs'),{runInNewContext}=await import('node:vm');
 const nodes=new Map(),data=fixture(),original=JSON.stringify(data),kv=new Map([['aerovex-erp-data-v1',original]]);
 const document={getElementById:id=>nodes.get(id)||null};
 const show=(title,html)=>{
  assert.match(title,/Credit Control/);for(const m of html.matchAll(/id="([^"]+)"/g))nodes.set(m[1],{value:'',innerHTML:'',textContent:'',checked:false});
  nodes.get('axCCDate').value=day;nodes.get('axCCEffective').value='2026-12-01';
 };
 let allow=false,printed=false;
 const ctx={db:data,document,show,openModule:n=>n,confirm:()=>allow,axPrintSafe:()=>{printed=true},
  localStorage:{getItem:k=>kv.get(k)??null,setItem:(k,v)=>kv.set(k,v)},Date,Intl};
 runInNewContext(readFileSync(new URL('../aerovex-credit-control-v126.js',import.meta.url),'utf8'),ctx);
 ctx.openModule('Credit Control');assert.match(nodes.get('axCCReport').innerHTML,/Due-date ageing buckets/);
 assert.equal(kv.get('aerovex-erp-data-v1'),original);assert.equal(ctx.openModule('Other'),'Other');
 nodes.get('axCCPolicyParty').value='alpha';nodes.get('axCCLimit').value='500';nodes.get('axCCDays').value='30';
 nodes.get('axCCSave').onclick();assert.equal(kv.get('aerovex-erp-data-v1'),original);
 allow=true;nodes.get('axCCSave').onclick();
 const saved=JSON.parse(kv.get('aerovex-erp-data-v1')),policy=saved.aerovexCreditPoliciesV126[0];
 assert.equal(policy.limit,500);assert.equal(policy.creditDays,30);assert.match(saved.auditLog[0].action,/Owner confirmed/);
 for(const k of Object.keys(data))assert.deepEqual(saved[k],data[k]);
 assert.equal(kv.get('aerovex-erp-before-credit-v126'),original);
 nodes.get('axCCPrint').onclick();assert.equal(printed,true);
});
