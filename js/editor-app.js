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
    batchCancel: false
  };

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

    if (state.refDict) {
      const count = Object.keys(state.refDict.entries).length;
      refMeta.innerHTML = `<span class="pill pill-ok">${escapeHtml(state.refFileName)}</span>
        <span class="pill">lang: ${escapeHtml(state.refDict.lang)}</span>
        <span class="pill">ключей: ${count}</span>`;
      createFromRefBtn.disabled = false;
    } else {
      refMeta.textContent = "Перетащите сюда translations_ru.json или нажмите «Открыть эталон»";
      createFromRefBtn.disabled = true;
    }

    if (state.targetDict) {
      const entries = Object.values(state.targetDict.entries);
      const total = entries.length;
      const untranslated = entries.filter(e => !e.target || !e.target.trim()).length;
      const translated = total - untranslated;
      const errors = entries.filter(e => !JsonCodec.validatePlaceholders(e.source, e.target).ok).length;
      const obsolete = entries.filter(e => e.obsolete).length;

      tgtMeta.innerHTML = `
        <span class="pill pill-ok">${escapeHtml(state.targetFileName || "новый словарь")}</span>
        <span class="pill">переведено: ${translated} / ${total}</span>
        ${errors > 0 ? `<span class="pill pill-err">ошибок: ${errors}</span>` : ""}
        ${obsolete > 0 ? `<span class="pill pill-warn">устаревших: ${obsolete}</span>` : ""}
      `;
      langInput.value = state.targetDict.lang;
      outInput.value = state.targetDict.output_file;
      langInput.disabled = false;
      outInput.disabled = false;
      saveBtn.disabled = false;
      downloadBtn.disabled = false;
      if (batchBtn) batchBtn.disabled = state.batchRunning || untranslated === 0;
      pruneBtn.classList.toggle("hidden", obsolete === 0);
    } else {
      tgtMeta.textContent = "Перетащите сюда translations_en.json или создайте из эталона";
      langInput.disabled = true;
      outInput.disabled = true;
      saveBtn.disabled = true;
      downloadBtn.disabled = true;
      if (batchBtn) batchBtn.disabled = true;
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
      alert(`Синхронизация с эталоном:\n• добавлено: ${stats.added}\n• обновлено: ${stats.updated}\n• устаревших: ${stats.obsolete}`);
    }
    renderAll();
  }

  function loadTargetFromText(text, name, handle) {
    const raw = JSON.parse(text);
    const guessLang = (name.match(/translations_([a-zA-Z0-9_-]+)\.json$/i) || [])[1] || "en";
    state.targetDict = JsonCodec.normalizeDictionary(raw, guessLang);
    state.targetFileName = name;
    state.targetHandle = handle || null;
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
                title="Скопировать «${escapeHtml(vsCopyText)}» для быстрого перехода в Visual Studio (Ctrl+T)">📋 VS</button>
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
      if (state.filterMode === "untranslated" && e.target && e.target.trim().length > 0) return false;
      if (state.filterMode === "errors" && ph.ok) return false;
      if (state.filterMode === "obsolete" && !e.obsolete) return false;
      if (!q) return true;
      const inLoc = e.locations.some(l => l.file.toLowerCase().includes(q) || l.code.toLowerCase().includes(q));
      return hash.toLowerCase().includes(q) ||
             e.source.toLowerCase().includes(q) ||
             (e.target || "").toLowerCase().includes(q) ||
             inLoc;
    });

    if (filtered.length === 0) {
      list.innerHTML = `<div class="entry-card" style="text-align:center;color:var(--text-muted)">По текущему фильтру строк не найдено.</div>`;
      return;
    }

    list.innerHTML = filtered.map(hash => {
      const e = state.targetDict.entries[hash];
      const ph = JsonCodec.validatePlaceholders(e.source, e.target);
      const locsHtml = e.locations.map(buildLocationHtml).join("");

      return `
        <div class="entry-card ${!ph.ok ? "has-error" : ""} ${e.obsolete ? "is-obsolete" : ""}" data-hash="${hash}">
          <div class="entry-top">
            <div>
              <span class="hash-code" title="64-битный FNV-1a хеш от UTF-8 байтов оригинала">${hash}</span>
              ${e.obsolete ? `<span class="pill pill-warn">Устаревший ключ</span>` : ""}
              ${!ph.ok ? `<span class="pill pill-err">${escapeHtml(ph.msg)}</span>` : ""}
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" class="btn btn-sm" data-action="spell-source"
                      title="Проверить орфографию исходной русской строки (имена классов C++ и %директивы игнорируются)">✓ Орф. оригинала</button>
              <button type="button" class="btn btn-sm" data-action="translate"
                      title="Подставить черновой машинный перевод с сохранением плейсхолдеров {0}, {1}">🌐 Черновик</button>
              <button type="button" class="btn btn-sm" data-action="spell"
                      title="Проверить орфографию и грамматику перевода через LanguageTool">✓ Орф. перевода</button>
              ${e.obsolete ? `<button type="button" class="btn btn-sm" data-action="delete"
                      title="Удалить эту устаревшую запись из словаря">🗑️ Удалить</button>` : ""}
            </div>
          </div>
          <div class="entry-grid">
            <div class="source-box">${escapeHtml(e.source)}</div>
            <div class="target-box">
              <textarea lang="${escapeHtml(state.targetDict.lang)}" spellcheck="true"
                        placeholder="Введите перевод (${escapeHtml(state.targetDict.lang)})...">${escapeHtml(e.target)}</textarea>
              <div class="spell-feedback hidden" data-role="feedback"></div>
            </div>
          </div>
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
