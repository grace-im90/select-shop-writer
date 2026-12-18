import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext, runInContext} from 'node:vm';

const source = file => readFileSync(new URL('../'+file,import.meta.url),'utf8');
const tick = () => new Promise(resolve=>setTimeout(resolve,8));
const item = (id,fields={})=>({
  id,brand:'브랜드 '+id,name:'옷 '+id,price:32000,size:'M',product_type:'상의',
  created_at:'2024-03-01T00:00:00Z',updated_at:'2024-03-02T00:00:00Z',
  measurements:{
    __productCode:'S00'+id,__finance:{cost:17000,vendor:'동대문'},__storageLocation:'창고',
    __history:[{action:'매입 기록'}],__revision:3,__draft:{notice:'구매 안내'},
    __instagramCaption:'소개글',__productImage:{src:'https://example.invalid/photo'},
    ...fields
  }
});

function setup() {
  const requests=[];
  const rows=[
    item(1,{__purchaseRegisteredAt:'2024-03-02',__uploadSites:{carrot:true}}),
    item(2,{__kind:'purchase'}),
    item(3,{__soldAt:'2024-03-03',__returns:[{date:'2024-03-02'}]}),
    item(4,{__kind:'expense',__expense:{amount:1300}}),
    item(5,{__deletedAt:'2024-03-04'})
  ];
  const session={user:{id:'owner'}};
  let emit;
  const auth={
    getSession:async()=>({data:{session}}),
    onAuthStateChange:fn=>{emit=fn}
  };
  function from(){
    const where=[];
    return {
      select(fields='*'){this.fields=fields;return this},
      update(changes){this.changes=changes;return this},
      order(key,option){this.sortKey=key;this.asc=option.ascending;return this},
      or(){where.push(row=>row.measurements.__productImage || row.measurements.__draft?.productImage);return this},
      range(start,end){this.start=start;this.end=end;return this},
      eq(k,v){where.push(row=>row[k]===v);return this},
      single(){this.one=true;return this},
      then(resolve,reject){return this.run().then(resolve,reject)},
      async run(){
        requests.push(this.fields);
        let matching=rows.filter(row=>where.every(f=>f(row)));
        if(this.fields==='id'&&this.sortKey==='id'&&this.asc)matching.sort((a,b)=>a.id-b.id);
        matching=matching.slice(this.start||0,this.end==null?1000:this.end+1);
        if(this.changes)matching.forEach(row=>Object.assign(row,structuredClone(this.changes)));
        const data=matching.map(row=>{
          if(this.fields==='*')return structuredClone(row);
          return Object.fromEntries(this.fields.split(',').map(field=>{
            const [alias,path]=field.split(':measurements->');
            return [alias,structuredClone(path?row.measurements[path]:row[alias])];
          }));
        });
        return {data:this.one?data[0]:data};
      }
    };
  }
  const context=createContext({document:{getElementById:()=>null},AbortController,setTimeout,clearTimeout,
    supabase:{createClient:()=>({from,auth})}});
  context.window=context;
  for(const file of ['cloud-core.js','ledger.js'])runInContext(source(file),context);
  return {cloud:context.SelectCloud,ledger:context.ShopLedger,rows,requests,emit,session};
}

test('screen projections share in-flight reads per view but exclude captions, photos and history',async()=>{
  const {cloud,ledger,requests}=setup();
  const [writer,again,finance,purchases,catalog,sold]=await Promise.all([
    ledger.list({view:'writer'}),ledger.list({view:'writer'}),ledger.list({view:'finance'}),
    ledger.list({view:'purchases'}),cloud.listSaved({view:'catalog',summary:true}),
    cloud.listSaved({view:'sold',summary:true})
  ]);
  assert.equal(requests.length,5);
  for(const q of requests)assert.doesNotMatch(q,/__draft|__productImage(?:,|$)|__history|__import|__instagramCaption|description/);
  assert.equal(writer[0].brand,'브랜드 1');
  assert.equal(again[1].measurements.__storageLocation,'창고');
  assert.equal(writer[1].measurements.__finance.cost,17000);
  assert.equal(writer[1].measurements.__revision,3);
  assert.equal(writer[4].measurements.__deletedAt,'2024-03-04');
  assert.equal(finance[2].measurements.__returns[0].date,'2024-03-02');
  assert.equal(finance[3].measurements.__expense.amount,1300);
  assert.equal(purchases[2].measurements.__soldAt,'2024-03-03');
  assert.equal(purchases[0].createdAt,'2024-03-01T00:00:00Z');
  assert.equal(catalog.length,2);
  assert.equal(catalog[0].measurements.__uploadSites.carrot,true);
  assert.equal(catalog[0].measurements.__purchaseRegisteredAt,'2024-03-02');
  assert.equal(sold[1].measurements.__returns.length,1);
  assert.ok((await ledger.list())[0].measurements.__history.length);
  assert.equal((await cloud.listSaved())[0].measurements.__instagramCaption,'소개글');
});

test('editing a slim purchase appends history from the original and preserves fields outside the view',async()=>{
  const {ledger,rows,requests}=setup();
  const [,p]=await ledger.list({view:'purchases'});
  assert.equal(p.measurements.__history,undefined);
  const after=await ledger.patch(p,{__draft:{name:'코트'},__finance:{cost:15000}},{name:'코트'});
  const m=after.measurements;
  assert.equal(requests.length,3); // list, guarded read, update
  assert.equal(m.__history.length,2);
  assert.equal(m.__history[0].action,'매입 기록');
  assert.equal(m.__history[1].before.price,32000);
  assert.equal(m.__history[1].before.finance.cost,17000);
  assert.equal(m.__history[1].after.finance.cost,15000);
  assert.equal(m.__draft.notice,'구매 안내');
  assert.equal(m.__draft.name,'코트');
  assert.equal(m.__instagramCaption,'소개글');
  assert.equal(m.__productImage.src,'https://example.invalid/photo');
  const [,latest]=await ledger.list({view:'writer'});
  rows[1].measurements.__revision++;
  await assert.rejects(ledger.patch(latest,{__kind:'product'}),/새로고침/);
  assert.equal(rows[1].measurements.__kind,'purchase');
});

test('photo membership lists every matching ID beyond the server limit in stable order',async()=>{
  const {cloud,rows,requests}=setup();
  rows.length=0;
  for(let id=1100;id>0;id--)rows.push(item(id,id%20===0?{__productImage:null}:{}));
  const ids=await cloud.listSavedImageIds();
  assert.equal(ids.length,1045);
  assert.equal(new Set(ids).size,1045);
  assert.equal(ids[0],'1');
  assert.equal(ids.at(-1),'1099');
  assert.equal(ids.includes('1080'),false);
  assert.deepEqual(requests,['id','id','id']);
});

test('only one initial refresh, same-user token updates and real account changes still work',async()=>{
  const {cloud,emit,session}=setup();
  const observed=[];
  cloud.bindAuth(user=>observed.push(user?.id));
  await cloud.ready();
  emit('INITIAL_SESSION',session);
  emit('SIGNED_IN',{user:{id:'owner',lastSignIn:2}});
  emit('TOKEN_REFRESHED',{user:{id:'owner',lastSignIn:3}});
  await tick();
  assert.deepEqual(observed,['owner']);
  assert.equal(cloud.user.lastSignIn,3);
  emit('SIGNED_IN',{user:{id:'second'}});
  const late=[];
  cloud.bindAuth(user=>late.push(user?.id));
  await tick();
  assert.deepEqual(observed,['owner','second']);
  assert.deepEqual(late,['second']);
  emit('SIGNED_IN',{user:{id:'second',email:'changed@example.invalid'}});
  await tick();
  assert.equal(late.length,2);
  emit('SIGNED_OUT',null);
  await tick();
  assert.equal(late.at(-1),undefined);
  assert.equal(late.length,3);
});
