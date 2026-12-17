(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const F = window.SelectFinance, cloud = window.SelectCloud;
  const {money, esc, amount, currentMonth} = F;
  const localKey = "select-saved-products";
  const entries = ["매출", "매입", "재고", "입력 필요"];
  const size = 25;
  let period = currentMonth(), auto = true, tab = 0, page = 1;
  let data = [], lists = [], shown = [], owner, generation = 0, saving = false;
  const account = () => cloud.user?.id ?? null;
  const msg = (s, error = false) => {
    $("message").textContent = s;
    $("message").className = error ? "error" : "";
  };
  const shift = (month, n) => {
    const [y,m] = month.split("-").map(Number);
    return new Date(Date.UTC(y,m-1+n,1)).toISOString().slice(0,7);
  };
  const sum = (list, key) => list.reduce((total,r) => total + (r[key] ?? 0), 0);
  const matchMonth = (date, m) => !m || date.slice(0,7) === m;
  const moneyOrBlank = n => n == null ? "미입력" : money(n);
  function measurements(p) {
    const v = p.measurements;
    return typeof v === "string" ? JSON.parse(v) || {} : v || {};
  }
  function row(p) {
    const f = F.read(p), sold = F.sold(p), cost = amount(f.cost);
    const actual = sold ? amount(f.actual) : null;
    const sale = sold ? F.dateKey(F.soldAt(p)) : "";
    const buy = f.purchaseDate || "", plan = F.planned(p);
    const fee = amount(f.fee) ?? 0;
    const profit = actual == null || cost == null ? null : actual-cost-fee;
    const discount = actual == null ? null : Math.max(0,plan-actual);
    const name = [p.brand,p.name].filter(Boolean).join(" ") || "이름 없는 상품";
    const code = measurements(p).__productCode || p.code || "";
    const missing = [cost == null && "매입가", !buy && "매입일", sold && actual == null && "판매가", sold && !sale && "판매일"].filter(Boolean);
    return {p, name, code, sold, sale, buy, plan, actual, cost, profit, fee, discount, missing, vendor:f.vendor || ""};
  }
  function groups(m) {
    const sales = data.filter(r => r.sold && matchMonth(r.sale,m));
    const buys = data.filter(r => matchMonth(r.buy,m) && (r.buy || r.cost != null));
    const stock = data.filter(r => !r.sold);
    const missing = data.filter(r => r.missing.length);
    return [sales,buys,stock,missing];
  }
  const icons = [
    "M3 18 10 11 14 15 21 6M14 6H21V13",
    "M3 8h18l-2 13H5ZM8 10V6a4 4 0 0 1 8 0v4",
    "M12 2v20M17 6H9a3 3 0 0 0 0 6h6a3 3 0 0 1 0 6H6",
    "M3 7 12 2 21 7V17L12 22 3 17ZM3 7 12 12 21 7M12 12V22M7 5 16 10"
  ];
  function overview() {
    $("month").value = period;
    $("today").setAttribute("aria-pressed",String(period === currentMonth()));
    $("all").setAttribute("aria-pressed",String(!period));
    lists = groups(period);
    const [sales,buys,stock,missing] = lists;
    const known = sales.filter(r=>r.profit != null);
    const revenue = sum(sales,"actual"), profit = sum(known,"profit"), base = sum(known,"actual");
    const rate = base ? (profit/base*100).toFixed(1)+"%" : "—";
    const nSales = sales.filter(r=>r.actual!=null).length;
    const nBuys = buys.filter(r=>r.cost!=null).length;
    const metrics = [
      ["실제 매출",money(revenue),`판매 ${sales.length}건 · 금액 입력 ${nSales}건`,0],
      ["매입액",money(sum(buys,"cost")),`매입 ${buys.length}건 · 금액 입력 ${nBuys}건`,1],
      ["판매이익",known.length ? money(profit) : "—",`이익률 ${rate} · ${known.length}건 기준`,0],
      ["판매 예정액",money(sum(stock,"plan")),`전체 재고 ${stock.length}개 · 매입 ${money(sum(stock,"cost"))}`,2]
    ];
    $("cards").innerHTML = metrics.map(([label,value,note,t],i)=>`<button class="metric" data-tab="${t}"><span class="line">${label}<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${icons[i]}"/></svg></span><b>${value}</b><small>${note}</small></button>`).join("");
    $("coverage").textContent = `판매 ${sales.length}건 중 ${known.length}건 계산`;
    $("breakdown").innerHTML = [
      ["네고 할인액 · 조회 기간",money(sum(sales,"discount"))],
      ["이익 계산 대상 매출",money(base)],
      ["판매 상품 원가","− "+money(sum(known,"cost"))],
      ["수수료·배송비","− "+money(sum(known,"fee"))],
      ["판매이익",known.length ? money(profit) : "—"]
    ].map(([k,v])=>`<div class="line"><span>${k}</span><b>${v}</b></div>`).join("");
    const undated = data.filter(r=>!r.buy && r.cost!=null);
    $("notice").innerHTML = missing.length ? `<button data-tab="3">전체 상품 중 ${missing.length}개에 입력할 항목이 있습니다. ${undated.length ? "매입일 미입력 "+money(sum(undated,"cost"))+"은 월별 매입액에서 제외됩니다. " : ""}확인하기 →</button>` : "";
    chart();
  }
  function chart() {
    const months = Array.from({length:6},(_,i)=>shift(period || currentMonth(),i-5));
    const values = months.map(m=>{
      const [sales,buys] = groups(m);
      return [sum(sales,"actual"),sum(buys,"cost")];
    });
    const max = Math.max(0,...values.flat()), unit = max>=40000?10000:1;
    const step = Math.max(1,Math.ceil(max/(4*unit)));
    const ticks = Array.from({length:5},(_,i)=>`<div class="axis" style="bottom:${25*i}%"><span>${max ? (step*i).toLocaleString("ko-KR") + (unit===10000 && i?"만":"") : i===0?"0":""}</span></div>`).join("");
    const labels = months.map((m,i)=>`${m.replace("-","년 ")}월　매출 ${money(values[i][0])} · 매입 ${money(values[i][1])}`);
    $("plot").innerHTML = ticks+'<div class="series">'+months.map((m,i)=>`<button class="pair" data-period="${m}" aria-label="${labels[i]}" aria-pressed="${period===m}">${values[i].map(n=>`<i style="height:${n ? Math.max(1,n/(step*4*unit)*100) : 0}%"></i>`).join("")}<span class="tick">${Number(m.slice(5))}월</span></button>`).join("")+"</div>";
    $("hover").textContent = max ? labels[5] : "최근 6개월의 매출·매입 기록이 없습니다.";
    $("plot").querySelectorAll(".pair").forEach((b,i)=>{
      b.onfocus = b.onmouseenter = () => $("hover").textContent = labels[i];
      b.onclick = () => chooseMonth(months[i]);
    });
  }
  const display = {
    sale:["판매일",r=>r.sale||"미입력"], buy:["매입일",r=>r.buy||"미입력"],
    vendor:["매입처",r=>r.vendor||"—"], state:["상태",r=>r.sold?"판매완료":"판매중"],
    plan:["예정가",r=>money(r.plan)], cost:["매입가",r=>moneyOrBlank(r.cost)],
    actual:["실제 판매가",r=>moneyOrBlank(r.actual)], fee:["비용",r=>money(r.fee)],
    discount:["네고",r=>moneyOrBlank(r.discount)], profit:["판매이익",r=>r.profit==null?"—":money(r.profit)],
    missing:["입력 필요",r=>r.missing.join(" · ")]
  };
  const columns = [["sale","actual","discount","cost","fee","profit"],["buy","vendor","cost","plan","state"],["buy","vendor","cost","plan"],["state","buy","cost","missing"]];
  function table() {
    $("tabs").innerHTML = entries.map((name,i)=>`<button data-tab="${i}" aria-pressed="${tab===i}">${name} ${lists[i].length}</button>`).join("");
    const normalize = s=>s.toLowerCase().replace(/\s/g,"");
    const q = normalize($("search").value);
    const date = tab===0?"sale":"buy";
    shown = lists[tab].filter(r=>normalize([r.name,r.code,r.vendor].join(" ")).includes(q)).sort((a,b)=>b[date].localeCompare(a[date]) || String(b.p.id).localeCompare(String(a.p.id),"ko",{numeric:true}));
    const pages = Math.max(1,Math.ceil(shown.length/size));
    page = Math.min(page,pages);
    const cols = columns[tab];
    const range = tab<2 ? (period || "전체 기간")+" · "+(tab?"매입일":"판매일")+" 기준" : (tab===2?"전체 판매중 상품":"전체 기간 · 미입력 상품");
    $("scope").textContent = range+" · "+shown.length+"건"+(tab<3?" · "+["실매출 ","매입액 ","예정액 "][tab]+money(sum(shown,["actual","cost","plan"][tab])):"");
    $("columns").innerHTML = "<tr><th>상품명 / 품번</th>"+cols.map(c=>"<th>"+display[c][0]+"</th>").join("")+"<th>관리</th></tr>";
    const start = (page-1)*size;
    $("rows").innerHTML = shown.slice(start,start+size).map((r,i)=>`<tr><td>${esc(r.name)}<small>${esc(r.code || "품번 없음")}${r.p.size ? " · "+esc(r.p.size) : ""}</small></td>${cols.map(c=>`<td data-label="${display[c][0]}" class="${c==="profit" && r.profit<0?"negative":""}">${esc(display[c][1](r))}</td>`).join("")}<td><button data-edit="${start+i}">수정</button> ${!r.sold?`<button class="primary" data-sale="${start+i}">판매완료</button>`:""}</td></tr>`).join("");
    $("empty").hidden = shown.length>0;
    $("empty").textContent = q?"검색 결과가 없습니다.":!data.length?"저장한 상품이 없습니다. 판매글 작성에서 상품을 먼저 저장해 주세요.":tab===3?"미입력 상품이 없습니다.":tab===1?"해당 기간의 매입 기록이 없습니다. 입력 필요에서 매입일을 확인하세요.":"해당하는 상품이 없습니다.";
    $("back").disabled = page===1;
    $("more").disabled = page===pages;
    $("download").disabled = !shown.length;
    $("page").textContent = page+" / "+pages;
  }
  function render() { overview(); table(); }
  function chooseMonth(m) {
    auto = m===currentMonth();
    period = m; page = 1;
    if(tab>=2) tab=0;
    render();
  }
  async function refresh() {
    if (saving) return;
    const rev = ++generation;
    try {
      await cloud.ready();
      if (rev!==generation) return;
      const id = account();
      if (id !== owner) {
        $("board").hidden = true;
        document.querySelector("dialog[open]")?.dispatchEvent(new Event("cancel"));
        document.querySelector("dialog[open]")?.close();
        data = []; shown = []; $("search").value = "";
      }
      const products = id===null ? JSON.parse(localStorage.getItem(localKey)||"[]") : await cloud.listSaved({summary:true});
      if (rev!==generation || id!==account()) return;
      data = products.map(row);
      owner = id;
      render();
      $("board").hidden = false;
      $("cloudStatus").textContent = id ? cloud.user.email+" · 클라우드 연결됨" : "이 브라우저에 저장된 상품";
      msg("");
    } catch (error) {
      if(rev===generation) msg("조회에 실패했습니다. "+error.message,true);
    }
  }
  async function edit(r, sale) {
    if (saving || !r || account()!==owner) return;
    if (sale && r.sold) return;
    const id = owner;
    const f = await F.edit(r.p,sale);
    if (!f || account()!==id || saving) return;
    saving = true;
    ++generation;
    $("rows").querySelectorAll("button").forEach(b=>b.disabled=true);
    msg("저장 중…");
    try {
      const patch = {__finance:f};
      if (sale || (r.sold && f.date!==r.sale)) {
        patch.__soldAt = new Date(f.date+"T12:00:00+09:00").toISOString();
        patch.__status = "sold";
      }
      const check = m => {
        if (account()!==id || JSON.stringify(m.__finance||{})!==JSON.stringify(F.read(r.p)) || (m.__soldAt||"")!==(measurements(r.p).__soldAt||"")) throw Error("상품이 변경되었습니다. 새로고침 후 다시 확인해 주세요.");
        return patch;
      };
      let updated;
      if (id!==null) {
        updated = await cloud.updateSavedMetadata(r.p.id,check);
        if(!updated || Object.keys(f).some(k=>F.read(updated)[k]!==f[k])) throw Error("클라우드 저장 결과를 확인하지 못했습니다.");
      } else {
        const list = JSON.parse(localStorage.getItem(localKey)||"[]");
        updated = list.find(p=>String(p.id)===String(r.p.id));
        if(!updated) throw Error("상품을 찾지 못했습니다.");
        const m = measurements(updated);
        updated.measurements = {...m,...check(m)};
        if(patch.__soldAt) updated.soldAt = patch.__soldAt;
        updated.updatedAt = new Date().toISOString();
        localStorage.setItem(localKey,JSON.stringify(list));
      }
      if(account()===id) {
        data = data.map(item=>String(item.p.id)===String(updated.id)?row(updated):item);
        msg(r.name+" 저장 완료");
      }
    } catch(error) { msg("저장 실패 · "+error.message,true); alert(error.message); }
    finally { saving = false; if(account()!==id) refresh(); else render(); }
  }
  $("rows").onclick = e=>{
    const b = e.target.closest("button");
    if(b) edit(shown[Number(b.dataset.edit ?? b.dataset.sale)],b.hasAttribute("data-sale"));
  };
  $("board").addEventListener("click",e=>{
    const b = e.target.closest("[data-tab]");
    if (!b) return;
    tab=Number(b.dataset.tab); page=1; $("search").value=""; table();
    if(!b.closest("#tabs")) document.querySelector(".ledger").scrollIntoView({block:"start"});
  });
  $("download").onclick = () => {
    const quote = v=>{
      const s=String(v??"");
      return '"' + (/^\s*[=+@-]/.test(s) && typeof v!=="number" ? "'" : "") + s.replaceAll('"','""') + '"';
    };
    const rows = [["품번","상품명","상태","매입처","매입일","매입가","예정가","판매일","실제 판매가","네고","수수료·배송비","판매이익"],...shown.map(r=>[r.code,r.name,display.state[1](r),r.vendor,r.buy,r.cost,r.plan,r.sale,r.actual,r.discount,r.sold?r.fee:null,r.profit])];
    const a = document.createElement("a");
    a.href=URL.createObjectURL(new Blob(["\uFEFF",rows.map(r=>r.map(quote).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
    a.download=`셀렉상회_${entries[tab]}_${tab<2 && period || "전체"}.csv`;
    a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  };
  $("search").oninput=()=>{page=1;table()};
  $("back").onclick=()=>{page--;table()};
  $("more").onclick=()=>{page++;table()};
  $("prev").onclick=()=>chooseMonth(shift(period||currentMonth(),-1));
  $("next").onclick=()=>chooseMonth(shift(period||currentMonth(),1));
  $("today").onclick=()=>chooseMonth(currentMonth());
  $("month").onchange=e=>chooseMonth(/^\d{4}-\d\d$/.test(e.target.value)?e.target.value:currentMonth());
  $("all").onclick=()=>chooseMonth("");
  $("refresh").onclick=refresh;
  window.addEventListener("shop-clock",()=>{if(auto && currentMonth()!==period){period=currentMonth();render()}});
  window.addEventListener("pageshow",e=>{if(e.persisted) refresh()});
  window.addEventListener("storage",e=>{if(e.key===localKey && owner===null) refresh()});
  if(!cloud) { msg("클라우드 연결을 확인한 후 페이지를 다시 열어 주세요.",true); return; }
  cloud.bindAuth(refresh);
  refresh();
})();
