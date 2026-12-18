import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Script } from 'node:vm';
import test from 'node:test';
const require = createRequire(import.meta.url);
const { JSDOM } = require(process.env.JSDOM_PATH || 'jsdom');
const root = new URL('../', import.meta.url);
const source = file => readFileSync(new URL(file, root), 'utf8');
const photo = { src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j9xkAAAAASUVORK5CYII=' };
const payload = {brand:'라코스테',name:'네이비 블루종',size:'48',productType:'아우터',condition:'',description:'검증용 상품입니다.',instagramCaption:'네이비 블루종 🧥\n#셀렉상회',thumbnail:photo};
const plain = value => JSON.parse(JSON.stringify(value));
function harness({file='index.html', url='https://grace-im90.github.io/select-shop-writer/', storage={}, cloud=null}={}) {
  const dom = new JSDOM(source(file), {url,runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window;
  w.TextDecoder=TextDecoder; w.TextEncoder=TextEncoder; w.scrollTo=()=>{};
  const copied=[];w.navigator.clipboard={writeText:async value=>copied.push(value)};
  for(const [key,value] of Object.entries(storage))w.localStorage.setItem(key,value);
  w.SelectCloud=cloud||{user:null,bindAuth(){},ready:async()=>{},setStatus(){},listSaved:async()=>[],listCatalog:async()=>[],nextProductCode:products=>'S'+String(products.length+1).padStart(3,'0')};
  w.eval(source('ledger.js'));
  w.eval(source('instagram.js'));
  w.eval(source('products/storage.js'));
  w.eval(source('products/finance.js'));
  if(file==='index.html')w.eval(source('product-editor.js'));
  const context=dom.getInternalVMContext();
  for(const script of w.document.querySelectorAll('script:not([src])'))new Script(script.textContent).runInContext(context);
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  return {w,dom,copied,el:id=>w.document.getElementById(id),eval:code=>new Script(code).runInContext(context)};
}
const transferUrl=p=>'https://grace-im90.github.io/select-shop-writer/?app=26&new=1#aiData='+Buffer.from(JSON.stringify(p)).toString('base64url');

test('AI link fills photo/caption, leaves unknowns blank, and consumes link',()=>{
  const a=harness({url:transferUrl(payload)});
  assert.equal(a.el('brand').value,'라코스테');assert.equal(a.el('name').value,'네이비 블루종 (48)');
  assert.equal(a.el('size').value,'48');assert.equal(a.el('condition').value,'');assert.equal(a.el('price').value,'');
  assert.ok([...a.w.document.querySelectorAll('#measures input')].every(x=>x.value===''));
  assert.equal(a.el('instagramCaption').value,payload.instagramCaption);
  assert.equal(a.el('productPhotoPreview').getAttribute('src'),photo.src);
  assert.equal(a.el('saveProduct').textContent,'＋ 상품 저장');assert.equal(a.w.location.hash,'');
  assert.equal(new URL(a.w.location.href).searchParams.has('new'),false);
  a.dom.window.close();
});

test('local save and list edit preserve caption/photo and reset the next product',async()=>{
  const a=harness({url:transferUrl(payload)});
  await a.el('copyInstagramCaption').onclick();assert.deepEqual(a.copied,[payload.instagramCaption]);
  await a.eval('saveCurrentProduct()');
  const saved=JSON.parse(a.w.localStorage.getItem('select-saved-products'));
  assert.equal(saved.length,1);assert.equal(saved[0].measurements.__instagramCaption,payload.instagramCaption);
  assert.deepEqual(saved[0].measurements.__productImage,photo);assert.equal(a.el('instagramCaption').value,'');assert.equal(a.el('productPhotoPreview').hidden,true);
  a.w.SelectProductEditor.prefill({...payload,name:'다음 블루종',instagramCaption:'',thumbnail:null});
  await a.eval('saveCurrentProduct()');
  const rows=JSON.parse(a.w.localStorage.getItem('select-saved-products'));
  assert.equal(rows.length,2);assert.equal(rows[0].measurements.__productImage,null);assert.match(rows[0].measurements.__instagramCaption,/다음 블루종/);assert.doesNotMatch(rows[0].measurements.__instagramCaption,/네이비 블루종/);
  const b=harness({file:'products/index.html',storage:{'select-saved-products':JSON.stringify(saved)}});
  b.w.fixture=saved;b.eval('saved=fixture;showEdit(0)');assert.equal(b.el('editInstagramCaption').value,payload.instagramCaption);assert.equal(b.el('editCondition').value,'');
  b.el('editInstagramCaption').value='수정한 캡션';await b.eval('saveEdit()');
  const edited=JSON.parse(b.w.localStorage.getItem('select-saved-products'))[0];
  assert.equal(edited.measurements.__instagramCaption,'수정한 캡션');assert.deepEqual(edited.measurements.__productImage,photo);
  // Simulate returning to the writer in the same browser after the catalog edit.
  a.w.localStorage.setItem('select-saved-products',JSON.stringify(rows.map(p=>p.id===edited.id?edited:p)));
  a.w.fixture=edited;a.eval('applySavedProduct(fixture)');assert.equal(a.el('instagramCaption').value,'수정한 캡션');
  a.el('removeProductPhoto').click();await a.eval('saveCurrentProduct()');
  const removed=JSON.parse(a.w.localStorage.getItem('select-saved-products')).find(x=>x.id===edited.id);assert.equal(removed.measurements.__productImage,null);
  a.dom.window.close();b.dom.window.close();
});

test('draft reload restores caption and photo without replaying original payload',()=>{
  const a=harness({url:transferUrl(payload)});a.el('instagramCaption').value='직접 수정한 캡션';a.eval('saveWorkingDraft()');
  const stored=a.w.localStorage.getItem('select-current-writing-draft');
  const b=harness({storage:{'select-current-writing-draft':stored}});
  assert.equal(b.el('instagramCaption').value,'직접 수정한 캡션');assert.equal(b.el('productPhotoPreview').getAttribute('src'),photo.src);assert.equal(b.el('condition').value,'');
  a.dom.window.close();b.dom.window.close();
});

test('cloud save verifies media and caption; failure retains the draft',async()=>{
  let saved;
  const cloud={user:{email:'fixture@example.invalid'},bindAuth(){},saveSaved:async p=>(saved=plain(p)),getSaved:async()=>saved};
  const a=harness({url:transferUrl(payload),cloud});await a.eval('saveCurrentProduct()');
  assert.equal(saved.measurements.__draft.instagramCaption,payload.instagramCaption);assert.deepEqual(saved.measurements.__productImage,photo);assert.match(a.el('saveStatus').textContent,/클라우드 저장 완료/);
  a.w.SelectProductEditor.prefill(payload);cloud.getSaved=async()=>({...saved,measurements:{...saved.measurements,__productImage:null}});
  await a.eval('saveCurrentProduct()');assert.match(a.el('saveStatus').textContent,/저장되지 않았습니다/);assert.equal(a.el('instagramCaption').value,payload.instagramCaption);
  a.dom.window.close();
});

test('invalid imports do not replace the current form or execute markup',()=>{
  const a=harness({url:transferUrl(payload)});
  for(const change of [{name:'아주 긴 이름 '.repeat(20)},{size:'<img src=x>'},{thumbnail:'https://example.com/private'},{productType:'invalid'}])assert.throws(()=>a.w.SelectProductEditor.prefill({...payload,...change}));
  assert.equal(a.el('name').value,'네이비 블루종 (48)');
  a.w.SelectProductEditor.prefill({...payload,description:'<script>throw Error()</script>',thumbnail:null,condition:''});
  assert.equal(a.el('viewDesc').textContent,'<script>throw Error()</script>');assert.equal(a.el('viewDesc').children.length,0);
  a.dom.window.close();
});

test('legacy English-brand AI payload remains compatible',()=>{
 const a=harness({url:transferUrl({...payload,brand:'mont-bell',name:'mont-bell 카키 자켓',size:'L'})});
 assert.equal(a.el('brand').value,'몽벨');assert.equal(a.el('name').value,'카키 자켓 (L)');a.dom.window.close();
});

test('server verification failure keeps the created ID so retry updates instead of inserting a duplicate',async()=>{
  let row, inserts=0, failVerification=true;
  const cloud={
    user:{email:'fixture@example.invalid'},bindAuth(){},ready:async()=>{},
    saveSaved:async p=>{
      const isNew=String(p.id).length>=13;
      if(isNew)inserts++;
      row={...plain(p),id:isNew?42:p.id};
      return plain(row);
    },
    getSaved:async()=>{if(failVerification)throw new Error('verification offline');return plain(row);}
  };
  const a=harness({url:transferUrl(payload),cloud});
  await a.eval('saveCurrentProduct()');
  assert.match(a.el('saveStatus').textContent,/verification offline/);
  const draft=JSON.parse(a.w.localStorage.getItem('select-current-writing-draft'));
  assert.equal(draft.savedId,42);
  assert.equal(a.el('name').value,'네이비 블루종 (48)');
  failVerification=false;
  await a.eval('saveCurrentProduct()');
  assert.equal(inserts,1);assert.equal(row.id,42);
  assert.match(a.el('saveStatus').textContent,/클라우드 저장 완료/);
  a.dom.window.close();
});

test('restoring and saving an existing HTTPS photo preserves it without allowing remote-photo AI imports',async()=>{
  const remote={src:'https://example.invalid/existing-photo.jpg'};
  const a=harness();
  const existing={id:123,brand:'칼하트',name:'기존 상품',size:'L',productType:'아우터',
    condition:'B+ 좋은 상태',description:'기존 설명',measurements:{__productImage:remote,__productCode:'S123'}};
  a.w.fixture=existing;a.eval('applySavedProduct(fixture)');
  assert.equal(a.w.SelectProductEditor.read().productImage.src,remote.src);
  await a.eval('saveCurrentProduct()');
  const row=JSON.parse(a.w.localStorage.getItem('select-saved-products'))[0];
  assert.equal(row.measurements.__productImage.src,remote.src);
  assert.throws(()=>a.w.SelectProductEditor.normalize({...payload,thumbnail:remote}));
  assert.throws(()=>a.w.SelectProductEditor.image({src:'javascript:alert(1)'},true));
  a.dom.window.close();
});

test('sold-page load errors preserve the last list and remain visible after rendering',async()=>{
  let fail=false;
  const row={id:9,brand:'테스트',name:'판매완료',size:'M',price:10000,measurements:{__soldAt:'2026-09-01'}};
  const cloud={user:{email:'fixture@example.invalid'},bindAuth(){},ready:async()=>{},
    listSaved:async()=>{if(fail)throw new Error('연결 오류 테스트');return [plain(row)];},setStatus(){}};
  const a=harness({file:'products/sold/index.html',cloud});
  await a.eval('loadSaved()');
  fail=true;await a.eval('loadSaved()');
  assert.equal(a.eval('saved.length'),1);
  assert.match(a.el('status').textContent,/연결 오류 테스트/);
  assert.equal(a.el('soldTotal').textContent,'1개');
  a.dom.window.close();
});

const tickWriter=()=>new Promise(resolve=>setImmediate(resolve));
const storageKey="select-saved-products";
const pendingRow={id:817,name:"줄무늬 점퍼",brand:"리바이스",price:0,updatedAt:"2024-11-10T03:00:00Z",
  measurements:{__kind:"purchase",__productCode:"S817",__storageLocation:"창고",__revision:1,
  __finance:{cost:15800,purchaseDate:"2024-11-02",vendor:"매입 상가",purchaseNote:"파란 상자"}}};
const purchaseUrl="https://grace-im90.github.io/select-shop-writer/?app=36&purchase=817&owner=local";
test("purchase link restores a separate draft, converts in place and refuses an already-used link",async t=>{
  const held=JSON.stringify({name:"별도 초안",unsaved:true});
  const storage={[storageKey]:JSON.stringify([pendingRow]),"select-current-writing-draft":held};
  const a=harness({url:purchaseUrl,storage});t.after(()=>a.w.close());
  await tickWriter();
  assert.equal(a.el("buyCost").value,"15800");assert.equal(a.el("buyLocation").value,"창고");
  assert.equal(a.el("buyDate").value,"2024-11-02");assert.match(a.el("buyHelp").textContent,/파란 상자/);
  a.el("name").value="촬영한 줄무늬 점퍼";a.el("price").value="38500";a.eval("saveWorkingDraft()");
  const b=harness({url:purchaseUrl,storage:{...a.w.localStorage}});t.after(()=>b.w.close());await tickWriter();
  assert.equal(b.el("name").value,"촬영한 줄무늬 점퍼");assert.equal(b.el("price").value,"38500");
  assert.doesNotMatch(b.eval("getText()"),/상가|파란 상자|15800/);
  await Promise.all([b.eval("saveCurrentProduct()"),b.eval("saveCurrentProduct()")]);
  assert.equal(b.w.localStorage.getItem("select-current-writing-draft"),held);
  const rows=JSON.parse(b.w.localStorage.getItem(storageKey));assert.equal(rows.length,1);
  const r=rows[0];assert.equal(r.id,817);assert.equal(r.measurements.__productCode,"S817");
  assert.equal(r.measurements.__kind,"product");assert.ok(r.measurements.__purchaseRegisteredAt);
  assert.deepEqual(r.measurements.__finance,{...pendingRow.measurements.__finance,planned:38500});
  assert.equal(r.measurements.__history[0].action,"촬영 후 상품 등록");
  const c=harness({url:purchaseUrl,storage:{...b.w.localStorage}});t.after(()=>c.w.close());await tickWriter();
  assert.match(c.el("buyHelp").textContent,/이미 등록/);
  c.el("name").value="중복";await c.eval("saveCurrentProduct()");
  assert.equal(c.w.localStorage.getItem(storageKey),b.w.localStorage.getItem(storageKey));
});
test("a linked purchase survives photo data import, but a concurrent cost correction wins",async t=>{
  const a=harness({url:purchaseUrl,storage:{[storageKey]:JSON.stringify([pendingRow])}});t.after(()=>a.w.close());
  await tickWriter();a.w.SelectProductEditor.prefill(payload);assert.equal(a.el("buyCost").value,"15800");
  assert.equal(a.el("name").value,"네이비 블루종 (48)");
  const updated=plain(pendingRow);updated.measurements.__finance.cost=16000;updated.measurements.__revision++;
  a.w.localStorage.setItem(storageKey,JSON.stringify([updated]));await a.eval("saveCurrentProduct()");
  assert.match(a.el("saveStatus").textContent,/변경/);assert.equal(a.w.localStorage.getItem(storageKey),JSON.stringify([updated]));
});
test("a sale uses the displayed plan, accepts a lower sale price, and leaves registration and expense rows alone",async t=>{
  const active={id:91,name:"코트",price:40000,measurements:{__productCode:"S091",__finance:{planned:39000,cost:20000}}};
  const expense={id:92,name:"수선",measurements:{__kind:"expense",__expense:{amount:1200,date:"2024-11-02"}}};
  const a=harness({file:"products/index.html",storage:{[storageKey]:JSON.stringify([active,pendingRow,expense])}});t.after(()=>a.w.close());
  a.w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
  a.w.HTMLDialogElement.prototype.close=function(){this.open=false};
  await a.eval("loadSaved()");assert.equal(a.eval("saved.length"),1);
  const promise=a.eval("markSold(0)");assert.equal(a.el("fin-actual").value,"39000");
  a.el("fin-actual").value="36000";a.el("fin-date").value="2024-11-30";a.el("fin-channel").value="당근";
  a.el("fin-settlement").value="pending";a.el("fin-actual").form.requestSubmit();await promise;
  const [r,...others]=JSON.parse(a.w.localStorage.getItem(storageKey));
  assert.deepEqual(others,[pendingRow,expense]);assert.equal(r.measurements.__finance.actual,36000);
  assert.equal(r.measurements.__finance.planned,39000);assert.equal(r.measurements.__finance.settlement,"pending");
  assert.equal(r.measurements.__finance.cost,20000);assert.equal(r.measurements.__history.at(-1).action,"판매완료");
  const b=harness({file:"products/sold/index.html",storage:{...a.w.localStorage}});t.after(()=>b.w.close());
  b.w.confirm=()=>true;b.w.prompt=(_,d)=>d?"2024-12-01":"사이즈";
  await b.eval("loadSaved()");await b.eval("restoreSold(0,true)");
  const [back]=JSON.parse(b.w.localStorage.getItem(storageKey)),m=back.measurements;
  assert.equal(m.__returns[0].date,"2024-12-01");assert.equal(m.__returns[0].finance.date,"2024-11-30");
  assert.equal(m.__returns[0].finance.actual,36000);assert.equal(m.__finance.cost,20000);
  assert.equal(m.__finance.actual,undefined);assert.equal(m.__finance.settlement,undefined);
  assert.equal(b.w.SelectFinance.sold(back),false);
});

test("new captions follow product details, stay private and stop updating after a manual edit",async t=>{
  const a=harness();t.after(()=>a.w.close());
  const fill=(id,value)=>{a.el(id).value=value;a.el(id).dispatchEvent(new a.w.Event("input",{bubbles:true}))};
  fill("buyCost","11200");fill("buyVendor","개인매입처");fill("price","38000");fill("name","네이비 블루종");
  assert.doesNotMatch(a.el("instagramCaption").value,/사이즈 L|매우 좋은 상태|11200|38000/);
  fill("brand","라코스테");fill("size","M");fill("m-chest","56");
  fill("desc","왼쪽 가슴의 작은 악어 자수. 소매 끝 미세 이염.\n매입가 11,200원\n창고 3호");
  const caption=a.el("instagramCaption").value;
  assert.match(caption,/라코스테 네이비 블루종/);assert.match(caption,/악어 자수/);
  assert.match(caption,/미세 이염/);assert.match(caption,/연청 데님/);assert.match(caption,/구매/);assert.match(caption,/DM/);
  assert.match(caption,/사이즈 M · 가슴 단면 56cm/);assert.match(caption,/#라코스테/);
  assert.doesNotMatch(caption,/창고|11200|11,200|38000|매입|개인매입처|한정|품절 임박/);
  const mode=k=>a.w.document.querySelector('.caption-choices [data-caption="'+k+'"]').click();
  mode("short");assert.ok(a.el("instagramCaption").value.length<caption.length);assert.match(a.el("instagramCaption").value,/미세 이염/);
  mode("style");assert.notEqual(a.el("instagramCaption").value,caption);
  mode("undo");assert.equal(a.el("instagramCaption").value,caption);
  fill("instagramCaption","내가 만든 문장 🌿");fill("desc","원단에 자연스러운 워싱");fill("size","XL");
  assert.equal(a.el("instagramCaption").value,"내가 만든 문장 🌿");
  a.eval("saveWorkingDraft()");
  const b=harness({storage:{...a.w.localStorage}});t.after(()=>b.w.close());
  assert.equal(b.el("instagramCaption").value,"내가 만든 문장 🌿");
  await a.eval("saveCurrentProduct()");
  assert.equal(JSON.parse(a.w.localStorage.getItem(storageKey))[0].measurements.__instagramCaption,"내가 만든 문장 🌿");
  assert.equal(a.el("instagramCaption").value,"");
});
test("imported caption remains until the preview is applied, with undo and copy available on saved listings",async t=>{
  const a=harness({url:transferUrl({...payload,description:"소매의 스트라이프 배색. 왼쪽 소매 끝 미세 오염."})});t.after(()=>a.w.close());
  const panel=a.w.document.querySelector(".caption-sample");
  assert.equal(panel.hidden,false);
  const draft=panel.querySelector("p").textContent;
  assert.match(draft,/소매의 스트라이프/);assert.match(draft,/미세 오염/);assert.match(draft,/DM/);
  assert.equal(a.el("instagramCaption").value,payload.instagramCaption);
  panel.querySelector("button").click();assert.equal(a.el("instagramCaption").value,draft);assert.equal(panel.hidden,true);
  a.w.document.querySelector('[data-caption="undo"]').click();assert.equal(a.el("instagramCaption").value,payload.instagramCaption);
  await a.eval("saveCurrentProduct()");
  const b=harness({file:"products/index.html",storage:{...a.w.localStorage}});t.after(()=>b.w.close());
  await b.eval("loadSaved()");await b.eval("editSaved(0)");
  assert.equal(b.el("editInstagramCaption").value,payload.instagramCaption);
  b.w.document.querySelector('[data-caption="feature"]').click();
  assert.equal(b.el("editInstagramCaption").value,draft);
  await b.el("editCaptionCopy").onclick();assert.deepEqual(b.copied,[draft]);await b.eval("saveEdit()");
  assert.equal(JSON.parse(b.w.localStorage.getItem(storageKey))[0].measurements.__draft.instagramCaption,draft);
});
test("caption suggestions adapt to garment type without inventing features or leaking private fields",t=>{
  const a=harness();t.after(()=>a.w.close());
  const build=a.w.ShopCaption.build;
  const pants=build({brand:"리바이스",name:"501 워싱 데님 팬츠 (32)",size:"32",productType:"하의",
    description:"자연스러운 워싱과 스트레이트 핏. 지퍼 없음.",measurements:{waist:42,shoulder:51,__finance:{cost:32000,vendor:"상가"}},price:55000});
  assert.match(pants,/워싱과 스트레이트 핏/);assert.match(pants,/허리 단면 42cm/);assert.match(pants,/데님팬츠/);
  assert.equal(pants.match(/32/g).length,1);assert.doesNotMatch(pants,/상가|어깨|지퍼를|32000|55000|정품|한정/);
  const shoe=build({name:"검정 스니커즈",productType:"신발",size:255,description:"밑창 사용감이 있습니다.",measurements:{length:23}});
  assert.match(shoe,/사이즈 255/);assert.match(shoe,/밑창 사용감/);assert.doesNotMatch(shoe,/총장|가슴|니트|스트링/);
  assert.equal(build({name:"매입가 2만원"}),"");
});
