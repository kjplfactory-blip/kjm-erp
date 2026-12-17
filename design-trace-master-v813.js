/* Khushali Jewells ERP v813: responsive saves, sync, and active Job Card metal issue. */
(function initializeDesignTraceMasterV813() {
  window.__KJM_CATEGORY_MASTER_BUILD__ = 813;
  const normalizeCode = (value = "") => String(value || "").trim().toUpperCase().replace(/\s+/g, " ");
  const normalizeSubcategory = (value = "") => normalizeCode(value)
    .replace(/[^A-Z0-9 _-]/g, "")
    .replace(/\s+/g, " ")
    .slice(0, 30);
  const nowIso = () => new Date().toISOString();
  const baseDesignCategoryNames = designCategoryNames;
  const baseDefaultDesignItemKeys = defaultDesignItemKeysForCategory;
  const baseDesignOrderRingKeys = designOrderRingKeys;
  const baseSetItemFamilyKeys = setItemFamilyKeys;
  const baseDesignOrderCmKeys = designOrderCmKeys;
  const baseDesignOrderGenericItemKeys = designOrderGenericItemKeys;
  const baseRenderCategoryOptions = renderCategoryOptions;
  const baseAddOrderItemRow = addOrderItemRow;
  const baseUpdateOrderItemCategoryFields = updateOrderItemCategoryFields;
  const baseRenderDesignTrace = renderDesignTrace;
  const baseSwitchOrderPage = switchOrderPage;
  const baseRender = render;

  const knownCategoryFamilies = [
    { root: "CB", keys: ["CL", "CG"] },
    { root: "CBR", keys: ["CLR", "CGR"] },
    { root: "CM", keys: [...CM_ITEM_KEYS] },
    { root: "PS", keys: [...PS_ITEM_KEYS] },
    { root: "TM", keys: [...TM_ITEM_KEYS] },
    { root: "PND", keys: [...PND_ITEM_KEYS] },
    { root: "NS", keys: [...NS_ITEM_KEYS] },
    { root: "CN", keys: [...CN_ITEM_KEYS] },
    { root: "MM", keys: [...MM_ITEM_KEYS] },
  ];
  const familyRootByCode = new Map(knownCategoryFamilies.flatMap((family) =>
    [family.root, ...family.keys].map((key) => [normalizeCode(key), family.root])
  ));
  let normalizedMasterSignature = "";
  let masterRepairPending = false;
  let categoryRefreshQueued = false;

  let traceMode = "product";
  let partyQuery = "";
  let selectedPartyKey = "";
  let selectedMasterCategory = "";
  let partyInputTimer = null;

  function canonicalCategory(category = "") {
    const code = normalizeCode(category);
    return familyRootByCode.get(code) || code;
  }

  function baseFamilyKeys(category = "") {
    const root = canonicalCategory(category);
    const family = knownCategoryFamilies.find((item) => item.root === root);
    const defaults = family?.keys?.length ? family.keys : baseDefaultDesignItemKeys(root);
    return [...new Set((defaults || []).map(normalizeSubcategory).filter(Boolean))];
  }

  function designNoiseCodes() {
    const values = [];
    (state.designs || []).forEach((design) => values.push(design.number, design.name));
    (state.orders || []).forEach((order) => values.push(order.item, order.designName, order.designNo));
    return new Set(values.map(normalizeSubcategory).filter(Boolean));
  }

  function validSubcategory(value = "", category = "") {
    const key = normalizeSubcategory(value);
    if (!key || key === DEFAULT_STONE_ITEM_KEY) return "";
    if (!/^[A-Z0-9][A-Z0-9 _-]{0,29}$/.test(key)) return "";
    return key;
  }

  function normalizeMaster() {
    const rows = Array.isArray(state.designCategoryMaster) ? state.designCategoryMaster : [];
    const before = JSON.stringify(rows);
    if (before === normalizedMasterSignature) return rows;
    const merged = new Map();
    rows.forEach((record) => {
      const category = canonicalCategory(record?.category);
      if (!category) return;
      const previous = merged.get(category);
      const cleanSubcategories = (Array.isArray(record?.subcategories) ? record.subcategories : [])
        .map((value) => validSubcategory(value, category)).filter(Boolean);
      const next = previous || {
        ...record,
        id: record?.id || `design-category-${category.toLowerCase().replace(/[^a-z0-9]+/g, "-") || crypto.randomUUID()}`,
        category,
        subcategories: [],
        createdAt: record?.createdAt || "",
        updatedAt: record?.updatedAt || "",
        updatedBy: record?.updatedBy || "",
        active: record?.active !== false,
        inactiveSubcategories: [],
      };
      next.subcategories = [...new Set([...next.subcategories, ...cleanSubcategories])];
      next.inactiveSubcategories = [...new Set([
        ...(next.inactiveSubcategories || []),
        ...(Array.isArray(record?.inactiveSubcategories) ? record.inactiveSubcategories : [])
          .map((value) => validSubcategory(value, category)).filter(Boolean),
      ])].filter((value) => !next.subcategories.includes(value));
      next.active = record?.active !== false;
      if (previous && String(record?.updatedAt || "") > String(previous.updatedAt || "")) {
        next.updatedAt = record.updatedAt || next.updatedAt;
        next.updatedBy = record.updatedBy || next.updatedBy;
      }
      merged.set(category, next);
    });
    state.designCategoryMaster = [...merged.values()].map((record) => ({
      ...record,
      subcategories: record.subcategories.length ? record.subcategories : inferSubcategories(record.category),
      inactiveSubcategories: record.inactiveSubcategories || [],
      active: record.active !== false,
    }));
    normalizedMasterSignature = JSON.stringify(state.designCategoryMaster);
    if (normalizedMasterSignature !== before) masterRepairPending = true;
    return state.designCategoryMaster;
  }

  function masterRecord(category = "") {
    const code = canonicalCategory(category);
    return normalizeMaster().find((record) => record.category === code) || null;
  }

  function inferSubcategories(category = "") {
    const code = canonicalCategory(category);
    if (!code) return [];
    const keys = [...baseFamilyKeys(code)];
    const unique = [...new Set(keys.filter((key) => key && key !== DEFAULT_STONE_ITEM_KEY))];
    return unique.length ? unique : [code];
  }

  function categorySubcategories(category = "") {
    const code = canonicalCategory(category);
    if (!code) return [];
    const record = masterRecord(code);
    if (record) {
      if (record.active === false) return [];
      return record.subcategories.length ? [...record.subcategories] : [code];
    }
    return inferSubcategories(code);
  }

  function familyMasterRecord(category = "") {
    return masterRecord(canonicalCategory(category));
  }

  designCategoryNames = function designCategoryNamesV806() {
    const names = new Map();
    baseDesignCategoryNames().forEach((category) => {
      const root = canonicalCategory(category);
      if (root) names.set(root, root);
    });
    normalizeMaster().forEach((record) => names.set(record.category, record.category));
    return [...names.values()].sort((left, right) => left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" }));
  };

  renderCategoryOptions = function renderCategoryOptionsV806(selected = "") {
    const selectedCategory = canonicalCategory(selected);
    const activeCategories = designCategoryNames().filter((category) => masterRecord(category)?.active !== false);
    if (selectedCategory && !activeCategories.includes(selectedCategory)) activeCategories.push(selectedCategory);
    return ['<option value="">Select category</option>', ...activeCategories.map((category) =>
      `<option value="${escapeHtml(category)}" ${category === selectedCategory ? "selected" : ""}>${escapeHtml(category)}</option>`
    )].join("");
  };

  defaultDesignItemKeysForCategory = function defaultDesignItemKeysForCategoryV806(category = "") {
    const record = familyMasterRecord(category) || masterRecord(category);
    if (record) return record.active === false ? [] : (record.subcategories.length ? [...record.subcategories] : [canonicalCategory(category)]);
    return inferSubcategories(category);
  };

  designOrderRingKeys = function designOrderRingKeysV806(design = null, category = "") {
    const resolvedCategory = canonicalCategory(design?.category || category);
    const keys = categorySubcategories(resolvedCategory).map((key) => key === "CLR" ? "CL" : key === "CGR" ? "CG" : key)
      .filter((key) => ["CL", "CG"].includes(key));
    return [...new Set(keys)].length ? [...new Set(keys)] : baseDesignOrderRingKeys(design, category);
  };

  setItemFamilyKeys = function setItemFamilyKeysV806(value = "") {
    const root = canonicalCategory(value);
    const family = knownCategoryFamilies.find((item) => item.root === root);
    if (!family || ["CB", "CBR"].includes(root)) return baseSetItemFamilyKeys(value);
    return categorySubcategories(root);
  };

  designOrderCmKeys = function designOrderCmKeysV806(design = null, category = "") {
    const resolvedCategory = canonicalCategory(design?.category || category);
    const keys = categorySubcategories(resolvedCategory);
    return keys.length ? keys : baseDesignOrderCmKeys(design, category);
  };

  designOrderGenericItemKeys = function designOrderGenericItemKeysV806(design = null, category = "") {
    const resolvedCategory = canonicalCategory(design?.category || category);
    if (isCbCategory(resolvedCategory) || isSetItemCategory(resolvedCategory)) return [];
    const keys = categorySubcategories(resolvedCategory);
    return keys.length ? keys : baseDesignOrderGenericItemKeys(design, category);
  };

  applyDesignToOrderItem = function applyDesignToOrderItemV806(row, designId) {
    const design = findById("designs", designId);
    if (!row || !design) return;
    const category = canonicalCategory(design.category);
    row.querySelector('[name="category"]').value = category;
    if (isSetItemCategory(category) && !row.querySelector('[name="cmItemType"]').value) {
      row.querySelector('[name="cmItemType"]').value = defaultCmItemTypeForDesign(design, category);
    }
    updateOrderItemCategoryFields(row);
    renderOrderEntrySummary();
  };

  updateOrderItemDesignOptions = function updateOrderItemDesignOptionsV806(row, selectedDesignId = "") {
    if (!row) return;
    const category = canonicalCategory(row.querySelector('[name="category"]').value);
    const query = String(row.querySelector('[name="designSearch"]')?.value || "").trim();
    const select = row.querySelector('[name="designId"]');
    const multiSelect = row.querySelector('[name="designIds"]');
    const previousMultiValues = selectedOrderDesignIds(row);
    const categoryDesigns = category
      ? sortedDesigns().filter((design) => canonicalCategory(design.category || "Uncategorised") === category)
      : sortedDesigns();
    const multiDesignSource = category ? categoryDesigns : [];
    const designs = query ? categoryDesigns.filter((design) => designMatchesOrderSearch(design, query)) : categoryDesigns;
    const multiDesigns = query ? multiDesignSource.filter((design) => designMatchesOrderSearch(design, query)) : multiDesignSource;
    const placeholder = query && !designs.length ? "No matching design" : category ? "Select design" : "Type design or select category";
    const previousValue = selectedDesignId || select.value;
    const exactMatch = query ? exactOrderDesignMatch(categoryDesigns, query) : null;
    select.innerHTML = `<option value="">${placeholder}</option>` + designs.map((design) =>
      `<option value="${design.id}">${escapeHtml(designText(design))}</option>`
    ).join("");
    if (multiSelect) {
      multiSelect.innerHTML = multiDesigns.length
        ? multiDesigns.map((design) => `<option value="${design.id}">${escapeHtml(designText(design))}</option>`).join("")
        : `<option value="">${category ? "No designs in this category" : "Select category first"}</option>`;
    }
    setOrderMultiDesignSelection(row, previousMultiValues);
    if (exactMatch) {
      select.value = exactMatch.id;
      applyDesignToOrderItem(row, exactMatch.id);
      return;
    }
    select.value = designs.some((design) => design.id === previousValue) ? previousValue : "";
  };

  function rowSubcategories(row) {
    const category = row?.querySelector('[name="category"]')?.value || "";
    const design = findById("designs", row?.querySelector('[name="designId"]')?.value || "");
    if (isCbCategory(category)) return designOrderRingKeys(design, category);
    if (isSetItemCategory(category)) return designOrderCmKeys(design, category);
    return designOrderGenericItemKeys(design, category);
  }

  function enhanceOrderRow(row) {
    if (!row || row.dataset.mode === "saved") return row;
    const keys = rowSubcategories(row);
    const category = row.querySelector('[name="category"]')?.value || "";
    const sourceSelect = isCbCategory(category)
      ? row.querySelector('[name="ringType"]')
      : isSetItemCategory(category)
        ? row.querySelector('[name="cmItemType"]')
        : row.querySelector('[name="designSubItemType"]');
    const sourceLabel = sourceSelect?.closest("label");
    let panel = row.querySelector("[data-subcategory-checkbox-panel]");
    if (!panel) {
      panel = document.createElement("fieldset");
      panel.className = "order-subcategory-checkbox-panel";
      panel.dataset.subcategoryCheckboxPanel = "true";
      sourceLabel?.insertAdjacentElement("afterend", panel);
    }
    document.querySelectorAll("#order-item-list .order-item-row[data-mode='entry'] [data-legacy-subcategory-control]").forEach((control) => {
      control.classList.remove("hidden");
    });
    row.querySelectorAll(".cb-field, .cm-field, .design-subitem-field").forEach((label) => {
      if (label === sourceLabel) {
        label.dataset.legacySubcategoryControl = "true";
        label.classList.add("hidden");
      }
    });
    if (!keys.length || !category) {
      panel.classList.add("hidden");
      panel.innerHTML = "";
      return row;
    }
    const currentValues = new Set(String(sourceSelect?.value || "").split("+").map(normalizeSubcategory).filter(Boolean));
    if (!currentValues.size && keys.length === 1) currentValues.add(keys[0]);
    panel.classList.remove("hidden");
    panel.innerHTML = `
      <legend>Subcategories</legend>
      <div class="order-subcategory-checkbox-actions">
        <button class="ghost-button" type="button" data-subcategory-check-action="all">Select All</button>
        <button class="ghost-button" type="button" data-subcategory-check-action="clear">Clear</button>
      </div>
      <div class="order-subcategory-checkbox-grid">
        ${keys.map((key) => `<label><input type="checkbox" data-subcategory-check value="${escapeHtml(key)}" ${currentValues.has(key) ? "checked" : ""}><span>${escapeHtml(stoneItemInputValue(key))}</span></label>`).join("")}
      </div>`;
    panel.onchange = (event) => {
      if (!event.target.matches("[data-subcategory-check]")) return;
      syncSubcategoryCheckboxSelection(row, sourceSelect, keys);
    };
    panel.onclick = (event) => {
      const action = event.target.closest?.("[data-subcategory-check-action]")?.dataset.subcategoryCheckAction;
      if (!action) return;
      panel.querySelectorAll("[data-subcategory-check]").forEach((input) => { input.checked = action === "all"; });
      syncSubcategoryCheckboxSelection(row, sourceSelect, keys);
    };
    return row;
  }

  function syncSubcategoryCheckboxSelection(row, sourceSelect, keys = []) {
    if (!row || !sourceSelect) return;
    const selected = [...row.querySelectorAll("[data-subcategory-check]:checked")]
      .map((input) => normalizeSubcategory(input.value))
      .filter((value) => keys.includes(value));
    const combinedValue = selected.join("+");
    if (combinedValue && ![...sourceSelect.options].some((option) => option.value === combinedValue)) {
      sourceSelect.add(new Option(combinedValue, combinedValue));
    }
    sourceSelect.value = combinedValue;
    if (isCbCategory(row.querySelector('[name="category"]')?.value || "")) {
      sourceSelect.value = selected.includes("CL") && selected.includes("CG") ? "CL+CG" : selected[0] || "";
    }
    baseUpdateOrderItemCategoryFields(row);
    enhanceOrderRow(row);
    updateOrderItemStonePreview(row);
    renderOrderEntrySummary();
    saveOrderDraft();
  }

  addOrderItemRow = function addOrderItemRowV806(...args) {
    return enhanceOrderRow(baseAddOrderItemRow(...args));
  };

  updateOrderItemCategoryFields = function updateOrderItemCategoryFieldsV806(row) {
    baseUpdateOrderItemCategoryFields(row);
    enhanceOrderRow(row);
  };

  function categoryControlSignature() {
    return designCategoryNames().map((category) =>
      `${normalizeCode(category)}:${categorySubcategories(category).map(normalizeSubcategory).join(",")}`
    ).join("|");
  }

  function categorySelectIsCurrent(select, signature) {
    if (!select || select.dataset.categoryMasterSignature !== signature) return false;
    const expected = designCategoryNames().map(normalizeCode);
    const actual = [...select.options].map((option) => normalizeCode(option.value)).filter(Boolean);
    return actual.length === expected.length && actual.every((value, index) => value === expected[index]);
  }

  function refreshJobOrderCategoryControls({ force = false } = {}) {
    const signature = categoryControlSignature();
    document.querySelectorAll('#order-item-list .order-item-row[data-mode="entry"]').forEach((row) => {
      const select = row.querySelector('[name="category"]');
      if (!select) return;
      enhanceOrderRow(row);
      if (!force && categorySelectIsCurrent(select, signature)) return;
      const selected = select.value;
      const selectedDesignId = row.querySelector('[name="designId"]')?.value || "";
      select.innerHTML = renderCategoryOptions(selected);
      select.value = selected;
      select.dataset.categoryMasterSignature = signature;
      updateOrderItemDesignOptions(row, selectedDesignId);
      updateOrderItemCategoryFields(row);
    });
    if (force) renderDesignCategoryDatalist();
  }

  function queueCategoryRefresh(options = {}) {
    if (categoryRefreshQueued) return;
    categoryRefreshQueued = true;
    window.requestAnimationFrame(() => {
      categoryRefreshQueued = false;
      const createPage = document.getElementById("order-page-create");
      if (createPage?.classList.contains("active-order-page")) {
        refreshJobOrderCategoryControls(options);
      }
    });
  }

  switchOrderPage = function switchOrderPageV806(page) {
    const result = baseSwitchOrderPage(page);
    if (page === "create") queueCategoryRefresh({ force: true });
    return result;
  };

  render = function renderV806(...args) {
    const result = baseRender(...args);
    const createPage = document.getElementById("order-page-create");
    if (createPage?.classList.contains("active-order-page")) {
      queueCategoryRefresh();
    }
    return result;
  };

  window.__KJM_REPAIR_JOB_CATEGORY_CONTROLS__ = refreshJobOrderCategoryControls;

  function canManageMaster() {
    return Boolean(currentUser && !isReadOnlyUser() && (isOwner() || isManagerUser()));
  }

  function saveMaster(message = "Category master updated.", changedKeys = ["designCategoryMaster"]) {
    normalizeMaster();
    masterRepairPending = false;
    invalidateRenderCache();
    const saved = saveState({ alertOnFailure: true, context: "Category / Subcategory Master", changedStateKeys: changedKeys });
    if (!saved) return false;
    refreshJobOrderCategoryControls({ force: true });
    renderDesignCategoryMaster();
    alert(message);
    return true;
  }

  function addMasterEntry(form) {
    if (!canManageMaster()) {
      alert("Only Owner or Manager can modify Category & Subcategory Master.");
      return;
    }
    const category = canonicalCategory(form?.elements.newCategory?.value || form?.elements.category?.value);
    const requestedSubcategory = normalizeSubcategory(form?.elements.subcategory?.value);
    if (!category) {
      alert("Enter a Category.");
      form?.elements.category?.focus();
      return;
    }
    const existing = masterRecord(category);
    const inferred = existing ? [...existing.subcategories] : inferSubcategories(category);
    const subcategory = validSubcategory(requestedSubcategory || category, category);
    if (!subcategory) {
      alert("Enter a Subcategory name using letters, numbers, spaces, hyphens, or underscores.");
      form?.elements.subcategory?.focus();
      return;
    }
    if (inferred.includes(subcategory)) {
      alert(`${subcategory} already exists under ${category}.`);
      return;
    }
    inferred.push(subcategory);
    const stamp = nowIso();
    const next = {
      ...(existing || {}),
      id: existing?.id || crypto.randomUUID(),
      category,
      subcategories: [...new Set(inferred)],
      createdAt: existing?.createdAt || stamp,
      updatedAt: stamp,
      updatedBy: currentUserConfig()?.name || currentUser?.id || "",
      active: true,
      inactiveSubcategories: (existing?.inactiveSubcategories || []).filter((value) => value !== subcategory),
    };
    state.designCategoryMaster = existing
      ? state.designCategoryMaster.map((record) => record.id === existing.id ? next : record)
      : [...state.designCategoryMaster, next];
    selectedMasterCategory = category;
    if (form) {
      form.elements.subcategory.value = "";
      if (form.elements.newCategory) form.elements.newCategory.value = "";
    }
    saveMaster(`${subcategory} is now available under ${category} during Job Card creation.`);
  }

  function renameCategory(record) {
    const nextCategory = normalizeCode(prompt("Enter the corrected Category name:", record.category) || "");
    if (!nextCategory || nextCategory === record.category) return;
    if (masterRecord(nextCategory)) {
      alert("That Category already exists. Add the required subcategory to the existing Category instead.");
      return;
    }
    const affectedDesigns = (state.designs || []).filter((design) => canonicalCategory(design.category) === record.category);
    if (!confirm(`Rename ${record.category} to ${nextCategory}?\n\n${affectedDesigns.length} Design Master record(s) will use the new Category. Existing Job Cards will not change.`)) return;
    record.category = nextCategory;
    record.updatedAt = nowIso();
    record.updatedBy = currentUserConfig()?.name || currentUser?.id || "";
    affectedDesigns.forEach((design) => { design.category = nextCategory; });
    saveMaster(`Category renamed to ${nextCategory}.`, ["designCategoryMaster", "designs"]);
  }

  function renameSubcategory(record, subcategory) {
    const nextSubcategory = normalizeSubcategory(prompt("Enter the corrected Subcategory:", subcategory) || "");
    if (!nextSubcategory || nextSubcategory === subcategory) return;
    if (record.subcategories.includes(nextSubcategory)) {
      alert("That Subcategory already exists in this Category.");
      return;
    }
    record.subcategories = record.subcategories.map((value) => value === subcategory ? nextSubcategory : value);
    record.updatedAt = nowIso();
    record.updatedBy = currentUserConfig()?.name || currentUser?.id || "";
    (state.designs || []).filter((design) => canonicalCategory(design.category) === record.category).forEach((design) => {
      if (!Array.isArray(design.itemKeys)) return;
      design.itemKeys = design.itemKeys.map((value) => normalizeSubcategory(value) === subcategory ? nextSubcategory : value);
    });
    saveMaster(`${subcategory} renamed to ${nextSubcategory}. Existing Job Cards were preserved.`, ["designCategoryMaster", "designs"]);
  }

  function removeSubcategory(record, subcategory) {
    const usedByOrders = (state.orders || []).some((order) =>
      canonicalCategory(order.category) === record.category
      && [order.item, order.ringType, order.cmItemType, order.designSubItemType]
        .some((value) => String(value || "").split("+").map(normalizeSubcategory).includes(subcategory))
    );
    if (!confirm(`${usedByOrders ? "Deactivate" : "Delete"} ${subcategory} from new Job Card selection under ${record.category}?\n\nExisting Job Cards will remain unchanged.`)) return;
    record.subcategories = record.subcategories.filter((value) => value !== subcategory);
    if (usedByOrders) record.inactiveSubcategories = [...new Set([...(record.inactiveSubcategories || []), subcategory])];
    record.updatedAt = nowIso();
    record.updatedBy = currentUserConfig()?.name || currentUser?.id || "";
    saveMaster(`${subcategory} ${usedByOrders ? "deactivated" : "deleted"} from future Job Card selection.`);
  }

  function toggleCategoryActive(record) {
    record.active = record.active === false;
    record.updatedAt = nowIso();
    record.updatedBy = currentUserConfig()?.name || currentUser?.id || "";
    saveMaster(`${record.category} ${record.active ? "activated" : "deactivated"} for new Job Cards.`);
  }

  function deleteCategory(record) {
    const designCount = (state.designs || []).filter((design) => canonicalCategory(design.category) === record.category).length;
    const orderCount = (state.orders || []).filter((order) => canonicalCategory(order.category) === record.category).length;
    if (designCount || orderCount) {
      if (!confirm(`${record.category} is used by ${designCount} design(s) and ${orderCount} historical PR item(s). It cannot be physically deleted. Deactivate it for new Job Cards instead?`)) return;
      record.active = false;
      record.updatedAt = nowIso();
      saveMaster(`${record.category} deactivated. Historical data remains available.`);
      return;
    }
    if (!confirm(`Delete unused Category ${record.category}?`)) return;
    state.designCategoryMaster = (state.designCategoryMaster || []).filter((item) => item.id !== record.id);
    selectedMasterCategory = "";
    saveMaster(`${record.category} deleted from Category Master.`);
  }

  function moveSubcategory(record, subcategory, direction) {
    const index = record.subcategories.indexOf(subcategory);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= record.subcategories.length) return;
    const next = [...record.subcategories];
    [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
    record.subcategories = next;
    record.updatedAt = nowIso();
    saveMaster(`${record.category} subcategory order updated.`);
  }

  function masterDisplayRows() {
    return designCategoryNames().map((category) => {
      const record = masterRecord(category);
      return {
        category: normalizeCode(category),
        record,
        subcategories: record?.subcategories?.length ? [...record.subcategories] : inferSubcategories(category),
        inactiveSubcategories: [...(record?.inactiveSubcategories || [])],
        active: record?.active !== false,
        managed: Boolean(record),
        designCount: (state.designs || []).filter((design) => canonicalCategory(design.category) === canonicalCategory(category)).length,
      };
    });
  }

  function renderDesignCategoryMaster() {
    const holder = document.getElementById("category-master-results");
    const count = document.getElementById("category-master-count");
    const form = document.getElementById("category-master-form");
    const datalist = document.getElementById("category-master-category-options");
    if (!holder || !count) return;
    const rows = masterDisplayRows();
    if (selectedMasterCategory && !rows.some((row) => row.category === selectedMasterCategory)) selectedMasterCategory = "";
    count.textContent = `${rows.length} categor${rows.length === 1 ? "y" : "ies"}`;
    if (datalist) datalist.innerHTML = rows.map((row) => `<option value="${escapeHtml(row.category)}"></option>`).join("");
    if (form) {
      const allowed = canManageMaster();
      [...form.elements].forEach((control) => { control.disabled = !allowed; });
      form.classList.toggle("read-only", !allowed);
      const categorySelect = form.elements.category;
      if (categorySelect) {
        categorySelect.innerHTML = `<option value="">Select Category</option>${rows.map((row) => `<option value="${escapeHtml(row.category)}">${escapeHtml(row.category)}${row.active ? "" : " (Inactive)"}</option>`).join("")}`;
        categorySelect.value = selectedMasterCategory;
      }
    }
    const visibleRows = selectedMasterCategory ? rows.filter((row) => row.category === selectedMasterCategory) : [];
    holder.innerHTML = visibleRows.length ? visibleRows.map((row) => `
      <article class="category-master-card ${row.managed ? "managed" : "detected"} ${row.active ? "" : "inactive"}">
        <header>
          <div><strong>${escapeHtml(row.category)}</strong><span>${row.designCount} Design Master record${row.designCount === 1 ? "" : "s"}</span></div>
          <div class="category-master-card-actions">
            <span>${row.active ? (row.managed ? "Active" : "System Default") : "Inactive"}</span>
            ${canManageMaster() && row.record ? `<button class="ghost-button" type="button" data-category-master-action="rename-category" data-category-id="${escapeHtml(row.record.id)}">Rename Category</button>` : ""}
            ${canManageMaster() && row.record ? `<button class="ghost-button" type="button" data-category-master-action="toggle-category" data-category-id="${escapeHtml(row.record.id)}">${row.active ? "Deactivate" : "Activate"}</button>` : ""}
            ${canManageMaster() && row.record ? `<button class="remove" type="button" data-category-master-action="delete-category" data-category-id="${escapeHtml(row.record.id)}">Delete</button>` : ""}
          </div>
        </header>
        <div class="category-master-subcategories">
          ${row.subcategories.map((subcategory) => `
            <span class="category-master-chip">
              <b>${escapeHtml(subcategory)}</b>
              ${canManageMaster() && row.record ? `
                <button type="button" title="Move ${escapeHtml(subcategory)} up" data-category-master-action="move-subcategory-up" data-category-id="${escapeHtml(row.record.id)}" data-subcategory="${escapeHtml(subcategory)}">&uarr;</button>
                <button type="button" title="Move ${escapeHtml(subcategory)} down" data-category-master-action="move-subcategory-down" data-category-id="${escapeHtml(row.record.id)}" data-subcategory="${escapeHtml(subcategory)}">&darr;</button>
                <button type="button" title="Rename ${escapeHtml(subcategory)}" data-category-master-action="rename-subcategory" data-category-id="${escapeHtml(row.record.id)}" data-subcategory="${escapeHtml(subcategory)}">Edit</button>
                <button class="remove" type="button" title="Remove ${escapeHtml(subcategory)}" data-category-master-action="remove-subcategory" data-category-id="${escapeHtml(row.record.id)}" data-subcategory="${escapeHtml(subcategory)}">&times;</button>` : ""}
            </span>`).join("")}
        </div>
        ${row.inactiveSubcategories.length ? `<div class="category-master-inactive"><b>Inactive:</b> ${row.inactiveSubcategories.map(escapeHtml).join(", ")}</div>` : ""}
        <footer><span>${row.managed ? "Used for all new Job Cards" : "Default item selection; add a subcategory above to manage it"}</span><b>${row.subcategories.length} active subcategor${row.subcategories.length === 1 ? "y" : "ies"}</b></footer>
      </article>`).join("") : '<div class="design-trace-empty"><strong>Select a Category</strong><span>Choose a Category above to view and manage only its Subcategories.</span></div>';
  }

  function handleMasterAction(button) {
    if (!canManageMaster()) {
      alert("Only Owner or Manager can modify Category & Subcategory Master.");
      return;
    }
    const record = normalizeMaster().find((item) => item.id === button.dataset.categoryId);
    if (!record) return;
    const action = button.dataset.categoryMasterAction;
    if (action === "rename-category") renameCategory(record);
    else if (action === "rename-subcategory") renameSubcategory(record, button.dataset.subcategory || "");
    else if (action === "remove-subcategory") removeSubcategory(record, button.dataset.subcategory || "");
    else if (action === "toggle-category") toggleCategoryActive(record);
    else if (action === "delete-category") deleteCategory(record);
    else if (action === "move-subcategory-up") moveSubcategory(record, button.dataset.subcategory || "", -1);
    else if (action === "move-subcategory-down") moveSubcategory(record, button.dataset.subcategory || "", 1);
  }

  function setTraceMode(mode = "product") {
    traceMode = ["product", "party", "categories"].includes(mode) ? mode : "product";
    document.querySelectorAll("[data-design-trace-mode]").forEach((button) => {
      button.classList.toggle("active", button.dataset.designTraceMode === traceMode);
    });
    document.querySelectorAll("[data-design-trace-panel]").forEach((panel) => {
      panel.classList.toggle("hidden", panel.dataset.designTracePanel !== traceMode);
    });
    if (traceMode === "party") renderPartyTrace();
    else if (traceMode === "categories") renderDesignCategoryMaster();
    else baseRenderDesignTrace();
  }

  renderDesignTrace = function renderDesignTraceV806(model = null) {
    if (traceMode === "party") renderPartyTrace();
    else if (traceMode === "categories") renderDesignCategoryMaster();
    else baseRenderDesignTrace(model);
  };

  function partyGroups() {
    const groups = new Map();
    (state.orders || []).forEach((order) => {
      const party = String(order.customer || "Unassigned Party").trim() || "Unassigned Party";
      const key = party.toLowerCase();
      if (!groups.has(key)) groups.set(key, { key, party, orders: [], jobs: new Map() });
      const group = groups.get(key);
      group.orders.push(order);
      const jobNumber = order.jobNumber || order.orderNumber || "No Job Card";
      if (!group.jobs.has(jobNumber)) group.jobs.set(jobNumber, []);
      group.jobs.get(jobNumber).push(order);
    });
    return [...groups.values()].map((group) => {
      group.jobRows = [...group.jobs.entries()].map(([jobNumber, orders]) => {
        const sortedOrders = sortByProductionItemSequence(orders);
        const first = sortedOrders[0] || {};
        const stages = [...new Set(sortedOrders.map(orderCurrentStage).filter(Boolean))];
        const bills = [...new Set(sortedOrders.map((order) => findBillItemForOrder(order)?.bill?.billNo || "").filter(Boolean))];
        return {
          jobNumber,
          orders: sortedOrders,
          first,
          stages,
          bills,
          completed: sortedOrders.every(isCompletedOrder),
          urgent: sortedOrders.some((order) => order.urgent),
          dueDate: first.dueDate || "",
          orderDate: first.orderDate || first.date || "",
        };
      }).sort((left, right) => compareJobCardNumbersNewestFirst(left.jobNumber, right.jobNumber));
      group.activeCount = group.orders.filter((order) => !isCompletedOrder(order)).length;
      group.completedCount = group.orders.length - group.activeCount;
      return group;
    }).sort((left, right) => left.party.localeCompare(right.party, undefined, { numeric: true, sensitivity: "base" }));
  }

  function matchingParties(groups = partyGroups()) {
    const words = partyQuery.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return groups;
    return groups.filter((group) => words.every((word) => group.party.toLowerCase().includes(word)));
  }

  function partyJobHtml(job = {}) {
    const productionNumbers = job.orders.map((order) => order.productionNo || order.number).filter(Boolean);
    const subcategories = [...new Set(job.orders.map((order) => jobItemSubcategoryLabel(order) || order.category).filter(Boolean))];
    return `
      <article class="party-order-job-card ${job.completed ? "completed" : "active"}">
        <header>
          <div><strong>${escapeHtml(job.jobNumber)}</strong><span>${escapeHtml(job.first.customer || "-")}</span></div>
          <span class="status ${job.completed ? "completed" : "pending"}">${job.completed ? "Completed" : "In Production"}</span>
        </header>
        <div class="party-order-job-meta">
          <span><b>Order / Due</b>${escapeHtml(job.orderDate || "-")} / ${escapeHtml(job.dueDate || "-")}</span>
          <span><b>Items</b>${job.orders.length} PR item${job.orders.length === 1 ? "" : "s"}</span>
          <span><b>Department</b>${escapeHtml(job.stages.join(" / ") || "Pending")}</span>
          <span><b>Bill</b>${escapeHtml(job.bills.join(" / ") || "Pending")}</span>
        </div>
        <p><b>Subcategories:</b> ${escapeHtml(subcategories.join(", ") || "-")}</p>
        <small>${escapeHtml(productionNumbers.slice(0, 12).join(" / ") || "No PR number")}${productionNumbers.length > 12 ? ` / +${productionNumbers.length - 12} more` : ""}</small>
        <footer><span>${job.urgent ? "URGENT / " : ""}${job.completed ? "Completed Job Card" : "Current production visible inside"}</span><button type="button" onclick="openJobOrder('${escapeHtml(job.jobNumber)}', 'all')">Open Job Card</button></footer>
      </article>`;
  }

  function renderPartyTrace() {
    const input = document.getElementById("party-order-trace-search");
    const holder = document.getElementById("party-order-trace-results");
    const count = document.getElementById("party-order-trace-count");
    if (!input || !holder || !count) return;
    if (document.activeElement !== input && input.value !== partyQuery) input.value = partyQuery;
    const matches = matchingParties();
    if (!matches.some((group) => group.key === selectedPartyKey)) selectedPartyKey = matches.length === 1 ? matches[0].key : "";
    count.textContent = `${matches.length} part${matches.length === 1 ? "y" : "ies"} / ${matches.reduce((total, group) => total + group.jobRows.length, 0)} Job Cards`;
    if (!matches.length) {
      holder.innerHTML = '<div class="design-trace-empty design-trace-no-result"><strong>No matching party found</strong><span>Check the customer name or clear the search.</span></div>';
      return;
    }
    const selected = matches.find((group) => group.key === selectedPartyKey) || null;
    const picker = `
      <section class="design-trace-match-panel">
        <div><strong>Select Party</strong><span>${matches.length} matching party record${matches.length === 1 ? "" : "s"}</span></div>
        <div class="party-order-picker-grid">
          ${matches.slice(0, 100).map((group) => `
            <button type="button" class="design-trace-match-card ${group.key === selectedPartyKey ? "active" : ""}" data-party-order-trace-party="${escapeHtml(group.key)}">
              <strong>${escapeHtml(group.party)}</strong>
              <span>${group.jobRows.length} Job Cards / ${group.orders.length} PR items / ${group.activeCount} active</span>
            </button>`).join("")}
        </div>
      </section>`;
    if (!selected) {
      holder.innerHTML = `${picker}<div class="design-trace-empty"><strong>Select a party</strong><span>Every active, completed and split Job Card for that party will appear here.</span></div>`;
      return;
    }
    holder.innerHTML = `
      ${picker}
      <section class="party-order-summary">
        <div><span>Selected Party</span><strong>${escapeHtml(selected.party)}</strong></div>
        <div><span>Job Cards</span><strong>${selected.jobRows.length}</strong></div>
        <div><span>PR Items</span><strong>${selected.orders.length}</strong></div>
        <div><span>Active / Completed</span><strong>${selected.activeCount} / ${selected.completedCount}</strong></div>
      </section>
      <div class="party-order-job-grid">${selected.jobRows.map(partyJobHtml).join("")}</div>`;
  }

  document.querySelectorAll("[data-design-trace-mode]").forEach((button) => {
    button.addEventListener("click", () => setTraceMode(button.dataset.designTraceMode));
  });
  document.getElementById("party-order-trace-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const matches = matchingParties();
    if (matches.length) selectedPartyKey = matches[0].key;
    renderPartyTrace();
  });
  document.getElementById("party-order-trace-search")?.addEventListener("input", (event) => {
    partyQuery = String(event.target.value || "").trim();
    clearTimeout(partyInputTimer);
    partyInputTimer = setTimeout(renderPartyTrace, 140);
  });
  document.getElementById("party-order-trace-clear")?.addEventListener("click", () => {
    partyQuery = "";
    selectedPartyKey = "";
    const input = document.getElementById("party-order-trace-search");
    if (input) input.value = "";
    renderPartyTrace();
    input?.focus();
  });
  document.getElementById("party-order-trace-results")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-party-order-trace-party]");
    if (!button) return;
    selectedPartyKey = button.dataset.partyOrderTraceParty || "";
    renderPartyTrace();
  });
  document.getElementById("category-master-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    addMasterEntry(event.currentTarget);
  });
  document.getElementById("category-master-form")?.addEventListener("change", (event) => {
    if (event.target.name !== "category") return;
    selectedMasterCategory = canonicalCategory(event.target.value);
    renderDesignCategoryMaster();
  });
  document.getElementById("category-master-results")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-category-master-action]");
    if (button) handleMasterAction(button);
  });
  document.getElementById("order-form")?.addEventListener("focusin", (event) => {
    if (event.target.matches('[name="category"]')) queueCategoryRefresh();
  });
})();
