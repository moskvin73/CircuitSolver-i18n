window.SpellHelper = (function () {
  // Маскируем {0}, {1:.2f} перед отправкой в API, чтобы проверка орфографии и переводчик их не ломали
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

    const resp = await fetch("https://languagetool.org", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString()
    });

    if (!resp.ok) {
      throw new Error(`LanguageTool HTTP ${resp.status}`);
    }

    const data = await resp.json();
    const issues = (data.matches || [])
      .filter(m => {
        const frag = masked.slice(m.offset, m.offset + m.length);
        return !frag.includes("CSPH_");
      })
      .map(m => {
        const badWord = unmaskPlaceholders(masked.slice(m.offset, m.offset + m.length), tokens);
        const suggestions = (m.replacements || []).slice(0, 4).map(r => r.value);
        return {
          message: m.message,
          badWord,
          suggestions
        };
      });

    return {
      ok: issues.length === 0,
      issues,
      note: issues.length === 0
        ? `Ошибок не найдено (${ltLang})`
        : `Найдено замечаний: ${issues.length}`
    };
  }

  async function translateDraft(sourceText, srcLang, targetLang) {
    const clean = String(sourceText || "").trim();
    if (!clean) return "";

    const from = String(srcLang || "ru").trim().toLowerCase().split("-")[0];
    const to = String(targetLang || "en").trim().toLowerCase().split("-")[0];
    if (from === to) return clean;

    const { masked, tokens } = maskPlaceholders(clean);
    const url = `https://translated.net{encodeURIComponent(masked)}&langpair=${encodeURIComponent(from)}|${encodeURIComponent(to)}`;

    const resp = await fetch(url);
    if (!resp.ok) {
      throw new Error(`Ошибка сети переводчика: HTTP ${resp.status}`);
    }

    const data = await resp.json();
    const translated = data && data.responseData ? data.responseData.translatedText : "";
    if (!translated) {
      throw new Error("Сервис перевода вернул пустой ответ.");
    }

    return unmaskPlaceholders(translated, tokens);
  }

  return {
    checkSpelling,
    translateDraft
  };
})();

