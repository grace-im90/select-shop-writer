(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const cloud = window.SelectCloud, ledger = window.ShopLedger, F = window.SelectFinance;
  const add = $("addPurchase"), edit = $("editPurchase"), editor = $("editor");
  const field = (form, name) => form.elements.namedItem(name);
  const message = (id, text, error = false) => {
    $(id).textContent = text;
    $(id).classList.toggle("error", error);
  };
  if (!cloud || !ledger || !F) {
    message("message", "저장 위치를 확인할 수 없습니다. 연결을 확인하고 페이지를 다시 열어 주세요.", true);
    $("refresh").onclick = () => location.reload();
    return;
  }
  const {money, esc, read} = F;
  const today = () => F.today ? F.today() : F.dateKey(new Date());
  const header = new URLSearchParams(location.search);
  let requested = header.get("edit"), requestedOwner = header.get("owner");
  let owner, revision = 0, busy = false, refreshAgain = false, editing = null;
  let data = [], filter = "pending", page = 1, dateIsManual = false;
  const size = 20;
  const meta = p => p.measurements || {};
  const pending = p => meta(p).__kind === "purchase";
  const registered = p => !meta(p).__kind || meta(p).__kind === "product";
  const visible = p => !meta(p).__deletedAt && (pending(p) || registered(p));
  const unknown = p => read(p).cost == null || read(p).cost === "";
  const price = p => unknown(p) ? 0 : Number(read(p).cost);
  const sum = records => records.reduce((total, p) => total + price(p), 0);
  const date = p => read(p).purchaseDate || "";
  const code = p => meta(p).__productCode || p.code || "";
  const title = p => [p.brand,p.name].filter(Boolean).join(" ") || "이름 없는 상품";
  const normalize = s => s.toLowerCase().replace(/\s/g, "");
  const filters = {
    pending,
    registered,
    missing: p => !date(p) || unknown(p),
    all: () => true
  };
  function compare(a,b) {
    const order = $("sort").value;
    if (order === "old" || order === "date") {
      if (!date(a) !== !date(b)) return date(a) ? -1 : 1;
      const delta = date(a).localeCompare(date(b));
      if (delta) return order === "old" ? delta : -delta;
    }
    if (order === "high" || order === "low") {
      if (unknown(a) !== unknown(b)) return unknown(a) ? 1 : -1;
      const delta = price(a)-price(b);
      if (delta) return order === "high" ? -delta : delta;
    }
    return String(b.createdAt || "").localeCompare(String(a.createdAt || "")) ||
      String(b.id).localeCompare(String(a.id),"ko",{numeric:true});
  }
  function row(p) {
    const f = read(p);
    const info = [code(p),date(p) || "매입일 미입력"].filter(Boolean).map(esc).join(" · ");
    const extra = [f.vendor,meta(p).__storageLocation].filter(Boolean).map(esc).join(" · ");
    const state = pending(p) ? "등록 대기" : F.sold(p) ? "판매완료" : "등록 완료";
    const url = new URLSearchParams({app:"37",purchase:p.id,owner});
    return `<article class="row">
      <div class="info">
        <div class="meta"><span class="badge${pending(p)?"":" done"}">${state}</span>${info}</div>
        <h3>${esc(title(p))}</h3>
        ${extra?`<div class="subline">${extra}</div>`:""}
        ${f.purchaseNote?`<p class="note">${esc(f.purchaseNote)}</p>`:""}
      </div>
      <div class="amount${unknown(p)?" unknown":""}">${unknown(p)?"매입가 미입력":money(price(p))}</div>
      <div class="controls">
        <button data-edit="${esc(p.id)}" aria-label="${esc(title(p))} 매입 수정">수정</button>
        ${pending(p)?`<a class="writer" href="../?${esc(url.toString())}">판매글 작성 →</a>`:""}
      </div>
    </article>`;
  }
  function renderRows() {
    const q = normalize($("query").value);
    const rows = data.filter(p => {
      if (!filters[filter](p)) return false;
      const f = read(p);
      return !q || normalize([title(p),code(p),f.vendor,f.purchaseNote,meta(p).__storageLocation,date(p)].join(" ")).includes(q);
    }).sort(compare);
    const missing = rows.filter(unknown).length;
    $("scope").textContent = `${rows.length}건 · 합계 ${money(sum(rows))}${missing?" · 매입가 미입력 "+missing+"건 제외":""}`;
    document.querySelectorAll("[data-filter]").forEach(b => b.setAttribute("aria-pressed", String(filter===b.dataset.filter)));
    const pages = Math.max(1,Math.ceil(rows.length/size));
    page = Math.max(1,Math.min(pages,page));
    const empty = q ? "검색 결과가 없습니다." : {
      pending:"등록 대기 상품이 없습니다. 매입한 상품을 먼저 저장하세요.",
      registered:"등록된 상품이 없습니다.",
      missing:"매입일과 매입가가 모두 입력되었습니다.",
      all:"저장된 매입 기록이 없습니다."
    }[filter];
    $("rows").innerHTML = rows.slice((page-1)*size,page*size).map(row).join("") || `<p class="empty">${empty}</p>`;
    document.querySelector(".pager").hidden = pages === 1;
    $("page").textContent = page+" / "+pages;
    $("prev").disabled = page <= 1;
    $("next").disabled = page >= pages;
  }
  function render() {
    const waiting = data.filter(pending);
    const day = today();
    $("pending").textContent = waiting.length+"건";
    $("pendingTotal").textContent = money(sum(waiting));
    $("todayTotal").textContent = money(sum(data.filter(p=>date(p)===day)));
    $("vendors").innerHTML = [...new Set(data.map(p=>read(p).vendor).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ko")).map(v=>`<option value="${esc(v)}"></option>`).join("");
    renderRows();
  }
  function resetAdd(repeat = false) {
    const values = new FormData(add);
    add.reset();
    field(add,"purchaseDate").value = repeat ? values.get("purchaseDate") : today();
    if (repeat) {
      field(add,"repeat").checked = true;
      for (const k of ["vendor","location"]) field(add,k).value = values.get(k) || "";
    } else {
      dateIsManual = false;
      add.querySelector("details").open = false;
    }
  }
  function openEdit(p) {
    if (!p || busy || owner!==ledger.owner()) return;
    editing = p;
    const f = read(p);
    $("editInfo").textContent = [code(p),title(p)].filter(Boolean).join(" · ");
    $("trash").hidden = !pending(p);
    const values = {
      item:p.name, cost:unknown(p)?"":price(p).toLocaleString("ko-KR"),
      purchaseDate:date(p), vendor:f.vendor, brand:p.brand, note:f.purchaseNote, location:meta(p).__storageLocation
    };
    window.ShopSpace?.setLocations?.(field(edit,"location"),values.location||"");
    for (const [k,v] of Object.entries(values)) field(edit,k).value = v ?? "";
    for (const k of ["item","brand","location"]) {
      const input = field(edit,k);
      input.closest("label").hidden = input.disabled = !pending(p);
    }
    edit.querySelector("details").open = true;
    edit.querySelector("summary").textContent = pending(p) ? "브랜드 · 보관 위치 · 메모" : "매입 메모";
    message("editStatus","");
    editor.showModal();
    field(edit,"cost").focus();
  }
  function resetOwner() {
    owner = undefined;
    data = []; page = 1; editing = null;
    if (editor.open) editor.close();
    edit.reset();
    $("editInfo").textContent = "";
    $("query").value = "";
    resetAdd();
    message("saved","");
    $("rows").replaceChildren();
    $("vendors").replaceChildren();
    $("scope").textContent = "";
    document.querySelector(".pager").hidden = true;
    for (const id of ["pending","pendingTotal","todayTotal"]) $(id).textContent = "—";
    add.querySelector("fieldset").disabled = true;
  }
  async function refresh() {
    if (busy) { refreshAgain=true; return; }
    const token = ++revision;
    try {
      await cloud.ready();
      if (token!==revision) return;
      const id = ledger.owner();
      if (owner!==id) resetOwner();
      const [products] = await Promise.all([ledger.list({view:"purchases"}),window.ShopSpace?.init?.()]);
      if (token!==revision || ledger.owner()!==id) return;
      window.ShopSpace?.setLocations?.(field(add,"location"));
      data = products.filter(visible);
      owner = id;
      add.querySelector("fieldset").disabled = false;
      $("cloudStatus").textContent = cloud.user ? cloud.user.email+" · 클라우드 연결됨" : "이 브라우저에만 저장";
      message("message","");
      render();
      if (requested && !editor.open) {
        if (requestedOwner && requestedOwner!==id) {
          message("message","해당 매입 기록을 저장한 계정으로 로그인해 주세요.",true);
          return;
        }
        const p = data.find(v=>String(v.id)===requested);
        requested = null;
        history.replaceState(null,"","./?app=38");
        if (p) openEdit(p);
        else message("message","매입 기록을 찾지 못했습니다. 휴지통을 확인해 주세요.",true);
      }
    } catch (err) {
      if (token!==revision) return;
      if (owner!==ledger.owner()) resetOwner();
      message("message","매입 목록을 불러오지 못했습니다. "+err.message,true);
    }
  }
  function readFields(form, p) {
    const value = k => field(form,k).value.trim();
    const name = value("item"), brand = value("brand");
    if ((!p || pending(p)) && !name) throw Error("상품을 구분할 이름이나 특징을 입력해 주세요.");
    const input = value("cost");
    if (input && !/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(input)) throw Error("매입가는 숫자로 입력해 주세요.");
    const cost = input ? Number(input.replaceAll(",","")) : null;
    if (cost !== null && (!Number.isSafeInteger(cost) || cost < 0 || cost > 2147483647)) throw Error("매입가는 0원부터 2,147,483,647원까지 입력해 주세요.");
    const purchaseDate = value("purchaseDate");
    if (purchaseDate && purchaseDate > today()) throw Error("매입일은 오늘까지 선택할 수 있습니다.");
    const soldDate = p && F.dateKey(F.soldAt(p));
    if (soldDate && purchaseDate > soldDate) throw Error("매입일은 판매일 이전 또는 같은 날로 선택해 주세요.");
    const changes = {__finance:{...(p?read(p):{}),cost,purchaseDate,vendor:value("vendor"),purchaseNote:value("note")}};
    if (!p || pending(p)) {
      changes.__storageLocation = value("location");
      if (p) changes.__draft = {...meta(p).__draft,name,brand};
    }
    return {changes,details:!p||pending(p)?{name,brand}:{}};
  }
  async function save(form, p, remove = false) {
    if (busy || owner===undefined) return;
    const where = p ? "editStatus" : "saved";
    const id = owner;
    const repeat = !p && field(add,"repeat").checked;
    try {
      if (id!==ledger.owner()) throw Error("저장 위치가 변경되었습니다. 새로고침해 주세요.");
      const values = remove ? null : readFields(form,p);
      busy = true;
      ++revision;
      form.querySelector("fieldset").disabled = true;
      message(where,remove?"휴지통으로 이동 중…":"저장 중…");
      let updated;
      if (remove) await ledger.trash(p);
      else if (p) updated = await ledger.patch(p,values.changes,values.details);
      else updated = await ledger.create({
        ...values.details,price:0,productType:"상의",size:"표기 없음",condition:"",description:"",
        measurements:{__kind:"purchase",...values.changes}
      });
      if (id!==ledger.owner()) return;
      if (p) {
        data = remove ? data.filter(v=>v.id!==p.id) : data.map(v=>v.id===p.id ? updated : v);
        editor.close();
        message("message",remove?"매입 기록을 휴지통으로 옮겼습니다.":"매입 기록을 수정했습니다.");
      } else {
        data.unshift(updated);
        form.querySelector("fieldset").disabled = false;
        resetAdd(repeat);
        message("saved",[code(updated),updated.name,"저장 완료"].filter(Boolean).join(" · "));
        filter="pending"; page=1; $("query").value=""; $("sort").value="new";
        if (repeat) field(add,"item").focus();
      }
      render();
    } catch (err) {
      message(where,err.message || "저장하지 못했습니다. 다시 시도해 주세요.",true);
    } finally {
      busy = false;
      form.querySelector("fieldset").disabled = false;
      if (id!==ledger.owner()) resetOwner();
      if (refreshAgain || owner===undefined) {refreshAgain=false; refresh();}
    }
  }
  $("editFields").innerHTML = $("fields").innerHTML;
  for (const form of [add,edit]) {
    const cost = field(form,"cost");
    cost.addEventListener("focus",()=>{if (/^\d{1,3}(,\d{3})+$/.test(cost.value)) cost.value=cost.value.replaceAll(",","");});
    cost.addEventListener("blur",()=>{if (/^\d+$/.test(cost.value) && Number.isSafeInteger(+cost.value)) cost.value=Number(cost.value).toLocaleString("ko-KR");});
  }
  field(add,"purchaseDate").oninput = () => {dateIsManual=true};
  add.onsubmit=e=>{e.preventDefault();save(add,null)};
  edit.onsubmit=e=>{e.preventDefault();if(editing)save(edit,editing)};
  editor.oncancel=e=>{if(busy)e.preventDefault()};
  editor.onclose=()=>{editing=null};
  $("cancel").onclick=()=>editor.close();
  $("trash").onclick=()=>{
    if(editing && pending(editing) && confirm(`‘${title(editing)}’ 매입 기록을 휴지통으로 옮길까요?\n매입 합계에서 제외됩니다.`)) save(edit,editing,true);
  };
  $("rows").onclick=e=>{
    const b=e.target.closest("button[data-edit]");
    if(b)openEdit(data.find(p=>String(p.id)===b.dataset.edit));
  };
  $("tabs").onclick=e=>{
    const b=e.target.closest("button[data-filter]");
    if(b){filter=b.dataset.filter;page=1;renderRows()}
  };
  $("query").oninput=$("sort").onchange=()=>{page=1;renderRows()};
  $("prev").onclick=()=>{page--;renderRows();$("purchases").scrollIntoView()};
  $("next").onclick=()=>{page++;renderRows();$("purchases").scrollIntoView()};
  $("jump").onclick=()=>{filter="pending";page=1;$("query").value="";renderRows()};
  $("refresh").onclick=refresh;
  document.addEventListener("visibilitychange",()=>{if(!document.hidden&&cloud.user)refresh()});
  window.addEventListener("pageshow",e=>{if(e.persisted)refresh()});
  window.addEventListener("storage",e=>{if(e.key==="select-saved-products" && owner==="local")refresh()});
  window.addEventListener("shop-clock",()=>{
    if (!dateIsManual) field(add,"purchaseDate").value=today();
    if (owner!==undefined) $("todayTotal").textContent=money(sum(data.filter(p=>date(p)===today())));
  });
  cloud.bindAuth(refresh);
  refresh();
})();
