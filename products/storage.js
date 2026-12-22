(function () {
  const names = () => window.ShopSpace?.locationNames?.() || ["1호점", "2호점", "창고"];
  const pending = new Map();

  function locationOf(product) {
    const value = measurementsOf(product).__storageLocation;
    return typeof value==="string" ? value : "";
  }

  function control(product) {
    const id = String(product.id);
    const value = pending.has(id) ? pending.get(id) : locationOf(product);
    const locations = names();
    const label = [product.brand, product.name, "보관 위치"].filter(Boolean).join(" ");
    return `<select class="storage-location" data-storage-id="${esc(id)}" aria-label="${esc(label)}" ${pending.has(id) ? 'disabled aria-busy="true"' : ""}>
      <option value="" ${value ? "" : "disabled selected"}>${value ? "미지정" : "위치 선택"}</option>
      ${value && !locations.includes(value) ? `<option selected data-legacy value="${esc(value)}">${esc(value)} (기존)</option>` : ""}
      ${locations.map(location => `<option value="${esc(location)}" ${value === location ? "selected" : ""}>${esc(location)}</option>`).join("")}
    </select>`;
  }

  async function change(select) {
    const id = select.dataset.storageId;
    const value = select.value;
    if ((value && !names().includes(value)) || pending.has(id)) return;
    const previous = saved.find(product => String(product.id) === id);
    if (!previous) return;
    pending.set(id, value);
    select.disabled = true;
    select.setAttribute("aria-busy", "true");
    let selected = locationOf(previous);
    try {
      const patch = { __storageLocation: value };
      const updated = await ShopLedger.patch(previous, patch, {}, "보관 위치 변경");
      const index = saved.findIndex(product => String(product.id) === id);
      if (index >= 0) saved[index] = updated;
      selected = value;
    } catch (error) {
      alert(error.message || "보관 위치를 저장하지 못했습니다. 다시 선택해 주세요.");
    } finally {
      pending.delete(id);
      document.querySelectorAll("[data-storage-id]").forEach(control => {
        if (control.dataset.storageId !== id) return;
        const old=control.querySelector('[data-legacy]');
        if(old && old.value!==selected)old.remove();
        control.value = selected;
        control.options[0].disabled=!selected;
        control.options[0].textContent=selected?"미지정":"위치 선택";
        control.disabled = false;
        control.removeAttribute("aria-busy");
      });
    }
  }

  window.SelectProductStorage = { control };
  document.addEventListener("change", event => {
    if (event.target.matches("select[data-storage-id]")) change(event.target);
  });
})();
