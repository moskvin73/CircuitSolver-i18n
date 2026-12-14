/*window.SpellHelper = (function () {
  function maskPlaceholders(text) {
    const tokens = [];
    const masked = String(text || "").replace(/\{[0-9]+(?::[^}]*)?\}/g, match => {
      const idx = tokens.length;
      tokens.push(match);
      return `CSPH_${idx}_END`;
    });
    return { masked, tokens };
  }

  function unmaskPlaceholders(text, tokens) {
    let out = String(text || "");
    tokens.forEach((orig, idx) => {
      const re = new RegExp(`CSPH_${idx}_END`, "gi");
      out = out.replace(re, orig);
    });
    return out;
  }

  function mapLangForLanguageTool(langCode) {
    const code = String(langCode || "en").trim().toLowerCase();
    const map = {
      en: "en-US",
      ru: "ru-RU",
      pt: "pt-PT",
      "pt-br": "pt-BR",
      ja: "ja-JP",
      de: "de-DE",
      fr: "fr-FR",
      es: "es",
      it: "it",
      zh: "zh-CN",
      pl: "pl-PL",
      uk: "uk-UA"
    };
    return map[code] || code;
  }

  async function checkSpelling(text, langCode) {
    const clean = String(text || "").trim();
    if (!clean) {
      return { ok: true, issues: [], note: "Пустая строка — проверять нечего." };
    }

    const { masked, tokens } = maskPlaceholders(clean);
    const ltLang = mapLangForLanguageTool(langCode);

    const body = new URLSearchParams();
    body.append("text", masked);
    body.append("language", ltLang);

    const ltHost = ["api", "languagetool", "org"].join(".");
    const resp = await fetch("https://" + ltHost + "/v2/check", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString()
    });

    if (!resp.ok) {
      throw new Error(`LanguageTool HTTP ${resp.status}`);
    }

    const data = await resp.json();
    const issues = (data.matches || [])
      .filter(m => !masked.slice(m.offset, m.offset + m.length).includes("CSPH_"))
      .map(m => {
        const badWord = unmaskPlaceholders(masked.slice(m.offset, m.offset + m.length), tokens);
        const suggestions = (m.replacements || []).slice(0, 4).map(r => r.value);
        return { message: m.message, badWord, suggestions };
      });

    return {
      ok: issues.length === 0,
      issues,
      note: issues.length === 0
        ? `Ошибок не найдено (${ltLang})`
        : `Найдено замечаний: ${issues.length}`
    };
  }

  async function fetchFromMyMemory(masked, from, to) {
    const mmHost = ["api", "mymemory", "translated", "net"].join(".");
    const endpoint = new URL("https://" + mmHost + "/get");
    endpoint.searchParams.set("q", masked);
    endpoint.searchParams.set("langpair", from + "|" + to);

    const resp = await fetch(endpoint.toString());
    if (!resp.ok) throw new Error("MyMemory HTTP " + resp.status);
    const data = await resp.json();
    const txt = data && data.responseData ? data.responseData.translatedText : "";
    if (!txt || txt.includes("MYMEMORY WARNING")) {
      throw new Error(txt || "Пустой ответ MyMemory");
    }
    return txt;
  }

  async function fetchFromGtx(masked, from, to) {
    const gtxHost = ["translate", "googleapis", "com"].join(".");
    const endpoint = new URL("https://" + gtxHost + "/translate_a/single");
    endpoint.searchParams.set("client", "gtx");
    endpoint.searchParams.set("sl", from);
    endpoint.searchParams.set("tl", to);
    endpoint.searchParams.set("dt", "t");
    endpoint.searchParams.set("q", masked);

    const resp = await fetch(endpoint.toString());
    if (!resp.ok) throw new Error("GTX HTTP " + resp.status);
    const data = await resp.json();
    if (!Array.isArray(data) || !Array.isArray(data[0])) {
      throw new Error("Некорректный ответ переводчика");
    }
    return data[0].map(part => (Array.isArray(part) ? part[0] : "")).join("");
  }

  async function translateDraft(sourceText, srcLang, targetLang) {
    const clean = String(sourceText || "").trim();
    if (!clean) return "";

    const from = String(srcLang || "ru").trim().toLowerCase().split("-")[0];
    const to = String(targetLang || "en").trim().toLowerCase().split("-")[0];
    if (from === to) return clean;

    const { masked, tokens } = maskPlaceholders(clean);

    let translated = "";
    try {
      translated = await fetchFromGtx(masked, from, to);
    } catch (_) {
      translated = await fetchFromMyMemory(masked, from, to);
    }

    return unmaskPlaceholders(translated, tokens);
  }

  return { checkSpelling, translateDraft };
})();*/

window.SpellHelper = (function () {
  function maskPlaceholders(text) {
    const tokens = [];
    const masked = String(text || "").replace(/\{[0-9]+(?::[^}]*)?\}/g, match => {
      const idx = tokens.length;
      tokens.push(match);
      return `CSPH_${idx}_END`;
    });
    return { masked, tokens };
  }

  // Для проверки орфографии оригинала дополнительно прячем %директивы и C++ идентификаторы
  function maskCodeTokens(text) {
    const tokens = [];
    const re = /(\{[0-9]+(?::[^}]*)?\}|%[A-Za-z_][A-Za-z0-9_]*|\b[A-Za-z]+_[A-Za-z0-9_]+\b|\b[a-z]+[A-Z][A-Za-z0-9]*\b|\b[A-Z][a-z0-9]+[A-Z][A-Za-z0-9]*\b)/g;
    const masked = String(text || "").replace(re, match => {
      const idx = tokens.length;
      tokens.push(match);
      return `CSCODE_${idx}_END`;
    });
    return { masked, tokens };
  }

  function unmaskAll(text, tokens, prefix) {
    let out = String(text || "");
    tokens.forEach((orig, idx) => {
      const re = new RegExp(`${prefix}_${idx}_END`, "gi");
      out = out.replace(re, orig);
    });
    return out;
  }

  function mapLangForLanguageTool(langCode) {
    const code = String(langCode || "en").trim().toLowerCase();
    const map = {
      en: "en-US", ru: "ru-RU", pt: "pt-PT", "pt-br": "pt-BR",
      ja: "ja-JP", de: "de-DE", fr: "fr-FR", es: "es",
      it: "it", zh: "zh-CN", pl: "pl-PL", uk: "uk-UA", hy: "hy"
    };
    return map[code] || code;
  }

  async function checkSpelling(text, langCode, ignoreCodeTokens) {
    const clean = String(text || "").trim();
    if (!clean) {
      return { ok: true, issues: [], note: "Пустая строка — проверять нечего." };
    }

    const prefix = ignoreCodeTokens ? "CSCODE" : "CSPH";
    const { masked, tokens } = ignoreCodeTokens ? maskCodeTokens(clean) : maskPlaceholders(clean);
    const ltLang = mapLangForLanguageTool(langCode);

    const body = new URLSearchParams();
    body.append("text", masked);
    body.append("language", ltLang);

    const ltHost = ["api", "languagetool", "org"].join(".");
    const resp = await fetch("https://" + ltHost + "/v2/check", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString()
    });

    if (!resp.ok) {
      throw new Error(`LanguageTool HTTP ${resp.status} (возможно, язык "${ltLang}" не поддерживается API)`);
    }

    const data = await resp.json();
    const issues = (data.matches || [])
      .filter(m => !masked.slice(m.offset, m.offset + m.length).includes(prefix + "_"))
      .map(m => {
        const badWord = unmaskAll(masked.slice(m.offset, m.offset + m.length), tokens, prefix);
        const suggestions = (m.replacements || []).slice(0, 4).map(r => r.value);
        return { message: m.message, badWord, suggestions };
      });

    return {
      ok: issues.length === 0,
      issues,
      note: issues.length === 0
        ? `Ошибок не найдено (${ltLang})`
        : `Найдено замечаний: ${issues.length}`
    };
  }

  async function fetchFromGtx(masked, from, to) {
    const gtxHost = ["translate", "googleapis", "com"].join(".");
    const endpoint = new URL("https://" + gtxHost + "/translate_a/single");
    endpoint.searchParams.set("client", "gtx");
    endpoint.searchParams.set("sl", from);
    endpoint.searchParams.set("tl", to);
    endpoint.searchParams.set("dt", "t");
    endpoint.searchParams.set("q", masked);

    const resp = await fetch(endpoint.toString());
    if (!resp.ok) throw new Error("GTX HTTP " + resp.status);
    const data = await resp.json();
    if (!Array.isArray(data) || !Array.isArray(data[0])) {
      throw new Error("Некорректный ответ переводчика");
    }
    return data[0].map(part => (Array.isArray(part) ? part[0] : "")).join("");
  }

  async function fetchFromMyMemory(masked, from, to) {
    const mmHost = ["api", "mymemory", "translated", "net"].join(".");
    const endpoint = new URL("https://" + mmHost + "/get");
    endpoint.searchParams.set("q", masked);
    endpoint.searchParams.set("langpair", from + "|" + to);

    const resp = await fetch(endpoint.toString());
    if (!resp.ok) throw new Error("MyMemory HTTP " + resp.status);
    const data = await resp.json();
    const txt = data && data.responseData ? data.responseData.translatedText : "";
    if (!txt || txt.includes("MYMEMORY WARNING")) {
      throw new Error(txt || "Пустой ответ MyMemory");
    }
    return txt;
  }

  async function translateDraft(sourceText, srcLang, targetLang) {
    const clean = String(sourceText || "").trim();
    if (!clean) return "";

    const from = String(srcLang || "ru").trim().toLowerCase().split("-")[0];
    const to = String(targetLang || "en").trim().toLowerCase().split("-")[0];
    if (from === to) return clean;

    const { masked, tokens } = maskPlaceholders(clean);
    let translated = "";
    try {
      translated = await fetchFromGtx(masked, from, to);
    } catch (_) {
      translated = await fetchFromMyMemory(masked, from, to);
    }
    return unmaskAll(translated, tokens, "CSPH");
  }

  return { checkSpelling, translateDraft };
})();

