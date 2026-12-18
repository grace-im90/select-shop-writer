// One row follows each item from purchase to listing and sale.
(() => {
  const key = "select-saved-products";
  const owner = () => window.SelectCloud?.user?.id || (window.SelectCloud?.user ? window.SelectCloud.user.email : "local");
  const uid = () => crypto.randomUUID();
  const read = () => {
    const rows = JSON.parse(localStorage.getItem(key) || "[]");
    if (!Array.isArray(rows)) throw Error("브라우저 장부를 읽지 못했습니다. 원본을 보존합니다.");
    return rows;
  };
  const meta = p => typeof p?.measurements==="string" ? JSON.parse(p.measurements)||{} : p?.measurements||{};
  const ordinary = p => !meta(p).__deletedAt && !["purchase","expense"].includes(meta(p).__kind);
  const record = p => ({...p,measurements:meta(p),_owner:owner()});
  const changed = "다른 화면에서 변경한 기록입니다. 새로고침한 뒤 다시 확인해 주세요.";
  const guard = id => { if (id !== owner()) throw Error("저장 계정이 변경됐습니다. 새로고침해 주세요."); };
  async function list({view}={}){
    await SelectCloud.ready?.();
    const id = owner();
    const rows = id==="local"?read():await SelectCloud.listSaved({ledger:true,summary:true,view});
    guard(id);
    if (!Array.isArray(rows)) throw Error("장부를 가져오지 못했습니다.");
    return rows.map(record);
  }
  async function get(id) {
    await SelectCloud.ready?.();
    const who=owner();
    const p=who==="local"?read().find(r=>String(r.id)===String(id)):await SelectCloud.getSaved(id);
    guard(who);
    if(!p) throw Error("해당 기록을 찾을 수 없습니다.");
    return record(p);
  }
  function snapshot(p) {
    const m = meta(p);
    return {name:p.name,brand:p.brand,price:p.price,kind:m.__kind || "product",finance:m.__finance,
      expense:m.__expense,location:m.__storageLocation,soldAt:p.soldAt || m.__soldAt,deletedAt:m.__deletedAt};
  }
  function history(p, next, action) {
    const before = p && snapshot(p), after = snapshot(next);
    const m=meta(p);
    if (!action) {
      if(!p) action=after.kind==="expense"?"지출 등록":after.kind==="purchase"?"매입 기록":"상품 등록";
      else if (!before.deletedAt && after.deletedAt) action="휴지통 이동";
      else if (before.deletedAt && !after.deletedAt) action="휴지통 복원";
      else if (before.kind==="purchase" && after.kind==="product") action="촬영 후 상품 등록";
      else if (!before.soldAt && after.soldAt) action="판매완료";
      else if (after.kind==="expense") action="지출 수정";
      else if (after.finance?.settlement !== before.finance?.settlement) action="정산 변경";
      else action="기록 수정";
    }
    return [...(m.__history||[]),{at:new Date().toISOString(),action,before,after}];
  }
  function localCreate(p) {
    const rows=read(),m={...meta(p)},now=new Date().toISOString();
    let id=Date.now();
    while(rows.some(r=>String(r.id)===String(id))) id++;
    if (m.__kind!=="expense") m.__productCode=SelectCloud.nextProductCode(rows);
    m.__importKey ||= uid();
    m.__revision = 1;
    const product={...p,id,createdAt:now,updatedAt:now,measurements:m};
    delete product._owner;
    rows.unshift(product);
    localStorage.setItem(key,JSON.stringify(rows));
    return record(product);
  }
  async function create(p) {
    const who=owner();
    await SelectCloud.ready?.();
    guard(who);
    const item={brand:"",name:"",size:"표기 없음",productType:"상의",condition:"",description:"",price:0,...p,id:null};
    item.measurements={...meta(p),__history:history(null,item)};
    if(who==="local")return localCreate(item);
    const result=await SelectCloud.saveSaved({...item,_expectedOwner:who});
    guard(who);
    if(!result?.id)throw Error("저장에 실패했습니다. 로그인 상태를 확인해 주세요.");
    return record(result);
  }
  function localPatch(p, changes, top) {
    const rows=read(), pos=rows.findIndex(r=>String(r.id)===String(p.id)), original=rows[pos];
    if (!original || original.updatedAt!==p.updatedAt || (meta(original).__revision||0)!==(meta(p).__revision||0)) throw Error(changed);
    const m = {...meta(original),...changes,__revision:(meta(original).__revision||0)+1};
    const updated={...original,...top,measurements:m,updatedAt:new Date().toISOString()};
    if(Object.hasOwn(changes,"__soldAt")) {
      if(changes.__soldAt)updated.soldAt=changes.__soldAt;
      else {delete updated.soldAt;delete updated.status}
    }
    if(changes.__uploadSites)updated.uploadSites=changes.__uploadSites;
    if(Object.hasOwn(changes,"__productImage")){
      if(changes.__productImage)delete m.__productImageDeletedAt;
      else m.__productImageDeletedAt=new Date().toISOString();
      delete updated.productImage;
      if(m.__draft)delete m.__draft.productImage;
    }
    for(const k of ["name","brand","productType","size","condition","description"]){
      if(top[k]===undefined)continue;
      m["__"+k]=top[k];
      if(m.__draft)m.__draft={...m.__draft,[k]:top[k]};
    }
    if(top.price!=null){
      m.__price=top.price;
      if(m.__draft)m.__draft={...m.__draft,price:top.price};
    }
    rows[pos]=updated;
    localStorage.setItem(key,JSON.stringify(rows));
    return record(updated);
  }
  async function patch(p, fields, top={}, action) {
    const who=p._owner || owner();
    await SelectCloud.ready?.();
    guard(who);
    const changes={...fields};
    const values={...top};
    if(changes.__finance?.planned!=null && values.price==null)values.price=Number(changes.__finance.planned);
    if(values.price!=null && (changes.__finance || meta(p).__finance)) {
      changes.__finance={...(changes.__finance || meta(p).__finance),planned:values.price};
    }
    function withHistory(original) {
      if (!(action || changes.__finance || changes.__expense || "__deletedAt" in changes || changes.__kind || values.name || changes.__storageLocation)) return changes;
      const next={...original,...values,measurements:{...meta(original),...changes}};
      if(Object.hasOwn(changes,"__soldAt"))next.soldAt=changes.__soldAt;
      return {...changes,__history:history(original,next,action)};
    }
    if(who==="local")return localPatch(p,withHistory(p),values);
    // Projected rows omit prior history and some snapshot fields. Build the
    // new event from the full version already read by the guarded cloud write.
    const result=await SelectCloud.patchLedger(p,(_stored,original)=>withHistory(original),values);
    guard(who);
    if(!result?.id)throw Error("저장에 실패했습니다. 다시 확인해 주세요.");
    return record(result);
  }
  const trash=p=>patch(p,{__deletedAt:new Date().toISOString()});
  async function importLocal() {
    const who=owner();
    if(who==="local")throw Error("먼저 로그인해 주세요.");
    const rows=read();
    if(!rows.length)return 0;
    if(!confirm(`이 브라우저에 보관한 기록 ${rows.length}건을 ${SelectCloud.user.email} 계정으로 옮길까요? 전송이 확인된 기록은 이 브라우저의 비로그인 목록에서 빠집니다.`))return 0;
    for(const item of rows)item.measurements={...meta(item),__importKey:meta(item).__importKey||uid()};
    localStorage.setItem(key,JSON.stringify(rows));
    const confirmed=await SelectCloud.importLocal(rows);
    guard(who);
    if(confirmed.length!==rows.length || confirmed.some(p=>!p?.id))throw Error("전송 확인에 실패했습니다. 이 브라우저에 원본이 남아 있습니다.");
    const originals=new Map(rows.map(r=>[meta(r).__importKey,JSON.stringify(r)]));
    const remaining=read().filter(r=>originals.get(meta(r).__importKey)!==JSON.stringify(r));
    localStorage.setItem(key,JSON.stringify(remaining));
    if(remaining.length)throw Error("동기화 도중 변경되거나 추가된 기록은 이 브라우저에 보관했습니다. 확인해 주세요.");
    return rows.length;
  }
  window.ShopLedger={owner,guard,list,get,create,patch,trash,ordinary,meta,read,localCreate,history,importLocal};
})();
