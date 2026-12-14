window.SpellHelper = (function () {
  const LT_SUPPORTED = {
    en: "en-US", ru: "ru-RU", pt: "pt-PT", ja: "ja-JP",
    de: "de-DE", fr: "fr-FR", es: "es", it: "it",
    zh: "zh-CN", pl: "pl-PL", uk: "uk-UA", nl: "nl",
    sv: "sv", da: "da", ro: "ro-RO", sk: "sk-SK",
    sl: "sl-SI", ca: "ca-ES", gl: "gl-ES", el: "el-GR",
    ar: "ar", fa: "fa", ta: "ta-IN", tl: "tl-PH"
  };

  function maskPlaceholders(text) {
    const tokens = [];
    const masked = String(text || "").replace(/\{[0-9]+(?::[^}]*)?\}/g, match => {
      const idx = tokens.length;
      tokens.push(match);
      return `CSPH_${idx}_END`;
    });
    return { masked, tokens };
  }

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

  function runLocalFallbackCheck(text, langCode) {
    const issues = [];
    if (/  +/.test(text)) {
      issues.push({ badWord: "  ", message: "Обнаружены двойные пробелы подряд", suggestions: [" "] });
    }
    const openParens = (text.match(/\(/g) || []).length;
    const closeParens = (text.match(/\)/g) || []).length;
    if (openParens !== closeParens) {
      issues.push({ badWord: "()", message: "Не совпадает количество открывающих и закрывающих скобок", suggestions: [] });
    }
    const quotesCount = (text.match(/"/g) || []).length;
    if (quotesCount % 2 !== 0) {
      issues.push({ badWord: "\"", message: "Непарная двойная кавычка", suggestions: [] });
    }

    return {
      ok: issues.length === 0,
      issues,
      note: issues.length === 0
        ? `Язык "${langCode}" не поддерживается API LanguageTool — базовая проверка пунктуации/формата: ОК (проверьте подсветку браузера)`
        : `Язык "${langCode}" вне LanguageTool; найдены локальные замечания (${issues.length})`
    };
  }

  async function checkSpelling(text, langCode, ignoreCodeTokens) {
    const clean = String(text || "").trim();
    if (!clean) {
      return { ok: true, issues: [], note: "Пустая строка — проверять нечего." };
    }

    const baseCode = String(langCode || "en").trim().toLowerCase();
    const ltLang = LT_SUPPORTED[baseCode];
    if (!ltLang) {
      return runLocalFallbackCheck(clean, baseCode);
    }

    const prefix = ignoreCodeTokens ? "CSCODE" : "CSPH";
    const { masked, tokens } = ignoreCodeTokens ? maskCodeTokens(clean) : maskPlaceholders(clean);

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
      return runLocalFallbackCheck(clean, baseCode);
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

    const from = String(srcLang || "ru").trim().toLowerCase().slice(0, 3);
    const to = String(targetLang || "en").trim().toLowerCase().slice(0, 3);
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
