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

  function setDirty(flag) {
    state.dirty = flag;
    const badge = document.getElementById("dirtyBadge");
    if (badge) {
      badge.classList.toggle("hidden", !flag);
    }
  }

  function updateHeaderStats() {
    const refMeta = document.getElementById("refMeta");
    const tgtMeta = document.getElementById("targetMeta");
    const langInput = document.getElementById("targetLangInput");
    const outInput = document.getElementById("targetOutInput");
    const saveBtn = document.getElementById("saveBtn");
    const downloadBtn = document.getElementById("downloadBtn");
    const createFromRefBtn = document.getElementById("createFromRefBtn");
    const pruneBtn = document.getElementById("pruneObsoleteBtn");

    if (state.refDict) {
      const count = Object.keys(state.refDict.entries).length;
      refMeta.innerHTML = `<span class="pill pill-ok">${state.refFileName}</span>
        <span class="pill">lang: ${state.refDict.lang}</span>
        <span class="pill">ключей: ${count}</span>`;
      createFromRefBtn.disabled = false;
    } else {
      refMeta.textContent = "Файл эталона не выбран (опционально — для синхронизации новых ключей)";
      createFromRefBtn.disabled = true;
    }

    if (state.targetDict) {
      const entries = Object.values(state.targetDict.entries);
      const total = entries.length;
      const translated = entries.filter(e => e.target && e.target.trim().length > 0).length;
      const errors = entries.filter(e => !JsonCodec.validatePlaceholders(e.source, e.target).ok).length;
      const obsolete = entries.filter(e => e.obsolete).length;

      tgtMeta.innerHTML = `
        <span class="pill pill-ok">${state.targetFileName || "новый словарь"}</span>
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
      tgtMeta.textContent = "Откройте существующий translations_*.json или создайте из эталона";
      langInput.disabled = true;
      outInput.disabled = true;
      saveBtn.disabled = true;
      downloadBtn.disabled = true;
      pruneBtn.classList.add("hidden");
    }
  }

  async function pickJsonFile(preferFsApi) {
    if (preferFsApi && window.showOpenFilePicker) {
      const [handle] = await window.showOpenFilePicker({
        types: [{ description: "JSON Translation Dictionary", accept: { "application/json": [".json"] } }]
      });
      const file = await handle.getFile();
      const text = await file.text();
      return { text, name: file.name, handle };
    }
    return new Promise((resolve, reject) => {
      const inp = document.createElement("input");
      inp.type = "file";
      inp.accept = ".json,application/json";
      inp.onchange = async () => {
        if (!inp.files || !inp.files[0]) return reject(new Error("Отменено"));
        const file = inp.files[0];
        const text = await file.text();
        resolve({ text, name: file.name, handle: null });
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
      alert(`Синхронизация с эталоном завершена:\n• добавлено новых: ${stats.added}\n• обновлено: ${stats.updated}\n• устаревших: ${stats.obsolete}`);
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

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderEntriesList() {
    const list = document.getElementById("entriesList");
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
    const entriesSec = document.getElementById("entriesSection");
    const siSec = document.getElementById("siSection");
    entriesSec.classList.toggle("hidden", state.activeTab !== "entries");
    siSec.classList.toggle("hidden", state.activeTab !== "si");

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
  window.addEventListener("DOMContentLoaded", () => {
    document.getElementById("openRefBtn").addEventListener("click", async () => {
      try {
        const res = await pickJsonFile(false);
        loadReferenceFromText(res.text, res.name);
      } catch (err) { if (err.message !== "Отменено") alert(err.message); }
    });

    document.getElementById("openTargetBtn").addEventListener("click", async () => {
      try {
        const res = await pickJsonFile(true);
        loadTargetFromText(res.text, res.name, res.handle);
      } catch (err) { if (err.message !== "Отменено") alert(err.message); }
    });

    document.getElementById("createFromRefBtn").addEventListener("click", () => {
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

    document.getElementById("pruneObsoleteBtn").addEventListener("click", () => {
      if (!state.targetDict) return;
      for (const [hash, e] of Object.entries(state.targetDict.entries)) {
        if (e.obsolete) delete state.targetDict.entries[hash];
      }
      setDirty(true);
      renderAll();
    });

    document.getElementById("targetLangInput").addEventListener("input", e => {
      if (!state.targetDict) return;
      state.targetDict.lang = e.target.value.trim() || "en";
      setDirty(true);
    });

    document.getElementById("targetOutInput").addEventListener("input", e => {
      if (!state.targetDict) return;
      state.targetDict.output_file = e.target.value.trim();
      setDirty(true);
    });

    document.getElementById("saveBtn").addEventListener("click", () => saveTargetFile(false));
    document.getElementById("downloadBtn").addEventListener("click", () => saveTargetFile(true));

    document.querySelectorAll(".tab-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        state.activeTab = btn.getAttribute("data-tab");
        renderAll();
      });
    });

    document.getElementById("filterSelect").addEventListener("change", e => {
      state.filterMode = e.target.value;
      renderEntriesList();
    });

    document.getElementById("searchInput").addEventListener("input", e => {
      state.searchQuery = e.target.value;
      renderEntriesList();
    });

    document.getElementById("entriesList").addEventListener("input", e => {
      if (e.target.tagName !== "TEXTAREA" || !state.targetDict) return;
      const card = e.target.closest(".entry-card");
      const hash = card.getAttribute("data-hash");
      state.targetDict.entries[hash].target = e.target.value;
      setDirty(true);
      updateHeaderStats();
    });

    document.getElementById("entriesList").addEventListener("click", async e => {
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

    // Блокируем стандартное открытие JSON в новой вкладке при перетаскивании мимо карточек
    window.addEventListener("dragover", e => e.preventDefault());
    window.addEventListener("drop", e => e.preventDefault());

    function setupDropZone(cardId, onFile) {
      const el = document.getElementById(cardId);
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
    setupDropZone("targetCard", (text, name) => loadTargetFromText(text, name, null));

    renderAll();
  });
})();
