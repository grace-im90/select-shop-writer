(function () {
  const SUPABASE_URL = "https://tlscqkscqhpxpvrmebyz.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_Vou0943C-8FaPVzCWEypLQ_5yTwqgI8";
  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  let currentUser = null;
  let readyResolve;
  const readyPromise = new Promise(resolve => { readyResolve = resolve; });
  const listeners = [];
  let initialized = false;
  let authFailure = null;
  let authRevision = 0;
  const savingById = new Map();
  const indexRequests = new Map();
  let codeSaveQueue = Promise.resolve();

  function nextProductCode(products) {
    let highest = 0;
    for (const product of products) {
      const code = typeof product === "string" ? product : normalizeMeasurements(product?.measurements).__productCode || product?.code || "";
      const match = /^S(\d+)$/i.exec(String(code).trim());
      if (match) highest = Math.max(highest, Number(match[1]));
    }
    return "S" + String(highest + 1).padStart(3, "0");
  }

  function saveWithNewProductCode(measurements, persist, owner, keepAvailableCode = false) {
    // Include sold products and serialize allocation through the completed write.
    const next = codeSaveQueue.catch(() => {}).then(async () => {
      const codes = [];
      for (let offset = 0; ; offset += 1000) {
        checkOwner(owner);
        const { data, error } = await requestWithTimeout(client.from("saved_products")
          .select("id,m_productCode:measurements->__productCode")
          .order("id", { ascending: true }).range(offset, offset + 999));
        if (error) throw error;
        codes.push(...data.map(row => row.m_productCode || ""));
        if (data.length < 1000) break;
      }
      const original = String(measurements.__productCode || "").trim();
      measurements.__productCode = keepAvailableCode && original && !codes.includes(original)
        ? original : nextProductCode(codes);
      return persist();
    });
    codeSaveQueue = next;
    return next;
  }

  function normalizeMeasurements(value) {
    if (!value) return {};
    if (typeof value === "string") {
      try { const parsed = JSON.parse(value); return parsed && typeof parsed === "object" ? parsed : {}; } catch (_error) { return {}; }
    }
    return typeof value === "object" ? value : {};
  }

  function productImage(product) {
    const stored = normalizeMeasurements(product?.measurements);
    if (stored.__productImageDeletedAt) return null;
    const candidates = [stored.__productImage, product?.productImage, stored.__draft?.productImage];
    for (let value of candidates) {
      if (typeof value === "string" && value.trim().startsWith("{")) {
        try { value = JSON.parse(value); } catch (_error) { continue; }
      }
      const src = typeof value === "string" ? value : value?.src;
      if (typeof src === "string" && /^(data:image\/(?:jpeg|jpg|png|webp|gif);base64,|https:\/\/)/i.test(src)) {
        return { ...(typeof value === "object" ? value : {}), src };
      }
    }
    return null;
  }

  async function requestWithTimeout(query, message = "요청 시간이 초과되었습니다. 연결을 확인한 뒤 다시 시도해 주세요.") {
    const controller = new AbortController();
    let timer;
    try {
      return await Promise.race([
        typeof query.abortSignal === "function" ? query.abortSignal(controller.signal) : query,
        new Promise((_, reject) => { timer = setTimeout(() => {
          controller.abort();
          reject(new Error(message));
        }, 15000); })
      ]);
    } finally { clearTimeout(timer); }
  }

  function savedFromRow(row) {
    const measurements = { ...normalizeMeasurements(row.measurements) };
    if (!measurements.__draft || typeof measurements.__draft !== "object") {
      measurements.__draft = {
        brand: measurements.__brand ?? row.brand ?? "",
        name: measurements.__name ?? row.name ?? "",
        productType: measurements.__productType ?? row.product_type ?? "상의",
        size: measurements.__size ?? row.size ?? "표기 없음",
        condition: measurements.__condition ?? row.condition ?? "B+ 좋은 상태",
        price: Number(measurements.__price ?? row.price ?? 0),
        description: measurements.__description ?? row.description ?? "",
        notice: measurements.__notice ?? ""
      };
    }
    return {
      id: row.id,
      _owner: currentUser?.id,
      brand: row.brand || "",
      name: row.name || "",
      productType: row.product_type || "상의",
      size: row.size || "표기 없음",
      condition: row.condition || "B+ 좋은 상태",
      price: Number(row.price || 0),
      description: row.description || "",
      measurements,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  const ledgerKeys = ["__kind", "__deletedAt", "__history", "__returns", "__expense", "__finance",
    "__importKey", "__importVersion", "__purchaseRegisteredAt", "__revision"];
  const summaryKeys = [...ledgerKeys, "__barcode", "__orderqueen", "__productCode", "__storageLocation", "__uploadSites", "__soldAt",
    "__status", "__productImageDeletedAt", "__bunjangExport", "__bunjangPhotoCount"];
  const savedIndexKeys = [...summaryKeys, "length", "shoulder", "chest", "sleeve", "waist", "hip",
    "thigh", "rise", "hem", "__draft", "__brand", "__name", "__productType", "__size", "__condition",
    "__price", "__description", "__notice", "__instagramCaption", "__finalText", "__savedVersion", "__bunjangSettings"];

  // Page summaries never fetch a whole draft, its photos, or the growing history array.
  // The unqualified ledger query remains available to the history and backup page.
  const itemKeys = ["__kind", "__deletedAt", "__revision", "__productCode", "__finance"];
  const stockKeys = [...itemKeys, "__storageLocation", "__soldAt"];
  const viewKeys = {
    writer: [...itemKeys, "__storageLocation"],
    purchases: stockKeys,
    bulk: ["__kind","__productCode","__barcode","__orderqueen","__deletedAt","__soldAt"],
    catalog: [...stockKeys, "__barcode", "__orderqueen", "__purchaseRegisteredAt", "__uploadSites", "__productImageDeletedAt"],
    sold: [...stockKeys, "__returns"],
    finance: [...itemKeys, "__soldAt", "__returns", "__expense"]
  };
  const viewFields = {
    writer: ["id", "brand", "name", "updated_at"],
    purchases: ["id", "brand", "name", "created_at", "updated_at"],
    finance: ["id", "brand", "name", "size", "price", "updated_at"]
  };
  const defaultFields = ["id", "brand", "name", "product_type", "size", "condition", "price", "created_at", "updated_at"];

  function checkOwner(owner) {
    if (!owner || currentUser?.id !== owner) throw new Error("로그인 계정이 변경되었습니다. 새로고침 후 다시 확인해 주세요.");
  }

  function conflict() {
    return new Error("다른 곳에서 상품을 수정했습니다. 새로고침 후 최신 내용을 확인해 주세요.");
  }

  function catalogFromRow(row) {
    return {
      code: row.code || "",
      barcode: row.barcode || "",
      name: row.name || "",
      brand: row.brand || "",
      size: row.size || "",
      type: row.product_type || "상의",
      price: Number(row.price || 0)
    };
  }

  async function ready() {
    await readyPromise;
    if (authFailure) throw authFailure;
    return currentUser;
  }

  async function runListener(listener) {
    try { await listener(currentUser); }
    catch (error) { updateAuthUI(error.message || "클라우드 동기화에 실패했습니다."); }
  }

  async function notify() {
    updateAuthUI();
    for (const listener of listeners) await runListener(listener);
  }

  function receiveSession(session) {
    if(window.ShopSpace && initialized && !authFailure && (currentUser?.id||null)!==(session?.user?.id||null)){
      document.body.hidden=true;
      location.replace(location.pathname+"?app=41");
      return;
    }
    authRevision++;
    currentUser = session?.user || null;
    authFailure = null;
    initialized = true;
    readyResolve(currentUser);
  }

  function updateAuthUI(message) {
    const status = document.getElementById("cloudStatus");
    const email = document.getElementById("cloudEmail");
    const password = document.getElementById("cloudPassword");
    const login = document.getElementById("cloudLogin");
    const signup = document.getElementById("cloudSignup");
    const logout = document.getElementById("cloudLogout");
    const sync = document.getElementById("cloudSync");
    if (!status) return;
    status.textContent = message || (signup && !currentUser ? "" : currentUser ? `${currentUser.email} · 클라우드 동기화 중` : "로그인하면 PC와 휴대폰에서 같은 데이터를 볼 수 있습니다.");
    status.classList.toggle("connected", Boolean(currentUser));
    [document.getElementById("loginForm"), email, password, login, signup, document.getElementById("joinLink"), document.getElementById("inviteCode")].forEach(element => element?.classList.toggle("hidden", Boolean(currentUser)));
    logout?.classList.toggle("hidden", !currentUser);
    sync?.classList.toggle("hidden", !currentUser);
  }

  async function initialize() {
    // Keep recovery active even if the first session request fails.
    const revision = authRevision;
    client.auth.onAuthStateChange((event, session) => {
      // getSession and INITIAL_SESSION describe the same initial state. Keep
      // the first resolution, and never let a delayed initial event undo a login.
      if (event === "INITIAL_SESSION" && initialized && !authFailure) return;
      // Supabase can re-emit SIGNED_IN when the tab regains focus. The page
      // already handles visibility changes, and token renewal is not an edit.
      const user = session?.user;
      if (initialized && !authFailure && currentUser?.id && user?.id === currentUser.id &&
          user.email === currentUser.email && (event === "SIGNED_IN" || event === "TOKEN_REFRESHED")) {
        currentUser = user;
        return;
      }
      // A password login redirects only after the browser has received the save request.
      if (event === "SIGNED_IN" && pendingEmail && user?.email?.toLowerCase() === pendingEmail) return;
      receiveSession(session);
      const eventRevision = authRevision;
      setTimeout(() => { if (eventRevision === authRevision) notify(); }, 0);
    });
    try {
      const { data, error } = await requestWithTimeout(client.auth.getSession(),
        "로그인 상태 확인 시간이 초과되었습니다. 연결을 확인한 뒤 다시 로그인해 주세요.");
      if (authRevision !== revision) return;
      if (error) throw error;
      receiveSession(data?.session);
      await notify();
    } catch (error) {
      if (authRevision !== revision) return;
      authFailure = error;
      initialized = true;
      readyResolve(null);
      updateAuthUI(error.message || "로그인 상태를 확인하지 못했습니다.");
    }
  }

  const emailKey = "select-shop-writer:remembered-email";
  let pendingEmail = "";
  function setupRemember(form, email) {
    const remember = form.querySelector("#rememberEmail");
    const save = form.querySelector("#rememberPassword");
    if (!remember || !save) return;
    try {
      const saved = localStorage.getItem(emailKey);
      if (saved && !email.value) email.value = saved;
      remember.checked = !!saved && saved === email.value;
    } catch { remember.disabled = true; }
    remember.onchange = () => {
      if (!remember.checked) {
        try { localStorage.removeItem(emailKey); } catch {}
      }
    };
    const hint = form.querySelector("#saveHint");
    if (!window.PasswordCredential || !navigator.credentials?.store) {
      save.closest("label").hidden = true;
      hint.hidden = false;
    } else {
      save.onchange = () => {
        hint.textContent = "개인 기기에서만 사용하세요. 브라우저에서 저장을 승인해 주세요.";
        hint.hidden = !save.checked;
      };
    }
  }

  async function signIn(email, password, form) {
    updateAuthUI("로그인 중…");
    pendingEmail = email.toLowerCase();
    try {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      if (!data?.session) throw Error("로그인 상태를 확인할 수 없습니다.");
      try {
        if (form?.querySelector("#rememberEmail")?.checked) localStorage.setItem(emailKey, email);
        else localStorage.removeItem(emailKey);
      } catch { /* Private browsing may block storage. */ }
      if (form?.querySelector("#rememberPassword")?.checked && window.PasswordCredential && navigator.credentials?.store) {
        try {
          const credential = new PasswordCredential({id:email, password});
          await Promise.race([navigator.credentials.store(credential), new Promise(resolve=>setTimeout(resolve, 4000))]);
        } catch { /* Browser preferences can prevent saving. */ }
      }
      location.replace(location.pathname + "?app=41");
    } finally {
      pendingEmail = "";
    }
  }

  async function signUp(email, password) {
    updateAuthUI("회원가입 중…");
    const code=document.getElementById("inviteCode")?.value.trim().toLowerCase();
    if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(code||""))throw Error("운영자가 발급한 초대코드를 입력하세요.");
    const enabled=await client.rpc("shop_beta_ready");
    if(enabled.error||!enabled.data)throw Error("초대 가입 서버가 준비되지 않았습니다.");
    const { data, error } = await client.auth.signUp({ email, password, options:{data:{shop_invite:code}} });
    if (error) throw Error("가입 실패 · 초대코드 유효기간, 이메일과 비밀번호를 확인하세요. "+error.message);
    if (!data.session) updateAuthUI("인증 메일을 확인한 뒤 로그인해 주세요.");
  }

  function bindAuth(onChange) {
    if (onChange) {
      // A newly bound listener may also be in a pending auth notification.
      let seen = -1;
      const listener = user => {
        if (seen === authRevision) return;
        seen = authRevision;
        return onChange(user);
      };
      listeners.push(listener);
      if (initialized) setTimeout(() => runListener(listener), 0);
    }
    const email = document.getElementById("cloudEmail");
    const password = document.getElementById("cloudPassword");
    const login = document.getElementById("cloudLogin");
    const signup = document.getElementById("cloudSignup");
    const logout = document.getElementById("cloudLogout");
    const loginForm = document.getElementById("loginForm");
    if(loginForm) setupRemember(loginForm, email);
    if(login) (loginForm || login)[loginForm ? "onsubmit" : "onclick"] = async event => {
      event?.preventDefault();
      if(login.disabled) return;
      login.disabled=true;
      try {
        if (!email.value || !password.value) throw new Error("이메일과 비밀번호를 입력해 주세요.");
        await signIn(email.value.trim(), password.value, loginForm);
      } catch (error) {
        updateAuthUI(error.message || "로그인하지 못했습니다.");
        login.disabled=false;
      }
    };
    if(signup) signup.form.onsubmit = async event => {
      event.preventDefault();
      if (signup.disabled) return;
      signup.disabled=true;
      try {
        if (password.value !== document.getElementById("confirmPassword").value) throw Error("비밀번호가 일치하지 않습니다.");
        if (!email.value || password.value.length < 6) throw new Error("이메일과 6자리 이상의 비밀번호를 입력해 주세요.");
        await signUp(email.value.trim(), password.value);
      } catch (error) {
        updateAuthUI(error.message || "회원가입하지 못했습니다.");
      } finally {
        signup.disabled=false;
      }
    };
    logout && (logout.onclick = () => client.auth.signOut());
    updateAuthUI();
  }

  async function listSaved(options = {}) {
    await ready();
    if (!currentUser) return null;
    const owner = currentUser.id;
    const summary = Boolean(options.summary);
    const view = summary && Object.hasOwn(viewKeys, options.view) ? options.view : "";
    const key = JSON.stringify([owner, summary, Boolean(options.ledger), view]);
    if (indexRequests.has(key)) return indexRequests.get(key);
    const request = (async () => {
      const keys = viewKeys[view] || (summary ? summaryKeys : savedIndexKeys);
      const selection = [...(viewFields[view] || defaultFields), ...(summary ? [] : ["description"]),
        ...keys.map(k => `m_${k.replace(/^__/, "")}:measurements->${k}`)].join(",");
      const products = [];
      // Always advance by raw server rows, even when a whole page is pending or archived.
      for (let offset = 0; ; offset += 500) {
        const query = client.from("saved_products").select(selection)
          .order(summary ? "created_at" : "updated_at", { ascending: false }).order("id", { ascending: false });
        const { data, error } = await requestWithTimeout(query.range(offset, offset + 499));
        if (error) throw error;
        checkOwner(owner);
        for (const row of data) {
          const measurements = {};
          for (const k of keys) {
            const value = row[`m_${k.replace(/^__/, "")}`];
            if (value != null) measurements[k] = value;
          }
          if (!options.ledger && (measurements.__deletedAt || ["purchase", "expense"].includes(measurements.__kind))) continue;
          products.push(summary
            ? { id: row.id, brand: row.brand, name: row.name, productType: row.product_type,
                size: row.size, condition: row.condition, price: row.price, createdAt: row.created_at,
                updatedAt: row.updated_at, measurements, _summary: true, _owner: owner }
            : savedFromRow({ ...row, measurements }));
        }
        if (data.length < 500) return products;
      }
    })();
    indexRequests.set(key, request);
    try { return await request; } finally { if (indexRequests.get(key) === request) indexRequests.delete(key); }
  }

  async function listSavedImages(ids) {
    await ready();
    if (!currentUser || !Array.isArray(ids) || ids.length === 0) return [];
    const owner=currentUser.id;
    const batches = [];
    for (let index = 0; index < ids.length; index += 8) batches.push(ids.slice(index, index + 8));
    const results = await Promise.all(batches.map(async batch => {
      // Fetch the cover and its legacy fallback only. A row can also contain a full export album.
      const { data, error } = await requestWithTimeout(client.from("saved_products")
        .select("id,m_cover:measurements->__productImage,m_legacy:measurements->__draft->productImage,m_removed:measurements->__productImageDeletedAt")
        .in("id", batch));
      if (error) throw error;
      checkOwner(owner);
      return Promise.all(data.map(async row => ({
        id: row.id,
        productImage: row.m_cover?.path&&!row.m_removed?await ShopSpace.read(row.m_cover.path,true):productImage({measurements:{__productImage:row.m_cover,
          __draft:{productImage:row.m_legacy},__productImageDeletedAt:row.m_removed}})
      })));
    }));
    return results.flat();
  }

  async function listSavedImageIds() {
    await ready();
    if (!currentUser) return [];
    const owner = currentUser.id, ids = [];
    for (let offset = 0; ; offset += 500) {
      const query = client.from("saved_products").select("id")
        .or("measurements->>__productImage.not.is.null,measurements->__draft->>productImage.not.is.null")
        .order("id", { ascending: true }).range(offset, offset + 499);
      const { data, error } = await requestWithTimeout(query);
      if (error) throw error;
      checkOwner(owner);
      for (const row of data) ids.push(String(row.id));
      if (data.length < 500) return ids;
    }
  }

  async function getSaved(id,raw=false) {
    await ready();
    if (!currentUser) return null;
    const owner = currentUser.id;
    const { data, error } = await requestWithTimeout(client.from("saved_products").select("*").eq("id", id).single());
    checkOwner(owner);
    if (error) throw error;
    if (!data) throw new Error("원본을 찾지 못했습니다. 새로고침 후 확인해 주세요.");
    const row=savedFromRow(data),m=row.measurements;
    if(!raw&&m.__productImage?.path){
      const photo=await ShopSpace.read(m.__productImage.path);
      checkOwner(owner); ShopSpace.hydrate(m,photo);
    }
    return row;
  }

  function serializeSave(id, action) {
    const previous = savingById.get(String(id)) || Promise.resolve();
    const next = previous.catch(() => {}).then(action);
    savingById.set(String(id), next);
    const cleanup = () => { if (savingById.get(String(id)) === next) savingById.delete(String(id)); };
    next.then(cleanup, cleanup);
    return next;
  }

  function saveSaved(product) {
    const owner = product._expectedOwner ?? product._owner ?? currentUser?.id;
    return serializeSave(product.id, () => saveSavedNow(product, null, owner));
  }

  function updateSavedMetadata(id, changes) {
    return patchLedger({ id }, changes);
  }

  // Read the original with photos, then update only after checking the editor's
  // snapshot and guarding the database write with that same version.
  function patchLedger(product, changes, top = {}) {
    const owner = product._expectedOwner ?? product._owner ?? currentUser?.id;
    return serializeSave(product.id, async () => {
      await ready();
      checkOwner(owner);
      const existing = await getSaved(product.id,typeof changes!=="function" && !changes?.__productImage);
      checkOwner(owner);
      const expected = product._expectedUpdatedAt ?? product.updatedAt;
      if (!existing || (expected != null && existing.updatedAt !== expected)) throw conflict();
      if (product._summary && (product.measurements?.__revision ?? 0) !== (existing.measurements.__revision ?? 0)) throw conflict();
      const patch = typeof changes === "function" ? changes(existing.measurements, existing) : changes;
      const measurements = { ...existing.measurements, ...patch };
      if (product._summary && patch.__draft) {
        measurements.__draft = { ...existing.measurements.__draft, ...patch.__draft };
      }
      const fields = { ...top };
      const price = top.price ?? patch.__finance?.planned;
      if (price != null) {
        fields.price = price;
        if (measurements.__finance) measurements.__finance = { ...measurements.__finance, planned: price };
      }
      for (const key of ["name", "brand", "price", "productType", "size", "condition", "description"]) {
        if (fields[key] === undefined) continue;
        measurements["__" + key] = fields[key];
        if (measurements.__draft) measurements.__draft = { ...measurements.__draft, [key]: fields[key] };
      }
      const result = await saveSavedNow({ ...existing, ...fields, id: existing.id, measurements }, existing, owner);
      if (!result?.id) throw conflict();
      return result;
    });
  }

  async function saveSavedNow(product, original, expectedOwner) {
    await ready();
    if (!currentUser && !expectedOwner) return null;
    const owner = expectedOwner ?? currentUser?.id;
    checkOwner(owner);
    const isExisting = Boolean(original || (product.id && String(product.id).length < 13));
    const existing = original || (isExisting ? await getSaved(product.id) : null);
    checkOwner(owner);
    if (isExisting && (!existing || (product._expectedUpdatedAt != null && existing.updatedAt !== product._expectedUpdatedAt))) throw conflict();
    const incoming = normalizeMeasurements(product.measurements);
    const stored = normalizeMeasurements(existing?.measurements);
    const measurements = product._summary ? { ...stored, ...incoming } : { ...incoming };
    for (const key of [...ledgerKeys, "__barcode", "__orderqueen", "__productImage", "__productCode", "__storageLocation", "__uploadSites", "__instagramCaption", "__productImageDeletedAt", "__bunjangPhotos", "__bunjangPhotoCount", "__bunjangSettings", "__bunjangExport"]) {
      if (!Object.prototype.hasOwnProperty.call(incoming, key) && Object.prototype.hasOwnProperty.call(stored, key)) measurements[key] = stored[key];
    }
    measurements.__revision = (Number(stored.__revision ?? incoming.__revision) || 0) + 1;
    // A missing image in a summary is not an instruction to delete the original.
    if (Object.prototype.hasOwnProperty.call(incoming, "__productImage")) {
      if (incoming.__productImage === null) {
        measurements.__productImageDeletedAt = new Date().toISOString();
        if (measurements.__draft) measurements.__draft = { ...measurements.__draft, productImage: null };
      } else if (productImage({ measurements: { __productImage: incoming.__productImage } })) {
        delete measurements.__productImageDeletedAt;
      }
    }
    product = { ...existing, ...product };
    const uploaded=await window.ShopSpace?.prepare(measurements,stored,owner);
    checkOwner(owner);
    const payload = {
      brand: product.brand,
      name: product.name,
      product_type: product.productType,
      size: product.size,
      condition: product.condition,
      price: product.price,
      description: product.description,
      measurements,
      updated_at: new Date(Math.max(Date.now(), (Date.parse(existing?.updatedAt) || 0) + 1)).toISOString()
    };
    const persist = async () => {
      checkOwner(owner);
      let query;
      if (isExisting) {
        query = client.from("saved_products").update(payload).eq("id", product.id);
        if (existing.updatedAt != null) query = query.eq("updated_at", existing.updatedAt);
      } else {
        query = client.from("saved_products").insert({ ...payload, user_id: owner });
      }
      const { data, error } = await requestWithTimeout(query.select().single());
      checkOwner(owner);
      if (isExisting && error?.code === "PGRST116") throw conflict();
      if (error) throw error;
      if (!data?.id) throw conflict();
      indexRequests.clear();
      const result=savedFromRow(data);
      if(uploaded&&result.measurements.__productImage?.path)ShopSpace.hydrate(result.measurements,uploaded);
      return result;
    };
    if (measurements.__kind === "expense") {
      delete measurements.__productCode;
      return persist();
    }
    const existingCode = String(stored.__productCode || "").trim();
    if (existingCode) {
      // A product keeps its number through sale, restore, edits and photo changes.
      measurements.__productCode = existingCode;
      return persist();
    }
    return saveWithNewProductCode(measurements, persist, owner, Boolean(measurements.__importKey));
  }

  // A local change between attempts must not be mistaken for an earlier
  // successful transfer, even if that editor didn't update the timestamp.
  async function importVersion(product) {
    const source = JSON.stringify(product);
    if (window.crypto?.subtle && typeof TextEncoder !== "undefined") {
      const bytes = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(source));
      return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
    }
    // Older non-HTTPS environments have no Web Crypto. Keep a bounded,
    // exact marker for small records and decline larger transfers safely.
    if (source.length > 4096) throw new Error("안전한 연결에서 장부를 동기화해 주세요.");
    return source;
  }

  async function importLocal(products) {
    await ready();
    const owner = currentUser?.id;
    checkOwner(owner);
    const keys = new Set();
    const prepared = await Promise.all(products.map(async product => {
      const m = normalizeMeasurements(product.measurements);
      const key = String(m.__importKey || "").trim();
      if (!key || keys.has(key)) throw new Error("동기화할 상품의 고유번호를 확인해 주세요.");
      keys.add(key);
      const version = await importVersion(product);
      const measurements = { ...m, __importKey: key, __importVersion: version };
      if (product.soldAt && !m.__soldAt) measurements.__soldAt = product.soldAt;
      return { ...product, id: null, measurements };
    }));
    if (!prepared.length) return [];
    const execute = async () => {
      checkOwner(owner);
      // Use a fresh projection for each retry. A previous insert may have
      // succeeded even if the connection was lost before its response arrived.
      const imported = new Map();
      for (let offset = 0; ; offset += 500) {
        const query = client.from("saved_products").select("id,m_importKey:measurements->__importKey,m_importVersion:measurements->__importVersion")
          .order("id", { ascending: true }).range(offset, offset + 499);
        const { data, error } = await requestWithTimeout(query);
        if (error) throw error;
        checkOwner(owner);
        for (const row of data) {
          if (!keys.has(row.m_importKey)) continue;
          if (imported.has(row.m_importKey)) throw new Error("이미 중복된 기록이 있습니다. 원본을 보관했습니다.");
          imported.set(row.m_importKey, row);
        }
        if (data.length < 500) break;
      }
      const results = [];
      for (const product of prepared) {
        checkOwner(owner);
        const key = product.measurements.__importKey;
        const previous = imported.get(key);
        if (previous && previous.m_importVersion !== product.measurements.__importVersion) {
          throw new Error(`‘${product.name || "상품"}’ 기록이 동기화 도중 변경되었습니다. 브라우저 원본과 클라우드를 확인해 주세요.`);
        }
        const confirmed = previous ? await getSaved(previous.id) : await saveSavedNow(product, null, owner);
        checkOwner(owner);
        if (!confirmed?.id || confirmed.measurements?.__importKey !== key) {
          throw new Error("동기화 결과를 확인하지 못했습니다. 원본을 보관했습니다.");
        }
        results.push(confirmed);
      }
      return results;
    };
    const lock = "select-shop-import-" + owner;
    return serializeSave(lock, () => window.navigator?.locks?.request
      ? window.navigator.locks.request(lock, execute)
      : execute());
  }

  async function deleteSaved(id) {
    await ready();
    if (!currentUser) return false;
    const { error } = await client.from("saved_products").delete().eq("id", id);
    if (error) throw error;
    return true;
  }

  async function listCatalog() {
    await ready();
    if (!currentUser) return null;
    const { data, error } = await requestWithTimeout(client.from("inventory_products").select("*").order("updated_at", { ascending: false }));
    if (error) throw error;
    return data.map(catalogFromRow);
  }

  async function syncCatalog(products, replace) {
    await ready();
    if (!currentUser) return false;
    if (replace) {
      const { error } = await client.from("inventory_products").delete().eq("user_id", currentUser.id);
      if (error) throw error;
    }
    const rows = products.map(product => ({
      user_id: currentUser.id,
      product_key: product.barcode ? `barcode:${product.barcode}` : product.code ? `code:${product.code}` : `name:${product.name.toLowerCase().replace(/\s+/g, "")}`,
      code: product.code || "",
      barcode: product.barcode || "",
      name: product.name,
      brand: product.brand || "",
      size: product.size || "",
      product_type: product.type || "상의",
      price: Number(product.price || 0),
      updated_at: new Date().toISOString()
    }));
    for (let index = 0; index < rows.length; index += 300) {
      const { error } = await client.from("inventory_products").upsert(rows.slice(index, index + 300), { onConflict: "user_id,product_key" });
      if (error) throw error;
    }
    return true;
  }

  const uploadSites = [["carrot", "당근"], ["bunjang", "번개장터"], ["fruits", "후르츠"]];

  function uploadSource(product) {
    const measurements = normalizeMeasurements(product?.measurements);
    return product?.uploadSites ?? measurements.__uploadSites;
  }

  function uploadState(product) {
    let source = uploadSource(product) ?? {};
    if (typeof source === "string") {
      try { source = JSON.parse(source); } catch (_error) { source = {}; }
    }
    return Object.fromEntries(uploadSites.map(([key, label]) => [
      key,
      Array.isArray(source) ? source.includes(key) || source.includes(label) : Boolean(source?.[key] || source?.[label])
    ]));
  }

  function hasUploadMetadata(product) {
    return uploadSource(product) !== undefined && uploadSource(product) !== null;
  }

  function withUploadState(product, state) {
    return {
      ...product,
      uploadSites: state,
      measurements: { ...normalizeMeasurements(product?.measurements), __uploadSites: state }
    };
  }

  function localSavedProducts() {
    try { return JSON.parse(localStorage.getItem("select-saved-products") || "[]"); } catch (_error) { return []; }
  }

  function saveLocalUploadState(id, state) {
    const products = localSavedProducts();
    const index = products.findIndex(product => String(product.id) === String(id));
    if (index >= 0) {
      products[index] = withUploadState(products[index], state);
      localStorage.setItem("select-saved-products", JSON.stringify(products));
    }
  }

  function preserveLocalUploadState() {
    if (!window.Storage || Storage.prototype.__selectUploadSitesPatched) return;
    const originalSetItem = Storage.prototype.setItem;
    Object.defineProperty(Storage.prototype, "__selectUploadSitesPatched", { value: true });
    Storage.prototype.setItem = function (key, value) {
      if (key === "select-saved-products") {
        try {
          const next = JSON.parse(value);
          if (Array.isArray(next)) {
            const previous = localSavedProducts();
            const previousById = new Map(previous.map(product => [String(product.id), product]));
            value = JSON.stringify(next.map(product => {
              if (hasUploadMetadata(product)) return product;
              const previousState = uploadState(previousById.get(String(product.id)));
              return hasUploadMetadata(previousById.get(String(product.id))) ? withUploadState(product, previousState) : product;
            }));
          }
        } catch (_error) {}
      }
      return originalSetItem.call(this, key, value);
    };
  }

  function setupProductUploadChecks() {
    if (!/\/products\/?$/.test(location.pathname)) return;
    preserveLocalUploadState();
    const stateById = new Map();

    function ensureStyles() {
      if (document.getElementById("uploadSitesStyle")) return;
      const style = document.createElement("style");
      style.id = "uploadSitesStyle";
      style.textContent = ".upload-sites{display:flex;align-items:center;gap:6px;min-width:188px}.upload-check{display:inline-flex;align-items:center;gap:4px;height:28px;padding:0 8px;border:1px solid #d6dee8;border-radius:7px;background:#fff;color:#526075;font-size:9px;font-weight:750}.upload-check.checked{border-color:#b9cdf8;background:#f7faff;color:#356ae6}.upload-check input{width:13px;height:13px;margin:0;accent-color:#356ae6}.upload-check.saving{opacity:.55}";
      document.head.appendChild(style);
    }

    function controlFor(id, key, label, checked) {
      const wrap = document.createElement("label");
      wrap.className = "upload-check" + (checked ? " checked" : "");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = checked;
      input.setAttribute("aria-label", `${label} 업로드 완료`);
      input.onchange = () => saveUploadCheck(id, key, input.checked, input, wrap);
      const text = document.createElement("span");
      text.textContent = label;
      wrap.append(input, text);
      return wrap;
    }

    function controls(id) {
      const state = stateById.get(String(id)) || {};
      const box = document.createElement("div");
      box.className = "upload-sites";
      uploadSites.forEach(([key, label]) => box.appendChild(controlFor(id, key, label, Boolean(state[key]))));
      return box;
    }

    function enhanceTable() {
      ensureStyles();
      const head = document.getElementById("tableHead");
      const body = document.getElementById("tableBody");
      if (!head || !body) return;
      const headers = [...head.querySelectorAll("th")];
      const isSavedTable = /관리 가격|판매 예정가|실제 판매가/.test(head.textContent);
      if (isSavedTable && !head.querySelector("[data-upload-sites-head]")) {
        const existingUploadHeader = headers.find(header => header.textContent.trim() === "업로드 확인");
        if (existingUploadHeader) existingUploadHeader.dataset.uploadSitesHead = "";
        const productHeader = headers.find(header => header.textContent.trim() === "상품명");
        if (!existingUploadHeader && productHeader) {
          const uploadHeader = document.createElement("th");
          uploadHeader.dataset.uploadSitesHead = "";
          uploadHeader.textContent = "업로드 확인";
          productHeader.after(uploadHeader);
        }
      }
      body.querySelectorAll("tr").forEach(row => {
        const deleteButton = row.querySelector("[data-delete]");
        if (!deleteButton) return;
        const existingCell = row.querySelector("[data-upload-sites-cell]");
        if (existingCell) {
          existingCell.replaceChildren(controls(deleteButton.dataset.delete));
          return;
        }
        if (row.querySelector(".upload-sites")) return;
        const nameCell = row.querySelector(".product-name");
        if (!nameCell) return;
        const cell = document.createElement("td");
        cell.dataset.uploadSitesCell = "";
        cell.appendChild(controls(deleteButton.dataset.delete));
        nameCell.after(cell);
      });
    }

    async function refreshUploadStates() {
      try {
        await ready();
        const products = currentUser ? await listSaved() : localSavedProducts();
        stateById.clear();
        products.forEach(product => stateById.set(String(product.id), uploadState(product)));
      } catch (_error) {}
      enhanceTable();
    }

    async function saveUploadCheck(id, key, checked, input, label) {
      const previous = stateById.get(String(id)) || {};
      const next = { ...previous, [key]: checked };
      stateById.set(String(id), next);
      label.classList.toggle("checked", checked);
      label.classList.add("saving");
      input.disabled = true;
      try {
        await ready();
        if (currentUser) {
          const product = await getSaved(id);
          if (product) await saveSaved(withUploadState(product, next));
        } else {
          saveLocalUploadState(id, next);
        }
      } catch (error) {
        stateById.set(String(id), previous);
        input.checked = !checked;
        label.classList.toggle("checked", !checked);
        alert(error.message || "업로드 체크 상태를 저장하지 못했습니다.");
      } finally {
        input.disabled = false;
        label.classList.remove("saving");
      }
    }

    const start = () => {
      refreshUploadStates();
      const body = document.getElementById("tableBody");
      const head = document.getElementById("tableHead");
      if (!body || !head) return setTimeout(start, 100);
      new MutationObserver(enhanceTable).observe(body, { childList: true });
      new MutationObserver(enhanceTable).observe(head, { childList: true });
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();
    listeners.push(refreshUploadStates);
  }

  window.SelectCloud = {
    __productMetadataPatch: true,
    client,
    ready,
    get user() { return currentUser; },
    bindAuth,
    listSaved,
    listSavedImages,
    listSavedImageIds,
    productImage,
    nextProductCode,
    getSaved,
    saveSaved,
    updateSavedMetadata,
    patchLedger,
    importLocal,
    deleteSaved,
    listCatalog,
    syncCatalog,
    setStatus: updateAuthUI
  };
  initialize().catch(error => {
    authFailure = error;
    initialized = true;
    readyResolve(null);
    updateAuthUI(error.message || "클라우드 연결을 확인하지 못했습니다.");
  });
})();

