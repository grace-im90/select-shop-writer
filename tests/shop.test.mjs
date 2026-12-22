import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
const source=file=>fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
async function setup(t,manager=false,invites=[]){
  const dom=new JSDOM(source('account/index.html'),{url:'https://example.org/account/',runScripts:'outside-only'});
  t.after(()=>dom.window.close());
  const w=dom.window,doc=w.document;
  const m={locations:['매장','창고'],id:'test',email:'demo@example.org',shop:'나의 가게',bytes:165000000,quota:200,plan:'free',notice:'기본 문구',instagram:'shop',manager};
  const requests=[];
  w.SelectCloud={user:m,ready:async()=>m,bindAuth:fn=>fn(m),setStatus(){},client:{rpc:async(_,args)=>{
    requests.push(args);if(args.action==='locations')m.locations=args.args.locations;return {data:{...m,records:30,legacy:2,files:14,db:42000000,members:[m],invites}};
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
   assert.ok(html.includes('shop.js?v=45')&&html.indexOf('shop.js')<html.indexOf('cloud-core.js'));
 }
});
test('guest links point to a separate invite-only registration form',()=>{
 for(const path of ['','products/','products/sold/','records/','purchases/','finance/','account/']){
   const dom=new JSDOM(source(path+'index.html'),{url:'https://example.org/shop/'+path});
   const doc=dom.window.document;
   assert.ok(doc.querySelector('#cloudLogin'));
   assert.equal(doc.querySelector('#inviteCode,#cloudSignup'),null);
   assert.equal(new URL(doc.querySelector('#joinLink').href).pathname,'/shop/signup/');
   assert.equal(doc.querySelectorAll('.shop-head nav a').length,7);
   dom.window.close();
 }
 const dom=new JSDOM(source('signup/index.html'));
 const doc=dom.window.document;
 assert.equal(doc.querySelector('#cloudLogin'),null);
 assert.ok(doc.querySelector('form #inviteCode[required]'));
 assert.ok(doc.querySelector('form #cloudSignup'));
 assert.equal(doc.querySelectorAll('[autocomplete="new-password"]').length,2);
 dom.window.close();
});
test('login forms support password managers and opt-in email storage',()=>{
 for(const path of ['','account/','products/','products/sold/','records/','purchases/','finance/']){
   const dom=new JSDOM(source(path+'index.html'));
   const form=dom.window.document.querySelector('#loginForm');
   assert.equal(form.method,'post');
   assert.equal(form.elements.username.autocomplete,'username');
   assert.equal(form.elements.password.autocomplete,'current-password');
   assert.equal(form.querySelector('#rememberEmail').checked,false);
   assert.equal(form.querySelector('#rememberPassword').checked,false);
   dom.window.close();
 }
});
test('failed login cannot store credentials and clearing email removes the saved id',async t=>{
 const dom=new JSDOM(source('account/index.html'),{url:'https://example.org/account/',runScripts:'outside-only'});
 t.after(()=>dom.window.close());
 const w=dom.window,el=id=>w.document.getElementById(id);
 let calls=0;
 w.PasswordCredential=class {};
 w.navigator.credentials={store(){calls++}};
 w.supabase={createClient:()=>({auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}}),signInWithPassword:async()=>({error:{message:'invalid'}})}})};
 const key='select-shop-writer:remembered-email';
 w.localStorage.setItem(key,'old@example.org');
 w.eval(source('cloud-core.js'));
 await w.SelectCloud.ready();
 w.SelectCloud.bindAuth();
 assert.equal(el('cloudEmail').value,'old@example.org');
 el('rememberEmail').click();
 assert.equal(w.localStorage.getItem(key),null);
 el('rememberEmail').click();
 el('rememberPassword').click();
 el('cloudPassword').value='invalid secret';
 await el('loginForm').onsubmit(new w.Event('submit'));
 assert.equal(el('cloudStatus').textContent,'invalid');
 assert.equal(calls,0);
 assert.equal(w.localStorage.length,0);
});
test('invitation copies just the selected code with link, instructions and expiry',async t=>{
 const {w,el}=await setup(t,true,['first-code','second-code'].map(code=>({code,expires:'2099-05-01T00:00:00Z'})));
 let text='';
 Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async value=>{text=value}}});
 el('invites').querySelectorAll('.inviteCopy')[1].click();
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(text,/https:\/\/example.org\/signup\//);
 assert.match(text,/second-code/);
 assert.doesNotMatch(text,/first-code/);
 assert.match(text,/가입 방법/);
 assert.match(text,/2099/);
 assert.equal(text,el('invites').querySelectorAll('textarea')[1].value);
});
test('ordinary members edit and reorder locations, preserving old item values',async t=>{
 const {el,w,requests}=await setup(t);
 assert.equal(el('locations').hidden,false);
 el('addLocation').click();
 const rows=el('locationRows');
 rows.lastChild.querySelector('input').value='지하 A-3';
 rows.lastChild.querySelector('button').click();
 rows.lastChild.lastChild.click();
 rows.firstChild.querySelector('input').value='지하 A-3';
 el('locationForm').requestSubmit();
 assert.match(el('locationStatus').textContent,/중복/);
 rows.firstChild.querySelector('input').value='서울 & 본점';
 el('locationForm').requestSubmit();
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(Array.from(requests.at(-1).args.locations),['서울 & 본점','지하 A-3']);
 const select=w.document.createElement('select');
 select.append(new w.Option('미지정',''));
 w.ShopSpace.setLocations(select,'옛 창고');
 assert.equal(select.value,'옛 창고');
 assert.match(select.selectedOptions[0].textContent,/기존/);
});
