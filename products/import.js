(()=>{
  "use strict";
  const $=id=>document.getElementById(id),B=ProductBulk;
  const file=$("file"),save=$("save"),all=$("all");
  let owner,rows=[],loading,working=false;
  const won=v=>Number.isInteger(v)?v.toLocaleString("ko-KR")+"원":v;
  function info(text,error=false){
    $("info").hidden=!text;$("info").className=error?"error":"";$("info").textContent=text;
  }
  function reader(){
    if(window.XLSX)return Promise.resolve(window.XLSX);
    return loading ||= new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      script.src="https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js";
      script.integrity="sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT";
      script.crossOrigin="anonymous";
      script.onload=()=>resolve(window.XLSX);
      script.onerror=()=>{loading=null;reject(Error("엑셀 도구를 불러오지 못했습니다. 연결을 확인하세요."))};
      document.head.append(script);
    });
  }
  $("template").onclick=async()=>{
    try{const X=await reader();X.writeFile(B.template(X),"상품_일괄등록_양식.xlsx")}
    catch(e){info(e.message,true)}
  };
  function guard(){
    if(!owner||owner!==SelectCloud.user?.id)throw Error("로그인 계정이 변경됐습니다. 새로고침하세요.");
  }
  function update(){
    const valid=rows.filter(r=>!r.reason),chosen=valid.filter(r=>r.selected);
    all.checked=chosen.length>0&&chosen.length===valid.length;
    all.indeterminate=chosen.length>0&&!all.checked;
    all.disabled=working||!valid.length;
    $("counts").textContent="전체 "+rows.length+"개 · 등록 가능 "+valid.length+"개 · 제외 "+(rows.length-valid.length)+"개";
    $("sum").textContent="선택한 상품 판매예정가 합계 "+won(chosen.reduce((s,r)=>s+r.v.price,0));
    save.disabled=working||!chosen.length;
    save.textContent=working?"처리 중…":chosen.length+"개 상품 등록";
  }
  function draw(){
    const body=$("rows");body.replaceChildren();
    for(const r of rows){
      const tr=body.insertRow(),v=r.v,box=document.createElement("input");
      box.type="checkbox";box.disabled=!!r.reason;box.checked=r.selected;
      box.setAttribute("aria-label",r.line+"행 선택");
      box.onchange=()=>{r.selected=box.checked;update()};
      tr.insertCell().append(box);
      if(r.reason)tr.className="skip";
      for(const val of [r.line,r.reason||"등록 가능",v.name,won(v.price),won(v.cost),v.brand,v.type,v.size,v.code||"자동",v.barcode,v.location,v.date,v.vendor,v.condition,v.description,v.note]){
        tr.insertCell().textContent=val==null||val===""?"—":val;
      }
    }
    $("preview").hidden=!rows.length;update();
  }
  all.onchange=()=>{for(const r of rows)r.selected=!r.reason&&all.checked;draw()};
  function busy(on){
    working=on;file.disabled=on||!owner;$("rows").inert=on;update();
  }
  file.onchange=async()=>{
    const f=file.files[0];if(!f||working)return;
    rows=[];draw();busy(true);$("done").hidden=true;
    try{
      guard();
      if(!/\.xlsx?$/i.test(f.name)||f.size>5*1024*1024)throw Error("5MB 이하의 XLSX 또는 XLS 파일을 선택하세요.");
      info("파일과 기존 상품을 확인하고 있습니다.");
      const [X,data,existing]=await Promise.all([reader(),f.arrayBuffer(),ShopLedger.list({view:"bulk"})]);
      guard();
      rows=B.check(B.workbook(X,data),existing);
      for(const r of rows)r.selected=!r.reason;
      draw();info("");
    }catch(e){info(e.message||"파일을 읽을 수 없습니다.",true)}
    finally{file.value="";busy(false)}
  };
  async function commit(chosen){
    guard();
    const existing=await ShopLedger.list({view:"bulk"});
    guard();
    const checked=B.check(chosen,existing);
    if(checked.some(r=>r.reason)){
      rows=B.check(rows,existing).map(r=>({...r,selected:!r.reason&&r.selected}));
      draw();throw Error("기존 장부가 변경됐습니다. 중복을 제외했으니 다시 확인하세요.");
    }
    const payload=B.payload(checked,existing,owner);
    const {data,error}=await SelectCloud.client.from("saved_products").insert(payload).select("id");
    guard();
    if(error||data?.length!==payload.length)throw Error("등록 결과를 확인하지 못했습니다. 상품 목차를 확인한 후 파일을 다시 선택하세요. "+(error?.message||""));
    rows=[];draw();$("done").hidden=false;info(data.length+"개 상품을 등록했습니다.");
  }
  save.onclick=async()=>{
    const chosen=rows.filter(r=>r.selected&&!r.reason);
    if(working||!chosen.length||!confirm(chosen.length+"개 상품을 현재 매장에 판매 중으로 등록할까요?"))return;
    busy(true);info("장부를 다시 확인하고 등록 중입니다. 화면을 닫지 마세요.");
    try{
      if(navigator.locks)await navigator.locks.request("bulk:"+owner,()=>commit(chosen));
      else await commit(chosen);
    }catch(e){info(e.message,true)}
    finally{busy(false);$("info").scrollIntoView({block:"center"})}
  };
  SelectCloud.bindAuth(user=>{
    owner=user?.id;file.disabled=!owner||working;$("login").hidden=!!owner;
    SelectCloud.setStatus(user?user.email+" · 로그인됨":"로그인이 필요합니다.");
  });
})();
