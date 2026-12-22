import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
const src=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
function env(t){
 const dom=new JSDOM(src('products/import.html'),{runScripts:'outside-only',url:'https://example.org/products/import.html'});
 t.after(()=>dom.window.close());
 const w=dom.window;
 w.eval(src('products/bulk.js'));
 return w;
}
test('recognize Korean workbook fields and keep zero costs separate from missing costs',t=>{
 const {ProductBulk:B}=env(t);
 const rows=B.parse([['상품 목록'],['메뉴명_한국어','판매가격','바코드 번호','메뉴코드','매입일','매입가','보관 위치'],['팬츠','₩15,000','00123','P1','20260203','0','창고 A'],['코트','20,000원']]);
 assert.equal(rows[0].line,3);assert.equal(rows[0].v.barcode,'00123');assert.equal(rows[0].v.price,15000);
 assert.equal(rows[0].v.location,'창고 A');assert.equal(rows[0].v.date,'2026-02-03');assert.equal(rows[0].v.cost,0);
 assert.equal(rows[1].v.cost,null);
});
test('reject malformed rows, sales and excessive uploads',t=>{
 const {ProductBulk:B}=env(t);
 const head=['상품명','판매예정가','매입일'];
 assert.throws(()=>B.parse([['메뉴명','판매가격','실매출']]),/매출/);
 assert.throws(()=>B.parse([head,...Array(501).fill(['셔츠',123])]),/500/);
 const rows=B.parse([head,['A',-1],['B','12,34'],['C',0,'2025-02-29'],['D',''],['',1200]]);
 assert.ok(rows.every(r=>r.error));
});
test('detect duplicate codes and barcodes including sold, trash and orderqueen',t=>{
 const {ProductBulk:B}=env(t);
 const existing=[{measurements:{__productCode:'S001',__deletedAt:'x'}},{measurements:{__soldAt:'x',__orderqueen:{barcode:'005'}}}];
 const rows=B.check(B.parse([['제품명','판매가','품번','바코드'],['A',1200,'s001'],['B',900,'','005'],['C',100,'','0001'],['D',200,'','0001'],['E',900],['E',901]]),existing);
 assert.deepEqual([...rows].filter(r=>!r.reason).map(r=>r.v.name),['C','E']);
});
test('preview escapes markup, submit saves only checked rows to signed-in owner and rechecks the ledger',async t=>{
 const w=env(t),el=id=>w.document.getElementById(id);
 let writes=[],existing=[{measurements:{__productCode:'S010'}}];
 w.SelectCloud={user:{id:'me',email:'demo@example.invalid'},bindAuth:fn=>fn(w.SelectCloud.user),setStatus(){},listSaved:async()=>existing,
 nextProductCode:codes=>{assert.ok(codes.includes('S010'));return 'S011'},
 client:{from:table=>({insert:items=>{assert.equal(table,'saved_products');writes.push(...items);return {select:async()=>({data:items})}}})}};
 w.eval(src('ledger.js'));
 const rows=[['상품명','판매예정가','매입가','보관위치','바코드'],['<img src=x>',6000,1000,'A','001'],['B',2000],['C','-1']];
 w.XLSX={read:()=>({Sheets:{Test:Object.fromEntries(rows.flatMap((r,i)=>r.map((v,j)=>[i+'-'+j,{v}])).concat([['!ref','A1:E4']]))},SheetNames:['Test']}),utils:{decode_range:()=>({e:{r:3,c:4}}),encode_cell:({r,c})=>r+'-'+c}};
 w.confirm=()=>true;w.HTMLElement.prototype.scrollIntoView=()=>{};
 w.eval(src('products/import.js'));
 Object.defineProperty(el('file'),'files',{value:[{name:'test.xlsx',size:123,arrayBuffer:async()=>new ArrayBuffer(1)}]});
 await el('file').onchange();
 assert.equal(el('rows').children.length,3);assert.equal(el('rows').querySelector('img'),null);
 el('rows').querySelectorAll('input')[1].click();
 await el('save').onclick();
 assert.equal(writes.length,1);assert.equal(writes[0].user_id,'me');
 const m=writes[0].measurements;
 assert.equal(m.__barcode,'001');assert.equal(m.__finance.cost,1000);assert.equal(m.__productCode,'S011');assert.equal(m.__storageLocation,'A');
 assert.equal(m.__history[0].action,'엑셀 일괄등록');
 await el('file').onchange();existing.push(writes[0]);await el('save').onclick();assert.equal(writes.length,1);assert.match(el('info').textContent,/중복/);
});
