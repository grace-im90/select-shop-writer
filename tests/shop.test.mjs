import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
const source=file=>fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
async function setup(t,manager=false){
  const dom=new JSDOM(source('account/index.html'),{url:'https://example.org/account/',runScripts:'outside-only'});
  t.after(()=>dom.window.close());
  const w=dom.window,doc=w.document;
  const m={id:'test',email:'demo@example.org',shop:'나의 가게',bytes:165000000,quota:200,plan:'free',notice:'기본 문구',instagram:'shop',manager};
  const requests=[];
  w.SelectCloud={user:m,ready:async()=>m,bindAuth:fn=>fn(m),setStatus(){},client:{rpc:async(_,args)=>{
    requests.push(args);return {data:{...m,records:30,legacy:2,files:14,db:42000000,members:[m],invites:[]}};
  }}};
  w.eval(source('shop.js').replace('document.currentScript.src','"https://example.org/shop.js"'));
  w.eval(source('account/account.js'));
  await new Promise(resolve=>setTimeout(resolve,10));
  return {w,requests,el:id=>doc.getElementById(id)};
}
test('member profile, warning and draft keys are private',async t=>{
 const {el,w}=await setup(t);
 assert.equal(el('name').value,'나의 가게');
 assert.equal(el('admin').hidden,true);
 assert.match(el('warning').textContent,/80%/);
 assert.equal(w.ShopSpace.key('draft'),'draft:test');
 await assert.rejects(w.ShopSpace.read('another/'+'a'.repeat(64)),/경로/);
});
test('manager has explicit invite issuance, not automatic invitations',async t=>{
 const {requests,el}=await setup(t,true);
 assert.equal(el('admin').hidden,false);
 assert.match(el('seats').textContent,/1 \/ 4명/);
 assert.ok(requests.every(q=>q.action!=='invite'));
 el('issue').click();
 assert.equal(requests.at(-1).action,'invite');
 await new Promise(resolve=>setImmediate(resolve));
});
test('all ledger screens link to shop settings and load the storage adapter',()=>{
 for(const path of ['','products/','products/sold/','records/','purchases/','finance/']){
   const html=source(path+'index.html');
   assert.match(html,/data-account href=/);
   assert.ok(html.includes('shop.js?v=38')&&html.indexOf('shop.js')<html.indexOf('cloud-core.js'));
 }
});
