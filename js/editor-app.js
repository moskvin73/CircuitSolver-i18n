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

      if (filtered.length === 0) {
      list.innerHTML = `<div class="entry-card" style="text-align:center;color:var(--text-muted)">По текущему фильтру строк не найдено.</div>`;
      return;
    }

    list.innerHTML = filtered.map(hash => {
      const e = state.targetDict.entries[hash];
      const ph = JsonCodec.validatePlaceholders(e.source, e.target);
      const badge = JsonCodec.formatDiagCodeBadge(e);
      const locsHtml = e.locations.map(buildLocationHtml).join("");
      const docHtml = buildDocPanelHtml(hash, e);

      return `
        <div class="entry-card ${!ph.ok ? "has-error" : ""} ${e.obsolete ? "is-obsolete" : ""}" data-hash="${hash}">
          <div class="entry-top">
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
              ${badge
                ? `<span class="pill pill-ok" style="font-family:monospace;font-weight:600" title="Код диагностики MLOC v2">${escapeHtml(badge)}</span>`
                : `<span class="pill pill-warn" title="Код диагностики не назначен (строка без DiagCat)">Без кода</span>`}
              <span class="hash-code" title="64-битный FNV-1a хеш от UTF-8 байтов оригинала">${hash}</span>
              ${e.obsolete ? `<span class="pill pill-warn">Устаревший ключ</span>` : ""}
              ${!ph.ok ? `<span class="pill pill-err">${escapeHtml(ph.msg)}</span>` : ""}
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" class="btn btn-sm" data-action="spell-source"
                      title="Проверить орфографию оригинала (имена классов C++ и %директивы игнорируются)">✓ Орф. оригинала</button>
              <button type="button" class="btn btn-sm" data-action="translate"
                      title="Подставить черновой перевод с сохранением плейсхолдеров {0}, {1}">🌐 Черновик</button>
              <button type="button" class="btn btn-sm" data-action="spell"
                      title="Проверить орфографию перевода">✓ Орф. перевода</button>
              ${e.obsolete ? `<button type="button" class="btn btn-sm" data-action="delete"
                      title="Удалить эту устаревшую запись из словаря">🗑️ Удалить</button>` : ""}
            </div>
          </div>
          <div class="entry-grid">
            <div class="source-box">${escapeHtml(e.source)}</div>
            <div class="target-box">
              <textarea data-field="target" lang="${escapeHtml(state.targetDict.lang)}" spellcheck="true"
                        placeholder="Введите перевод (${escapeHtml(state.targetDict.lang)})...">${escapeHtml(e.target)}</textarea>
              <div class="spell-feedback hidden" data-role="feedback"></div>
            </div>
          </div>
          ${docHtml}
          ${locsHtml ? `<div class="locations-box">${locsHtml}</div>` : ""}
        </div>`;
    }).join("");
  }

  function renderAll() {
    updateHeaderStats();
    const entriesSec = $("entriesSection");
    const siSec = $("siSection");
    if (entriesSec) entriesSec.classList.toggle("hidden", state.activeTab !== "entries");
    if (siSec) siSec.classList.toggle("hidden", state.activeTab !== "si");

    if (state.activeTab === "entries") {
      renderEntriesList();
    } else {
      SiManager.renderPanel(siSec, state.targetDict, () => {
        setDirty(true);
        updateHeaderStats();
      });
    }
  }

  async function saveTargetFile(forceDownload) {
    if (!state.targetDict) return;
    const jsonText = JsonCodec.serializeDictionary(state.targetDict);

    if (!forceDownload && state.targetHandle && state.targetHandle.createWritable) {
      const writable = await state.targetHandle.createWritable();
      await writable.write(jsonText);
      await writable.close();
      setDirty(false);
      updateHeaderStats();
      return;
    }

    const blob = new Blob([jsonText], { type: "application/json;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = state.targetFileName || `translations_${state.targetDict.lang}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    setDirty(false);
    updateHeaderStats();
  }

  async function translateEntryDocFromRef(hash) {
    if (!state.refDict || !state.targetDict) {
      throw new Error("Сначала загрузите эталонный словарь слева.");
    }
    const refEntry = state.refDict.entries[hash];
    const targetEntry = state.targetDict.entries[hash];
    if (!refEntry || !targetEntry) {
      throw new Error("Запись с таким хешем не найдена в эталоне.");
    }

    const refDoc = JsonCodec.normalizeDoc(refEntry.doc);
    if (!JsonCodec.hasAnyDocData(refDoc)) {
      throw new Error("В эталонном словаре для этой записи не заполнены поля doc.");
    }

    const srcLang = state.refDict.lang || "ru";
    const dstLang = state.targetDict.lang || "en";
    const curDoc = JsonCodec.normalizeDoc(targetEntry.doc);

    if (refDoc.summary.trim()) {
      curDoc.summary = await SpellHelper.translateDocText(refDoc.summary, srcLang, dstLang);
    }
    if (refDoc.cause.trim()) {
      curDoc.cause = await SpellHelper.translateDocText(refDoc.cause, srcLang, dstLang);
    }
    if (refDoc.fix.trim()) {
      curDoc.fix = await SpellHelper.translateDocText(refDoc.fix, srcLang, dstLang);
    }
    if (refDoc.example.trim()) {
      curDoc.example = await SpellHelper.translateExampleComments(refDoc.example, srcLang, dstLang);
    }

    targetEntry.doc = curDoc;
    targetEntry.hasDocBlock = true;
    state.openDocs.add(hash);
  }

  async function runBatchTranslate() {
    if (!state.targetDict || state.batchRunning) return;
    const keys = Object.keys(state.targetDict.entries).sort().filter(h => {
      const e = state.targetDict.entries[h];
      const noTarget = !e.target || !e.target.trim();
      const noDoc = state.refDict && state.refDict.entries[h] &&
        JsonCodec.hasAnyDocData(state.refDict.entries[h].doc) && isDocIncomplete(e);
      return noTarget || noDoc;
    });
    if (keys.length === 0) return;

    state.batchRunning = true;
    state.batchCancel = false;
    updateHeaderStats();

    const bar = $("batchProgressBar");
    const statusTxt = $("batchStatusText");
    bar.classList.remove("hidden");

    const srcLang = state.refDict ? state.refDict.lang : "ru";
    const tgtLang = state.targetDict.lang;
    let done = 0;

    for (const hash of keys) {
      if (state.batchCancel) break;
      const entry = state.targetDict.entries[hash];
      statusTxt.textContent = `Пакетный перевод (${srcLang} → ${tgtLang}): ${done + 1} из ${keys.length}...`;
      try {
        if (!entry.target || !entry.target.trim()) {
          entry.target = await SpellHelper.translateDraft(entry.source, srcLang, tgtLang);
          setDirty(true);
        }
        if (state.refDict && state.refDict.entries[hash] &&
            JsonCodec.hasAnyDocData(state.refDict.entries[hash].doc) && isDocIncomplete(entry)) {
          await translateEntryDocFromRef(hash);
          setDirty(true);
        }
      } catch (err) {
        statusTxt.textContent = `Ошибка на ключе ${hash}: ${err.message}`;
        break;
      }
      done++;
      if (done % 5 === 0) renderEntriesList();
      await new Promise(r => setTimeout(r, 320));
    }

    state.batchRunning = false;
    bar.classList.add("hidden");
    renderAll();
  }

  function on(id, ev, fn) {
    const el = $(id);
    if (el) el.addEventListener(ev, fn);
  }

  window.addEventListener("beforeunload", e => {
    if (state.dirty && state.targetDict) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  window.addEventListener("DOMContentLoaded", () => {
    populateIsoSelect($("targetLangInput"));
    ensureCloseButtons();
    ensureFilterOptions();

    const helpPanel = $("helpPanel");
    if (helpPanel && localStorage.getItem(HELP_OPEN_KEY) === "1") {
      helpPanel.classList.remove("hidden");
    }
    function setHelpOpen(open) {
      if (!helpPanel) return;
      helpPanel.classList.toggle("hidden", !open);
      localStorage.setItem(HELP_OPEN_KEY, open ? "1" : "0");
    }
    on("helpToggleBtn", "click", () => setHelpOpen(helpPanel.classList.contains("hidden")));
    on("helpCloseBtn", "click", () => setHelpOpen(false));

    const rootInp = $("projectRootInput");
    if (rootInp) {
      rootInp.value = state.projectRoot;
      rootInp.addEventListener("input", e => {
        state.projectRoot = e.target.value;
        localStorage.setItem(ROOT_PATH_KEY, state.projectRoot);
        if (state.activeTab === "entries") renderEntriesList();
      });
    }

    on("openRefBtn", "click", async () => {
      try {
        const res = await pickJsonFile(false);
        loadReferenceFromText(res.text, res.name);
      } catch (err) { if (err.message !== "Отменено") alert(err.message); }
    });

    on("closeRefBtn", "click", () => {
      state.refDict = null;
      state.refFileName = "";
      renderAll();
    });

    on("openTargetBtn", "click", async () => {
      if (!confirmDiscardIfDirty("открыть другой словарь")) return;
      try {
        const res = await pickJsonFile(true);
        loadTargetFromText(res.text, res.name, res.handle);
      } catch (err) { if (err.message !== "Отменено") alert(err.message); }
    });

    on("closeTargetBtn", "click", () => {
      if (!confirmDiscardIfDirty("закрыть текущий словарь")) return;
      state.targetDict = null;
      state.targetFileName = "";
      state.targetHandle = null;
      state.openDocs.clear();
      setDirty(false);
      renderAll();
    });

    let createLangInitialized = false;

    function getCreateLangEls() {
      const modal = document.getElementById("createLangModal");
      const select = document.getElementById("createLangSelect");
      const okBtn = document.getElementById("createLangOkBtn");
      const cancelBtn = document.getElementById("createLangCancelBtn");

      if (!modal || !select || !okBtn || !cancelBtn) return null;

      if (!createLangInitialized) {
        createLangInitialized = true;
        populateIsoSelect(select);

        const closeModal = () => { modal.hidden = true; };
        cancelBtn.addEventListener("click", closeModal);
        modal.addEventListener("click", (e) => {
          if (e.target === modal) closeModal();
        });
        document.addEventListener("keydown", (e) => {
          if (modal.hidden) return;
          if (e.key === "Escape") closeModal();
          if (e.key === "Enter") {
            e.preventDefault();
            okBtn.click();
          }
        });

        okBtn.addEventListener("click", () => {
          const cleanLang = select.value;
          closeModal();
          if (!cleanLang || !state.refDict) return;

          const entries = {};
          for (const [hash, e] of Object.entries(state.refDict.entries)) {
            const refDoc = JsonCodec.normalizeDoc(e.doc);
            entries[hash] = {
              category: e.category || "",
              code: e.code || 0,
              default_level: e.default_level || "",
              level: e.level || "",
              flags: Array.isArray(e.flags) ? e.flags.slice() : [],
              source: e.source,
              target: "",
              doc: { summary: "", cause: "", fix: "", example: refDoc.example },
              hasDocBlock: Boolean(e.hasDocBlock || JsonCodec.hasAnyDocData(refDoc)),
              locations: e.locations,
              obsolete: false
            };
          }
          state.targetDict = {
            lang: cleanLang,
            output_file: `translations_${cleanLang}.loc`,
            si: JsonCodec.createDefaultSi(),
            entries
          };
          state.targetFileName = `translations_${cleanLang}.json`;
          state.targetHandle = null;
          state.openDocs.clear();
          setDirty(true);
          renderAll();
        });
      }

      return { modal, select };
    }

    on("createFromRefBtn", "click", () => {
      if (!state.refDict) return;
      if (!confirmDiscardIfDirty("создать новый словарь")) return;

      const els = getCreateLangEls();
      if (!els) {
        alert("Модальное окно createLangModal не найдено в editor.html!");
        return;
      }

      if (els.select.options.length > 0) {
        els.select.selectedIndex = 0;
      }
      els.modal.hidden = false;
      els.select.focus();
    });

    on("pruneObsoleteBtn", "click", () => {
      if (!state.targetDict) return;
      for (const [hash, e] of Object.entries(state.targetDict.entries)) {
        if (e.obsolete) {
          delete state.targetDict.entries[hash];
          state.openDocs.delete(hash);
        }
      }
      setDirty(true);
      renderAll();
    });

    on("batchTranslateBtn", "click", runBatchTranslate);
    on("batchStopBtn", "click", () => { state.batchCancel = true; });
    on("saveBtn", "click", () => saveTargetFile(false));
    on("downloadBtn", "click", () => saveTargetFile(true));

    on("targetLangInput", "change", e => {
      if (!state.targetDict) return;
      const oldLang = state.targetDict.lang;
      const newLang = JsonCodec.normalizeLangCode(e.target.value, oldLang);
      state.targetDict.lang = newLang;
      if (state.targetDict.output_file === `translations_${oldLang}.loc`) {
        state.targetDict.output_file = `translations_${newLang}.loc`;
      }
      if (state.targetFileName === `translations_${oldLang}.json`) {
        state.targetFileName = `translations_${newLang}.json`;
      }
      setDirty(true);
      renderAll();
    });

    on("targetOutInput", "input", e => {
      if (!state.targetDict) return;
      state.targetDict.output_file = e.target.value.trim();
      setDirty(true);
    });

    document.querySelectorAll(".tab-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        state.activeTab = btn.getAttribute("data-tab");
        renderAll();
      });
    });

    on("filterSelect", "change", e => { state.filterMode = e.target.value; renderEntriesList(); });
    on("searchInput", "input", e => { state.searchQuery = e.target.value; renderEntriesList(); });

    on("entriesSection", "input", e => {
      if (e.target.tagName !== "TEXTAREA" || !state.targetDict) return;
      const card = e.target.closest(".entry-card");
      if (!card) return;
      const hash = card.getAttribute("data-hash");
      const entry = state.targetDict.entries[hash];
      if (!entry) return;

      const docField = e.target.getAttribute("data-doc-field");
      if (docField) {
        entry.doc = JsonCodec.normalizeDoc(entry.doc);
        entry.doc[docField] = e.target.value;
        entry.hasDocBlock = true;
      } else {
        entry.target = e.target.value;
      }
      setDirty(true);
      updateHeaderStats();
    });

    on("entriesSection", "change", e => {
      if (!state.targetDict) return;
      const card = e.target.closest(".entry-card");
      if (!card) return;
      const hash = card.getAttribute("data-hash");
      const entry = state.targetDict.entries[hash];
      if (!entry) return;

      const metaField = e.target.getAttribute("data-meta-field");
      if (metaField === "level") {
        entry.level = e.target.value;
        setDirty(true);
        renderEntriesList();
        return;
      }

      const metaFlag = e.target.getAttribute("data-meta-flag");
      if (metaFlag) {
        const flags = new Set(Array.isArray(entry.flags) ? entry.flags : []);
        if (e.target.checked) flags.add(metaFlag);
        else flags.delete(metaFlag);
        entry.flags = Array.from(flags);
        setDirty(true);
        renderEntriesList();
      }
    });

    on("entriesSection", "click", async e => {
      const copyBtn = e.target.closest("button[data-copy-loc]");
      if (copyBtn) {
        const text = copyBtn.getAttribute("data-copy-loc");
        await navigator.clipboard.writeText(text);
        const orig = copyBtn.textContent;
        copyBtn.textContent = "✓ Скопировано";
        setTimeout(() => { copyBtn.textContent = orig; }, 1200);
        return;
      }

      const btn = e.target.closest("button[data-action]");
      if (!btn || !state.targetDict) return;
      const card = btn.closest(".entry-card");
      const hash = card.getAttribute("data-hash");
      const entry = state.targetDict.entries[hash];
      const ta = card.querySelector("textarea[data-field='target']") || card.querySelector("textarea");
      const fb = card.querySelector("[data-role='feedback']");
      const action = btn.getAttribute("data-action");

      if (action === "delete") {
        delete state.targetDict.entries[hash];
        state.openDocs.delete(hash);
        setDirty(true);
        renderAll();
        return;
      }

      if (action === "toggle-doc") {
        if (state.openDocs.has(hash)) state.openDocs.delete(hash);
        else state.openDocs.add(hash);
        renderEntriesList();
        return;
      }

      btn.disabled = true;
      fb.classList.remove("hidden");
      fb.textContent = "Обращение к сервису...";

      try {
        if (action === "translate") {
          const srcLang = state.refDict ? state.refDict.lang : "ru";
          const draft = await SpellHelper.translateDraft(entry.source, srcLang, state.targetDict.lang);
          ta.value = draft;
          entry.target = draft;
          setDirty(true);
          updateHeaderStats();
          fb.textContent = "Черновик подставлен (проверьте техническую терминологию).";
        } else if (action === "translate-doc") {
          await translateEntryDocFromRef(hash);
          setDirty(true);
          renderAll();
        } else if (action === "spell" || action === "spell-source") {
          const isSrc = action === "spell-source";
          const textToCheck = isSrc ? entry.source : ta.value;
          const langToCheck = isSrc ? (state.refDict ? state.refDict.lang : "ru") : state.targetDict.lang;
          const res = await SpellHelper.checkSpelling(textToCheck, langToCheck, isSrc);
          if (res.ok) {
            fb.innerHTML = `<span style="color:var(--ok-fg)">✓ ${escapeHtml(res.note)}</span>`;
          } else {
            const details = res.issues.map(i =>
              `• <b>${escapeHtml(i.badWord)}</b>: ${escapeHtml(i.message)} ${i.suggestions.length ? `(варианты: ${escapeHtml(i.suggestions.join(", "))})` : ""}`
            ).join("<br>");
            fb.innerHTML = `<span style="color:var(--err-fg)">${escapeHtml(res.note)}</span><br>${details}`;
          }
        }
      } catch (err) {
        fb.innerHTML = `<span style="color:var(--err-fg)">Ошибка: ${escapeHtml(err.message)}</span>`;
      } finally {
        btn.disabled = false;
      }
    });

    window.addEventListener("keydown", e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveTargetFile(false);
      }
    });

    window.addEventListener("dragover", e => e.preventDefault());
    window.addEventListener("drop", e => e.preventDefault());

    function setupDropZone(cardId, onFile) {
      const el = $(cardId);
      if (!el) return;
      el.addEventListener("dragover", e => { e.preventDefault(); el.classList.add("dragover"); });
      el.addEventListener("dragleave", () => el.classList.remove("dragover"));
      el.addEventListener("drop", async e => {
        e.preventDefault();
        el.classList.remove("dragover");
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file) onFile(await file.text(), file.name);
      });
    }

    setupDropZone("refCard", (text, name) => loadReferenceFromText(text, name));
    setupDropZone("targetCard", (text, name) => {
      if (!confirmDiscardIfDirty("открыть другой словарь")) return;
      loadTargetFromText(text, name, null);
    });

    renderAll();
  });
})();
