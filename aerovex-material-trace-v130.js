/* Aerovex material master — stable, supplier-neutral grade IDs, no retroactive assignments. */
(function(root){
'use strict';
const S=v=>String(v??'').trim(), U=v=>S(v).toUpperCase().replace(/\s+/g,' '), E=v=>S(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const TYPES=['PPMF','PPMONO','PPSTAPLE','PP','PET','PA','PTFE','PVDF','P84','PPS','CELL','OTHER'];
function signature(grade){
 const material=U(grade.material),micron=S(grade.micron),construction=U(grade.construction),finish=U(grade.finish),gsm=S(grade.gsm),gradeRef=U(grade.gradeRef);
 if(!TYPES.includes(material)||!micron||!/^[0-9]+(?:\.[0-9]+)?$/.test(micron)||Number(micron)<=0||!construction||!finish||!gradeRef)throw Error('Material, positive micron, construction, finish and unique grade reference are required.');
 if(gsm&&(!/^\d+(?:\.\d+)?$/.test(gsm)||Number(gsm)<=0))throw Error('GSM must be a positive number or blank if not applicable.');
 return [material,String(Number(micron)),construction,finish,gsm?String(Number(gsm)):'',gradeRef].join('|');
}
function hash(s){let h=2166136261;for(const c of s){h^=c.charCodeAt(0);h=Math.imul(h,16777619)}return (h>>>0).toString(16).padStart(8,'0').toUpperCase()}
function code(g){
 const sig=signature(g),[m,n]=sig.split('|'),rating=n.includes('.')?n.replace('.','P'):n.padStart(3,'0');
 return 'AFX-FM-'+m+'-'+rating+'-'+hash(sig);
}
function add(rows,g){
 const sig=signature(g),id=code(g),list=Array.isArray(rows)?rows:[];
 const same=list.find(x=>x.signature===sig);
 if(same)return {rows:list,record:same,existing:true};
 if(list.some(x=>U(x.id||x.code)===id))throw Error('Code collision. Do not save; review exact grade reference.');
 const [material,micron,construction,finish,gsm,gradeRef]=sig.split('|');
 const record={id,code:id,signature:sig,material,micron,construction,finish,gsm,gradeRef};
 return {rows:[...list,record],record,existing:false};
}
root.AerovexMaterialTraceV130=Object.freeze({signature,code,add,TYPES});
if(typeof document==='undefined'||typeof db==='undefined')return;
function grades(){return Array.isArray(db.clothGrades)?db.clothGrades:[]}
function refreshList(){
 let dl=document.getElementById('axV130ClothList');
 if(!dl){dl=document.createElement('datalist');dl.id='axV130ClothList';document.body.appendChild(dl)}
 const value=grades().map(x=>'<option value="'+E(x.code)+'">'+E([x.material,x.micron+' µm',x.construction,x.finish,x.gsm?x.gsm+' GSM':''].filter(Boolean).join(' | '))+'</option>').join('');
 if(dl.innerHTML!==value)dl.innerHTML=value;
}
function master(){
 show('Material Grade & Batch Traceability','<p>One permanent customer-facing AFX material code per verified cloth grade. Supplier/internal reference remains private. No historical documents are changed.</p><form id="axV130grade" class="form"><label>Material<select name="material" required><option value="">Select material</option>'+TYPES.map(x=>'<option>'+x+'</option>').join('')+'</select></label><label>Micron<input name="micron" required type="number" min="0.001" step="any"></label><label>Construction / weave<input name="construction" required placeholder="e.g. multifilament, felt"></label><label>Finish<input name="finish" required placeholder="e.g. plain, antistatic"></label><label>GSM (if applicable)<input name="gsm" type="number" min="0.01" step="any"></label><label>Internal verified grade reference (private)<input name="gradeRef" required placeholder="Actual technical grade / internal reference"></label><div class="full"><button class="primary">Generate & register code</button></div></form><p id="axV130gradeResult"></p><h3>Registered material grades</h3><div class="scroll"><table><tr><th>AFX material code</th><th>Material</th><th>Micron</th><th>Construction / Finish</th><th>GSM</th></tr>'+grades().map(x=>'<tr>'+[x.code,x.material,x.micron,x.construction+' / '+x.finish,x.gsm||'—'].map(y=>'<td>'+E(y)+'</td>').join('')+'</tr>').join('')+'</table></div><p>In quote or sales order, choose the material code; enter the actual batch/lot at dispatch. Filter cartridges and cellulose pads use AFX product code plus batch/lot.</p>');
 const f=document.getElementById('axV130grade');f.onsubmit=e=>{e.preventDefault();try{const result=add(grades(),Object.fromEntries(new FormData(f)));if(result.existing){document.getElementById('axV130gradeResult').textContent='Already registered: '+result.record.code;return}if(!confirm('Register this permanent customer-facing grade code? '+result.record.code))return;db.clothGrades=result.rows;save();refreshList();master();document.getElementById('axV130gradeResult').textContent='Registered on this device: '+result.record.code+' — verify cloud sync before use on another device.'}catch(err){document.getElementById('axV130gradeResult').textContent=err.message}};
}
function bind(){
 refreshList();
 document.querySelectorAll('[data-field="customerClothCode"],[data-key="customerClothCode"]').forEach(el=>{if(el.getAttribute('list')!=='axV130ClothList')el.setAttribute('list','axV130ClothList');if(el.placeholder!=='Select registered AFX material code')el.placeholder='Select registered AFX material code';if(!el.dataset.axV130Bound){el.dataset.axV130Bound='1';el.addEventListener('input',()=>{const v=U(el.value);el.setCustomValidity(v&&v.startsWith('AFX-FM-')&&!grades().some(g=>g.code===v)?'Choose a registered material grade code.':'')})}});
 const q=document.getElementById('quick');if(q&&!document.getElementById('axV130master')){const b=document.createElement('button');b.id='axV130master';b.type='button';b.textContent='Cloth Grade / Batch Master';b.onclick=master;q.appendChild(b)}
}
const prev=root.openModule;root.openModule=function(name){if(name==='Cloth Grade / Batch Master')return master();return prev.apply(this,arguments)};
if(typeof MutationObserver!=='undefined'){const modal=document.getElementById('modalBody');if(modal)new MutationObserver(bind).observe(modal,{childList:true,subtree:true});}
const render=root.render;if(typeof render==='function')root.render=function(){const v=render.apply(this,arguments);bind();return v};
bind();
})(typeof window==='undefined'?globalThis:window);
