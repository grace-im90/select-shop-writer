(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const F = window.SelectFinance, cloud = window.SelectCloud, ledger = window.ShopLedger;
  const {money, esc, amount, currentMonth} = F;
  const localKey = "select-saved-products";
  const entries = ["매출", "매입", "재고", "입력 필요", "지출", "정산"];
  const size = 25;
  let period = currentMonth(), auto = true, tab = 0, page = 1;
  let products = [], saleEvents = [], operating = [], lists = [], shown = [];
  let owner, generation = 0, saving = false, expenseEdit;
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
  const today = () => F.today ? F.today() : F.dateKey(new Date());
  function measurements(p) {
    const v = p.measurements;
    return typeof v === "string" ? JSON.parse(v) || {} : v || {};
  }
  const states = {pending:"입금 대기",paid:"입금 완료"};
  function row(p, event = null, refund = false) {
    const m = measurements(p), f = event ? event.finance : F.read(p);
    const historical = !!event, pending = m.__kind==="purchase";
    const sold = historical || (!pending && F.sold(p));
    const sale = refund ? event.date : historical ? f.date || "" : sold ? F.dateKey(F.soldAt(p)) : "";
    const buy = f.purchaseDate || "";
    const plan = pending ? null : historical ? amount(f.planned) : F.planned(p);
    const signed = n => n==null || !refund ? n : -n;
    const actual = sold ? signed(amount(f.actual)) : null;
    const cost = signed(amount(f.cost));
    const fee = sold ? signed(amount(f.fee)) : null;
    const profit = actual == null || cost == null ? null : actual-cost-(fee ?? 0);
    const discount = actual == null || plan == null ? null : signed(Math.max(0,plan-Math.abs(actual)));
    const name = [p.brand,p.name].filter(Boolean).join(" ") || "이름 없는 상품";
    const code = m.__productCode || p.code || "";
    const channel = f.channel || "미입력", payment=f.payment || "미입력";
    const settlement = f.settlement || "", settledDate=f.settledDate || "";
    const net = actual==null ? null : actual-(fee ?? 0);
    const missing = [cost == null && "매입가", !buy && "매입일", sold && actual == null && "판매가",
      sold && !sale && "판매일", sold && fee==null && "수수료·배송비",sold && !f.channel && "판매처",
      sold && !f.payment && "결제수단",sold && !settlement && "정산 상태",sold && settlement==="paid" && !settledDate && "입금일"].filter(Boolean);
    return {p, name, code, sold, sale, buy, plan, actual, cost, profit, fee, discount, missing,
      vendor:f.vendor || "", note:f.purchaseNote || "", payment, channel, settlement, settledDate, net,
      historical, pending, refund, reason:event?.reason || ""};
  }
  function rebuild(rows) {
    const items = [], events = [], costs = [];
    for (const p of rows) {
      const m = measurements(p);
      if (m.__deletedAt) continue;
      if (m.__kind==="expense") {
        const e = m.__expense || {};
        costs.push({p, expense:true, date:e.date || "", category:e.category || "기타", memo:e.memo || "", amount:amount(e.amount)});
        continue;
      }
      const r = row(p);
      items.push(r);
      if (r.sold) events.push(r);
      for (const event of m.__returns || []) {
        if (event.finance) events.push(row(p,event),row(p,event,true));
      }
    }
    products=items; saleEvents=events; operating=costs;
  }
  function settlements(m, filter) {
    return products.filter(r=>{
      if (!r.sold) return false;
      if (filter==="paid") return r.settlement==="paid" && !!r.settledDate && matchMonth(r.settledDate,m);
      if (filter==="pending") return r.settlement==="pending";
      if (filter==="unknown") return !r.settlement || (r.settlement==="paid" && !r.settledDate);
      return matchMonth(r.sale,m);
    });
  }
  function groups(m) {
    const sales = saleEvents.filter(r => matchMonth(r.sale,m));
    const buys = products.filter(r => matchMonth(r.buy,m) && (r.buy || r.cost != null));
    const stock = products.filter(r => !r.sold && !r.pending);
    const missing = products.filter(r => r.missing.length);
    const costs = operating.filter(r => matchMonth(r.date,m));
    return [sales,buys,stock,missing,costs,settlements(m,$("settlement").value)];
  }
  const icons = [
    "M3 18 10 11 14 15 21 6M14 6H21V13",
    "M3 8h18l-2 13H5ZM8 10V6a4 4 0 0 1 8 0v4",
    "M3 5l5 14 4-11 4 11 5-14M2 10h20",
    "M3 7 12 2 21 7V17L12 22 3 17ZM3 7 12 12 21 7M12 12V22M7 5 16 10"
  ];
  function grouped(list, key, value) {
    const byKey = new Map();
    for (const r of list) {
      const group = byKey.get(r[key]) ?? {name:r[key],count:0,total:0};
      group.count++; group.total+=r[value] ?? 0;
      byKey.set(r[key],group);
    }
    return [...byKey.values()].sort((a,b)=>b.total-a.total);
  }
  function insights(sales,costs) {
    const paid=settlements(period,"paid"), pending=settlements(period,"pending"), unknown=settlements(period,"unknown");
    const channelRows = grouped(sales,"channel","actual");
    $("channels").innerHTML = channelRows.map(g=>`<button data-tab="0" data-channel="${esc(g.name)}"><span>${esc(g.name)} <small>${g.count}건</small></span><b>${money(g.total)}</b></button>`).join("") || "<p>조회 기간에 판매 기록이 없습니다.</p>";
    $("settlements").innerHTML = [["pending","입금 대기 · 전체",pending],["paid","입금 완료 · 조회 기간",paid],["unknown","상태·입금일 미입력 · 전체",unknown]].map(([key,label,rows])=>
      `<button data-tab="5" data-filter="${key}"><span>${label} <small>${rows.length}건</small></span><b>${money(sum(rows,"net"))}</b></button>`).join("")+
      "<small>실제 판매가에서 수수료·배송비를 뺀 추정액입니다. 판매가 미입력 건은 금액에서 제외됩니다.</small>";
    $("expenses").innerHTML = `<button data-tab="4"><span>지출 합계 <small>${costs.length}건</small></span><b>${money(sum(costs,"amount"))}</b></button>`+
      grouped(costs,"category","amount").map(g=>`<button data-tab="4" data-category="${esc(g.name)}"><span>${esc(g.name)} <small>${g.count}건</small></span><b>${money(g.total)}</b></button>`).join("");
  }
  function overview() {
    $("month").value = period;
    $("today").setAttribute("aria-pressed",String(period === currentMonth()));
    $("all").setAttribute("aria-pressed",String(!period));
    lists = groups(period);
    const [sales,buys,stock,missing,costs] = lists;
    const known = sales.filter(r=>r.profit != null);
    const revenue = sum(sales,"actual"), profit = sum(known,"profit"), base = sum(known,"actual");
    const rate = base>0 ? (profit/base*100).toFixed(1)+"%" : "—";
    const nBuys = buys.filter(r=>r.cost!=null).length;
    const returns = sales.filter(r=>r.refund);
    const lackingFee = sales.filter(r=>r.fee==null).length;
    const lackingPrice = sales.filter(r=>r.actual==null).length;
    const partial = sales.length!==known.length || lackingFee>0;
    const metrics = [
      ["실제 매출",money(revenue),`판매 ${sales.length-returns.length}건 · 반품 ${returns.length}건${lackingPrice?" · 금액 누락 "+lackingPrice+"건":""}`,0],
      ["매입액",money(sum(buys,"cost")),`매입 ${buys.length}건 · 임시 ${buys.filter(r=>r.pending).length}건${nBuys!==buys.length?" · 금액 누락 "+(buys.length-nBuys)+"건":""}`,1],
      [partial?"판매이익 · 잠정":"판매이익",known.length ? money(profit) : "—",`이익률 ${rate} · ${known.length}/${sales.length}건 기준`,0],
      ["판매 예정액",money(sum(stock,"plan")),`전체 판매중 ${stock.length}개 · 매입 ${money(sum(stock,"cost"))}`,2]
    ];
    $("cards").innerHTML = metrics.map(([label,value,note,t],i)=>`<button class="metric" data-tab="${t}"><span class="line">${label}<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${icons[i]}"/></svg></span><b>${value}</b><small>${note}</small></button>`).join("");
    $("coverage").textContent = `거래 ${sales.length}건 중 ${known.length}건 계산`;
    $("salesInfo").innerHTML = [["환불액",money(Math.abs(sum(returns,"actual")))],["네고 할인 순액",money(sum(sales,"discount"))],["전체 수수료·배송비",money(sum(sales,"fee"))]]
      .map(([k,v])=>`<div><small>${k}</small><b>${v}</b></div>`).join("");
    const expenses = sum(costs,"amount");
    const net = sales.length && !known.length ? null : profit-expenses;
    $("breakdown").innerHTML = [
      ["이익 계산 대상 매출",money(base)],
      ["판매 상품 원가",money(-sum(known,"cost"))],
      ["계산 대상 수수료·배송비",money(-sum(known,"fee"))],
      ["판매이익",known.length ? money(profit) : "—"],
      ["운영 지출",money(-expenses)],
      [partial?"영업이익 · 잠정":"영업이익",net==null?"—":money(net)]
    ].map(([k,v])=>`<div class="line"><span>${k}</span><b class="${v.startsWith("-")?"negative":""}">${v}</b></div>`).join("");
    $("provisional").textContent = [sales.length!==known.length && `판매가·원가 미입력 ${sales.length-known.length}건은 이익에서 제외합니다.`,
      lackingFee && `비용 미입력 ${lackingFee}건은 0원으로 계산합니다.`].filter(Boolean).join(" ");
    const undated = products.filter(r=>!r.buy && r.cost!=null);
    const waiting = products.filter(r=>r.pending);
    $("notice").innerHTML = (waiting.length ? `<a href="../purchases/?app=38">촬영 전 매입 ${waiting.length}건 · ${money(sum(waiting,"cost"))} 등록하기 →</a>`:"")+
      (missing.length ? `<button data-tab="3">전체 상품 중 ${missing.length}개에 입력할 항목이 있습니다. ${undated.length ? "매입일 미입력 "+money(sum(undated,"cost"))+"은 월별 매입액에서 제외됩니다. " : ""}확인하기 →</button>` : "");
    insights(sales,costs);
    chart();
  }
  function chart() {
    const months = Array.from({length:6},(_,i)=>shift(period || currentMonth(),i-5));
    const values = months.map(m=>[sum(saleEvents.filter(r=>matchMonth(r.sale,m)),"actual"),sum(products.filter(r=>matchMonth(r.buy,m)),"cost")]);
    const max = Math.max(0,...values.flat()), min = Math.min(0,...values.flat());
    const unit = (max-min)>=40000?10000:1;
    const step = Math.max(1,Math.ceil((max-min)/(4*unit)))*unit;
    const above = Math.ceil(max/step), below = Math.ceil(-min/step), levels = above+below || 4;
    const ticks = Array.from({length:levels+1},(_,i)=>`<div class="axis ${i===below?"baseline":""}" style="bottom:${100*i/levels}%"><span>${max||min ? (step*(i-below)/unit).toLocaleString("ko-KR") + (unit===10000 && i!==below?"만":"") : i===0?"0":""}</span></div>`).join("");
    const labels = months.map((m,i)=>`${m.replace("-","년 ")}월　매출 ${money(values[i][0])} · 매입 ${money(values[i][1])}`);
    $("plot").innerHTML = ticks+'<div class="series">'+months.map((m,i)=>`<button class="pair" data-period="${m}" aria-label="${labels[i]}" aria-pressed="${period===m}">${values[i].map(n=>`<i style="bottom:${100*(below+Math.min(0,n)/step)/levels}%;height:${Math.abs(n)/(step*levels)*100}%"></i>`).join("")}<span class="tick">${Number(m.slice(5))}월</span></button>`).join("")+"</div>";
    $("hover").textContent = max||min ? labels[5] : "최근 6개월의 매출·매입 기록이 없습니다.";
    $("plot").querySelectorAll(".pair").forEach((b,i)=>{
      b.onfocus = b.onmouseenter = () => $("hover").textContent = labels[i];
      b.onclick = () => chooseMonth(months[i]);
    });
  }
  const display = {
    sale:["거래일",r=>r.sale||"미입력"], buy:["매입일",r=>r.buy||"미입력"],
    vendor:["매입처",r=>r.vendor||"—"], state:["상태",r=>r.refund?"반품":r.historical?"판매(반품됨)":r.sold?"판매완료":r.pending?"촬영 전":"판매중"],
    plan:["예정가",r=>r.pending?"—":moneyOrBlank(r.plan)], cost:["매입가",r=>moneyOrBlank(r.cost)],
    actual:["실제 판매가",r=>moneyOrBlank(r.actual)], fee:["비용",r=>moneyOrBlank(r.fee)],
    discount:["네고",r=>moneyOrBlank(r.discount)], profit:["판매이익",r=>r.profit==null?"—":money(r.profit)+(r.fee==null?" (잠정)":"")],
    missing:["입력 필요",r=>r.missing.join(" · ")],
    channel:["판매처",r=>r.channel], payment:["결제수단",r=>r.payment],
    settlement:["정산 상태",r=>states[r.settlement] || "미입력"],
    settledDate:["입금일",r=>r.settledDate || "—"], net:["예상 정산액",r=>r.net==null?"—":money(r.net)+(r.fee==null?" (잠정)":"")],
    date:["지출일",r=>r.date], amount:["금액",r=>money(r.amount)]
  };
  const columns = [["sale","channel","actual","discount","cost","fee","profit"],["buy","vendor","cost","plan","state"],["buy","vendor","cost","plan"],["state","buy","cost","missing"],["date","amount"],["sale","channel","payment","settlement","settledDate","net"]];
  function actions(r,i) {
    if (r.expense) return `<button data-expense="${i}">수정</button> <button data-trash="${i}">휴지통</button>`;
    if (r.historical) return "<small>확정 이력</small>";
    if (r.pending) {
      const id = encodeURIComponent(r.p.id), user = encodeURIComponent(owner ?? "local");
      return `<a class="action" href="../purchases/?app=38&edit=${id}&owner=${user}">수정</a> <a class="action primary" href="../?app=38&purchase=${id}&owner=${user}">상품 등록</a>`;
    }
    return `<button data-edit="${i}">${tab===5?"정산 수정":"수정"}</button> ${!r.sold?`<button class="primary" data-sale="${i}">판매완료</button>`:""}`;
  }
  function table() {
    const filter = $("settlement").value;
    lists[5]=settlements(period,filter);
    $("tabs").innerHTML = entries.map((name,i)=>`<button data-tab="${i}" aria-pressed="${tab===i}">${name} ${lists[i].length}</button>`).join("");
    $("settlement").hidden = tab!==5;
    const picker=$("channel"), selected=picker.value;
    picker.hidden = tab!==0 && tab!==5;
    const channels = [...new Set(lists[tab].map(r=>r.channel).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ko"));
    picker.innerHTML='<option value="">전체 판매처</option>'+channels.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join("");
    if (channels.includes(selected)) picker.value=selected;
    const normalize = s=>s.toLowerCase().replace(/\s/g,"");
    $("search").placeholder = tab===4?"분류, 메모 검색":"상품명, 품번, 매입처 검색";
    const q = normalize($("search").value);
    const date = tab===4?"date":tab===5 && filter==="paid"?"settledDate":tab===0 || tab===5?"sale":"buy";
    shown = lists[tab].filter(r=>(picker.hidden || !picker.value || r.channel===picker.value) &&
      normalize([r.name,r.code,r.vendor,r.note,r.category,r.memo,r.reason].join(" ")).includes(q))
      .sort((a,b)=>b[date].localeCompare(a[date]) || String(b.p.id).localeCompare(String(a.p.id),"ko",{numeric:true}));
    const pages = Math.max(1,Math.ceil(shown.length/size));
    page = Math.min(page,pages);
    const cols = columns[tab];
    const monthly = period || "전체 기간";
    const range = [monthly+" · 판매일 및 반품일 기준",monthly+" · 매입일 기준","전체 판매중 상품","전체 기간 · 미입력 상품",monthly+" · 지출일 기준",
      {paid:monthly+" · 입금일 기준",pending:"전체 기간 · 입금 대기",unknown:"전체 기간 · 상태 또는 입금일 미입력",all:monthly+" · 판매일 기준"}[filter]][tab];
    const total = ["actual","cost","plan",null,"amount","net"][tab];
    const amountLabel = ["실매출","매입액","예정액","","운영 지출","예상 정산액"][tab];
    $("scope").textContent = range+" · "+shown.length+"건"+(total?" · "+amountLabel+" "+money(sum(shown,total)):"");
    $("columns").innerHTML = "<tr><th>"+(tab===4?"분류 / 메모":"상품명 / 품번")+"</th>"+cols.map(c=>"<th>"+display[c][0]+"</th>").join("")+"<th>관리</th></tr>";
    const start = (page-1)*size;
    $("rows").innerHTML = shown.slice(start,start+size).map((r,i)=>{
      const subtitle = r.expense ? r.memo : [r.code || "품번 없음", r.p.size, r.historical && display.state[1](r), r.reason].filter(Boolean).join(" · ");
      return `<tr><td>${esc(r.expense ? r.category : r.name)}<small>${esc(subtitle)}</small></td>${cols.map(c=>`<td data-label="${display[c][0]}" class="${r[c]<0?"negative":""}">${esc(display[c][1](r))}</td>`).join("")}<td>${actions(r,start+i)}</td></tr>`;
    }).join("");
    $("empty").hidden = shown.length>0;
    $("empty").textContent = q?"검색 결과가 없습니다.":["해당 기간에 판매 기록이 없습니다.","해당 기간의 매입 기록이 없습니다. 입력 필요에서 매입일을 확인하세요.","판매중 상품이 없습니다.","미입력 상품이 없습니다.","해당 기간에 등록한 지출이 없습니다.","해당 조건의 정산 기록이 없습니다."][tab];
    $("back").disabled = page===1;
    $("more").disabled = page===pages;
    $("download").disabled = !shown.length;
    $("page").textContent = page+" / "+pages;
  }
  function render() { overview(); table(); }
  function chooseMonth(m) {
    auto = m===currentMonth();
    period = m; page = 1;
    if(tab===2 || tab===3) tab=0;
    if(tab===5 && ["pending","unknown"].includes($("settlement").value)) $("settlement").value="all";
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
        rebuild([]); shown = []; $("search").value = "";
      }
      const rows = await ledger.list({view:"finance"});
      if (rev!==generation || id!==account()) return;
      rebuild(rows);
      owner = id;
      render();
      $("board").hidden = false;
      $("cloudStatus").textContent = id ? cloud.user.email+" · 클라우드 연결됨" : "이 브라우저에 저장된 상품";
      msg("");
    } catch (error) {
      if(rev===generation) {
        $("cloudStatus").textContent = "불러오기 실패 · 새로고침 필요";
        msg("조회에 실패했습니다. "+error.message,true);
      }
    }
  }
  function busy(value) {
    saving=value;
    if (value) ++generation;
    $("rows").querySelectorAll("button").forEach(b=>b.disabled=value);
    ["saveExpense","cancelExpense","addExpense","refresh"].forEach(id=>$(id).disabled=value);
    if(value) msg("저장 중…");
  }
  function replaceRow(p, updated) {
    const rows = [...products,...operating].map(r=>r.p).filter(row=>!p || String(row.id)!==String(p.id));
    if (updated) rows.push(updated);
    rebuild(rows);
  }
  async function edit(r, sale) {
    if (saving || !r || account()!==owner || r.historical || r.pending || r.expense) return;
    if (sale && r.sold) return;
    const id = owner;
    const f = await F.edit(r.p,sale);
    if (!f || account()!==id || saving) return;
    busy(true);
    try {
      const patch = {__finance:f};
      if (sale || (r.sold && f.date!==r.sale)) {
        patch.__soldAt = new Date(f.date+"T12:00:00+09:00").toISOString();
        patch.__status = "sold";
      }
      const updated=await ledger.patch(r.p,patch);
      if(!updated || Object.keys(f).some(k=>F.read(updated)[k]!==f[k])) throw Error("금액 저장 결과를 확인하지 못했습니다. 새로고침 후 확인해 주세요.");
      if(account()===id) {
        replaceRow(r.p,updated);
        msg(r.name+" 저장 완료");
      }
    } catch(error) { msg("저장 실패 · "+error.message,true); alert(error.message); }
    finally { busy(false); if(account()!==id) refresh(); else render(); }
  }
  function expenseDialog(r) {
    if (saving || account()!==owner) return;
    expenseEdit={row:r,owner};
    $("expenseTitle").textContent=r?"지출 수정":"지출 등록";
    $("expenseDate").max=today();
    $("expenseDate").value=r?.date || today();
    $("expenseCategory").value=r?.category || "매장 운영비";
    $("expenseAmount").value=r?.amount ?? "";
    $("expenseMemo").value=r?.memo || "";
    $("expenseError").textContent="";
    $("expenseDialog").showModal();
  }
  $("addExpense").onclick=()=>expenseDialog(null);
  $("cancelExpense").onclick=()=>$("expenseDialog").close();
  $("expenseDialog").oncancel=e=>{if (saving) e.preventDefault()};
  $("expenseForm").onsubmit=async e=>{
    e.preventDefault();
    if (!expenseEdit || saving || account()!==expenseEdit.owner) return;
    const {row:r,owner:id}=expenseEdit;
    const expense={date:$("expenseDate").value,category:$("expenseCategory").value,amount:Number($("expenseAmount").value),memo:$("expenseMemo").value.trim()};
    if(!Number.isSafeInteger(expense.amount) || expense.amount<=0 || !expense.date || !expense.category) {
      $("expenseError").textContent="날짜와 분류, 1원 이상의 정수 금액을 입력하세요.";
      return;
    }
    busy(true);
    try {
      const name = expense.category+(expense.memo ? " · "+expense.memo : "");
      const updated = r ? await ledger.patch(r.p,{__expense:expense},{name}) : await ledger.create({
        name, price:0, brand:"", productType:"지출", size:"", condition:"", description:"",
        measurements:{__kind:"expense",__expense:expense}
      });
      $("expenseDialog").close();
      if (id===account()) {
        replaceRow(r?.p,updated);
        if (period) chooseMonth(expense.date.slice(0,7));
        tab=4; page=1; $("search").value="";
        msg(name+" · "+money(expense.amount)+" 저장 완료");
      }
    } catch(error) {
      $("expenseError").textContent=error.message || "지출을 저장하지 못했습니다.";
      msg($("expenseError").textContent,true);
    } finally { busy(false); if (id!==account()) refresh(); else render(); }
  };
  async function trashExpense(r) {
    if (saving || account()!==owner || !r?.expense) return;
    if (!confirm(r.date+" · "+r.category+" "+money(r.amount)+" 지출을 휴지통으로 이동할까요?")) return;
    const id=owner;
    busy(true);
    try {
      await ledger.trash(r.p);
      if(id===account()) { replaceRow(r.p,null); msg("지출을 휴지통으로 이동했습니다. 기록·백업에서 복구할 수 있습니다."); }
    } catch(error) { msg("휴지통 이동 실패 · "+error.message,true); alert(error.message); }
    finally { busy(false); if(id!==account()) refresh(); else render(); }
  }
  $("rows").onclick = e=>{
    const b = e.target.closest("button");
    if(!b || saving) return;
    if(b.hasAttribute("data-expense")) return expenseDialog(shown[Number(b.dataset.expense)]);
    if(b.hasAttribute("data-trash")) return trashExpense(shown[Number(b.dataset.trash)]);
    edit(shown[Number(b.dataset.edit ?? b.dataset.sale)],b.hasAttribute("data-sale"));
  };
  $("board").addEventListener("click",e=>{
    const b = e.target.closest("[data-tab]");
    if (!b) return;
    tab=Number(b.dataset.tab); page=1;
    $("search").value=b.dataset.category || "";
    $("channel").value="";
    if (tab===5) $("settlement").value=b.dataset.filter || $("settlement").value;
    table();
    if (b.dataset.channel) { $("channel").value=b.dataset.channel; table(); }
    if(!b.closest("#tabs")) document.querySelector(".ledger").scrollIntoView?.({block:"start"});
  });
  $("download").onclick = () => {
    const quote = v=>{
      const s=String(v??"");
      return '"' + (/^\s*[=+@-]/.test(s) && typeof v!=="number" ? "'" : "") + s.replaceAll('"','""') + '"';
    };
    const rows = tab===4 ? [["지출일","분류","금액","메모"],...shown.map(r=>[r.date,r.category,r.amount,r.memo])] :
      [["품번","상품명","상태","매입처","매입일","매입가","예정가","판매·반품일","실제 판매가","네고","수수료·배송비","판매이익","판매처","결제수단","정산 상태","입금일","예상 정산액","매입 메모","반품 사유","이익 계산"],
       ...shown.map(r=>[r.code,r.name,display.state[1](r),r.vendor,r.buy,r.cost,r.plan,r.sale,r.actual,r.discount,r.fee,r.profit,
        r.sold?r.channel:"",r.sold?r.payment:"",r.sold&&!r.historical?display.settlement[1](r):"",r.historical?"":r.settledDate,r.historical?"":r.net,r.note,r.reason,
        !r.sold?"":r.profit==null?"미집계":r.fee==null?"잠정":"계산 완료"])];
    const a = document.createElement("a");
    a.href=URL.createObjectURL(new Blob(["\uFEFF",rows.map(r=>r.map(quote).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
    const byMonth=tab===0 || tab===1 || tab===4 || (tab===5 && ["paid","all"].includes($("settlement").value));
    a.download=`셀렉상회_${entries[tab]}_${byMonth && period || "전체"}.csv`;
    a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  };
  $("settlement").onchange=$("channel").onchange=$("search").oninput=()=>{page=1;table()};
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
  document.addEventListener("visibilitychange",()=>{if(!document.hidden&&cloud?.user)refresh()});
  if(!cloud||!ledger) { msg("클라우드 연결을 확인한 후 페이지를 다시 열어 주세요.",true); return; }
  cloud.bindAuth(refresh);
  refresh();
})();
