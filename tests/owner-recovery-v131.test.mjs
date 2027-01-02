import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const code=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8').match(/<body><script>([\s\S]*?)<\/script>/)[1];
async function harness(hash='',owner=true){
 const els=new Map(),calls=[],persist=[],urls=[];
 const mk=()=>({style:{},value:'',disabled:false,remove(){els.delete(this.id)},querySelector(sel){let id=sel.slice(1);if(!els.has(id))els.set(id,mk());return els.get(id)}});
 const doc={readyState:'loading',head:{appendChild(){}},documentElement:{style:{}},body:{classList:{add(){},remove(){}},appendChild(el){els.set(el.id,el)}},createElement:mk,getElementById:id=>els.get(id)||null,addEventListener(name,fn){if(name==='DOMContentLoaded')doc.init=fn}};
 const win={addEventListener(){},dispatchEvent(){}};
 const context=vm.createContext({document:doc,window:win,location:{hash,pathname:'/aerovex-erp/',search:''},history:{replaceState(a,b,u){urls.push(u)}},URLSearchParams,sessionStorage:{setItem(k,v){persist.push([k,v])},removeItem(){}},setTimeout(){},fetch:async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=> options.method==='PUT'?{}:url.endsWith('/user')?{email:owner?'aerovexfiltration@gmail.com':'other@example.com'}:{}}}});
 vm.runInContext(code,context);await doc.init();return {els,calls,persist,urls};
}
test('forgot password requests recovery for fixed owner and ERP redirect',async()=>{const h=await harness();await h.els.get('axAuthForgot').onclick();assert.equal(h.calls.length,1);assert.match(h.calls[0].url,/recover\?redirect_to=/);assert.equal(JSON.parse(h.calls[0].options.body).email,'aerovexfiltration@gmail.com');assert.equal(h.persist.length,0)});
test('verified recovery token is stripped, requires matching strong password, then changes only auth',async()=>{const h=await harness('#type=recovery&access_token=fake-token&refresh_token=fake-refresh');assert.deepEqual(h.urls,['/aerovex-erp/']);let el=h.els.get('axAuthGate');assert.match(el.innerHTML,/Reset Admin Password/);el.querySelector('#axNewPass').value='strong-example-123';el.querySelector('#axRepeatPass').value='not-matching';await el.querySelector('#axResetSave').onclick();assert.equal(h.calls.length,1);el.querySelector('#axRepeatPass').value='strong-example-123';await el.querySelector('#axResetSave').onclick();assert.equal(h.calls[1].options.method,'PUT');assert.equal(h.calls[1].options.headers.Authorization,'Bearer fake-token');assert.equal(h.persist.length,0);assert.match(h.els.get('axAuthStatus').textContent,/Password updated/)});
test('other account or missing recovery token cannot update password',async()=>{const h=await harness('#type=recovery&access_token=fake-token',false);assert.match(h.els.get('axAuthStatus').textContent,/invalid or expired/);assert.equal(h.calls.length,1);assert.equal(h.persist.length,0);const m=await harness('#type=recovery');assert.match(m.els.get('axAuthStatus').textContent,/invalid or expired/);assert.equal(m.calls.length,0)});
