import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../cloud-core.js', import.meta.url), 'utf8');
const fixture = (id, m = {}) => ({
  id, name:'재킷 '+id, price:35000, created_at:'2026-11-01T12:00:00Z',
  updated_at:'2026-12-01T12:00:00Z', measurements:{__productCode:'S'+id,...m}
});

function harness(initial = []) {
  const rows = new Map(initial.map(x=>[x.id,x]));
  const controls = {};
  const auth = {
    getSession:async()=>({data:{session:{user:{id:'me'}}}}),
    onAuthStateChange(callback){controls.change = id=>callback('SIGNED_IN',id ? {user:{id}} : null);}
  };
  function from() {
    const filters=[];
    return {
      select(fields='*'){this.fields=fields;return this;},
      order(){return this;},
      range(start,end){this.start=start;this.end=end;return this;},
      eq(key,value){filters.push(p=>p[key]===value);return this;},
      single(){this.one=true;return this;},
      update(body){this.updateBody=body;return this;},
      insert(body){this.insertBody=body;return this;},
      then(resolve,reject){return this.run().then(resolve,reject);},
      async run(){
        if(this.updateBody) controls.beforeWrite?.();
        let list=[...rows.values()].filter(row=>filters.every(f=>f(row)));
        if(this.start!=null) list=list.slice(this.start,this.end+1);
        if(this.updateBody) {
          list=list.map(r=>({...r,...structuredClone(this.updateBody)}));
          list.forEach(r=>rows.set(r.id,r));
        }
        if(this.insertBody) {
          const id=rows.size+1;
          const row={id,...structuredClone(this.insertBody)};
          rows.set(id,row);
          if(controls.failAfterInsert===id) throw new Error('response lost');
          list=[row];
        }
        const data=list.map(r=>{
          if(this.fields==='*')return structuredClone(r);
          return Object.fromEntries(this.fields.split(',').map(item=>{
            const [alias,key]=item.split(':measurements->');
            return [alias,structuredClone(key?r.measurements[key]:r[alias])];
          }));
        });
        return {data:this.one ? data[0]:data};
      }
    };
  }
  const window={crypto:globalThis.crypto,supabase:{createClient:()=>({auth,from})}};
  runInNewContext(source,{window,document:{getElementById:()=>null},TextEncoder,AbortController,clearTimeout,setTimeout});
  return {cloud:window.SelectCloud,rows,controls};
}

test('ledger and storefront paginate independently and keep all financial metadata',async()=>{
  const initial=Array.from({length:500},(_,i)=>fixture(i+1,{__kind:'purchase'}));
  initial.push(fixture(501,{__kind:'expense',__expense:{amount:2000}}));
  initial.push(fixture(502,{__deletedAt:'2026-12-13'}));
  initial.push(fixture(503,{__history:[{event:'sale'}],__returns:[{actual:40000}],__revision:7}));
  const {cloud}=harness(initial);
  for(const summary of [true,false]){
    const [visible,all]=await Promise.all([cloud.listSaved({summary}),cloud.listSaved({summary,ledger:true})]);
    assert.equal(visible.length,1);
    assert.equal(visible[0].measurements.__revision,7);
    assert.equal(all.length,503);
    assert.equal(all[500].measurements.__expense.amount,2000);
    assert.equal(all[502].measurements.__history[0].event,'sale');
    assert.equal(all[502].measurements.__returns[0].actual,40000);
  }
});

test('converting a purchase updates its original row and guards stale saves and concurrent writes',async()=>{
  const {cloud,rows,controls}=harness([fixture(1,{__kind:'purchase',__finance:{cost:15000},__history:[1],__productImage:{src:'https://example.invalid/photo'}})]);
  const [before]=await cloud.listSaved({summary:true,ledger:true});
  const after=await cloud.patchLedger(before,{__kind:'product',__finance:{cost:15000,planned:45000}},{name:'정식 등록'});
  assert.equal(rows.size,1);
  assert.equal(after.measurements.__draft.price,45000);
  assert.equal(after.price,45000);
  assert.equal(after.measurements.__productCode,'S1');
  assert.equal(after.measurements.__history[0],1);
  assert.equal(after.measurements.__productImage.src,'https://example.invalid/photo');
  assert.equal((await cloud.listSaved())[0].name,'정식 등록');
  const sold=await cloud.patchLedger(after,{__soldAt:'2026-12-12',__finance:{actual:32000,cost:15000}});
  await assert.rejects(cloud.patchLedger(after,{__finance:{cost:1}}),/새로고침/);
  await assert.rejects(cloud.saveSaved({...after,_expectedUpdatedAt:after.updatedAt}),/새로고침/);
  assert.equal(rows.get(1).measurements.__finance.actual,32000);
  controls.beforeWrite=()=>{rows.get(1).updated_at='2030-02-05T00:00:00Z';};
  await assert.rejects(cloud.patchLedger(sold,{__finance:{actual:0}}),/새로고침/);
  assert.equal(rows.get(1).measurements.__finance.actual,32000);
  controls.change('other');
  await assert.rejects(cloud.patchLedger(sold,{}),/계정/);
});

test('retrying a partial upload does not duplicate a sale, expense or unregistered purchase',async()=>{
  const {cloud,rows,controls}=harness();
  const batch=[{name:'판매',measurements:{__importKey:'a',__finance:{actual:35000},__soldAt:'2026-12-01'}},
    {name:'비용',measurements:{__importKey:'b',__kind:'expense',__expense:{amount:4000}}},
    {name:'매입',measurements:{__importKey:'c',__kind:'purchase',__finance:{cost:10000}}}];
  controls.failAfterInsert=2;
  await assert.rejects(cloud.importLocal(batch),/response lost/);
  assert.equal(rows.size,2);
  const edited=structuredClone(batch);
  edited[0].measurements.__finance.actual=29000;
  await assert.rejects(cloud.importLocal(edited),/동기화 도중 변경/);
  assert.equal(rows.get(1).measurements.__finance.actual,35000);
  assert.equal(rows.size,2);
  const [results]=await Promise.all([cloud.importLocal(batch),cloud.importLocal(batch)]);
  assert.equal(rows.size,3);
  assert.equal(results[0].measurements.__finance.actual,35000);
  assert.equal(results[1].measurements.__productCode,undefined);
  assert.equal(results[2].measurements.__productCode,'S002');
  await assert.rejects(cloud.importLocal([batch[0],batch[0]]),/고유번호/);
});
