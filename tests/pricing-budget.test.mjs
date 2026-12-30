import test from 'node:test';
import assert from 'node:assert/strict';
import '../aerovex-smart-sales-v1.js';
import '../aerovex-auto-books-v124.js';
import '../aerovex-final-accounts-v125.js';
import '../aerovex-pricing-budget-v127.js';
const a=globalThis.AerovexPricingBudget, day='2026-12-30';
const item={description:'Cartridge',moc:'SS316',micron:'5',size:'10"',hsn:'84219900',unit:'Nos'};
const fixture=()=>({
 parties:[{name:'Alpha'},{name:'Beta'}], products:[item],
 invoices:[
  {documentNo:'I1',party:'Alpha',date:'2026-12-01',total:1180,taxable:1000,gst:180,taxType:'IGST',items:[{...item,qty:10,rate:100,discount:0}]},
  {documentNo:'I2',party:'Beta',date:'2026-12-03',total:1180,taxable:1000,gst:180,taxType:'IGST',items:[{...item,hsn:'DIFFERENT',qty:2,rate:500,discount:0}]},
  {documentNo:'I3',party:'Alpha',date:'2026-11-30',total:118,taxable:100,gst:18,taxType:'IGST',items:[{...item,qty:1,rate:100,discount:0}]}
 ],
 purchases:[{documentNo:'P1',party:'Vendor',date:'2026-12-01',total:590,taxable:500,gst:90,taxType:'IGST',items:[{...item,qty:10,rate:50,discount:0}]}],
 quotations:[{documentNo:'Q1',party:'Alpha',date:'2026-12-15',items:[{...item,qty:10,rate:100,discount:12}]}],
 receipts:[{no:'REC1',party:'Alpha',date:'2026-12-02',amount:600,mode:'bank'}],
 expenses:[{no:'E1',party:'Office',date:'2026-12-10',amount:200,mode:'cash'}],
 vouchers:[{type:'sales',no:'I1',debit:1180,credit:0},{type:'purchase',no:'P1',debit:0,credit:590}]
});
test('historical rate evidence is exact spec incl HSN, earlier date, explicit discount, no inferred margin',()=>{
 const d=fixture(),before=JSON.stringify(d),r=a.validate(d,item,'Alpha',day,'100','5');
 assert.equal(r.netP,9500);assert.equal(r.marginBP,null);assert.equal(r.status,'Policy not configured');
 assert.equal(r.history.ownSales[0].rate,100);assert.equal(r.history.sales.length,2);assert.equal(r.history.purchase[0].rate,50);assert.equal(JSON.stringify(d),before);
});
test('same-day/current quote, missing discount and duplicate source references excluded from history',()=>{
 const d=fixture();d.invoices.push({...d.invoices[0]});
 d.invoices.push({documentNo:'I4',party:'Alpha',date:'2026-12-15',items:[{...item,rate:500,discount:0}]},{documentNo:'I5',party:'Alpha',date:'2026-12-12',items:[{...item,rate:200}]});
 const q=a.quoteChecks(d,'2026-12-01','2026-12-31'),r=q.rows[0];
 assert.equal(r.history.sales.length,1);assert.equal(r.history.sales[0].no,'I3');assert.equal(r.history.quotes.length,0);
 assert.ok(r.history.warnings.some(x=>x.includes('duplicate')));assert.ok(r.history.warnings.some(x=>x.includes('discount')));
});
test('confirmed explicit floor, cap and gross margin failure checks, no document writes',()=>{
 const d=fixture(),row=a.policyDraft(d,item,'Alpha','2026-12-01','95','10','80','20');
 d.aerovexSellingPoliciesV127=[row];const before=JSON.stringify(d);
 const r=a.validate(d,item,'Alpha',day,'100','12');
 assert.equal(r.status,'Outside confirmed rules');assert.equal(r.failed.length,3);assert.equal(r.marginBP,909);assert.equal(JSON.stringify(d),before);
 const ok=a.validate(d,item,'Alpha',day,'120','5');assert.equal(ok.status,'Meets configured rules (advisory)');assert.equal(ok.marginBP,2982);
});
test('customer-specific and historical effective policy are distinct; no future rule applied',()=>{
 const d=fixture();d.aerovexSellingPoliciesV127=[
 a.policyDraft(d,item,'','2026-12-01','100','','',''),
 a.policyDraft(d,item,'Alpha','2026-12-15','80','','',''),
 a.policyDraft(d,item,'Alpha','2027-01-01','400','','','')];
 assert.equal(a.validate(d,item,'Alpha','2026-12-14',90,0).status,'Outside confirmed rules');
 assert.equal(a.validate(d,item,'Alpha','2026-12-15',90,0).status,'Meets configured rules (advisory)');
 assert.equal(a.validate(d,item,'Beta',day,90,0).status,'Outside confirmed rules');
});
test('unknown/invalid discount held for input review instead of silently zero; cap zero explicit',()=>{
 const d=fixture();d.aerovexSellingPoliciesV127=[a.policyDraft(d,item,'','2026-12-01','','0','','')];
 assert.equal(a.validate(d,item,'Alpha',day,100,'').status,'Review inputs / policy');
 assert.equal(a.validate(d,item,'Alpha',day,100,0).status,'Meets configured rules (advisory)');
 assert.equal(a.validate(d,item,'Alpha',day,100,1).status,'Outside confirmed rules');
 assert.throws(()=>a.policyDraft(d,item,'Alpha',day,100,10,'','20'),/Margin requires/);
});
test('budget source journals use net taxable sales/purchases and expenses, exclude receipt and mirror double count',()=>{
 const d=fixture(),before=JSON.stringify(d),r=a.budgetReport(d,'2026-12',day);
 assert.deepEqual(r.rows.map(x=>[x.key,x.actualP,x.budgetP]),[['sales',200000,null],['purchase',50000,null],['expense',20000,null]]);
 assert.equal(r.count,5);assert.equal(r.to,day);assert.match(r.notice,/Month-to-date/);assert.equal(JSON.stringify(d),before);
});
test('confirmed targets distinguish good sales vs costs, zero and future month, no projected actual',()=>{
 const d=fixture();d.aerovexBudgetsV127=[a.budgetDraft(d,'2026-12','1900','600','0'),a.budgetDraft(d,'2027-01','0','','')];
 let r=a.budgetReport(d,'2026-12',day);
 assert.deepEqual(r.rows.map(x=>x.favourableVarianceP),[10000,10000,-20000]);
 r=a.budgetReport(d,'2027-01',day);assert.equal(r.rows[0].budgetP,0);assert.equal(r.rows[0].actualP,null);
 assert.throws(()=>a.budgetDraft(d,'2026-12','1000','',''),/already confirmed/);
});
test('same-month conflicting budgets and same-day selling policy conflicts are held for review',()=>{
 const d=fixture(),p=a.policyDraft(d,item,'','2026-12-01','120','','','');
 d.aerovexSellingPoliciesV127=[p,{...p,minNetRate:200}];
 assert.equal(a.validate(d,item,'Alpha',day,100,0).status,'Review inputs / policy');
 const b=a.budgetDraft(d,'2026-12','1000','','');d.aerovexBudgetsV127=[b,{...b,sales:2000}];
 assert.equal(a.budgetReport(d,'2026-12',day).rows[0].budgetP,null);
});
test('source journal exceptions and opening date limitation disclosed; incomplete actual not treated as P&L',()=>{
 const d=fixture();d.invoices.push({...d.invoices[0]});d.aerovexAccountOpeningV124={confirmed:true,date:'2026-12-02',rows:[{account:'Cash',debit:10,credit:0},{account:'Capital',debit:0,credit:10}]};
 const r=a.budgetReport(d,'2026-12',day);assert.ok(r.warnings.some(x=>x.includes('duplicate')));assert.ok(r.warnings.some(x=>x.includes('after month start')));assert.equal(r.rows[0].actualP,100000);assert.equal(r.rows[1].actualP,0);assert.equal(r.provisional,true);
});
test('actual openModule route, print and confirmed settings only in isolated DOM/storage',async()=>{
 const {readFileSync}=await import('node:fs'),{runInNewContext}=await import('node:vm');
 const nodes=new Map(),d=fixture(),original=JSON.stringify(d),kv=new Map([['aerovex-erp-data-v1',original]]);
 let allowed=false,printed=false;
 const document={getElementById:id=>nodes.get(id)||null},show=(title,html)=>{
  assert.match(title,/Pricing & Budget Control/);for(const m of html.matchAll(/id="([^"]+)"/g))nodes.set(m[1],{value:'',innerHTML:'',textContent:''});
  for(const [id,value] of Object.entries({axPBMonth:'2026-12',axPBEffective:'2026-12-01',axPBDate:day}))nodes.get(id).value=value;
 };
 const ctx={db:d,document,show,openModule:n=>n,confirm:()=>allowed,axPrintSafe:()=>{printed=true},Date,Intl,BigInt,
  AerovexSmartSales:globalThis.AerovexSmartSales,AerovexAutoBooks:globalThis.AerovexAutoBooks,AerovexFinalAccounts:globalThis.AerovexFinalAccounts,
  localStorage:{getItem:k=>kv.get(k)??null,setItem:(k,v)=>kv.set(k,v)}};
 runInNewContext(readFileSync(new URL('../aerovex-pricing-budget-v127.js',import.meta.url),'utf8'),ctx);
 ctx.openModule('Pricing & Budget Control');assert.match(nodes.get('axPBBudget').innerHTML,/Month actual as recorded/);
 assert.equal(kv.get('aerovex-erp-data-v1'),original);assert.equal(ctx.openModule('Other'),'Other');
 nodes.get('axPBProduct').value='0';nodes.get('axPBProduct').onchange();
 // Choose exact recorded fields regardless product sort order.
 for(const [id,value] of Object.entries({axPBDesc:item.description,axPBMOC:item.moc,axPBMicron:item.micron,axPBSize:item.size,axPBHSN:item.hsn,axPBUnit:item.unit,axPBCustomer:'Alpha',axPBRate:'100',axPBDiscount:'0',axPBMin:'80'}))nodes.get(id).value=value;
 nodes.get('axPBCheck').onclick();assert.match(nodes.get('axPBPrice').innerHTML,/Policy not configured/);
 nodes.get('axPBSavePolicy').onclick();assert.equal(kv.get('aerovex-erp-data-v1'),original);
 allowed=true;nodes.get('axPBSavePolicy').onclick();assert.match(nodes.get('axPBPrice').innerHTML,/Meets configured rules/);
 nodes.get('axPBSalesTarget').value='1000';nodes.get('axPBSaveBudget').onclick();
 const save=JSON.parse(kv.get('aerovex-erp-data-v1'));
 assert.equal(save.aerovexSellingPoliciesV127[0].minNetRate,80);assert.equal(save.aerovexBudgetsV127[0].sales,1000);assert.equal(save.auditLog.length,2);
 for(const k of Object.keys(d))assert.deepEqual(save[k],d[k]);
 nodes.get('axPBPrint').onclick();assert.equal(printed,true);
});
