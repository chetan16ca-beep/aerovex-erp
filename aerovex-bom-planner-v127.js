/* V127 verified material recipe / BOM planning. Demand is derived from pending
 * recorded work-order lines, never stock deduction. Exact specs only. */
(function(root){
'use strict';
const S=v=>String(v??'').trim(),L=v=>S(v).toLowerCase().replace(/\s+/g,' '),E=v=>S(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const arr=(d,k)=>Array.isArray(d?.[k])?d[k]:[],active=x=>x&&!x.isDeleted&&!x.deleted&&!x.voided&&!x.archived&&!x.draft&&!['deleted','closed','completed','cancelled','canceled','void','archived','draft'].includes(L(x.status));
const N=v=>S(v)===''?null:Number.isFinite(Number(v))?Number(v):null,Q=v=>v==null?'—':v.toLocaleString('en-IN',{maximumFractionDigits:3});
const FIELD='aerovexBOMRecipesV127',STORE='aerovex-erp-data-v1';
const key=x=>[x.productCode||x.code,x.description||x.product,x.size,x.cloth,x.width].map(L).join('|');
const rawKey=(cloth,width)=>[cloth,width].map(L).join('|');
const lines=w=>Array.isArray(w.items)&&w.items.length?w.items:[{description:w.description||w.product,size:w.size,cloth:w.cloth,width:w.width,qty:w.qty,cutQty:w.done,productCode:w.productCode}];
function worklines(d){
 const seen=new Map(),warnings=[],out=[];
 for(const w of arr(d,'workOrders').filter(active)){const n=S(w.workNo||w.orderNo);if(!n){warnings.push('Work order without reference');continue}const k=L(n);seen.set(k,[...(seen.get(k)||[]),w])}
 for(const [k,ws] of seen){if(ws.length!==1){warnings.push('Duplicate work order '+k+' held');continue}
  const w=ws[0];lines(w).forEach((r,i)=>{
   const desc=S(r.description||r.product),qty=N(r.qty),cut=N(r.cutQty);
   const x={...r,workNo:S(w.workNo||w.orderNo),party:S(w.party),description:desc,key:key(r),index:i,qty,cut};
   if(!desc||qty===null||qty<=0||!Number.isSafeInteger(qty)||cut===null||cut<0||cut>qty||!Number.isSafeInteger(cut)){warnings.push(x.workNo+' line '+(i+1)+': unverified order/cut quantity');out.push({...x,pending:null});return}
   if(qty>cut)out.push({...x,pending:qty-cut})
  })
 }
 return {rows:out,warnings};
}
function validateRecipe(d,k,components){
 const w=worklines(d).rows.find(x=>x.key===k);
 if(!w||!w.description||!S(w.size))throw Error('Select an existing work item with verified size; no generic recipe.');
 if(!Array.isArray(components)||!components.length||components.length>25)throw Error('Enter at least one verified component.');
 const seen=new Set(),rows=[];
 for(const c of components){const cloth=S(c.cloth),width=S(c.width),m=N(c.mtr),id=rawKey(cloth,width);
  if(!cloth||!width||m===null||m<=0||m>100000||seen.has(id))throw Error('Unique cloth + width and positive MTR per finished bag required. Combine same-cloth components first.');
  seen.add(id);rows.push({cloth,width,mtr:m});
 }
 return {id:k,key:k,description:w.description,size:S(w.size),productCode:S(w.productCode||w.code),cloth:S(w.cloth),width:S(w.width),components:rows,confirmed:true,confirmedAt:new Date().toISOString()};
}
function plan(d){
 const w=worklines(d),warnings=[...w.warnings],recipes=new Map(),tot=new Map(),missing=[],detail=[];
 for(const r of arr(d,FIELD)){if(!r?.confirmed||!S(r.key)||!Array.isArray(r.components)||!r.components.length)continue;
  if(recipes.has(r.key)){recipes.set(r.key,null);warnings.push('Conflicting BOM recipe: '+S(r.description));continue}recipes.set(r.key,r)}
 for(const x of w.rows){const r=recipes.get(x.key);
  if(x.pending===null||!r||!S(x.size)){missing.push(x);continue}
  const invalid=r.components.some(c=>!S(c.cloth)||!S(c.width)||N(c.mtr)===null||N(c.mtr)<=0)||new Set(r.components.map(c=>rawKey(c.cloth,c.width))).size!==r.components.length;
  if(invalid){missing.push(x);warnings.push(x.workNo+' invalid BOM');continue}
  for(const c of r.components){const m=Math.round(x.pending*N(c.mtr)*1000)/1000,k=rawKey(c.cloth,c.width),a=tot.get(k)||{cloth:c.cloth,width:c.width,required:0};a.required=Math.round((a.required+m)*1000)/1000;tot.set(k,a);detail.push({workNo:x.workNo,party:x.party,description:x.description,size:x.size,pending:x.pending,cloth:c.cloth,width:c.width,mtrEach:N(c.mtr),required:m})}
 }
 // Existing SRL balances are current saved values; conflicting or invalid SRLs hold the affected group.
 const rolls=new Map(),invalid=new Set(),groups=new Map();for(const s of arr(d,'store').filter(x=>x&&!x.isDeleted&&!x.deleted&&!['deleted','cancelled','void'].includes(L(x.status)))){
  const k=rawKey(s.cloth||s.quality,s.width),id=L(s.srl||s.serialNo),bal=N(s.balance),opening=N(s.opening);
  if(!id||!S(s.cloth||s.quality)||!S(s.width)||bal===null||bal<0||opening===null||bal>opening){invalid.add(k);continue}
  if(rolls.has(id)){invalid.add(k);invalid.add(rolls.get(id));continue}rolls.set(id,k);groups.set(k,(groups.get(k)||0)+bal);
 }
 const summary=[...tot].map(([k,r])=>{const balance=invalid.has(k)||!groups.has(k)?null:Math.round(groups.get(k)*1000)/1000;return {...r,balance,shortage:balance===null?null:Math.max(0,Math.round((r.required-balance)*1000)/1000)}});
 if(missing.length)warnings.push('Plan excludes '+missing.length+' pending line(s) without verified recipe/quantity. Overall material demand incomplete.');
 for(const [k] of tot)if(invalid.has(k)||!groups.has(k))warnings.push('Saved stock not verified for '+tot.get(k).cloth+' · '+tot.get(k).width);
 return {summary,detail,missing,worklines:w.rows,warnings,complete:missing.length===0&&warnings.length===0};
}
root.AerovexBOMPlanner={version:127,worklines,validateRecipe,plan,key};
if(typeof document==='undefined'||typeof db==='undefined'||typeof show!=='function')return;
const $=id=>document.getElementById(id),tbl=(h,rs)=>'<div class="axABScroll"><table><thead><tr>'+h.map(x=>'<th>'+E(x)+'</th>').join('')+'</tr></thead><tbody>'+rs.map(r=>'<tr>'+r.map(x=>'<td>'+E(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
function open(){
 show('BOM & Material Requirement — Verified recipes','<section class="axAB"><p>Auto requirement from remaining cutting quantity. Confirm a standard recipe once for each exact saved product + size + cloth + width. No guessed cutting patterns and no stock deduction.</p><button id="axBOMPrint">Print A4 plan</button><div id="axBOMResult"></div><h3>One-time verified recipe</h3><label>Work item <select id="axBOMItem"></select></label><p>One component per row: Cloth | Width | MTR per finished bag. For double-layer enter each cloth separately; combine identical cloth & width. Actual confirmed consumption only.</p><textarea id="axBOMInput" rows="4" style="width:100%" placeholder="938 AS | 52 | 2.5"></textarea><button id="axBOMSave">Verify & Save recipe</button><p id="axBOMStatus" aria-live="polite"></p></section>');
 const draw=()=>{const p=plan(db);$('axBOMResult').innerHTML='<h3>Material requirement (recorded remaining cutting)</h3>'+tbl(['Cloth','Width','Required MTR','Saved balance MTR','Short MTR'],p.summary.map(x=>[x.cloth,x.width,Q(x.required),Q(x.balance),Q(x.shortage)]))+'<h3>By work order</h3>'+tbl(['Work no.','Party','Product','Size','Pending Nos','Cloth','Width','MTR / bag','Required MTR'],p.detail.map(x=>[x.workNo,x.party,x.description,x.size,x.pending,x.cloth,x.width,Q(x.mtrEach),Q(x.required)]))+'<h3>Recipe / quantity verification needed</h3>'+tbl(['Work no.','Party','Product','Size','Pending'],p.missing.map(x=>[x.workNo,x.party,x.description,x.size,Q(x.pending)]))+(p.warnings.length?'<details class="axABWarn" open><summary>Review notes</summary><ul>'+p.warnings.map(s=>'<li>'+E(s)+'</li>').join('')+'</ul></details>':'')+'<p>Availability is a book estimate, not physical reservation. No automatic purchase or material issue.</p>';
  const list=[...new Map(p.worklines.filter(x=>x.description&&x.size).map(x=>[x.key,x])).values()];const before=$('axBOMItem').value;$('axBOMItem').innerHTML='<option value="">Choose exact pending product</option>'+list.map(x=>'<option value="'+E(x.key)+'">'+E(x.description+' · '+x.size+' · '+S(x.cloth)+' · '+S(x.width))+'</option>').join('');if(list.some(x=>x.key===before))$('axBOMItem').value=before
 };
 $('axBOMItem').onchange=()=>{const r=arr(db,FIELD).filter(x=>x.key===$('axBOMItem').value&&x.confirmed);$('axBOMInput').value=r.length===1?r[0].components.map(c=>[c.cloth,c.width,c.mtr].join(' | ')).join('\n'):''};
 $('axBOMSave').onclick=()=>{try{const comps=S($('axBOMInput').value).split(/\r?\n/).filter(Boolean).map(s=>{const a=s.split('|').map(S);if(a.length!==3)throw Error('Use Cloth | Width | MTR per finished bag');return {cloth:a[0],width:a[1],mtr:a[2]}}),r=validateRecipe(db,$('axBOMItem').value,comps);
  if(!confirm('Save verified BOM for '+r.description+' · '+r.size+'? No source transaction or stock value changes.'))return;
  const old=localStorage.getItem(STORE);if(!old)throw Error('ERP storage unavailable');
  const st=JSON.parse(old);if(JSON.stringify(arr(st,FIELD))!==JSON.stringify(arr(db,FIELD)))throw Error('Recipe master changed; refresh and review.');
  if(st[FIELD]!=null&&!Array.isArray(st[FIELD]))throw Error('Unexpected recipe data; no changes.');
  const next={...st,[FIELD]:[...arr(st,FIELD).filter(x=>x.key!==r.key),r],auditLog:[...arr(st,'auditLog'),{date:r.confirmedAt,module:FIELD,action:'Verified BOM confirmed for '+r.description+' · '+r.size}]};
  localStorage.setItem('aerovex-erp-before-bom-v127',old);localStorage.setItem(STORE,JSON.stringify(next));if(JSON.stringify(JSON.parse(localStorage.getItem(STORE))[FIELD])!==JSON.stringify(next[FIELD]))throw Error('Local save not verified; refresh');
  db={...db,[FIELD]:next[FIELD],auditLog:next.auditLog};draw();$('axBOMStatus').textContent='Saved locally, existing Cloud Sync verifies independently.';try{render()}catch(_){}
 }catch(e){$('axBOMStatus').textContent=e.message}};
 $('axBOMPrint').onclick=()=>root.axPrintSafe?.({title:'BOM material requirement plan',html:'<h1>AEROVEX FILTRATION</h1><h2>Material requirement — advisory</h2>'+$('axBOMResult').innerHTML,landscape:true});draw();
}
const prev=root.openModule;root.openModule=function(n){return n==='BOM & Material Planning'?open():prev.apply(this,arguments)};
})(typeof window!=='undefined'?window:globalThis);
