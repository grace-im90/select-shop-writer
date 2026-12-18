(() => {
  const ledger=window.ShopLedger, {esc,money,dateKey}=window.SelectFinance;
  const $=id=>document.getElementById(id);
  const {meta}=ledger;
  const time=new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  const stamp=at=>dateKey(at) ? dateKey(at)+" "+time.format(new Date(at)) : "일시 미입력";
  const itemName=p=>[p.brand,p.name].filter(Boolean).join(" ") || "이름 미입력";
  const kind=s=>s?.kind==="expense"?"지출":s?.kind==="purchase"?"등록 대기":s?.soldAt?"판매완료":"판매 예정";
  const perPage=25;
  let view="history", page=1, account, current=[], events=[], trash=[], request=0, busy=false;
  function message(text,error=false) {
    $("message").textContent=text;
    $("message").classList.toggle("error",error);
  }
  function values(s) {
    const f=s?.finance || {}, e=s?.expense || {};
    return {
      "매입가":f.cost,"판매 예정가":s?.kind==="product" ? f.planned ?? s.price : f.planned,
      "실제 판매가":f.actual,"수수료·배송비":f.fee,"지출액":e.amount,
      "매입일":f.purchaseDate,"매입처":f.vendor,"판매일":f.date,"판매처":f.channel,
      "결제수단":f.payment,"정산 상태":({paid:"입금 완료",pending:"입금 대기"})[f.settlement],
      "입금일":f.settledDate,"지출일":e.date,"보관 위치":s?.location,
      "상품명":s?.name,"브랜드":s?.brand,"매입 메모":f.purchaseNote
    };
  }
  function changes({before,after}) {
    const a=values(before), b=values(after);
    const rows=[];
    for(const [i,key] of Object.keys(b).entries()) {
      if(!before && ["상품명","브랜드"].includes(key))continue;
      const format=v=>v==null || v==="" ? "미입력" : i<5 ? money(v) : String(v);
      const from=format(a[key]),to=format(b[key]);
      if(from===to)continue;
      rows.push('<div class="change"><span>'+key+'</span>'+(before ? '<span>'+esc(from)+' →</span>' : '')+
        '<b class="'+(i<5?"amount-new":"")+'">'+esc(to)+'</b></div>');
    }
    return rows.join("") || (before && kind(before)!==kind(after) ? kind(before)+" → "+kind(after) : "금액 변동 없음");
  }
  function options(id,label,items) {
    const saved=$(id).value;
    $(id).replaceChildren(new Option(label,""),...items.map(v=>new Option(v,v)));
    $(id).value=items.includes(saved)?saved:"";
  }
  function filters() {
    const source=view==="trash"?trash:events;
    options("month","전체 기간",[...new Set(source.map(r=>r.month).filter(Boolean))].sort().reverse());
    options("action",view==="trash"?"전체 유형":"전체 작업",[...new Set(source.map(r=>r.action))]);
  }
  function index(rows) {
    current=rows;
    events=[];trash=[];
    for(const p of rows) {
      const m=meta(p);
      const push=(list,event)=>{
        const {at,before,after}=event;
        const search=[itemName(p),m.__productCode,m.__finance?.vendor,before?.name,after?.name,
          before?.brand,after?.brand,before?.finance?.vendor,after?.finance?.vendor].join(" ").toLowerCase();
        list.push({...event,p,month:dateKey(at).slice(0,7),search});
      };
      for(const event of m.__history || [])push(events,event);
      if(m.__deletedAt) {
        const after={kind:m.__kind||"product",soldAt:p.soldAt||m.__soldAt,finance:m.__finance,expense:m.__expense,price:p.price};
        push(trash,{action:kind(after),at:m.__deletedAt,after});
      }
    }
    for(const list of [events,trash])list.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
    $("total").textContent=rows.length.toLocaleString("ko-KR")+"건";
    $("events").textContent=events.length;
    $("deleted").textContent=trash.length;
    filters();render();
  }
  function render() {
    const recycle=view==="trash";
    const query=$("query").value.trim().toLowerCase(), month=$("month").value, action=$("action").value;
    const list=(recycle?trash:events).filter(r=>(!month||month===r.month) && (!action||r.action===action) && r.search.includes(query));
    const pages=Math.max(1,Math.ceil(list.length/perPage));
    page=Math.min(Math.max(1,page),pages);
    $("scope").textContent=list.length+"건 · "+(recycle?"복원하면 원래 목록과 장부 합계에 다시 반영됩니다.":"변경 이력 기능을 도입한 이후의 기록입니다. 한국 시간 기준입니다.");
    for(const b of $("tabs").querySelectorAll("button"))b.setAttribute("aria-pressed",String(b.dataset.view===view));
    $("rows").innerHTML=list.slice((page-1)*perPage,page*perPage).map(r=>{
      const {p,at,action,after}=r;
      const title=after?.name?itemName(after):itemName(p);
      return '<article class="row"><div class="info"><div class="meta"><span class="badge">'+esc(action)+'</span>'+
        esc(stamp(at))+' '+esc(meta(p).__productCode)+'</div><h3>'+esc(title)+'</h3></div>'+
        '<div class="changes">'+changes(r)+'</div>'+
        (recycle?'<button data-restore="'+esc(p.id)+'" '+(busy?'disabled':'')+'>복원</button>':'')+'</article>';
    }).join("") || '<p class="empty">'+(query||month||action?"조건에 맞는 기록이 없습니다.":recycle?"휴지통이 비어 있습니다.":"아직 변경 이력이 없습니다.")+'</p>';
    document.querySelector(".pager").hidden=pages===1;
    $("prev").disabled=page===1;$("next").disabled=page===pages;
    $("page").textContent=page+" / "+pages;
    $("download").disabled=busy||!current.length;
  }
  async function refresh() {
    if(busy && account===ledger.owner())return;
    const token=++request;
    if(account!==ledger.owner()) {
      account=undefined;
      $("query").value="";
      page=1;
      index([]);
    }
    $("download").disabled=true;
    try {
      const rows=await ledger.list();
      if(token!==request)return;
      account=ledger.owner();
      $("cloudStatus").textContent=SelectCloud.user?SelectCloud.user.email+" · 클라우드 연결됨":"이 브라우저에만 저장";
      ledger.guard(rows[0]?._owner??account);
      index(rows);
      message("");
    } catch(error) {
      if(token!==request)return;
      account=undefined;
      index([]);
      message("장부를 불러오지 못했습니다. "+error.message,true);
    }
  }
  function lock(value) {
    busy=value;
    $("refresh").disabled=value;
    $("download").disabled=value||!current.length;
    for(const b of $("rows").querySelectorAll("button"))b.disabled=value;
  }
  async function restore(p) {
    if(!p || busy || !confirm("‘"+itemName(p)+"’ 기록을 복원할까요? 장부 합계에도 다시 반영됩니다."))return;
    const who=account, token=++request;
    lock(true);
    try {
      ledger.guard(who);
      const result=await ledger.patch(p,{__deletedAt:null});
      ledger.guard(who);
      if(token!==request)return;
      if(!result?.id||meta(result).__deletedAt)throw Error("기록을 다시 확인해 주세요.");
      index(current.map(row=>row===p?result:row));
      message("‘"+itemName(p)+"’ 기록을 복원했습니다.");
    } catch(error) {
      if(token===request)message("복원하지 못했습니다. "+error.message,true);
    } finally {lock(false)}
  }
  // Only download a complete snapshot. Check for edits, missing IDs and account
  // changes again after collecting the full rows, including embedded photos.
  async function backup() {
    if(busy || !current.length)return;
    const who=account, token=++request;
    const changed="백업 중 장부가 변경되었거나 일부 기록이 없습니다. 새로고침 후 다시 시도해 주세요.";
    const check=()=>{ledger.guard(who);if(request!==token)throw Error(changed)};
    const version=p=>JSON.stringify([p.updatedAt,meta(p).__revision]);
    lock(true);
    try {
      check();
      message("전체 기록을 확인하고 있습니다.");
      const rows=await ledger.list();
      check();
      const versions=new Map(rows.map(r=>[String(r.id),version(r)]));
      if(!rows.length || versions.size!==rows.length || rows.some(p=>p.id==null || p._owner!==who) ||
          current.some(p=>!versions.has(String(p.id))))throw Error(changed);
      const parts=new Array(rows.length);
      let next=0,done=0,failed;
      async function worker() {
        try {
          while(!failed && next<rows.length) {
            check();
            const i=next++, row=rows[i];
            const p=who==="local"?row:await ledger.get(row.id);
            check();
            if(!p || p._summary || p._owner!==who || String(p.id)!==String(row.id) || version(p)!==version(row))throw Error(changed);
            parts[i]=new Blob([i?",":"",JSON.stringify(p)]);
            message("사진과 기록을 모으고 있습니다. "+(++done)+" / "+rows.length+"건");
          }
        } catch(error) {failed=error}
      }
      await Promise.all(Array.from({length:Math.min(3,rows.length)},worker));
      if(failed)throw failed;
      const finalRows=await ledger.list();
      check();
      if(done!==rows.length || finalRows.length!==rows.length || finalRows.some(p=>{
        const id=String(p.id);
        return p._owner!==who || versions.get(id)!==version(p) || !versions.delete(id);
      }))throw Error(changed);
      const at=new Date().toISOString();
      const header=JSON.stringify({format:"select-shop-writer",version:1,exportedAt:at,owner:who,count:done});
      const file=new Blob([header.slice(0,-1)+',"records":[',...parts,']}'],{type:"application/json"});
      const url=URL.createObjectURL(file), link=document.createElement("a");
      link.href=url;
      link.download="셀렉상회_장부_"+dateKey(at)+".json";
      document.body.append(link);
      try {link.click()} finally {link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
      index(finalRows);
      message("총 "+done+"건의 장부 백업을 준비했습니다. 다운로드 폴더를 확인하세요.");
    } catch(error) {
      if(token===request)message("백업 파일을 만들지 못했습니다. "+error.message,true);
    } finally {lock(false)}
  }
  $("tabs").onclick=e=>{
    const b=e.target.closest("[data-view]");
    if(!b)return;
    view=b.dataset.view;page=1;
    $("action").value="";
    filters();render();
  };
  $("query").oninput=$("month").onchange=$("action").onchange=()=>{page=1;render()};
  $("prev").onclick=()=>{page--;render();$("records").scrollIntoView()};
  $("next").onclick=()=>{page++;render();$("records").scrollIntoView()};
  $("rows").onclick=e=>{
    const b=e.target.closest("[data-restore]");
    if(b)restore(trash.find(r=>String(r.p.id)===b.dataset.restore)?.p);
  };
  $("download").onclick=backup;
  $("refresh").onclick=refresh;
  document.addEventListener("visibilitychange",()=>{if(!document.hidden&&SelectCloud.user&&!busy)refresh()});
  window.addEventListener("pageshow",e=>{if(e.persisted)refresh()});
  window.addEventListener("storage",e=>{if(account==="local" && e.key==="select-saved-products")refresh()});
  SelectCloud.bindAuth(refresh);
  refresh();
})();
