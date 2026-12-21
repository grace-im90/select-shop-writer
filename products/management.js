(function () {
  if (!/\/products\/?$/.test(location.pathname)) return;
  if (window.__selectProductManagementLoaded) return;
  window.__selectProductManagementLoaded = true;

  const FILTER_KEY = "select-products-upload-filter";
  const filters = [
    ["all", "전체"],
    ["todo", "온라인 미업로드"],
    ["partial", "일부 업로드"],
    ["done", "업로드 완료"],
    ["carrotMissing", "당근 미업로드"],
    ["bunjangMissing", "번개 미업로드"],
    ["fruitsMissing", "후르츠 미업로드"],
    ["noImage", "사진 없음"]
  ];
  let activeFilter = localStorage.getItem(FILTER_KEY) || "all";
  if (!filters.some(([key]) => key === activeFilter)) activeFilter = "all";
  let pendingImageId = null;
  let imageModalId = null;
  let imageModalPreviousFocus = null;
  let enhancing = false;
  let savingCodes = false;
  const pendingCodeSaves = new Map();
  const failedCodeIds = new Set();
  const pendingImageLoads = new Set();
  const imageCache = new Map();
  const imageQueue = new Map();
  const imagePresence = new Map();
  let activeImageBatches = 0;
  let imageOwner = "";
  let imageGeneration = 0;
  let imageObserver = null;
  let presenceRequest = null;
  let presenceReady = false;
  const failedImageIds = new Set();

  function safeEsc(value) {
    if (typeof esc === "function") return esc(value);
    return String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    }[char]));
  }

  function safeMeasurements(product) {
    if (typeof measurementsOf === "function") return measurementsOf(product);
    const value = product?.measurements;
    if (!value) return {};
    if (typeof value === "string") {
      try { return JSON.parse(value) || {}; } catch (_error) { return {}; }
    }
    return typeof value === "object" ? value : {};
  }

  function safeUploadState(product) {
    if (typeof uploadState === "function") return uploadState(product);
    const measurements = safeMeasurements(product);
    let source = product?.uploadSites ?? measurements.__uploadSites ?? {};
    if (typeof source === "string") {
      try { source = JSON.parse(source); } catch (_error) { source = {}; }
    }
    const sites = [["carrot", "당근"], ["bunjang", "번개장터"], ["fruits", "후르츠"]];
    return Object.fromEntries(sites.map(([key, label]) => [
      key,
      Array.isArray(source) ? source.includes(key) || source.includes(label) : Boolean(source?.[key] || source?.[label])
    ]));
  }

  function uploadCount(product) {
    return Object.values(safeUploadState(product)).filter(Boolean).length;
  }

  function productImage(product) {
    if (safeMeasurements(product).__productImageDeletedAt) return null;
    const direct = window.SelectCloud?.productImage?.(product);
    if (direct) return direct;
    let source = safeMeasurements(product).__productImage ?? product?.productImage ?? safeMeasurements(product).__draft?.productImage;
    if (typeof source === "string" && source.trim().startsWith("{")) {
      try { source = JSON.parse(source); } catch (_error) { source = null; }
    }
    if (typeof source === "string" && source.trim()) return { src: source };
    if (source && typeof source === "object" && source.src) return source;
    return imageCache.get(String(product?.id))?.image || null;
  }

  function imageKnown(product) {
    const id = String(product.id);
    return imagePresence.has(id) || imageCache.has(id) || !window.SelectCloud?.user;
  }

  function hasProductImage(product) {
    return Boolean(productImage(product)) || imagePresence.get(String(product.id)) === true;
  }

  function productCode(product) {
    return String(product?.code ?? safeMeasurements(product).__productCode ?? "").trim();
  }

  function withProductCode(product, code) {
    const measurements = { ...safeMeasurements(product), __productCode: code };
    return { ...product, code, measurements };
  }

  function allocateProductCode(used) {
    return SelectCloud.nextProductCode([...used]);
  }

  function activeSavedProducts() {
    try {
      return saved.filter(product => !isSold(product));
    } catch (_error) {
      return [];
    }
  }

  function matchesFilter(product, key = activeFilter) {
    if(key==="all")return true;
    if(key==="noImage")return imageKnown(product)&&!hasProductImage(product);
    const state=safeUploadState(product);
    const count=Object.values(state).filter(Boolean).length;
    if (key === "todo") return count === 0;
    if (key === "partial") return count > 0 && count < 3;
    if (key === "done") return count === 3;
    if (key === "carrotMissing") return !state.carrot;
    if (key === "bunjangMissing") return !state.bunjang;
    if (key === "fruitsMissing") return !state.fruits;
    return true;
  }

  function statusInfo(product) {
    const count = uploadCount(product);
    if (count === 3) return ["done", "업로드 완료", "3/3"];
    if (count > 0) return ["partial", "일부 업로드", `${count}/3`];
    return ["todo", "온라인 대기", "0/3"];
  }

  function ensureStyles() {
    if (document.getElementById("productManagementStyle")) return;
    const style = document.createElement("style");
    style.id = "productManagementStyle";
    style.textContent = [
      ".status-filters{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:0 14px 14px;border-bottom:1px solid #dfe5ed;background:#fff}",
      ".status-filters button{height:31px;padding:0 10px;border:1px solid #d6dee8;border-radius:8px;background:#fff;color:#526075;font-size:9px;font-weight:800}",
      ".status-filters button.on{border-color:#356ae6;background:#eaf1ff;color:#356ae6}",
      ".product-shot-cell{min-width:104px}",
      ".product-code-cell{min-width:54px;color:#356ae6;font-weight:850}",
      ".product-code-copy{border:0;background:transparent;color:inherit;font:inherit;font-weight:inherit;padding:4px;cursor:pointer}",
      ".product-shot{display:flex;align-items:center;gap:7px}",
      ".shot-thumb{width:44px;height:56px;overflow:hidden;border:1px solid #d6dee8;border-radius:8px;background:#f4f7fb;padding:0}",
      ".shot-thumb img{display:block;width:100%;height:100%;object-fit:cover}",
      ".shot-loading{display:flex;align-items:center;justify-content:center;width:44px;height:56px;border:1px solid #d6dee8;border-radius:8px;background:#f4f7fb;color:#8a95a5;font-size:8px}",
      ".shot-add{height:31px;padding:0 10px;border:1px dashed #b7c4d8;border-radius:8px;background:#f8faff;color:#526075;font-size:9px;font-weight:800}",
      ".product-image-modal[hidden]{display:none}",
      ".product-image-modal{position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(15,23,42,.76);backdrop-filter:blur(3px)}",
      ".product-image-dialog{width:min(720px,100%);max-height:94vh;display:flex;flex-direction:column;overflow:hidden;border-radius:16px;background:#fff;box-shadow:0 24px 70px rgba(0,0,0,.35)}",
      ".product-image-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px;border-bottom:1px solid #e6ebf2}",
      ".product-image-head strong{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:15px;color:#172033}",
      ".product-image-close{width:36px;height:36px;flex:0 0 36px;border:0;border-radius:9px;background:#f1f4f8;color:#526075;font-size:20px;cursor:pointer}",
      ".product-image-stage{min-height:240px;display:flex;align-items:center;justify-content:center;padding:16px;background:#eef2f7;overflow:auto}",
      ".product-image-stage img{display:block;max-width:100%;max-height:72vh;object-fit:contain;border-radius:10px;background:#fff}",
      ".product-image-actions{display:flex;gap:10px;padding:14px 16px}",
      ".product-image-actions button{min-width:0;flex:1;height:44px;border:0;border-radius:10px;background:#356ae6;color:#fff;font-size:14px;font-weight:800;cursor:pointer}",
      ".product-image-actions button.delete{background:#fff0f0;color:#c33}",
      "body.product-image-modal-open{overflow:hidden}",
      ".product-status{display:flex;flex-direction:column;gap:4px;min-width:82px}",
      ".status-pill{display:inline-flex;align-items:center;justify-content:center;width:max-content;height:25px;padding:0 8px;border-radius:7px;font-size:9px;font-weight:850}",
      ".status-pill.todo{background:#fff7ed;color:#b45309}",
      ".status-pill.partial{background:#eef6ff;color:#2563eb}",
      ".status-pill.done{background:#ecfdf5;color:#05845f}",
      ".product-status small{color:#8a95a5;font-size:8.5px}",
      "@media(max-width:760px){.status-filters{padding:0 10px 11px}.product-shot-cell{min-width:84px}.product-code-cell{min-width:48px}.shot-thumb{width:38px;height:48px}.status-pill{height:23px;padding:0 7px}.product-image-modal{padding:10px}.product-image-dialog{max-height:96vh;border-radius:13px}.product-image-stage{min-height:220px;padding:10px}.product-image-stage img{max-height:74vh}.product-image-actions{padding:12px}.product-image-actions button{height:42px}}"
    ].join("");
    document.head.appendChild(style);
  }

  function ensureImageInput() {
    let input = document.getElementById("productImageInput");
    if (input) return input;
    input = document.createElement("input");
    input.id = "productImageInput";
    input.type = "file";
    input.accept = "image/*";
    input.className = "hidden";
    input.onchange = async () => {
      const file = input.files?.[0];
      const index = saved.findIndex(product => String(product.id) === String(pendingImageId));
      pendingImageId = null;
      input.value = "";
      if (file && Number.isFinite(index) && index >= 0) await updateProductImage(index, file);
    };
    document.body.appendChild(input);
    return input;
  }

  function closeImageModal() {
    const modal = document.getElementById("productImageModal");
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    document.body.classList.remove("product-image-modal-open");
    imageModalId = null;
    imageModalPreviousFocus?.focus?.({ preventScroll: true });
    imageModalPreviousFocus = null;
  }

  function ensureImageModal() {
    let modal = document.getElementById("productImageModal");
    if (modal) return modal;
    modal = document.createElement("div");
    modal.id = "productImageModal";
    modal.className = "product-image-modal";
    modal.hidden = true;
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", "productImageModalTitle");
    modal.innerHTML = [
      '<div class="product-image-dialog">',
      '<div class="product-image-head"><strong id="productImageModalTitle">제품 사진</strong><button type="button" class="product-image-close" data-modal-image-action="close" aria-label="사진 팝업 닫기">×</button></div>',
      '<div class="product-image-stage"><img id="productImageModalPreview" alt="확대된 제품 사진"></div>',
      '<div class="product-image-actions"><button type="button" data-modal-image-action="replace">사진 교체</button><button type="button" class="delete" data-modal-image-action="remove">사진 삭제</button></div>',
      "</div>"
    ].join("");
    modal.addEventListener("click", async event => {
      const actionButton = event.target.closest("[data-modal-image-action]");
      if (!actionButton) {
        if (event.target === modal) closeImageModal();
        return;
      }
      const action = actionButton.dataset.modalImageAction;
      if (action === "close") {
        closeImageModal();
        return;
      }
      const index = saved.findIndex(product => String(product.id) === String(imageModalId));
      if (!Number.isFinite(index) || index < 0) return;
      if (action === "replace") {
        pendingImageId = saved[index]?.id;
        closeImageModal();
        ensureImageInput().click();
      } else if (action === "remove") {
        actionButton.disabled = true;
        const removed = await removeProductImage(index);
        actionButton.disabled = false;
        if (removed) closeImageModal();
      }
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && !modal.hidden) closeImageModal();
    });
    document.body.appendChild(modal);
    return modal;
  }

  function openImageModal(index) {
    const product = typeof saved !== "undefined" ? saved[index] : null;
    const image = productImage(product);
    if (!image) return;
    const modal = ensureImageModal();
    const title = [product?.brand, product?.name].filter(Boolean).join(" ").trim() || "제품 사진";
    modal.querySelector("#productImageModalTitle").textContent = title;
    modal.querySelector("#productImageModalPreview").src = image.src;
    imageModalId = product.id;
    if(image.previewPath)ShopSpace.read(image.previewPath).then(p=>{
      if(imageModalId===product.id)modal.querySelector("#productImageModalPreview").src=p.src;
    }).catch(()=>{if(imageModalId===product.id)modal.querySelector("#productImageModalTitle").textContent=title+" · 미리보기";});
    imageModalPreviousFocus = document.activeElement;
    modal.hidden = false;
    document.body.classList.add("product-image-modal-open");
    modal.querySelector("[data-modal-image-action=\"close\"]")?.focus();
  }

  function ensureFilterBar() {
    let bar = document.getElementById("productStatusFilters");
    const tools = document.querySelector(".tools");
    if (!bar && tools) {
      bar = document.createElement("div");
      bar.id = "productStatusFilters";
      bar.className = "status-filters";
      tools.after(bar);
    }
    if (!bar) return;
    const isSavedMode = typeof mode !== "undefined" && mode === "saved";
    bar.classList.toggle("hidden", !isSavedMode);
    if (!isSavedMode) return;
    const counts=Object.fromEntries(filters.map(([key])=>[key,0]));
    const waitingForImages=!presenceReady && window.SelectCloud?.user;
    for(const p of activeSavedProducts()){
      const state=safeUploadState(p);
      const n=Number(state.carrot)+Number(state.bunjang)+Number(state.fruits);
      counts.all++;
      counts[n===3?"done":n?"partial":"todo"]++;
      if(!state.carrot)counts.carrotMissing++;
      if(!state.bunjang)counts.bunjangMissing++;
      if(!state.fruits)counts.fruitsMissing++;
      if(!waitingForImages&&imageKnown(p)&&!hasProductImage(p))counts.noImage++;
    }
    if(waitingForImages)counts.noImage="확인 중";
    const markup=filters.map(([key,label])=>`<button type="button" class="${activeFilter===key?"on":""}" data-product-filter="${key}">${label} ${counts[key]}</button>`).join("");
    if(bar._last===markup)return;
    bar._last=markup;bar.innerHTML=markup;
    bar.querySelectorAll("[data-product-filter]").forEach(button => {
      button.onclick = () => {
        activeFilter = button.dataset.productFilter;
        localStorage.setItem(FILTER_KEY, activeFilter);
        if (typeof page !== "undefined") page = 1;
        render();
      };
    });
  }

  function statusMarkup(product) {
    const [kind, label, progress] = statusInfo(product);
    return `<div class="product-status"><span class="status-pill ${kind}">${label}</span><small>${progress} 업로드</small></div>`;
  }

  function updatePhotoCell(cell,product,index){
    const id=String(product.id),image=productImage(product);
    // A thumbnail may contain hundreds of KB of base64. Never stringify the old DOM.
    const state=image?.src||[pendingImageLoads.has(id),failedImageIds.has(id),imageCache.has(id),imagePresence.get(id),!!window.SelectCloud?.user].join("|");
    if(cell._photoState===state&&cell._photoIndex===index&&cell._photoId===id)return;
    cell._photoState=state;cell._photoIndex=index;cell._photoId=id;
    cell.innerHTML=shotMarkup(product,index,image);
  }

  function shotMarkup(product, index, image) {
    const id = String(product.id);
    if (!image) {
      if (pendingImageLoads.has(id)) return `<div class="product-shot"><span class="shot-loading">불러오는 중</span></div>`;
      if (failedImageIds.has(id)) return `<div class="product-shot"><button type="button" class="shot-add" data-image-action="retry" data-image-index="${index}">다시 불러오기</button></div>`;
      if (window.SelectCloud?.user && !imageCache.has(id) && imagePresence.get(id) !== false) return `<div class="product-shot"><button type="button" class="shot-add" data-image-action="load" data-image-index="${index}">사진 보기</button></div>`;
      return `<div class="product-shot"><button type="button" class="shot-add" data-image-action="choose" data-image-index="${index}">사진 추가</button></div>`;
    }
    return [
      '<div class="product-shot">',
      `<button type="button" class="shot-thumb" data-image-action="preview" data-image-index="${index}" title="사진 크게 보기" aria-label="제품 사진 크게 보기"><img src="${safeEsc(image.src)}" alt="대표 제품 사진" loading="lazy" decoding="async" width="44" height="56"></button>`,
      "</div>"
    ].join("");
  }

  function bindBodyEvents(body) {
    if (body.__productManagementEvents) return;
    body.__productManagementEvents = true;
    body.addEventListener("click", event => {
      const button = event.target.closest("[data-image-action]");
      if (!button) return;
      const index = Number(button.dataset.imageIndex);
      if (!Number.isFinite(index) || index < 0) return;
      if (button.dataset.imageAction === "preview") {
        openImageModal(index);
      } else if (["retry", "load"].includes(button.dataset.imageAction)) {
        const product = saved[index];
        if (!product) return;
        const id = String(product.id);
        failedImageIds.delete(id);
        loadVisibleProductImages([index]);
      } else {
        pendingImageId = saved[index]?.id;
        ensureImageInput().click();
      }
    });
  }

  function enhanceTable() {
    const head = document.getElementById("tableHead");
    const body = document.getElementById("tableBody");
    if (!head || !body || typeof mode === "undefined" || mode !== "saved") return;
    bindBodyEvents(body);
    const row = head.querySelector("tr");
    if (row) {
      const headers = [...row.children];
      if (!row.querySelector("[data-product-shot-head]") && headers[0]) {
        const shotHead = document.createElement("th");
        shotHead.dataset.productShotHead = "";
        shotHead.textContent = "제품컷";
        headers[0].after(shotHead);
      }
      if (!row.querySelector("[data-product-code-head]")) {
        const shotHead = row.querySelector("[data-product-shot-head]");
        if (shotHead) {
          const codeHead = document.createElement("th");
          codeHead.dataset.productCodeHead = "";
          codeHead.textContent = "품번";
          shotHead.after(codeHead);
        }
      }
      if (!row.querySelector("[data-upload-status-head]")) {
        const nameHead = [...row.children].find(cell => cell.textContent.trim() === "상품명");
        if (nameHead) {
          const statusHead = document.createElement("th");
          statusHead.dataset.uploadStatusHead = "";
          statusHead.textContent = "상태";
          nameHead.after(statusHead);
        }
      }
    }
    body.querySelectorAll("tr").forEach(tableRow => {
      const editButton = tableRow.querySelector("[data-saved-edit]");
      if (!editButton) return;
      const index = Number(editButton.dataset.savedEdit);
      const product = saved[index];
      if (!product) return;
      let shotCell = tableRow.querySelector("[data-product-shot-cell]");
      if (!shotCell) {
        shotCell = document.createElement("td");
        shotCell.className = "product-shot-cell";
        shotCell.dataset.productShotCell = "";
        tableRow.children[0]?.after(shotCell);
      }
      tableRow.dataset.productId = String(product.id);
      updatePhotoCell(shotCell,product,index);
      let codeCell = tableRow.querySelector("[data-product-code-cell]");
      if (!codeCell) {
        codeCell = document.createElement("td");
        codeCell.className = "product-code-cell";
        codeCell.dataset.productCodeCell = "";
        shotCell.after(codeCell);
      }
      const code = productCode(product);
      codeCell.textContent = "";
      if (code) {
        const codeButton = document.createElement("button");
        codeButton.type = "button";
        codeButton.className = "product-code-copy";
        codeButton.dataset.copyTitle = "";
        codeButton.dataset.copyTitleValue = code;
        codeButton.dataset.copyLabel = "품번";
        codeButton.title = "클릭해서 품번 복사";
        codeButton.textContent = code;
        codeCell.appendChild(codeButton);
      } else {
        codeCell.textContent = "-";
      }
      const titleButton = tableRow.querySelector(".product-name [data-copy-title]");
      if (titleButton) {
        const title = titleButton.textContent.trim();
        const rawSize = String(product.size ?? safeMeasurements(product).__size ?? "").trim();
        const size = rawSize.replace(/^[([]\s*|\s*[)\]]$/g, "").trim();
        let baseTitle = title;
        if (size) {
          const escapedSize = size.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const wrappedSizePattern = new RegExp(`(?:\\(${escapedSize}\\)|\\[${escapedSize}\\])$`, "i");
          const bareSizePattern = new RegExp(`(?:^|\\s+)${escapedSize}$`, "i");
          if (wrappedSizePattern.test(baseTitle)) baseTitle = baseTitle.replace(wrappedSizePattern, "").trimEnd();
          else if (bareSizePattern.test(baseTitle)) baseTitle = baseTitle.replace(bareSizePattern, "").trimEnd();
        }
        const sizeSuffix = size ? ` (${size})` : "";
        const maxBaseLength = Math.max(0, 25 - Array.from(sizeSuffix).length);
        const baseCharacters = Array.from(baseTitle);
        let limitedTitle = baseCharacters.slice(0, maxBaseLength).join("").trimEnd();
        if (
          baseCharacters.length > maxBaseLength &&
          maxBaseLength > 0 &&
          baseCharacters[maxBaseLength - 1] !== " " &&
          baseCharacters[maxBaseLength] !== " "
        ) {
          const lastSpace = limitedTitle.lastIndexOf(" ");
          if (lastSpace > 0) limitedTitle = limitedTitle.slice(0, lastSpace);
        }
        const menuName = `${limitedTitle}${sizeSuffix}`.trim();
        titleButton.dataset.copyTitleValue = [menuName, code].filter(Boolean).join(" ");
        titleButton.dataset.copyLabel = "메뉴명·품번";
      }
      let statusCell = tableRow.querySelector("[data-upload-status-cell]");
      if (!statusCell) {
        statusCell = document.createElement("td");
        statusCell.dataset.uploadStatusCell = "";
        tableRow.querySelector(".product-name")?.after(statusCell);
      }
      statusCell.innerHTML = statusMarkup(product);
    });
    observePhotoRows();
  }

  function refreshPhotoCells(changed) {
    document.querySelectorAll("#tableBody tr[data-product-id]").forEach(row => {
      if(changed&&!changed.has(row.dataset.productId))return;
      const index = Number(row.querySelector("[data-saved-edit]")?.dataset.savedEdit);
      const cell = row.querySelector("[data-product-shot-cell]");
      if(!cell||String(saved[index]?.id)!==row.dataset.productId)return;
      updatePhotoCell(cell,saved[index],index);
    });
  }

  function observePhotoRows() {
    imageObserver?.disconnect();
    if (!window.SelectCloud?.user) return;
    const rows = [...document.querySelectorAll("#tableBody tr[data-product-id]")];
    if ("IntersectionObserver" in window) {
      imageObserver ||= new IntersectionObserver(entries => {
        const indexes = entries.filter(entry => entry.isIntersecting).map(entry => {
          imageObserver.unobserve(entry.target);
          return saved.findIndex(product => String(product.id) === entry.target.dataset.productId);
        });
        loadVisibleProductImages(indexes);
      }, { rootMargin: "240px 0px" });
      rows.forEach(row => imageObserver.observe(row));
    } else {
      loadVisibleProductImages(rows.map(row => saved.findIndex(product => String(product.id) === row.dataset.productId)));
    }
  }

  function loadVisibleProductImages(indexes = []) {
    if (!window.SelectCloud?.user || typeof SelectCloud.listSavedImages !== "function") return;
    indexes.map(index => saved[index]).filter(Boolean).forEach(product => {
      const id = String(product.id), version = product.updatedAt || "";
      if (imagePresence.get(id) === false || imageCache.get(id)?.version === version || failedImageIds.has(id) || pendingImageLoads.has(id)) return;
      imageQueue.set(id, { id, version });
    });
    pumpImages();
  }

  function rememberPhoto(id, version, image) {
    const entry = { version, image };
    imageCache.set(id, entry);
    imagePresence.set(id, Boolean(image));
    window.SelectPhotoCache?.write(imageOwner, id, entry);
  }

  async function pumpImages() {
    if (activeImageBatches >= 2 || !imageQueue.size) return;
    const requested = [...imageQueue.values()].slice(0, 4);
    const generation = imageGeneration, owner = imageOwner;
    requested.forEach(item => { imageQueue.delete(item.id); pendingImageLoads.add(item.id); });
    const changed=new Set(requested.map(x=>x.id));
    activeImageBatches++;
    refreshPhotoCells(changed);
    pumpImages();
    try {
      const uncached = [];
      const cachedRows=await Promise.all(requested.map(item=>window.SelectPhotoCache?.read(owner,item.id)));
      for (const [i,item] of requested.entries()) {
        const cached=cachedRows[i];
        if (generation !== imageGeneration) return;
        if (cached && (!imageCache.has(item.id) || cached.version === item.version)) imageCache.set(item.id, cached);
        if (cached?.version === item.version) imagePresence.set(item.id, Boolean(cached.image));
        else uncached.push(item);
      }
      refreshPhotoCells(changed);
      if (uncached.length) {
        const images = await SelectCloud.listSavedImages(uncached.map(item => item.id));
        if (generation !== imageGeneration) return;
        const byId = new Map(images.map(item => [String(item.id), item.productImage]));
        uncached.forEach(item => {
          const current = saved.find(product => String(product.id) === item.id);
          if (!current || (current.updatedAt || "") !== item.version) return;
          if (!byId.has(item.id)) { failedImageIds.add(item.id); return; }
          rememberPhoto(item.id, item.version, byId.get(item.id));
          failedImageIds.delete(item.id);
        });
      }
    } catch (_error) {
      if (generation === imageGeneration) requested.forEach(item => failedImageIds.add(item.id));
    } finally {
      if (generation === imageGeneration) requested.forEach(item => pendingImageLoads.delete(item.id));
      activeImageBatches--;
      refreshPhotoCells(changed);
      ensureFilterBar();
      pumpImages();
      // Revisit rows if a sync replaced the summary while their old requests were pending.
      if (generation === imageGeneration) observePhotoRows();
    }
  }

  async function loadImagePresence() {
    if (!window.SelectCloud?.user || !SelectCloud.listSavedImageIds || presenceRequest) return;
    const generation = imageGeneration;
    presenceRequest = SelectCloud.listSavedImageIds();
    try {
      const ids = new Set(await presenceRequest);
      if (generation !== imageGeneration) return;
      saved.forEach(product => {
        const id = String(product.id);
        imagePresence.set(id, !safeMeasurements(product).__productImageDeletedAt && ids.has(id));
      });
      presenceReady = true;
      ensureFilterBar();
      if (activeFilter === "noImage") render();
      else refreshPhotoCells();
    } catch (_error) {
      // Unknown photos are never counted as missing after a failed request.
    } finally { if (generation === imageGeneration) presenceRequest = null; }
  }

  async function flushProductCodeSaves() {
    if (savingCodes || !pendingCodeSaves.size) return;
    savingCodes = true;
    let failed = false;
    try {
      while (pendingCodeSaves.size) {
        const [id, product] = pendingCodeSaves.entries().next().value;
        try {
          if (window.SelectCloud && SelectCloud.user) {
            const updated = await SelectCloud.updateSavedMetadata(product.id, {});
            const index = saved.findIndex(item => String(item.id) === id);
            if (index >= 0) saved[index] = updated;
            enhanceTable();
          } else {
            const updated=await ShopLedger.patch(product,{__productCode:productCode(product)});
            const index=saved.findIndex(item=>String(item.id)===id);
            if(index>=0)saved[index]=updated;
          }
        } catch (_error) {
          failedCodeIds.add(id);
          failed = true;
        } finally { pendingCodeSaves.delete(id); }
      }
    } finally {
      savingCodes = false;
      if (pendingCodeSaves.size) flushProductCodeSaves();
      if (failed) alert("일부 품번을 저장하지 못했습니다. 새로고침 후 다시 시도해 주세요.");
    }
  }

  function ensureProductCodes() {
    if (typeof saved === "undefined" || !saved.some(p=>!productCode(p)&&!pendingCodeSaves.has(String(p.id))&&!failedCodeIds.has(String(p.id)))) return;
    const candidates = saved
      .map((product, index) => ({ product, index }))
      .sort((a, b) => String(a.product.createdAt || a.product.id || "").localeCompare(String(b.product.createdAt || b.product.id || "")));
    const allExisting = new Set((window.SelectCloud?.user ? saved : ShopLedger.read()).map(productCode).filter(Boolean));
    candidates.forEach(({ product, index }) => {
      const id = String(product.id);
      // Keep every existing number, including historical duplicates from the old policy.
      if (productCode(product) || pendingCodeSaves.has(id) || failedCodeIds.has(id)) return;
      let updated = product;
      if (!window.SelectCloud?.user) {
        const code = allocateProductCode(allExisting);
        allExisting.add(code);
        updated = withProductCode(product, code);
        saved[index] = updated;
      }
      pendingCodeSaves.set(id, updated);
    });
    flushProductCodeSaves();
  }

  function updateStatusText() {
    const status = document.getElementById("status");
    if (!status || typeof mode === "undefined" || mode !== "saved" || activeFilter === "all") return;
    const label = filters.find(([key]) => key === activeFilter)?.[1] || "필터";
    if (!status.textContent.includes("필터")) status.textContent += ` · 필터: ${label}`;
  }

  function enhance() {
    if (enhancing) return;
    enhancing = true;
    try {
      ensureStyles();
      ensureImageInput();
      ensureImageModal();
      ensureFilterBar();
      ensureProductCodes();
      enhanceTable();
      updateStatusText();
    } finally {
      enhancing = false;
    }
  }

  function fileToDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("이미지 파일을 읽지 못했습니다."));
      reader.readAsDataURL(file);
    });
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("이미지를 불러오지 못했습니다."));
      image.src = src;
    });
  }

  function imageDataBytes(dataUrl) {
    const comma = dataUrl.indexOf(",");
    if (comma < 0) return dataUrl.length;
    return Math.ceil((dataUrl.length - comma - 1) * 3 / 4);
  }

  function resizeToCanvas(image, maxWidth, maxHeight) {
    const scale = Math.min(1, maxWidth / image.naturalWidth, maxHeight / image.naturalHeight);
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    return canvas;
  }

  function compressedImageSrc(image) {
    if(window.ShopSpace)return ShopSpace.pack(image);
    const maxBytes = 150 * 1024;
    for (const maxWidth of [720, 540, 360]) {
      const canvas = resizeToCanvas(image, maxWidth, maxWidth);
      for (const quality of [0.78, 0.62, 0.45]) {
        const src = canvas.toDataURL("image/jpeg", quality);
        if (imageDataBytes(src) <= maxBytes) return src;
      }
    }
    throw new Error("사진 용량을 줄이지 못했습니다. 다른 사진을 선택해 주세요.");
  }

  async function imageMetaFromFile(file) {
    if (!file.type || !file.type.startsWith("image/")) throw new Error("이미지 파일만 추가할 수 있습니다.");
    const source = await fileToDataURL(file);
    const image = await loadImage(source);
    return {
      src: compressedImageSrc(image)
    };
  }

  function withProductImage(product, image) {
    const existingCode = productCode(product);
    const used = new Set(saved.map(productCode).filter(Boolean));
    const code = existingCode || allocateProductCode(used);
    const measurements = { ...safeMeasurements(product), __productImage: image };
    if (code) measurements.__productCode = code;
    return {
      ...product,
      ...(code ? { code } : {}),
      productImage: image,
      measurements,
      updatedAt: new Date().toISOString()
    };
  }

  async function saveProductImage(id, image) {
    const index = saved.findIndex(product => String(product.id) === String(id));
    const previous = saved[index];
    if (!previous) return;
    const patch = { __productImage: image, __productImageDeletedAt: image ? null : new Date().toISOString() };
    let updated = withProductImage(previous, image);
    updated.measurements = { ...updated.measurements, ...patch };
    if (window.SelectCloud?.user) updated = await SelectCloud.updateSavedMetadata(id, patch);
    else updated = await ShopLedger.patch(previous,patch);
    const currentIndex = saved.findIndex(product => String(product.id) === String(id));
    if (currentIndex >= 0) saved[currentIndex] = updated;
    failedImageIds.delete(String(id));
    rememberPhoto(String(id), updated.updatedAt || "", image);
    refreshPhotoCells();
    ensureFilterBar();
    if (activeFilter === "noImage") render();
  }

  async function updateProductImage(index, file) {
    const id = saved[index]?.id;
    if (id == null) return;
    const buttons = document.querySelectorAll(`[data-image-index="${index}"]`);
    buttons.forEach(button => {
      button.disabled = true;
      button.dataset.previousText = button.textContent;
      if (button.classList.contains("shot-add")) button.textContent = "저장 중...";
    });
    try {
      await saveProductImage(id, await imageMetaFromFile(file));
    } catch (error) {
      alert(error.message || "대표컷을 저장하지 못했습니다.");
    } finally {
      buttons.forEach(button => {
        button.disabled = false;
        if (button.dataset.previousText) button.textContent = button.dataset.previousText;
      });
    }
  }

  async function removeProductImage(index) {
    if (!confirm("대표컷을 삭제할까요?")) return false;
    try {
      await saveProductImage(saved[index]?.id, null);
      return true;
    } catch (error) {
      alert(error.message || "대표컷을 삭제하지 못했습니다.");
      return false;
    }
  }

  function patchProductPage() {
    if (typeof filtered !== "function" || typeof render !== "function") return false;
    const baseFiltered = filtered;
    const baseRender = render;
    const baseLoadSaved = loadSaved;
    loadSaved = async function () {
      await SelectCloud.ready();
      const owner = SelectCloud.user?.id || "local";
      if (imageOwner !== owner) {
        imageGeneration++;
        imageOwner = owner;
        imageCache.clear();
        imagePresence.clear();
        pendingImageLoads.clear();
        imageQueue.clear();
        presenceRequest = null;
        presenceReady = false;
      }
      failedImageIds.clear();
      failedCodeIds.clear();
      const result = await baseLoadSaved.apply(this, arguments);
      loadImagePresence();
      return result;
    };
    filtered = function () {
      const rows = baseFiltered();
      if (typeof mode === "undefined" || mode !== "saved" || activeFilter==="all") return rows;
      return rows.filter(product => matchesFilter(product));
    };
    render = function () {
      baseRender();
      enhance();
    };
    if (typeof toggleUploadSite === "function") {
      const baseToggleUploadSite = toggleUploadSite;
      toggleUploadSite = async function () {
        const result = await baseToggleUploadSite.apply(this, arguments);
        if (typeof mode !== "undefined" && mode === "saved") {
          if (activeFilter === "all") enhance();
          else {
            if (typeof page !== "undefined") page = 1;
            render();
          }
        }
        return result;
      };
    }
    imageOwner = SelectCloud.user?.id || "local";
    if(saved.length)render();
    loadImagePresence();
    return true;
  }

  const start = () => {
    ensureStyles();
    ensureImageInput();
    ensureImageModal();
    if (!patchProductPage()) setTimeout(start, 100);
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
