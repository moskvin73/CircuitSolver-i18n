(function () {
  const ROOT_PATH_KEY = "cs-i18n-project-root";
  const HELP_OPEN_KEY = "cs-i18n-help-open";

  const state = {
    refDict: null,
    refFileName: "",
    targetDict: null,
    targetFileName: "",
    targetHandle: null,
    dirty: false,
    activeTab: "entries",
    filterMode: "all",
    searchQuery: "",
    projectRoot: localStorage.getItem(ROOT_PATH_KEY) || "",
    batchRunning: false,
    batchCancel: false,
    openDocs: new Set()
  };

  window.EditorState = state;

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function setDirty(flag) {
    state.dirty = flag;
    const badge = $("dirtyBadge");
    if (badge) badge.classList.toggle("hidden", !flag);
  }

  function confirmDiscardIfDirty(actionLabel) {
    if (!state.dirty || !state.targetDict) return true;
    return confirm(`В словаре «${state.targetFileName || "новый"}» есть несохранённые правки.\nВсё равно ${actionLabel} без сохранения?`);
  }

  function populateIsoSelect(selectEl) {
    if (!selectEl || !window.JsonCodec) return;
    selectEl.innerHTML = JsonCodec.ISO_LANGUAGES.map(item =>
      `<option value="${item.code}">${escapeHtml(item.label)}</option>`
    ).join("");
  }

  function ensureCloseButtons() {
    const openRefBtn = $("openRefBtn");
    if (openRefBtn && !$("closeRefBtn")) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.id = "closeRefBtn";
      btn.className = "btn btn-sm hidden";
      btn.textContent = "✕ Закрыть";
      btn.title = "Закрыть эталонный словарь и очистить";
      openRefBtn.parentElement.appendChild(btn);
    }

    const openTargetBtn = $("openTargetBtn");
    if (openTargetBtn && !$("closeTargetBtn")) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.id = "closeTargetBtn";
      btn.className = "btn btn-sm hidden";
      btn.textContent = "✕ Закрыть";
      btn.title = "Закрыть целевой словарь и очистить рабочую область";
      openTargetBtn.parentElement.appendChild(btn);
    }
  }

  function ensureFilterOptions() {
    const sel = $("filterSelect");
    if (!sel) return;
    if (!sel.querySelector('option[value="missing_ref_doc"]')) {
      const opt = document.createElement("option");
      opt.value = "missing_ref_doc";
      opt.textContent = "Нет doc (есть в эталоне)";
      const noDocOpt = sel.querySelector('option[value="nodoc"]');
      if (noDocOpt && noDocOpt.nextSibling) {
        sel.insertBefore(opt, noDocOpt.nextSibling);
      } else {
        sel.appendChild(opt);
      }
    }
  }

  function isDocIncomplete(entry) {
    if (!entry) return false;
    const d = JsonCodec.normalizeDoc(entry.doc);
    return !d.summary.trim() || !d.cause.trim() || !d.fix.trim();
  }

  function isMissingRefDoc(hash, entry) {
    if (!state.refDict || !entry) return false;
    const refEntry = state.refDict.entries[hash];
    if (!refEntry || !JsonCodec.hasAnyDocData(refEntry.doc)) return false;
    return !JsonCodec.hasAnyDocData(entry.doc);
  }

  function countMissingRefDocs() {
    if (!state.refDict || !state.targetDict) return 0;
    let count = 0;
    for (const [hash, e] of Object.entries(state.targetDict.entries)) {
      if (isMissingRefDoc(hash, e)) count++;
    }
    return count;
  }

  function updateHeaderStats() {
    const refMeta = $("refMeta");
    const tgtMeta = $("targetMeta");
    const langInput = $("targetLangInput");
    const outInput = $("targetOutInput");
    const saveBtn = $("saveBtn");
    const downloadBtn = $("downloadBtn");
    const createFromRefBtn = $("createFromRefBtn");
    const pruneBtn = $("pruneObsoleteBtn");
    const batchBtn = $("batchTranslateBtn");
    const closeRefBtn = $("closeRefBtn");
    const closeTargetBtn = $("closeTargetBtn");
    if (state.refDict) {
      const count = Object.keys(state.refDict.entries).length;
      refMeta.innerHTML = `<span class="pill pill-ok">${escapeHtml(state.refFileName)}</span>
        <span class="pill">lang: ${escapeHtml(state.refDict.lang)}</span>
        <span class="pill">ключей: ${count}</span>`;
      createFromRefBtn.disabled = false;
      if (closeRefBtn) closeRefBtn.classList.remove("hidden");
    } else {
      refMeta.textContent = "Перетащите сюда translations_ru.json или нажмите «Открыть эталон»";
      createFromRefBtn.disabled = true;
      if (closeRefBtn) closeRefBtn.classList.add("hidden");
    }

    if (state.targetDict) {
      const entries = Object.values(state.targetDict.entries);
      const total = entries.length;
      const untranslated = entries.filter(e => !e.target || !e.target.trim()).length;
      const translated = total - untranslated;
      const noCode = entries.filter(e => !JsonCodec.hasDiagCode(e)).length;
      const noDoc = entries.filter(e => isDocIncomplete(e)).length;
      const missingRefDoc = countMissingRefDocs();
      const errors = entries.filter(e => !JsonCodec.validatePlaceholders(e.source, e.target).ok).length;
      const obsolete = entries.filter(e => e.obsolete).length;

      tgtMeta.innerHTML = `
        <span class="pill pill-ok">${escapeHtml(state.targetFileName || "новый словарь")}</span>
        <span class="pill">переведено: ${translated} / ${total}</span>
        ${noCode > 0 ? `<span class="pill pill-warn">без кода: ${noCode}</span>` : ""}
        ${noDoc > 0 ? `<span class="pill">без doc: ${noDoc}</span>` : ""}
        ${missingRefDoc > 0 ? `<span class="pill pill-warn" title="В эталоне документация doc заполнена, но в этом словаре отсутствует">нет doc из эталона: ${missingRefDoc}</span>` : ""}
        ${errors > 0 ? `<span class="pill pill-err">ошибок: ${errors}</span>` : ""}
        ${obsolete > 0 ? `<span class="pill pill-warn">устаревших: ${obsolete}</span>` : ""}
      `;
      langInput.value = state.targetDict.lang;
      outInput.value = state.targetDict.output_file;
      langInput.disabled = false;
      outInput.disabled = false;
      saveBtn.disabled = false;
      downloadBtn.disabled = false;
      if (batchBtn) batchBtn.disabled = state.batchRunning || (untranslated === 0 && missingRefDoc === 0);
      if (closeTargetBtn) closeTargetBtn.classList.remove("hidden");
      pruneBtn.classList.toggle("hidden", obsolete === 0);
    } else {
      tgtMeta.textContent = "Перетащите сюда translations_en.json или создайте из эталона";
      langInput.value = "en";
      outInput.value = "";
      langInput.disabled = true;
      outInput.disabled = true;
      saveBtn.disabled = true;
      downloadBtn.disabled = true;
      if (batchBtn) batchBtn.disabled = true;
      if (closeTargetBtn) closeTargetBtn.classList.add("hidden");
      pruneBtn.classList.add("hidden");
    }
  }

  function pickJsonFile(preferFsApi) {
    if (preferFsApi && window.showOpenFilePicker) {
      return window.showOpenFilePicker({
        types: [{ description: "JSON Dictionary", accept: { "application/json": [".json"] } }]
      }).then(async ([handle]) => {
        const file = await handle.getFile();
        return { text: await file.text(), name: file.name, handle };
      });
    }
    return new Promise((resolve, reject) => {
      const inp = document.createElement("input");
      inp.type = "file";
      inp.accept = ".json,application/json";
      inp.onchange = async () => {
        if (!inp.files || !inp.files[0]) return reject(new Error("Отменено"));
        const file = inp.files[0];
        resolve({ text: await file.text(), name: file.name, handle: null });
      };
      inp.click();
    });
  }

  function loadReferenceFromText(text, name) {
    const raw = JSON.parse(text);
    state.refDict = JsonCodec.normalizeDictionary(raw, "ru");
    state.refFileName = name;
    if (state.targetDict) {
      const stats = JsonCodec.syncWithReference(state.refDict, state.targetDict);
      if (stats.added > 0 || stats.obsolete > 0) setDirty(true);
      const missingRefDoc = countMissingRefDocs();
      alert(
        `Синхронизация с эталоном:\n` +
        `• добавлено: ${stats.added}\n` +
        `• обновлено: ${stats.updated}\n` +
        `• устаревших: ${stats.obsolete}\n` +
        `• отсутствует doc (есть в эталоне): ${missingRefDoc}`
      );
    }
    renderAll();
  }

  function loadTargetFromText(text, name, handle) {
    const raw = JSON.parse(text);
    const guessLang = (name.match(/translations_([a-zA-Z0-9_-]+)\.json$/i) || [])[1] || "en";
    state.targetDict = JsonCodec.normalizeDictionary(raw, guessLang);
    state.targetFileName = name;
    state.targetHandle = handle || null;
    state.openDocs.clear();
    if (state.refDict) {
      const stats = JsonCodec.syncWithReference(state.refDict, state.targetDict);
      if (stats.added > 0 || stats.obsolete > 0) setDirty(true);
    } else {
      setDirty(false);
    }
    renderAll();
  }

  function buildLocationHtml(loc) {
    const cleanRoot = state.projectRoot.trim().replace(/[\\/]+$/, "").replace(/\\/g, "/");
    const relFile = String(loc.file || "").replace(/\\/g, "/").replace(/^\/+/, "");
    const line = loc.line || 1;
    const vsCopyText = `${relFile}(${line})`;

    let openLinkHtml = "";
    if (cleanRoot) {
      const fullPath = cleanRoot.startsWith("/") ? `${cleanRoot}/${relFile}` : `/${cleanRoot}/${relFile}`;
      const vscodeUri = `vscode://file${encodeURI(fullPath)}:${line}`;
      openLinkHtml = `<a href="${vscodeUri}" class="loc-link" title="Открыть в VS Code на строке ${line}">↗ Открыть в VS Code</a>`;
    }

    return `
      <div class="loc-row">
        <span class="loc-item">${escapeHtml(relFile)}:${line} — ${escapeHtml(loc.code)}</span>
        ${openLinkHtml}
        <button type="button" class="btn btn-sm" data-copy-loc="${escapeHtml(vsCopyText)}"
                title="Скопировать «${escapeHtml(vsCopyText)}» для перехода в Visual Studio через VCMD">📋 VS</button>
      </div>`;
  }
  function buildDocPanelHtml(hash, entry) {
    const isOpen = state.openDocs.has(hash);
    const d = JsonCodec.normalizeDoc(entry.doc);
    const hasRefDoc = state.refDict && state.refDict.entries[hash] && JsonCodec.hasAnyDocData(state.refDict.entries[hash].doc);
    const filledCount = [d.summary, d.cause, d.fix, d.example].filter(v => v && v.trim()).length;
    const hasCode = JsonCodec.hasDiagCode(entry);

    const refDefault = state.refDict && state.refDict.entries[hash] ? state.refDict.entries[hash].default_level : "";
    const defLevel = (entry.default_level || refDefault || "").trim();
    const defaultOptionLabel = defLevel ? `По умолчанию (${defLevel})` : "По умолчанию (C++)";

    const curLevel = (entry.level || "").toLowerCase();
    const curFlags = new Set((Array.isArray(entry.flags) ? entry.flags : []).map(f => String(f).toLowerCase()));
    const activeRulesCount = (curLevel && curLevel !== "default" ? 1 : 0) + curFlags.size;

    return `
      <div class="doc-section" style="margin-top:8px;border-top:1px dashed var(--border);padding-top:6px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-sm" data-action="toggle-doc"
                  title="Показать или скрыть документацию и правила поведения диагностики">
            ${isOpen ? "▾" : "▸"} 📖 Документация (${filledCount}/4)${activeRulesCount > 0 ? ` • ⚙️ Правила (${activeRulesCount})` : ""}
          </button>
          ${isOpen && hasCode ? `
            <button type="button" class="btn btn-sm" data-action="translate-doc"
                    ${hasRefDoc ? "" : 'title="Загрузите эталонный словарь с заполненным doc для автоперевода"'}
                    title="Перевести summary, cause, fix из эталонного словаря (example копируется без искажения синтаксиса)">
              🌐 Перевести doc из эталона
            </button>` : ""}
        </div>
        ${isOpen ? `
          ${hasCode ? `
            <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-top:8px;padding:6px 10px;border-radius:6px;background:var(--bg-subtle, rgba(127,127,127,0.08));font-size:0.82rem">
              <label style="display:inline-flex;align-items:center;gap:6px">
                <span style="color:var(--text-muted)">Уровень:</span>
                <select data-meta-field="level" style="padding:2px 6px;border-radius:4px">
                  <option value="" ${!curLevel || curLevel === "default" ? "selected" : ""}>${escapeHtml(defaultOptionLabel)}</option>
                  <option value="Note" ${curLevel === "note" ? "selected" : ""}>Note (Примечание)</option>
                  <option value="Warning" ${curLevel === "warning" ? "selected" : ""}>Warning (Предупреждение)</option>
                  <option value="Error" ${curLevel === "error" ? "selected" : ""}>Error (Ошибка)</option>
                </select>
              </label>
              <span style="color:var(--text-muted)">Флаги:</span>
              <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer" title="Прервать расчёт при возникновении (DIAG_FLAG_FATAL)">
                <input type="checkbox" data-meta-flag="Fatal" ${curFlags.has("fatal") ? "checked" : ""}> Fatal
              </label>
              <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer" title="Подавить вывод сообщения (DIAG_FLAG_SUPPRESS)">
                <input type="checkbox" data-meta-flag="Suppress" ${curFlags.has("suppress") ? "checked" : ""}> Suppress
              </label>
              <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer" title="Не выводить файл и номер строки (DIAG_FLAG_NO_LOCATION)">
                <input type="checkbox" data-meta-flag="NoLocation" ${curFlags.has("nolocation") || curFlags.has("no_location") ? "checked" : ""}> NoLocation
              </label>
            </div>` : ""}
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px">
            <label style="font-size:0.8rem;color:var(--text-muted)">
              summary (кратко):
              <textarea data-doc-field="summary" rows="2" style="width:100%;margin-top:2px"
                        placeholder="Краткое описание диагностики...">${escapeHtml(d.summary)}</textarea>
            </label>
            <label style="font-size:0.8rem;color:var(--text-muted)">
              cause (причина):
              <textarea data-doc-field="cause" rows="2" style="width:100%;margin-top:2px"
                        placeholder="Почему возникает эта ошибка...">${escapeHtml(d.cause)}</textarea>
            </label>
            <label style="font-size:0.8rem;color:var(--text-muted)">
              fix (как исправить):
              <textarea data-doc-field="fix" rows="2" style="width:100%;margin-top:2px"
                        placeholder="Рекомендации по исправлению...">${escapeHtml(d.fix)}</textarea>
            </label>
            <label style="font-size:0.8rem;color:var(--text-muted)">
              example (пример схемы):
              <textarea data-doc-field="example" rows="2" style="width:100%;margin-top:2px;font-family:monospace"
                        placeholder="Фрагмент схемы с ошибкой и исправлением...">${escapeHtml(d.example)}</textarea>
            </label>
          </div>` : ""}
      </div>`;
  }

  function renderEntriesList() {
    const list = $("entriesSection");
    if (!list) return;

    if (!state.targetDict) {
      list.innerHTML = `<div class="entry-card" style="text-align:center;color:var(--text-muted);padding:32px">
        Загрузите целевой словарь (например, <code>translations_en.json</code>) или создайте новый из эталона <code>translations_ru.json</code>.
      </div>`;
      return;
    }

    const q = state.searchQuery.trim().toLowerCase();
    const keys = Object.keys(state.targetDict.entries).sort();
    const filtered = keys.filter(hash => {
      const e = state.targetDict.entries[hash];
      const ph = JsonCodec.validatePlaceholders(e.source, e.target);
      const badge = JsonCodec.formatDiagCodeBadge(e);
      if (state.filterMode === "untranslated" && e.target && e.target.trim().length > 0) return false;
      if (state.filterMode === "nocode" && JsonCodec.hasDiagCode(e)) return false;
      if (state.filterMode === "nodoc" && !isDocIncomplete(e)) return false;
      if (state.filterMode === "missing_ref_doc" && !isMissingRefDoc(hash, e)) return false;
      if (state.filterMode === "errors" && ph.ok) return false;
      if (state.filterMode === "obsolete" && !e.obsolete) return false;
      if (!q) return true;
      const inLoc = e.locations.some(l => l.file.toLowerCase().includes(q) || l.code.toLowerCase().includes(q));
      const d = JsonCodec.normalizeDoc(e.doc);
      const inDoc = d.summary.toLowerCase().includes(q) || d.cause.toLowerCase().includes(q) || d.fix.toLowerCase().includes(q);
      return hash.toLowerCase().includes(q) ||
             badge.toLowerCase().includes(q) ||
             String(e.category || "").toLowerCase().includes(q) ||
             String(e.code || "").toLowerCase().includes(q) ||
             e.source.toLowerCase().includes(q) ||
             (e.target || "").toLowerCase().includes(q) ||
             inLoc || inDoc;
    });
