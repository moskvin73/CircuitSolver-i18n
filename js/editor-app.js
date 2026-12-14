(function () {
  const state = {
    refDict: null,
    refFileName: "",
    targetDict: null,
    targetFileName: "",
    targetHandle: null,
    dirty: false,
    activeTab: "entries",
    filterMode: "all",
    searchQuery: ""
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
      const translated = entries.filter(e => e.target && e.target.trim().length > 0).length;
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
      pruneBtn.classList.toggle("hidden", obsolete === 0);
    } else {
      tgtMeta.textContent = "Перетащите сюда translations_en.json или создайте из эталона";
      langInput.disabled = true;
      outInput.disabled = true;
      saveBtn.disabled = true;
      downloadBtn.disabled = true;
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
      const locsHtml = e.locations.map(l =>
        `<div class="loc-item">${escapeHtml(l.file)}:${l.line} — ${escapeHtml(l.code)}</div>`
      ).join("");

      return `
        <div class="entry-card ${!ph.ok ? "has-error" : ""} ${e.obsolete ? "is-obsolete" : ""}" data-hash="${hash}">
          <div class="entry-top">
            <div>
              <span class="hash-code">${hash}</span>
              ${e.obsolete ? `<span class="pill pill-warn">Устаревший ключ</span>` : ""}
              ${!ph.ok ? `<span class="pill pill-err">${escapeHtml(ph.msg)}</span>` : ""}
            </div>
            <div style="display:flex;gap:6px">
              <button type="button" class="btn btn-sm" data-action="translate">🌐 Черновик</button>
              <button type="button" class="btn btn-sm" data-action="spell">✓ Орфография</button>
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

  function on(id, ev, fn) {
    const el = $(id);
    if (el) el.addEventListener(ev, fn);
  }

  window.addEventListener("DOMContentLoaded", () => {
    on("openRefBtn", "click", async () => {
      try {
        const res = await pickJsonFile(false);
        loadReferenceFromText(res.text, res.name);
      } catch (err) { if (err.message !== "Отменено") alert(err.message); }
    });

    on("openTargetBtn", "click", async () => {
      try {
        const res = await pickJsonFile(true);
        loadTargetFromText(res.text, res.name, res.handle);
      } catch (err) { if (err.message !== "Отменено") alert(err.message); }
    });

    on("createFromRefBtn", "click", () => {
      if (!state.refDict) return;
      const newLang = prompt("Введите код нового языка (например: en, pt, ja, de):", "en");
      if (!newLang || !newLang.trim()) return;
      const cleanLang = newLang.trim();
      const entries = {};
      for (const [hash, e] of Object.entries(state.refDict.entries)) {
        entries[hash] = { source: e.source, target: "", locations: e.locations, obsolete: false };
      }
      state.targetDict = {
        lang: cleanLang,
        output_file: `translations_${cleanLang}.loc`,
        si: JsonCodec.createDefaultSi(),
        entries
      };
      state.targetFileName = `translations_${cleanLang}.json`;
      state.targetHandle = null;
      setDirty(true);
      renderAll();
    });

    on("pruneObsoleteBtn", "click", () => {
      if (!state.targetDict) return;
      for (const [hash, e] of Object.entries(state.targetDict.entries)) {
        if (e.obsolete) delete state.targetDict.entries[hash];
      }
      setDirty(true);
      renderAll();
    });

    on("targetLangInput", "input", e => {
      if (!state.targetDict) return;
      state.targetDict.lang = e.target.value.trim() || "en";
      setDirty(true);
    });

    on("targetOutInput", "input", e => {
      if (!state.targetDict) return;
      state.targetDict.output_file = e.target.value.trim();
      setDirty(true);
    });

    on("saveBtn", "click", () => saveTargetFile(false));
    on("downloadBtn", "click", () => saveTargetFile(true));

    document.querySelectorAll(".tab-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        state.activeTab = btn.getAttribute("data-tab");
        renderAll();
      });
    });

    on("filterSelect", "change", e => {
      state.filterMode = e.target.value;
      renderEntriesList();
    });

    on("searchInput", "input", e => {
      state.searchQuery = e.target.value;
      renderEntriesList();
    });

    on("entriesSection", "input", e => {
      if (e.target.tagName !== "TEXTAREA" || !state.targetDict) return;
      const card = e.target.closest(".entry-card");
      const hash = card.getAttribute("data-hash");
      state.targetDict.entries[hash].target = e.target.value;
      setDirty(true);
      updateHeaderStats();
    });

    on("entriesSection", "click", async e => {
      const btn = e.target.closest("button[data-action]");
      if (!btn || !state.targetDict) return;
      const card = btn.closest(".entry-card");
      const hash = card.getAttribute("data-hash");
      const entry = state.targetDict.entries[hash];
      const ta = card.querySelector("textarea");
      const fb = card.querySelector("[data-role='feedback']");
      const action = btn.getAttribute("data-action");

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
        } else if (action === "spell") {
          const res = await SpellHelper.checkSpelling(ta.value, state.targetDict.lang);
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
      el.addEventListener("dragover", e => {
        e.preventDefault();
        el.classList.add("dragover");
      });
      el.addEventListener("dragleave", () => el.classList.remove("dragover"));
      el.addEventListener("drop", async e => {
        e.preventDefault();
        el.classList.remove("dragover");
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file) {
          try {
            onFile(await file.text(), file.name);
          } catch (err) {
            alert(err.message);
          }
        }
      });
    }

    setupDropZone("refCard", (text, name) => loadReferenceFromText(text, name));
    setupDropZone("targetCard", (text, name) => loadTargetFromText(text, name, null));

    renderAll();
  });
})();

