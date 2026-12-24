window.BatchSync = (function () {
  function $(id) {
    return document.getElementById(id);
  }

  function formatTimestamp(date) {
    const pad = n => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
           `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }

  function formatFileStamp(date) {
    const pad = n => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_` +
           `${pad(date.getHours())}-${pad(date.getMinutes())}`;
  }

  function countPlaceholderErrors(dict) {
    let bad = 0;
    for (const e of Object.values(dict.entries)) {
      if (!JsonCodec.validatePlaceholders(e.source, e.target).ok) bad++;
    }
    return bad;
  }

  function countUntranslated(dict) {
    let empty = 0;
    for (const e of Object.values(dict.entries)) {
      if (!e.target || !e.target.trim()) empty++;
    }
    return empty;
  }

  async function autoTranslateMissingTargets(targetDict, refDict, srcLang, onProgress) {
    if (!window.SpellHelper || typeof SpellHelper.translateDraft !== "function") {
      return { translated: 0, docTranslated: 0, errors: 0 };
    }

    const keys = Object.keys(targetDict.entries).filter(k => !targetDict.entries[k].obsolete);
    let translated = 0;
    let docTranslated = 0;
    let errors = 0;

    for (let i = 0; i < keys.length; i++) {
      const hash = keys[i];
      const entry = targetDict.entries[hash];
      const refEntry = refDict && refDict.entries ? refDict.entries[hash] : null;
      const refDoc = refEntry ? JsonCodec.normalizeDoc(refEntry.doc) : null;
      const curDoc = JsonCodec.normalizeDoc(entry.doc);

      const needTarget = (!entry.target || !entry.target.trim()) && entry.source && entry.source.trim();
      const needSummary = refDoc && refDoc.summary.trim() && !curDoc.summary.trim();
      const needCause = refDoc && refDoc.cause.trim() && !curDoc.cause.trim();
      const needFix = refDoc && refDoc.fix.trim() && !curDoc.fix.trim();
      const needExample = refDoc && refDoc.example.trim() && (!curDoc.example.trim() || curDoc.example === refDoc.example);

      if (!needTarget && !needSummary && !needCause && !needFix && !needExample) continue;
      if (onProgress) onProgress(i + 1, keys.length);

      try {
        if (needTarget) {
          const draft = await SpellHelper.translateDraft(entry.source, srcLang, targetDict.lang);
          if (draft && draft.trim()) {
            entry.target = draft;
            translated++;
          }
        }
        let docChanged = false;
        if (needSummary) {
          curDoc.summary = await SpellHelper.translateDocText(refDoc.summary, srcLang, targetDict.lang);
          docChanged = true;
        }
        if (needCause) {
          curDoc.cause = await SpellHelper.translateDocText(refDoc.cause, srcLang, targetDict.lang);
          docChanged = true;
        }
        if (needFix) {
          curDoc.fix = await SpellHelper.translateDocText(refDoc.fix, srcLang, targetDict.lang);
          docChanged = true;
        }
        if (needExample) {
          curDoc.example = await SpellHelper.translateExampleComments(refDoc.example, srcLang, targetDict.lang);
          docChanged = true;
        }
        if (docChanged) {
          entry.doc = curDoc;
          entry.hasDocBlock = true;
          docTranslated++;
        }
      } catch (_) {
        errors++;
      }
    }
    return { translated, docTranslated, errors };
  }


  function downloadTextFile(filename, content) {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function showReportModal(summary, reportText, timestamp) {
    const modal = $("batchSyncModal");
    const summaryEl = $("batchSyncSummary");
    const textEl = $("batchSyncReportText");
    if (!modal || !textEl) {
      alert(reportText);
      return;
    }
    if (summaryEl) summaryEl.textContent = summary;
    textEl.textContent = reportText;
    modal.dataset.reportStamp = formatFileStamp(timestamp);
    modal.hidden = false;
  }

  function pruneMissingFromReference(refDict, targetDict) {
    let removed = 0;
    const refEntries = (refDict && refDict.entries) || {};
    const targetEntries = (targetDict && targetDict.entries) || {};
    for (const hash of Object.keys(targetEntries)) {
      if (!Object.prototype.hasOwnProperty.call(refEntries, hash)) {
        delete targetEntries[hash];
        removed++;
      }
    }
    return removed;
  }

  async function syncViaDirectoryPicker(refDict, refFileName, btn) {
    const dirHandle = await window.showDirectoryPicker({ mode: "readwrite" });
    const now = new Date();
    const lines = [
      "====================================================================",
      "CircuitSolver i18n — Отчёт пакетного обновления словарей",
      `Дата и время: ${formatTimestamp(now)}`,
      `Папка:        ${dirHandle.name}`,
      `Эталон:       ${refFileName || `translations_${refDict.lang}.json`} (ключей: ${Object.keys(refDict.entries).length})`,
      "====================================================================",
      ""
    ];

    let processed = 0;
    let skipped = 0;
    let failed = 0;

    const fileEntries = [];
    for await (const [name, handle] of dirHandle.entries()) {
      if (handle.kind === "file" && /^translations_[a-z]{2,3}\.json$/i.test(name)) {
        fileEntries.push({ name, handle });
      }
    }
    fileEntries.sort((a, b) => a.name.localeCompare(b.name));

    for (const { name, handle } of fileEntries) {
      if (refFileName && name.toLowerCase() === refFileName.toLowerCase()) {
        lines.push(`[ПРОПУСК] ${name} — файл текущего эталона`);
        skipped++;
        continue;
      }

      try {
        const file = await handle.getFile();
        const raw = JSON.parse(await file.text());
        const targetDict = JsonCodec.normalizeDictionary(raw, refDict.lang);

        if (targetDict.lang === refDict.lang && !refFileName) {
          lines.push(`[ПРОПУСК] ${name} — совпадает с языком эталона (${refDict.lang})`);
          skipped++;
          continue;
        }

        const stats = JsonCodec.syncWithReference(refDict, targetDict);
        const removed = pruneMissingFromReference(refDict, targetDict);
        const trStats = await autoTranslateMissingTargets(targetDict, refDict, refDict.lang, (cur, tot) => {
          if (btn) btn.textContent = `⏳ ${name}: перевод ${cur}/${tot}...`;
        });

        const total = Object.keys(targetDict.entries).length;
        const untranslated = countUntranslated(targetDict);
        const phErrors = countPlaceholderErrors(targetDict);

        const writable = await handle.createWritable();
        await writable.write(JsonCodec.serializeDictionary(targetDict));
        await writable.close();

        processed++;
        lines.push(
          `[ОК] ${name} (lang=${targetDict.lang}): ` +
          `всего=${total}, +новых=${stats.added}, ~обновлено=${stats.updated}, -удалено=${removed}, ` +
          `автоперевод=${trStats.translated}, docПеревод=${trStats.docTranslated}${trStats.errors ? ` (сбоев=${trStats.errors})` : ""}, ` +
          `без перевода=${untranslated}, ошибок {0}=${phErrors}`
        );
      } catch (err) {
        failed++;
        lines.push(`[ОШИБКА] ${name}: ${err.message}`);
      }
    }

    lines.push("");
    lines.push("--------------------------------------------------------------------");
    lines.push(`Итого: обновлено файлов=${processed}, пропущено=${skipped}, с ошибками=${failed}`);

    const summary = `Обновлено файлов: ${processed} | Пропущено: ${skipped} | Ошибок: ${failed}`;
    showReportModal(summary, lines.join("\n"), now);
  }

  function pickMultipleJsonFiles() {
    return new Promise((resolve, reject) => {
      const inp = document.createElement("input");
      inp.type = "file";
      inp.accept = ".json,application/json";
      inp.multiple = true;
      inp.onchange = () => {
        if (!inp.files || inp.files.length === 0) reject(new Error("Отменено"));
        else resolve(Array.from(inp.files));
      };
      inp.click();
    });
  }

  async function syncViaFileInput(refDict, refFileName, btn) {
    const files = await pickMultipleJsonFiles();
    const now = new Date();
    const lines = [
      "====================================================================",
      "CircuitSolver i18n — Отчёт пакетного обновления словарей (режим загрузки)",
      `Дата и время: ${formatTimestamp(now)}`,
      `Эталон:       ${refFileName || `translations_${refDict.lang}.json`} (ключей: ${Object.keys(refDict.entries).length})`,
      "====================================================================",
      ""
    ];

    let processed = 0;
    let failed = 0;

    for (const file of files.sort((a, b) => a.name.localeCompare(b.name))) {
      if (refFileName && file.name.toLowerCase() === refFileName.toLowerCase()) {
        lines.push(`[ПРОПУСК] ${file.name} — файл текущего эталона`);
        continue;
      }
      try {
        const raw = JSON.parse(await file.text());
        const targetDict = JsonCodec.normalizeDictionary(raw, refDict.lang);
        const stats = JsonCodec.syncWithReference(refDict, targetDict);
        const removed = pruneMissingFromReference(refDict, targetDict);
        const trStats = await autoTranslateMissingTargets(targetDict, refDict, refDict.lang, (cur, tot) => {
          if (btn) btn.textContent = `⏳ ${file.name}: перевод ${cur}/${tot}...`;
        });

        const total = Object.keys(targetDict.entries).length;
        const untranslated = countUntranslated(targetDict);
        const phErrors = countPlaceholderErrors(targetDict);

        downloadTextFile(file.name, JsonCodec.serializeDictionary(targetDict));
        processed++;
        lines.push(
          `[ОК] ${file.name} (lang=${targetDict.lang}): ` +
          `всего=${total}, +новых=${stats.added}, ~обновлено=${stats.updated}, -удалено=${removed}, ` +
          `автоперевод=${trStats.translated}, docПеревод=${trStats.docTranslated}${trStats.errors ? ` (сбоев=${trStats.errors})` : ""}, ` +
          `без перевода=${untranslated}, ошибок {0}=${phErrors}`
        );
      } catch (err) {
        failed++;
        lines.push(`[ОШИБКА] ${file.name}: ${err.message}`);
      }
    }

    lines.push("");
    lines.push(`Итого: скачано обновлённых файлов=${processed}, с ошибками=${failed}`);
    showReportModal(`Обновлено файлов: ${processed} | Ошибок: ${failed}`, lines.join("\n"), now);
  }

  let cachedRefDict = null;
  let cachedRefName = "";

  function pickReferenceFile() {
    return new Promise((resolve, reject) => {
      const inp = document.createElement("input");
      inp.type = "file";
      inp.accept = ".json,application/json";
      inp.onchange = async () => {
        const file = inp.files && inp.files[0];
        if (!file) {
          reject(new Error("Отменено"));
          return;
        }
        try {
          const raw = JSON.parse(await file.text());
          const norm = JsonCodec.normalizeDictionary(raw, "ru");
          cachedRefDict = norm;
          cachedRefName = file.name;
          resolve({ dict: norm, name: file.name });
        } catch (err) {
          reject(err);
        }
      };
      inp.click();
    });
  }

  async function runBatchSync() {
    const editorState = window.EditorState;
    let refDict = (editorState && editorState.refDict) || cachedRefDict;
    let refFileName = (editorState && editorState.refFileName) || cachedRefName;

    if (!refDict) {
      try {
        const picked = await pickReferenceFile();
        refDict = picked.dict;
        refFileName = picked.name;
      } catch (err) {
        if (err && err.message !== "Отменено") {
          alert(`Ошибка чтения эталона: ${err.message}`);
        }
        return;
      }
    }

    const btn = $("batchSyncBtn");
    const origText = btn ? btn.textContent : "";
    if (btn) btn.disabled = true;

    try {
      if (window.showDirectoryPicker) {
        await syncViaDirectoryPicker(refDict, refFileName, btn);
      } else {
        await syncViaFileInput(refDict, refFileName, btn);
      }
    } catch (err) {
      if (err && err.name !== "AbortError" && err.message !== "Отменено") {
        alert(`Ошибка пакетного обновления: ${err.message}`);
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = origText;
      }
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const btn = $("batchSyncBtn");
    if (btn) btn.addEventListener("click", runBatchSync);

    const modal = $("batchSyncModal");
    const closeModal = () => { if (modal) modal.hidden = true; };

    const closeBtn = $("batchSyncCloseBtn");
    const topCloseBtn = $("batchSyncTopCloseBtn");
    if (closeBtn) closeBtn.addEventListener("click", closeModal);
    if (topCloseBtn) topCloseBtn.addEventListener("click", closeModal);
    if (modal) {
      modal.addEventListener("click", e => {
        if (e.target === modal) closeModal();
      });
    }

    const saveTxtBtn = $("batchSyncSaveTxtBtn");
    if (saveTxtBtn) {
      saveTxtBtn.addEventListener("click", () => {
        const textEl = $("batchSyncReportText");
        if (!textEl) return;
        const stamp = (modal && modal.dataset.reportStamp) || formatFileStamp(new Date());
        downloadTextFile(`CircuitSolver_i18n_SyncReport_${stamp}.txt`, textEl.textContent + "\n");
      });
    }

    document.addEventListener("keydown", e => {
      if (modal && !modal.hidden && e.key === "Escape") {
        closeModal();
      }
    });
  });

  return { runBatchSync };
})();

