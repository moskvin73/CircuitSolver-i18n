window.JsonCodec = (function () {
  const SI_SLOTS = ["E", "P", "T", "G", "M", "k", "mil", "m", "u", "n", "p", "f", "a"];

  const ISO_LANGUAGES = [
    { code: "en", label: "en — English (Английский)" },
    { code: "ru", label: "ru — Русский" },
    { code: "hy", label: "hy — Հայերեն (Армянский)" },
    { code: "de", label: "de — Deutsch (Немецкий)" },
    { code: "fr", label: "fr — Français (Французский)" },
    { code: "es", label: "es — Español (Испанский)" },
    { code: "pt", label: "pt — Português (Португальский)" },
    { code: "it", label: "it — Italiano (Итальянский)" },
    { code: "ja", label: "ja — 日本語 (Японский)" },
    { code: "zh", label: "zh — 中文 (Китайский)" },
    { code: "ko", label: "ko — 한국어 (Корейский)" },
    { code: "pl", label: "pl — Polski (Польский)" },
    { code: "uk", label: "uk — Українська (Украинский)" },
    { code: "be", label: "be — Беларуская (Белорусский)" },
    { code: "kk", label: "kk — Қазақша (Казахский)" },
    { code: "uz", label: "uz — Oʻzbekcha (Узбекский)" },
    { code: "az", label: "az — Azərbaycan (Азербайджанский)" },
    { code: "ka", label: "ka — ქართული (Грузинский)" },
    { code: "tr", label: "tr — Türkçe (Турецкий)" },
    { code: "ar", label: "ar — العربية (Арабский)" },
    { code: "hi", label: "hi — हिन्दी (Хинди)" },
    { code: "nl", label: "nl — Nederlands (Нидерландский)" },
    { code: "sv", label: "sv — Svenska (Шведский)" },
    { code: "no", label: "no — Norsk (Норвежский)" },
    { code: "da", label: "da — Dansk (Датский)" },
    { code: "fi", label: "fi — Suomi (Финский)" },
    { code: "cs", label: "cs — Čeština (Чешский)" },
    { code: "sk", label: "sk — Slovenčina (Словацкий)" },
    { code: "ro", label: "ro — Română (Румынский)" },
    { code: "bg", label: "bg — Български (Болгарский)" },
    { code: "sr", label: "sr — Српски (Сербский)" },
    { code: "hr", label: "hr — Hrvatski (Хорватский)" },
    { code: "el", label: "el — Ελληνικά (Греческий)" },
    { code: "he", label: "he — עברית (Иврит)" },
    { code: "vi", label: "vi — Tiếng Việt (Вьетнамский)" },
    { code: "th", label: "th — ไทย (Тайский)" },
    { code: "id", label: "id — Bahasa Indonesia (Индонезийский)" }
  ];

  const ISO_SET = new Set(ISO_LANGUAGES.map(item => item.code));

  function isValidIsoCode(code) {
    return ISO_SET.has(String(code || "").trim().toLowerCase());
  }

  function normalizeLangCode(rawCode, fallback) {
    const clean = String(rawCode || "").trim().toLowerCase();
    if (ISO_SET.has(clean)) return clean;
    const fb = String(fallback || "en").trim().toLowerCase();
    return ISO_SET.has(fb) ? fb : "en";
  }

  function createDefaultSi() {
    const prefixes = {};
    for (const slot of SI_SLOTS) prefixes[slot] = [];
    return { prefixes, units: [] };
  }

  function hasAnySiData(si) {
    if (!si || typeof si !== "object") return false;
    if (Array.isArray(si.units) && si.units.some(u => String(u || "").trim().length > 0)) {
      return true;
    }
    if (si.prefixes && typeof si.prefixes === "object") {
      for (const slot of SI_SLOTS) {
        const arr = si.prefixes[slot];
        if (Array.isArray(arr) && arr.some(v => String(v || "").trim().length > 0)) {
          return true;
        }
      }
    }
    return false;
  }

  function normalizeDoc(rawDoc) {
    const d = (rawDoc && typeof rawDoc === "object" && !Array.isArray(rawDoc)) ? rawDoc : {};
    return {
      summary: typeof d.summary === "string" ? d.summary : "",
      cause: typeof d.cause === "string" ? d.cause : "",
      fix: typeof d.fix === "string" ? d.fix : "",
      example: typeof d.example === "string" ? d.example : ""
    };
  }

  function hasAnyDocData(doc) {
    if (!doc || typeof doc !== "object") return false;
    return Boolean(
      (doc.summary && doc.summary.trim()) ||
      (doc.cause && doc.cause.trim()) ||
      (doc.fix && doc.fix.trim()) ||
      (doc.example && doc.example.trim())
    );
  }
  function formatDiagCodeBadge(rawCode) {
    const clean = String(rawCode || "").trim().toUpperCase();
    if (!clean) return "";
    const m = clean.match(/^([A-Z]+)-?(\d+)$/);
    if (m) {
      return `[${m[1]}-${m[2].padStart(3, "0")}]`;
    }
    return `[${clean}]`;
  }

  function normalizeDictionary(raw, fallbackLang) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("Корневой элемент JSON должен быть объектом { ... }.");
    }
    if (!raw.entries || typeof raw.entries !== "object" || Array.isArray(raw.entries)) {
      throw new Error("Отсутствует или некорректен объект \"entries\".");
    }

    const lang = normalizeLangCode(raw.lang, fallbackLang);
    const outputFile = typeof raw.output_file === "string" && raw.output_file.trim()
      ? raw.output_file.trim()
      : `translations_${lang}.loc`;

    const si = createDefaultSi();
    if (raw.si && typeof raw.si === "object") {
      if (raw.si.prefixes && typeof raw.si.prefixes === "object") {
        for (const slot of SI_SLOTS) {
          const arr = raw.si.prefixes[slot];
          if (Array.isArray(arr)) {
            si.prefixes[slot] = arr.map(v => String(v).trim()).filter(Boolean);
          }
        }
      }
      if (Array.isArray(raw.si.units)) {
        si.units = raw.si.units.map(v => String(v).trim()).filter(Boolean);
      }
    }

    const entries = {};
    for (const [key, val] of Object.entries(raw.entries)) {
      if (!/^[0-9A-Fa-f]{16}$/.test(key)) {
        throw new Error(`Некорректный hex-ключ "${key}" (ожидается 16 hex-символов).`);
      }
      const normKey = key.toUpperCase();
      entries[normKey] = {
        code: typeof val.code === "string" ? val.code.trim().toUpperCase() : "",
        source: typeof val.source === "string" ? val.source : "",
        target: typeof val.target === "string" ? val.target : "",
        doc: normalizeDoc(val.doc),
        hasDocBlock: Boolean(val.doc && typeof val.doc === "object"),
        locations: Array.isArray(val.locations) ? val.locations.map(loc => ({
          file: String(loc.file || ""),
          line: Number(loc.line || 0),
          code: String(loc.code || "")
        })) : [],
        obsolete: false
      };
    }

    return { lang, output_file: outputFile, si, entries };
  }

  function extractPlaceholders(text) {
    const matches = String(text || "").match(/\{[0-9]+(?::[^}]*)?\}/g);
    return matches ? matches.slice().sort() : [];
  }

  function validatePlaceholders(source, target) {
    if (!target || !target.trim()) return { ok: true, msg: "" };
    const srcPh = extractPlaceholders(source);
    const tgtPh = extractPlaceholders(target);
    if (srcPh.length !== tgtPh.length || srcPh.some((v, i) => v !== tgtPh[i])) {
      return {
        ok: false,
        msg: `Не совпадают плейсхолдеры: в source [${srcPh.join(", ") || "нет"}], в target [${tgtPh.join(", ") || "нет"}]`
      };
    }
    return { ok: true, msg: "" };
  }

  function syncWithReference(refDict, targetDict) {
    const merged = {};
    let added = 0, updated = 0, obsolete = 0;

    for (const [hash, refEntry] of Object.entries(refDict.entries)) {
      const existing = targetDict.entries[hash];
      const refDoc = normalizeDoc(refEntry.doc);

      if (existing) {
        const curDoc = normalizeDoc(existing.doc);
        merged[hash] = {
          code: refEntry.code || existing.code || "",
          source: refEntry.source,
          target: existing.target,
          doc: {
            summary: curDoc.summary,
            cause: curDoc.cause,
            fix: curDoc.fix,
            example: curDoc.example || refDoc.example
          },
          hasDocBlock: Boolean(existing.hasDocBlock || refEntry.hasDocBlock || hasAnyDocData(curDoc) || hasAnyDocData(refDoc)),
          locations: refEntry.locations,
          obsolete: false
        };
        updated++;
      } else {
        merged[hash] = {
          code: refEntry.code || "",
          source: refEntry.source,
          target: "",
          doc: {
            summary: "",
            cause: "",
            fix: "",
            example: refDoc.example
          },
          hasDocBlock: Boolean(refEntry.hasDocBlock || hasAnyDocData(refDoc)),
          locations: refEntry.locations,
          obsolete: false
        };
        added++;
      }
    }

    for (const [hash, oldEntry] of Object.entries(targetDict.entries)) {
      if (!merged[hash]) {
        merged[hash] = { ...oldEntry, obsolete: true };
        obsolete++;
      }
    }

    targetDict.entries = merged;
    return { added, updated, obsolete };
  }

  function serializeDictionary(dict) {
    const cleanEntries = {};
    for (const key of Object.keys(dict.entries).sort()) {
      const e = dict.entries[key];
      const obj = {};
      if (e.code && e.code.trim()) {
        obj.code = e.code.trim().toUpperCase();
      }
      obj.source = e.source;
      obj.target = e.target;

      const docNorm = normalizeDoc(e.doc);
      if (e.hasDocBlock || hasAnyDocData(docNorm)) {
        obj.doc = docNorm;
      }
      obj.locations = e.locations;
      cleanEntries[key] = obj;
    }

    const rootOut = {
      lang: normalizeLangCode(dict.lang, "en"),
      output_file: dict.output_file
    };

    // Если приставки и единицы СИ не заданы, не пишем секцию "si" в JSON (LocCompiler выставит NoLocalSi)
    if (hasAnySiData(dict.si)) {
      rootOut.si = dict.si;
    }

    rootOut.entries = cleanEntries;
    return JSON.stringify(rootOut, null, 2) + "\n";
  }

  return {
    SI_SLOTS,
    ISO_LANGUAGES,
    isValidIsoCode,
    normalizeLangCode,
    createDefaultSi,
    hasAnySiData,
    normalizeDoc,
    hasAnyDocData,
    formatDiagCodeBadge,
    normalizeDictionary,
    validatePlaceholders,
    syncWithReference,
    serializeDictionary
  };
})();
