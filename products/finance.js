(function () {
  const money = n => Number(n || 0).toLocaleString("ko-KR") + "원";
  const read = p => {
    let m = p?.measurements || {};
    if (typeof m === "string") { try { m = JSON.parse(m); } catch (_) { m = {}; } }
    return m.__finance || {};
  };
  const amount = v => v === "" || v == null ? null : Number(v);
  const planned = p => amount(read(p).planned) ?? Number(p.price || 0);
  const soldAt = p => p.soldAt || (typeof p.measurements === "string" ? (()=>{try{return JSON.parse(p.measurements).__soldAt}catch(_){return ""}})() : p.measurements?.__soldAt);
  const sold = p => Boolean(soldAt(p));
  const dayFormat = new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Seoul"});
  const dateKey = value => {
    if (!value) return "";
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? "" : dayFormat.format(d);
  };
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  // Prefer the same-origin HTTP server clock, with the device clock as an offline fallback.
  let clockOffset = 0, dialog, resolveDialog;
  const now = () => new Date(Date.now() + clockOffset);
  const currentMonth = () => dateKey(now()).slice(0, 7);
  let clockRequest;
  function syncClock() {
    if (!window.fetch || clockRequest) return clockRequest;
    const url = new URL(window.location.href);
    url.hash = "";
    url.searchParams.set("_clock", String(Date.now()));
    const started = Date.now();
    clockRequest = window.fetch(url.href, {method:"HEAD", cache:"no-store"})
      .then(response => {
        const server = Date.parse(response.headers.get("Date") || "");
        const age = Math.max(0, Number(response.headers.get("Age") || 0)) * 1000;
        const received = Date.now();
        if (!response.ok || !Number.isFinite(server) || !Number.isFinite(age)) return;
        clockOffset = server + age - (started + received) / 2;
        window.dispatchEvent(new Event("shop-clock"));
      })
      .catch(() => {})
      .finally(() => { clockRequest = null; });
    return clockRequest;
  }
  function styles() {
    const el = document.createElement("style");
    el.textContent = `
      .finance-note{font-size:12px;color:#687386;line-height:1.6}
      .finance-dialog{width:min(540px,calc(100% - 24px));border:1px solid #dfe5ed;border-radius:16px;padding:22px;color:#172033;max-height:90dvh;overflow:auto}
      .finance-dialog::backdrop{background:#17203380}.finance-dialog h2{margin:0 0 8px;font-size:20px}
      .finance-dialog label{display:block;margin:12px 0 4px;font-size:12px;font-weight:700}
      .finance-dialog input,.finance-dialog select{border:1px solid #cdd7e5;border-radius:8px;padding:9px;background:white;color:#172033;font:inherit}
      .finance-dialog input,.finance-dialog select{width:100%;min-width:0;font-size:16px}.finance-actions{display:flex;gap:8px;margin-top:15px}.finance-actions button{flex:1;border:0;border-radius:8px;padding:11px;background:#eaf1ff;color:#254fba;font-weight:700}
      .finance-actions button[type=submit]{background:#356ae6;color:white}.finance-error{color:#bd3030;font-size:12px}
      .finance-dialog button{cursor:pointer}.finance-dialog #fin-actual{color:#2657d6;font-weight:800;background:#eff5ff}.finance-dialog select{background:white}.finance-dialog form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 12px}
      .finance-dialog form>*{grid-column:1/-1}.finance-dialog form>.field{grid-column:auto;min-width:0}
      .finance-dialog .finance-actions{margin-top:4px}.finance-dialog .finance-error:empty{margin:8px}
      @media(max-width:350px){.finance-dialog{padding:15px}.finance-dialog form>.field{grid-column:1/-1}}
    `;
    document.head.append(el);
  }
  function ensureDialog() {
    if (dialog) return;
    dialog = document.createElement("dialog"); dialog.className = "finance-dialog"; dialog.setAttribute("aria-labelledby","fin-title");
    document.body.append(dialog);
    dialog.addEventListener("cancel", () => { if(resolveDialog) {resolveDialog(null); resolveDialog=null;} });
  }
  const today = () => dateKey(now());
  const option = (label,choices,selected) => [[ "",label],...choices.map(c=>Array.isArray(c)?c:[c,c])].map(([v,l])=>`<option value="${esc(v)}" ${v===selected?"selected":""}>${esc(l)}</option>`).join("");
  function edit(p, markSold = false) {
    ensureDialog();
    const f = read(p), isSold = markSold || sold(p);
    const fields = [...(isSold?[["actual","실제 판매가",markSold ? planned(p)||"" : f.actual],["fee","수수료·배송비",f.fee]]:[]),
      ["planned","판매 예정가",planned(p)||""],["cost","매입가",f.cost]];
    const date=markSold?today():dateKey(soldAt(p)) || f.date || today();
    const field=(key,label,content)=>`<div class="field"><label for="fin-${key}">${label}</label>${content}</div>`;
    const select=(key,label,choices,value)=>field(key,label,`<select id="fin-${key}" name="${key}">${option("미선택",choices,value)}</select>`);
    dialog.innerHTML=`<form>
      <h2 id="fin-title">${markSold?"얼마에 판매하셨나요?":"금액 및 정산 관리"}</h2>
      <p class="finance-note">${esc([p.measurements?.__productCode,p.brand,p.name].filter(Boolean).join(" · "))}</p>
      ${fields.map(([key,label,value])=>field(key,label+" (원)",`<input id="fin-${key}" name="${key}" type="number" min="0" step="1" max="2147483647" inputmode="numeric" value="${esc(value??"")}" placeholder="미입력" ${key==="actual" && (markSold||amount(f.actual)!=null)?"required":""}>`)).join("")}
      ${isSold ? `
        ${field("date","판매일",`<input id="fin-date" name="date" type="date" value="${esc(date)}" max="${today()}" required>`)}
        ${select("channel","판매처",["1호점","2호점","당근","번개장터","후르츠패밀리","인스타그램","기타"],f.channel)}
        ${select("payment","결제수단",["현금","계좌이체","카드","플랫폼 결제","기타"],f.payment)}
        ${select("settlement","정산 상태",[["pending","입금 대기"],["paid","입금 완료"]],f.settlement)}
        <div id="paid-date"><label for="fin-settledDate">입금일</label><input type="date" name="settledDate" id="fin-settledDate" max="${today()}" value="${esc(f.settledDate||"")}"></div>
      ` : ""}
      ${field("purchase","매입일",`<input id="fin-purchase" name="purchaseDate" type="date" max="${today()}" value="${esc(f.purchaseDate||"")}">`)}
      ${field("vendor","매입처",`<input id="fin-vendor" name="vendor" value="${esc(f.vendor||"")}" placeholder="선택 입력">`)}
      <p class="finance-note" id="fin-help">${isSold?"네고한 경우 실제 판매가만 수정하세요. 비용이 없으면 0원을 입력하세요.":"기록하지 않은 금액은 빈칸으로 두세요."}</p>
      <p class="finance-error" role="alert"></p>
      <div class="finance-actions"><button type="button">취소</button><button type="submit">${markSold?"판매완료":"저장"}</button></div></form>`;
    return new Promise(resolve=>{
      resolveDialog=resolve;
      const form=dialog.querySelector("form"), el=key=>form.elements.namedItem(key);
      const finish=result=>{resolveDialog=null;dialog.close();resolve(result)};
      dialog.querySelector("button[type=button]").onclick=()=>finish(null);
      if(isSold){
        const toggle=()=>{
          const paid=el("settlement").value==="paid";
          dialog.querySelector("#paid-date").hidden=!paid;
          el("settledDate").required=paid;
          el("settledDate").disabled=!paid;
          if(paid && !el("settledDate").value)el("settledDate").value=today();
        };
        el("settlement").onchange=toggle;toggle();
      }
      form.onsubmit=e=>{
        e.preventDefault();
        const next={...f};
        const error=s=>{dialog.querySelector(".finance-error").textContent=s};
        for(const [key] of fields){
          const n=amount(el(key).value);
          if(n!==null && (!Number.isSafeInteger(n)||n<0))return error("0 이상의 정수를 입력해 주세요.");
          next[key]=n;
        }
        next.planned=next.planned??planned(p);
        next.purchaseDate=el("purchaseDate").value;
        next.vendor=el("vendor").value.trim();
        if(isSold){
          for(const k of ["date","channel","payment","settlement"])next[k]=el(k).value;
          next.settledDate=next.settlement==="paid"?el("settledDate").value:"";
          if(next.purchaseDate>next.date)return error("매입일은 판매일 이전 또는 같은 날로 선택해 주세요.");
          if(next.actual===0 && !confirm("판매가를 0원으로 확정할까요?"))return;
          if(next.actual==null && next.settlement==="paid")return error("입금 완료 상품의 실제 판매가를 입력해 주세요.");
        }
        finish(next);
      };
      dialog.showModal();
      if(markSold){el("actual").focus();el("actual").select()}
    });
  }
  async function change(p){
    const f=await edit(p);
    if(!f)return;
    try{
      const patch={__finance:f};
      if(sold(p)&&f.date!==dateKey(soldAt(p)))patch.__soldAt=new Date(f.date+"T12:00:00+09:00").toISOString();
      await ShopLedger.patch(p,patch);
      await loadSaved();
    }catch(e){alert(e.message||"저장하지 못했습니다.")}
  }
  if (window.fetch) {
    syncClock();
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        window.dispatchEvent(new Event("shop-clock"));
        syncClock();
      }
    });
    window.addEventListener("pageshow", event=>{if(event.persisted)syncClock()});
    window.setInterval(() => {
      window.dispatchEvent(new Event("shop-clock"));
      syncClock();
    }, 300000);
  }
  styles();
  window.SelectFinance = {edit, change, today, read, planned, money, soldAt, sold, dateKey, currentMonth, amount, esc};
})();
