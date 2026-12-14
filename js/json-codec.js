window.JsonCodec = (function () {
  const SI_SLOTS = ["E", "P", "T", "G", "M", "k", "mil", "m", "u", "n", "p", "f", "a"];

  function createDefaultSi() {
    const prefixes = {};
    for (const slot of SI_SLOTS) {
      prefixes[slot] = [];
    }
    return { prefixes, units: [] };
  }

  function normalizeDictionary(raw, fallbackLang) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("Корневой элемент JSON должен быть объектом { ... }.");
    }
    if (!raw.entries || typeof raw.entries !== "object" || Array.isArray(raw.entries)) {
      throw new Error("Отсутствует или некорректен объект \"entries\".");
    }

    const lang = typeof raw.lang === "string" && raw.lang.trim() ? raw.lang.trim() : (fallbackLang || "en");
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
        source: typeof val.source === "string" ? val.source : "",
        target: typeof val.target === "string" ? val.target : "",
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
    let added = 0;
    let updated = 0;
    let obsolete = 0;

    for (const [hash, refEntry] of Object.entries(refDict.entries)) {
      const existing = targetDict.entries[hash];
      if (existing) {
        merged[hash] = {
          source: refEntry.source,
          target: existing.target,
          locations: refEntry.locations,
          obsolete: false
        };
        updated++;
      } else {
        merged[hash] = {
          source: refEntry.source,
          target: "",
          locations: refEntry.locations,
          obsolete: false
        };
        added++;
      }
    }

    for (const [hash, oldEntry] of Object.entries(targetDict.entries)) {
      if (!merged[hash]) {
        merged[hash] = {
          ...oldEntry,
          obsolete: true
        };
        obsolete++;
      }
    }

    targetDict.entries = merged;
    return { added, updated, obsolete };
  }

  function serializeDictionary(dict) {
    const cleanEntries = {};
    const sortedKeys = Object.keys(dict.entries).sort();
    for (const key of sortedKeys) {
      const e = dict.entries[key];
      cleanEntries[key] = {
        source: e.source,
        target: e.target,
        locations: e.locations
      };
    }

    const outObj = {
      lang: dict.lang,
      output_file: dict.output_file,
      si: dict.si,
      entries: cleanEntries
    };
    return JSON.stringify(outObj, null, 2) + "\n";
  }

  return {
    SI_SLOTS,
    createDefaultSi,
    normalizeDictionary,
    validatePlaceholders,
    syncWithReference,
    serializeDictionary
  };
})();

