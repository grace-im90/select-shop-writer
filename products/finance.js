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
  const dateKey = value => {
    if (!value) return "";
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? "" : new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Seoul"}).format(d);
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
      .finance-dialog{width:min(460px,calc(100% - 24px));border:1px solid #dfe5ed;border-radius:16px;padding:22px;color:#172033;max-height:90dvh;overflow:auto}
      .finance-dialog::backdrop{background:#17203380}.finance-dialog h2{margin:0 0 8px;font-size:20px}
      .finance-dialog label{display:block;margin:12px 0 4px;font-size:12px;font-weight:700}
      .finance-dialog input{border:1px solid #cdd7e5;border-radius:8px;padding:9px;background:white;color:#172033;font:inherit}
      .finance-dialog input{width:100%;min-width:0;font-size:16px}.finance-actions{display:flex;gap:8px;margin-top:15px}.finance-actions button{flex:1;border:0;border-radius:8px;padding:11px;background:#eaf1ff;color:#254fba;font-weight:700}
      .finance-actions button[type=submit]{background:#356ae6;color:white}.finance-error{color:#bd3030;font-size:12px}
      .finance-dialog form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 12px}
      .finance-dialog form>*{grid-column:1/-1}.finance-dialog form>.field{grid-column:auto;min-width:0}
      .finance-dialog .finance-actions{margin-top:4px}.finance-dialog .finance-error:empty{margin:8px}
      @media(max-width:420px){.finance-dialog{padding:15px}.finance-dialog form>.field{grid-column:1/-1}}
    `;
    document.head.append(el);
  }
  function ensureDialog() {
    if (dialog) return;
    dialog = document.createElement("dialog"); dialog.className = "finance-dialog"; dialog.setAttribute("aria-labelledby","fin-title");
    document.body.append(dialog);
    dialog.addEventListener("cancel", () => { if(resolveDialog) {resolveDialog(null); resolveDialog=null;} });
  }
  function edit(p, markSold = false) {
    ensureDialog();
    const f = read(p), isSold = markSold || sold(p);
    const fields = [["planned","판매 예정가",planned(p)],["cost","매입가",f.cost],...(isSold?[["actual","실제 판매가",markSold ? planned(p) : (f.actual ?? null)],["fee","수수료·배송비",f.fee]]:[])];
    dialog.innerHTML = `<form><h2 id="fin-title">${markSold?"판매완료 등록":"매출·매입 수정"}</h2><p class="finance-note">${esc([p.brand,p.name].filter(Boolean).join(" "))}</p>
      ${fields.map(([key,label,value])=>`<div class="field"><label for="fin-${key}">${label} (원)</label><input id="fin-${key}" name="${key}" type="number" min="0" step="1" inputmode="numeric" value="${esc(value ?? "")}" ${key==="actual"&&markSold?"required":""}></div>`).join("")}
      <div class="field"><label for="fin-purchase">매입일</label><input id="fin-purchase" name="purchaseDate" type="date" value="${esc(f.purchaseDate || "")}"></div>
      <div class="field"><label for="fin-vendor">매입처</label><input id="fin-vendor" name="vendor" placeholder="선택 입력" value="${esc(f.vendor || "")}"></div>
      ${isSold?`<label for="fin-date">판매일</label><input id="fin-date" name="date" type="date" required value="${esc((markSold ? dateKey(now()) : (f.date || dateKey(soldAt(p)) || dateKey(now()))))}">`:""}
      <p class="finance-note">미입력 금액은 미확인으로 보관합니다. 비용이 없으면 0원을 입력하세요.</p><p class="finance-error" role="alert"></p>
      <div class="finance-actions"><button type="button">취소</button><button type="submit">저장</button></div></form>`;
    return new Promise(resolve => {
      resolveDialog = resolve;
      const finish = result => { resolveDialog=null; dialog.close(); resolve(result); };
      dialog.querySelector("button[type=button]").onclick = () => finish(null);
      dialog.querySelector("form").onsubmit = e => {
        e.preventDefault();
        const form = new FormData(e.currentTarget), next = {...f};
        for (const [key] of fields) {
          const n = amount(form.get(key));
          if (n !== null && (!Number.isSafeInteger(n) || n < 0)) {dialog.querySelector(".finance-error").textContent="0 이상의 정수를 입력해 주세요.";return;}
          next[key] = n;
        }
        next.purchaseDate = form.get("purchaseDate");
        next.vendor = form.get("vendor").trim();
        if (isSold) next.date = form.get("date");
        finish(next);
      };
      dialog.showModal();
    });
  }
  function promptSalePrice(p) {
    let input = String(amount(read(p).actual) ?? planned(p));
    while (true) {
      const answer = window.prompt("얼마에 판매하셨나요?\n네고한 경우 실제 판매금액을 수정해 주세요. (원)", input);
      if (answer === null) return null;
      const cleaned = answer.trim().replace(/,/g, "").replace(/원$/, "").trim();
      const value = Number(cleaned);
      if (/^\d+$/.test(cleaned) && Number.isSafeInteger(value) && value >= 0) return value;
      input = answer;
      window.alert("0 이상의 정수 금액을 입력해 주세요.");
    }
  }
  function confirmSale(p) {
    const actual = promptSalePrice(p);
    if (actual === null) return null;
    return {...read(p), planned:planned(p), actual, date:dateKey(now())};
  }
  async function change(p) {
    let f;
    if (sold(p) && amount(read(p).actual) === null) {
      const actual = promptSalePrice(p);
      if (actual === null) return;
      f = {...read(p), planned:planned(p), actual, date:dateKey(soldAt(p)) || dateKey(now())};
    } else f = await edit(p);
    if (!f) return;
    try {
      if (window.SelectCloud?.user) {
        await SelectCloud.updateSavedMetadata(p.id, {__finance:f, ...(sold(p)&&f.date?{__soldAt:new Date(f.date+"T12:00:00+09:00").toISOString()}: {})});
      } else {
        const list = JSON.parse(localStorage.getItem("select-saved-products") || "[]");
        const item = list.find(x=>String(x.id)===String(p.id));
        if (!item) throw new Error("상품을 찾지 못했습니다.");
        item.measurements = {...item.measurements,__finance:f};
        if (sold(p)&&f.date) {item.soldAt=new Date(f.date+"T12:00:00+09:00").toISOString();item.measurements.__soldAt=item.soldAt;}
        localStorage.setItem("select-saved-products",JSON.stringify(list));
      }
      await loadSaved();
    } catch (error) { alert(error.message || "저장하지 못했습니다."); }
  }
  if (window.fetch) {
    syncClock();
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        window.dispatchEvent(new Event("shop-clock"));
        syncClock();
      }
    });
    window.addEventListener("pageshow", syncClock);
    window.setInterval(() => {
      window.dispatchEvent(new Event("shop-clock"));
      syncClock();
    }, 300000);
  }
  styles();
  window.SelectFinance = {edit, change, confirmSale, read, planned, money, soldAt, sold, dateKey, currentMonth, amount, esc};
})();
