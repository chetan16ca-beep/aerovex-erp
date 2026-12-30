import test from 'node:test';
import assert from 'node:assert/strict';
import '../aerovex-gst-audit-v126.js';
const a=globalThis.AerovexGstAudit;
const invoice=(over={})=>({documentNo:'I-1',party:'Customer',date:'2026-12-01',gstin:'24ABCDE1234F1Z9',place:'Gujarat',taxType:'CGST+SGST',taxable:1000,gst:180,cgst:90,sgst:90,igst:0,total:1180,dueDate:'2026-12-30',items:[{description:'Bag',unit:'Nos',hsn:'59119090',qty:2,rate:500,discount:0,taxable:1000,gstRate:18,gst:180}],...over});
const purchase=(over={})=>({...invoice(),documentNo:'AFX-P1',supplierInvoice:'P-1',party:'Vendor',itcEligible:'Yes',gstr2bStatus:'Matched',...over});
const from='2026-12-01',to='2026-12-30';
test('readiness reads source without mutations and reports explicit matching arithmetic only',()=>{
 const x={invoices:[invoice()],purchases:[purchase()]};const before=JSON.stringify(x),r=a.readiness(x,from,to);
 assert.equal(r.docs.length,2);assert.ok(r.docs.every(d=>d.state==='No detected data gaps'));assert.equal(r.totals.Sales.gst,18000);
 assert.equal(r.totals.Purchase.taxable,100000);assert.equal(JSON.stringify(x),before)
});
test('missing HSN and invalid GSTIN, tax type, bill totals, and due date surfaced',()=>{
 const r=a.readiness({invoices:[invoice({gstin:'invalid',taxType:'?',total:2500,dueDate:'2026-11-30',items:[{description:'Bag',qty:2,rate:500,taxable:1000,gst:180,gstRate:18,unit:'Nos'}]})]},from,to).docs[0];
 for(const text of ['GSTIN syntax','HSN/SAC missing','unsupported tax type','Gross amount'])assert.ok(r.issues.some(v=>v.includes(text)),text);
 assert.ok(r.reviews.some(v=>v.includes('due date invalid')))
});
test('multi-line breakup arithmetic and inconsistent GST components flagged',()=>{
 const x=invoice({items:[{description:'Cloth',unit:'MTR',hsn:'5911',qty:5,rate:100,taxable:500,gstRate:18,gst:90},{description:'Bag',unit:'Nos',hsn:'591190',qty:1,rate:500,taxable:500,gstRate:18,gst:50}],cgst:100,sgst:50,igst:0});
 const r=a.readiness({invoices:[x]}).docs[0];
 for(const text of ['GST rate and saved','Line GST sum','CGST/SGST/IGST total','CGST/SGST component totals differ'])assert.ok(r.issues.some(v=>v.includes(text)),text)
});
test('no GST split inferred, unknown registration distinguished, ITC not assumed',()=>{
 const r=a.readiness({invoices:[invoice({gstin:'',cgst:undefined,sgst:undefined,igst:undefined})],purchases:[purchase({itcEligible:'Yes',gstr2bStatus:'Pending'})]});
 const s=r.docs.find(x=>x.kind==='Sales'),p=r.docs.find(x=>x.kind==='Purchase');
 assert.ok(s.reviews.some(v=>v.includes('registration')));assert.ok(s.reviews.some(v=>v.includes('split not explicitly saved')));
 assert.ok(p.issues.some(v=>v.includes('ITC marked Yes')));
 assert.equal(s.irn,'');assert.equal(s.ewb,'')
});
test('duplicate bill numbers in same financial year excluded; unrelated supplier bill remains separate',()=>{
 const r=a.readiness({invoices:[invoice(),invoice({date:'2026-12-25'})],purchases:[purchase(),purchase({documentNo:'AFX-P2',gstin:'27ABCDE1234F1Z9'})]},from,to);
 assert.ok(r.docs.filter(x=>x.kind==='Sales').every(x=>x.duplicate));
 assert.equal(r.totals.Sales.included,0);assert.equal(r.totals.Purchase.included,2)
});
test('duplicate across report range caught; invalid date not silently hidden',()=>{
 const r=a.readiness({invoices:[invoice(),invoice({date:'2026-11-30'}),invoice({documentNo:'BAD',date:'2026-02-30'}),invoice({documentNo:'VOID',status:'Cancelled'})]},from,to);
 assert.equal(r.docs.length,2);assert.equal(r.unknownDates,1);assert.equal(r.totals.Sales.included,0)
});
test('same sales invoice ref across fiscal years separate; dates validated',()=>{
 const r=a.readiness({invoices:[invoice(),invoice({date:'2026-03-31',dueDate:'2026-04-30'})]});
 assert.equal(r.totals.Sales.included,2);assert.equal(a.date('29/02/2026'),'');assert.equal(a.date('29/02/2028'),'2028-02-29');
 assert.throws(()=>a.readiness({},'2026-12-31','2026-12-01'))
});
test('recorded audit events and current documents are separate; old snapshots do not expose payloads',()=>{
 const x={auditLog:[{date:'2026-12-01T11:00:00Z',module:'invoices',action:'Saved I-1'}],invoices:[invoice({createdAt:'2026-12-01T12:20:00Z',updatedAt:'2026-12-02T12:20:00Z',status:'Open',editHistory:[{at:'2026-12-02T12:20:00Z',previous:{secret:'LEAK',party:'A'}},{at:'2026-12-03T12:20:00Z',action:'GST review',before:{itcEligible:'No',gstr2bStatus:'Pending',sessionToken:'LEAK'}}]})],payments:[{no:'P1',date:'2026-12-02',status:'Paid'}]};
 const b=JSON.stringify(x),r=a.auditTrail(x,from,to);assert.equal(r.events.length,3);assert.equal(r.documents.length,2);
 assert.equal(r.events[0].actor,'Not recorded');assert.match(r.events[0].details,/gstr2bStatus/);assert.ok(!JSON.stringify(r).includes('LEAK'));assert.equal(JSON.stringify(x),b)
});
test('undated audit event included in review; no phantom creation or edit event',()=>{
 const x={auditLog:[{action:'Legacy save'}],invoices:[invoice({date:'2026-11-25',createdAt:'2026-11-25T09:05:00Z'})]};
 const r=a.auditTrail(x,from,to);assert.equal(r.events.length,1);assert.equal(r.documents.length,0);assert.equal(r.unknownEventDates,1)
});
test('CSV quotes and neutralizes spreadsheet formulas',()=>{
 const x=a.csv([['=CMD()','a"b','ordinary','-1']]);assert.equal(x,'\uFEFF"\'=CMD()","a""b","ordinary","\'-1"')
});
test('browser module route smoke: controls, filtering, existing GST shortcuts and print',async()=>{
 const {readFileSync}=await import('node:fs'),{runInNewContext}=await import('node:vm');
 const source=readFileSync(new URL('../aerovex-gst-audit-v126.js',import.meta.url),'utf8');
 const elements=new Map(),inv=invoice({party:'Test customer <example>'}),data={invoices:[inv],auditLog:[{date:'2026-12-01',module:'invoices',action:'Saved fixture'}]};
 let title='',native='',matched=false,printed=null;
 const context={db:data,Intl,Date,show(t,html){title=t;elements.clear();for(const m of html.matchAll(/<[^>]*\sid="([^"]+)"[^>]*>/g)){let v=m[0].match(/\svalue="([^"]*)"/)?.[1]||'';if(m[1]==='axGAVKind'&&t.startsWith('Audit'))v='both';elements.set(m[1],{value:v,innerHTML:'',textContent:''})}},document:{getElementById:id=>elements.get(id)},openModule:n=>{native=n},axPrintSafe:x=>{printed=x},axAerovexReconciliation:{openGST(){matched=true}}};
 runInNewContext(source,context);
 context.openModule('GST Readiness');assert.match(title,/GST Readiness/);
 elements.get('axGAVFrom').value=from;elements.get('axGAVTo').value=to;elements.get('axGAVFrom').oninput();
 assert.match(elements.get('axGAVResult').innerHTML,/Test customer &lt;example&gt;/);
 elements.get('axGAVCA').onclick();assert.equal(native,'GST & CA Accounting');elements.get('axGAV2B').onclick();assert.ok(matched);
 elements.get('axGAVPrint').onclick();assert.match(printed.html,/GST Readiness/);
 elements.get('axGAVSearch').value='not-found';elements.get('axGAVSearch').oninput();assert.match(elements.get('axGAVResult').innerHTML,/0 visible rows/);
 context.openModule('Audit Trail');assert.match(title,/Audit Trail/);
 assert.match(elements.get('axGAVResult').innerHTML,/Saved fixture/);assert.match(elements.get('axGAVResult').innerHTML,/Current document trace/);
 elements.get('axGAVSearch').value='Saved fixture';elements.get('axGAVSearch').oninput();assert.match(elements.get('axGAVResult').innerHTML,/1 visible recorded events/);
 context.openModule('Other route');assert.equal(native,'Other route')
});
