window.DocGenerator = (function () {
  const REPO_STORAGE_KEY = "cs-docgen-repo-url";
  const PAGES_REPO_KEY = "cs-docgen-pages-repo";
  const PAGES_BRANCH_KEY = "cs-docgen-pages-branch";
  const GH_TOKEN_KEY = "cs-docgen-gh-token";
  const DEFAULT_REPO_URL = "https://github.com";
  const DEFAULT_PAGES_REPO = "moskvin73/CircuitSolver-docs";

  const UI_TEXT = {
    ru: {
      htmlLang: "ru",
      pageTitle: "CircuitSolver — Справочник кодов диагностики",
      navOverview: "Обзор",
      navLang: "Входной язык",
      navErrors: "Коды ошибок",
      overviewHref: "index.html",
      langHref: "language.html",
      themeBtn: "🌙 Тёмная",
      tocTitle: "Коды диагностики",
      tocFilter: "Фильтр кодов...",
      h1: "Справочник кодов диагностики [CAT-XXX]",
      intro: "Полный перечень сообщений лексера, парсера, семантического анализатора и решателя CircuitSolver.",
      searchPlaceholder: "Поиск по коду (LEX-001), тексту или описанию...",
      onlyDocLabel: "Только с описанием",
      summary: "Описание",
      cause: "Причина",
      fix: "Как исправить",
      example: "Пример",
      sourceLoc: "Исходный код:"
    },
    en: {
      htmlLang: "en",
      pageTitle: "CircuitSolver — Diagnostic Error Codes",
      navOverview: "Overview",
      navLang: "Input Language",
      navErrors: "Error Codes",
      overviewHref: "index.en.html",
      langHref: "language.en.html",
      themeBtn: "🌙 Dark",
      tocTitle: "Diagnostic Codes",
      tocFilter: "Filter codes...",
      h1: "Diagnostic Error Codes Reference [CAT-XXX]",
      intro: "Complete reference of CircuitSolver lexer, parser, semantic analyzer, and solver diagnostics.",
      searchPlaceholder: "Search by code (LEX-001), message, or description...",
      onlyDocLabel: "Documented only",
      summary: "Summary",
      cause: "Cause",
      fix: "How to Fix",
      example: "Example",
      sourceLoc: "Source location:"
    }
  };

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function collectSortedDiagnostics(dict) {
    const items = [];
    for (const [hash, entry] of Object.entries(dict.entries || {})) {
      if (!JsonCodec.hasDiagCode(entry)) continue;
      const parsed = JsonCodec.parseCategoryAndCode(entry.category, entry.code);
      const cat = parsed.category || "DIAG";
      const codeStr = `${cat}-${String(parsed.code).padStart(3, "0")}`;
      items.push({ hash, entry, cat, num: parsed.code, codeStr });
    }
    items.sort((a, b) => a.cat.localeCompare(b.cat) || a.num - b.num);
    return items;
  }

  function renderHtmlPage(dict, allLangs, opts) {
    const isRu = dict.lang === "ru";
    const t = isRu ? UI_TEXT.ru : UI_TEXT.en;
    const items = collectSortedDiagnostics(dict);

    const navLangs = Array.from(new Set(["ru", "en", ...(allLangs || [])]));
    const langLinks = navLangs.map(l => {
      const cls = l === dict.lang ? ' class="active"' : "";
      return `<a href="errors_${esc(l)}.html"${cls}>${esc(l.toUpperCase())}</a>`;
    }).join("\n          ");

    const tocHtml = items.map(it => {
      const titleHint = (it.entry.target || it.entry.source || "").slice(0, 42);
      return `<li><a href="#${it.codeStr}"><code>${it.codeStr}</code> ${esc(titleHint)}</a></li>`;
    }).join("\n        ");

    const cardsHtml = items.map(it => {
      const e = it.entry;
      const doc = JsonCodec.normalizeDoc(e.doc);
      const hasDoc = JsonCodec.hasAnyDocData(doc) ? "1" : "0";
      const level = (e.level && e.level.trim()) || (e.default_level && e.default_level.trim()) || "Error";
      const flagsHtml = (e.flags || []).map(f => `<span class="badge">${esc(f)}</span>`).join(" ");
      const msgText = (e.target && e.target.trim()) ? e.target : e.source;

      let docBlocks = "";
      if (doc.summary.trim()) docBlocks += `<div class="diag-section-label">${t.summary}</div><p>${esc(doc.summary)}</p>`;
      if (doc.cause.trim()) docBlocks += `<div class="diag-section-label">${t.cause}</div><p>${esc(doc.cause)}</p>`;
      if (doc.fix.trim()) docBlocks += `<div class="diag-section-label">${t.fix}</div><p>${esc(doc.fix)}</p>`;
      if (doc.example.trim()) docBlocks += `<div class="diag-section-label">${t.example}</div><pre><code>${esc(doc.example)}</code></pre>`;

      let locHtml = "";
      if (opts.includeSourceLoc && Array.isArray(e.locations) && e.locations.length > 0) {
        const loc = e.locations[0];
        const cleanFile = String(loc.file || "").replace(/\\/g, "/");
        if (cleanFile) {
          const linePart = loc.line > 0 ? `#L${loc.line}` : "";
          const label = loc.line > 0 ? `${cleanFile}:${loc.line}` : cleanFile;
          const baseUrl = (opts.repoUrl || DEFAULT_REPO_URL).replace(/\/+$/, "");
          locHtml = `<div style="margin-top:10px;font-size:12.5px;color:var(--text-muted)">${t.sourceLoc} <a href="${esc(baseUrl)}/blob/main/${esc(cleanFile)}${linePart}" target="_blank" rel="noopener"><code>${esc(label)}</code></a></div>`;
        }
      }

      return `
      <article class="diag-card" id="${it.codeStr}" data-cat="${esc(it.cat)}" data-level="${esc(level)}" data-has-doc="${hasDoc}">
        <div class="diag-header">
          <a href="#${it.codeStr}" class="diag-code">[${it.codeStr}]</a>
          <div class="diag-badges">
            <span class="badge">${esc(it.cat)}</span>
            <span class="badge">${esc(level)}</span>
            ${flagsHtml}
          </div>
        </div>
        <div class="diag-body">
          <div class="diag-template">${esc(msgText)}</div>
          ${docBlocks}
          ${locHtml}
        </div>
      </article>`;
    }).join("\n");
    return `<!DOCTYPE html>
<html lang="${t.htmlLang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${esc(t.pageTitle)}</title>
  <link rel="icon" href="favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="css/theme.css">
  <link rel="stylesheet" href="css/docs.css">
  <script src="js/theme.js"></script>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <a href="${t.overviewHref}" class="brand"><span>CircuitSolver</span><span class="brand-badge">v0.1.0 Docs</span></a>
      <nav class="main-nav">
        <a href="${t.overviewHref}">${t.navOverview}</a>
        <a href="${t.langHref}">${t.navLang}</a>
        <a href="errors_${esc(dict.lang)}.html" class="active">${t.navErrors}</a>
      </nav>
      <div class="nav-actions">
        <div class="lang-switch">${langLinks}</div>
        <a href="${esc(opts.repoUrl || DEFAULT_REPO_URL)}" target="_blank" rel="noopener" class="btn">GitHub</a>
        <button type="button" class="btn" id="themeToggle">${t.themeBtn}</button>
      </div>
    </div>
  </header>
  <div class="docs-layout">
    <aside class="sidebar">
      <div class="sidebar-title">${t.tocTitle}</div>
      <input type="search" id="tocFilter" class="sidebar-filter" placeholder="${t.tocFilter}">
      <ul class="toc-list">${tocHtml}</ul>
    </aside>
    <main class="docs-content">
      <h1>${esc(t.h1)}</h1>
      <p>${esc(t.intro)}</p>
      <div class="diag-toolbar">
        <input type="search" id="diagSearch" class="diag-search" placeholder="${t.searchPlaceholder}">
        <div class="cat-filters">
          <button type="button" class="cat-btn active" data-cat="ALL">ALL</button>
          <button type="button" class="cat-btn" data-cat="LEX">LEX</button>
          <button type="button" class="cat-btn" data-cat="SYN">SYN</button>
          <button type="button" class="cat-btn" data-cat="SEM">SEM</button>
          <button type="button" class="cat-btn" data-cat="SIM">SIM</button>
          <button type="button" class="cat-btn" data-cat="SYS">SYS</button>
        </div>
        <label style="font-size:13px;display:inline-flex;align-items:center;gap:6px">
          <input type="checkbox" id="onlyDocumented"> ${t.onlyDocLabel}
        </label>
        <span id="diagCounter" style="font-size:13px;color:var(--text-secondary)"></span>
      </div>
      ${cardsHtml}
    </main>
  </div>
  <script src="js/docs.js"></script>
</body>
</html>\n`;
  }

  let generatedFiles = [];

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function normalizeRepoSlug(raw) {
    return String(raw || "")
      .trim()
      .replace(/^https?:\/\/github\.com\//i, "")
      .replace(/\.git$/i, "")
      .replace(/^\/+|\/+$/g, "");
  }

  async function pushFileToGithub(repoSlug, branch, token, filePath, content, commitMsg) {
    const ghApi = ["api", "github", "com"].join(".");
    const url = `https://${ghApi}/repos/${repoSlug}/contents/${filePath}`;
    const headers = {
      "Authorization": `Bearer ${token}`,
      "Accept": "application/vnd.github+json",
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28"
    };

    let sha = null;
    const getResp = await fetch(`${url}?ref=${encodeURIComponent(branch)}`, { headers, cache: "no-store" });
    if (getResp.ok) {
      const info = await getResp.json();
      sha = info.sha || null;
    } else if (getResp.status !== 404) {
      const errBody = await getResp.text();
      throw new Error(`GET ${filePath} (${getResp.status}): ${errBody}`);
    }

    const payload = { message: commitMsg, content: utf8ToBase64(content), branch };
    if (sha) payload.sha = sha;

    const putResp = await fetch(url, { method: "PUT", headers, body: JSON.stringify(payload) });
    if (!putResp.ok) {
      const errBody = await putResp.text();
      throw new Error(`PUT ${filePath} (${putResp.status}): ${errBody}`);
    }
    return await putResp.json();
  }

  function initUi() {
    const openBtn = document.getElementById("genHtmlDocsBtn");
    const modal = document.getElementById("docGenModal");
    if (!openBtn || !modal) return;

    const repoInput = document.getElementById("docGenRepoUrl");
    const locChk = document.getElementById("docGenIncludeSourceLoc");
    const pagesRepoInput = document.getElementById("docGenPagesRepo");
    const pagesBranchInput = document.getElementById("docGenPagesBranch");
    const tokenInput = document.getElementById("docGenGhToken");
    const toggleTokenBtn = document.getElementById("docGenToggleTokenBtn");
    const statusEl = document.getElementById("docGenStatus");
    const logEl = document.getElementById("docGenLog");

    const runDirBtn = document.getElementById("docGenRunDirBtn");
    const runCurBtn = document.getElementById("docGenRunCurrentBtn");
    const saveDirBtn = document.getElementById("docGenSaveToDirBtn");
    const downloadBtn = document.getElementById("docGenDownloadBtn");
    const publishGhBtn = document.getElementById("docGenPublishGhBtn");
    const closeBtns = [
      document.getElementById("docGenTopCloseBtn"),
      document.getElementById("docGenCloseBtn")
    ].filter(Boolean);

    repoInput.value = localStorage.getItem(REPO_STORAGE_KEY) || DEFAULT_REPO_URL;
    if (pagesRepoInput) pagesRepoInput.value = localStorage.getItem(PAGES_REPO_KEY) || DEFAULT_PAGES_REPO;
    if (pagesBranchInput) pagesBranchInput.value = localStorage.getItem(PAGES_BRANCH_KEY) || "main";
    if (tokenInput) tokenInput.value = localStorage.getItem(GH_TOKEN_KEY) || "";

    if (toggleTokenBtn && tokenInput) {
      let masked = true;
      toggleTokenBtn.addEventListener("click", () => {
        masked = !masked;
        tokenInput.style.webkitTextSecurity = masked ? "disc" : "none";
        toggleTokenBtn.textContent = masked ? "👁" : "🙈";
      });
    }

    const closeModal = () => { modal.hidden = true; };
    closeBtns.forEach(b => b.addEventListener("click", closeModal));
    modal.addEventListener("click", e => { if (e.target === modal) closeModal(); });

    const buildFromDicts = (dicts) => {
      const repoUrl = repoInput.value.trim() || DEFAULT_REPO_URL;
      localStorage.setItem(REPO_STORAGE_KEY, repoUrl);
      dicts.sort((a, b) => (a.lang === "ru" ? -1 : b.lang === "ru" ? 1 : a.lang.localeCompare(b.lang)));
      const allLangs = dicts.map(d => d.lang);
      const opts = { repoUrl, includeSourceLoc: locChk.checked };

      const logLines = [];
      generatedFiles = dicts.map(d => {
        const items = collectSortedDiagnostics(d);
        const docCount = items.filter(it => JsonCodec.hasAnyDocData(it.entry.doc)).length;
        const fileName = `errors_${d.lang}.html`;
        logLines.push(`✔ ${fileName}: кодов ${items.length}, с описанием ${docCount}`);
        return { name: fileName, content: renderHtmlPage(d, allLangs, opts) };
      });

      statusEl.textContent = `Сгенерировано файлов: ${generatedFiles.length}. Сохраните в папку сайта или опубликуйте на GitHub:`;
      logEl.textContent = logLines.join("\n");
      logEl.hidden = false;
      saveDirBtn.hidden = false;
      downloadBtn.hidden = false;
      if (publishGhBtn) publishGhBtn.hidden = false;
    };

    openBtn.addEventListener("click", () => {
      generatedFiles = [];
      saveDirBtn.hidden = true;
      downloadBtn.hidden = true;
      if (publishGhBtn) publishGhBtn.hidden = true;
      logEl.hidden = true;
      logEl.textContent = "";
      statusEl.innerHTML = 'Выберите папку <code>loc/</code> или соберите из открытого словаря.';
      modal.hidden = false;
    });

    if (runCurBtn) {
      runCurBtn.addEventListener("click", () => {
        const st = window.EditorState;
        const dicts = [];
        if (st && st.refDict) dicts.push(st.refDict);
        if (st && st.targetDict && (!st.refDict || st.targetDict.lang !== st.refDict.lang)) {
          dicts.push(st.targetDict);
        }
        if (!dicts.length) {
          statusEl.textContent = "Сначала откройте словарь в редакторе или выберите папку loc/.";
          return;
        }
        buildFromDicts(dicts);
      });
    }

    runDirBtn.addEventListener("click", async () => {
      if (!window.showDirectoryPicker) {
        alert("Ваш браузер не поддерживает File System Access API (используйте Chrome или Edge).");
        return;
      }
      try {
        const dirHandle = await window.showDirectoryPicker({ mode: "read" });
        const dicts = [];
        for await (const [name, handle] of dirHandle.entries()) {
          if (handle.kind !== "file" || !/^translations_[a-z]{2,3}\.json$/i.test(name)) continue;
          const file = await handle.getFile();
          const text = await file.text();
          const raw = JSON.parse(text.replace(/^\uFEFF/, ""));
          const fallbackLang = name.match(/^translations_([a-z]{2,3})\.json$/i)[1];
          dicts.push(JsonCodec.normalizeDictionary(raw, fallbackLang));
        }
        if (!dicts.length) {
          statusEl.textContent = "В выбранной папке не найдены файлы translations_*.json.";
          return;
        }
        buildFromDicts(dicts);
      } catch (err) {
        if (err && err.name !== "AbortError") statusEl.textContent = "Ошибка: " + err.message;
      }
    });

    saveDirBtn.addEventListener("click", async () => {
      if (!generatedFiles.length) return;
      try {
        const outDir = await window.showDirectoryPicker({ mode: "readwrite" });
        for (const f of generatedFiles) {
          const fh = await outDir.getFileHandle(f.name, { create: true });
          const writable = await fh.createWritable();
          await writable.write(f.content);
          await writable.close();
        }
        statusEl.textContent = `Успешно сохранено ${generatedFiles.length} HTML-файлов в выбранную папку!`;
      } catch (err) {
        if (err && err.name !== "AbortError") statusEl.textContent = "Ошибка записи: " + err.message;
      }
    });

    downloadBtn.addEventListener("click", () => {
      for (const f of generatedFiles) {
        const blob = new Blob([f.content], { type: "text/html;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = f.name;
        a.click();
        URL.revokeObjectURL(url);
      }
    });

    if (publishGhBtn) {
      publishGhBtn.addEventListener("click", async () => {
        if (!generatedFiles.length) return;
        const repo = normalizeRepoSlug(pagesRepoInput ? pagesRepoInput.value : "") || DEFAULT_PAGES_REPO;
        const branch = (pagesBranchInput ? pagesBranchInput.value.trim() : "") || "main";
        const token = tokenInput ? tokenInput.value.trim() : "";
        if (!token) {
          statusEl.textContent = "Укажите GitHub Personal Access Token в блоке публикации на GitHub.";
          return;
        }
        localStorage.setItem(PAGES_REPO_KEY, repo);
        localStorage.setItem(PAGES_BRANCH_KEY, branch);
        localStorage.setItem(GH_TOKEN_KEY, token);

        publishGhBtn.disabled = true;
        logEl.hidden = false;
        try {
          for (const f of generatedFiles) {
            statusEl.textContent = `Публикация ${f.name} в ${repo} (${branch})...`;
            await pushFileToGithub(repo, branch, token, f.name, f.content, `docs: update ${f.name}`);
            logEl.textContent += `\n🚀 Опубликован: ${repo}/${f.name} [${branch}]`;
          }
          statusEl.textContent = `Готово! Опубликовано ${generatedFiles.length} файлов в ${repo} (${branch}).`;
        } catch (err) {
          statusEl.textContent = "Ошибка публикации на GitHub (см. лог ниже).";
          logEl.textContent += `\n❌ ${err.message}`;
        } finally {
          publishGhBtn.disabled = false;
        }
      });
    }
  }

  document.addEventListener("DOMContentLoaded", initUi);
  return { renderHtmlPage, collectSortedDiagnostics };
})();
