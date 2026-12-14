window.SiManager = (function () {
  const SLOT_META = [
    { key: "E",   name: "Экса (Exa)",    exp: "10¹⁸", mult: 1e18 },
    { key: "P",   name: "Пета (Peta)",   exp: "10¹⁵", mult: 1e15 },
    { key: "T",   name: "Тера (Tera)",   exp: "10¹²", mult: 1e12 },
    { key: "G",   name: "Гига (Giga)",   exp: "10⁹",  mult: 1e9 },
    { key: "M",   name: "Мега (Mega)",   exp: "10⁶",  mult: 1e6 },
    { key: "k",   name: "Кило (Kilo)",   exp: "10³",  mult: 1e3 },
    { key: "mil", name: "Мил (Mil)",     exp: "25.4×10⁻⁶", mult: 25.4e-6 },
    { key: "m",   name: "Милли (Milli)", exp: "10⁻³", mult: 1e-3 },
    { key: "u",   name: "Микро (Micro)", exp: "10⁻⁶", mult: 1e-6 },
    { key: "n",   name: "Нано (Nano)",   exp: "10⁻⁹", mult: 1e-9 },
    { key: "p",   name: "Пико (Pico)",   exp: "10⁻¹²", mult: 1e-12 },
    { key: "f",   name: "Фемто (Femto)", exp: "10⁻¹⁵", mult: 1e-15 },
    { key: "a",   name: "Атто (Atto)",   exp: "10⁻¹⁸", mult: 1e-18 }
  ];

  // Базовые EN-приставки и единицы, которые LocCompiler.cs всегда встраивает в DFA
  const BASE_EN_PREFIXES = {
    E: ["E"], P: ["P"], T: ["T"], G: ["G"], M: ["M", "meg", "MEG", "Meg"],
    k: ["k", "K"], mil: ["mil", "MIL", "Mil"], m: ["m"], u: ["u", "µ", "μ"],
    n: ["n"], p: ["p"], f: ["f"], a: ["a"]
  };
  const BASE_EN_UNITS = ["S", "Ohm", "ohm", "Hz", "hz", "V", "v", "A", "a", "F", "f", "H", "h", "s", "W", "w", "J", "j", "dB", "db", "deg", "rad"];

  function parseListInput(str) {
    return String(str || "")
      .split(",")
      .map(s => s.trim())
      .filter(Boolean);
  }

  function renderPanel(container, dict, onDirty) {
    if (!container) return;
    if (!dict) {
      container.innerHTML = `<p style="color:var(--text-muted)">Загрузите или создайте целевой словарь, чтобы настроить приставки и единицы СИ.</p>`;
      return;
    }

    const rowsHtml = SLOT_META.map(meta => {
      const vals = (dict.si.prefixes[meta.key] || []).join(", ");
      return `
        <tr>
          <td><code>${meta.key}</code></td>
          <td>${meta.name}</td>
          <td><code>${meta.exp}</code></td>
          <td>
            <input type="text" data-si-slot="${meta.key}" value="${vals.replace(/"/g, "&quot;")}"
                   placeholder="Локальные варианты через запятую..." style="width:100%">
          </td>
        </tr>`;
    }).join("");

    const unitsStr = (dict.si.units || []).join(", ");

    container.innerHTML = `
      <h3 style="margin-top:0">Локальные приставки СИ (13 слотов E..a)</h3>
      <p style="font-size:0.88rem;color:var(--text-muted);margin-top:-6px">
        Базовые международные (EN) приставки и единицы добавляются в бинарный DFA автоматически компилятором <code>LocCompiler.cs</code>. Здесь задаются только локальные обозначения (например, кириллица, японские или португальские суффиксы).
      </p>
      <table class="si-table">
        <thead>
          <tr>
            <th style="width:70px">Слот</th>
            <th style="width:170px">Приставка</th>
            <th style="width:110px">Множитель</th>
            <th>Локальные алиасы (через запятую)</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <h3>Локальные единицы измерения (<code>units</code>)</h3>
      <div style="margin-bottom:16px">
        <input type="text" id="siUnitsInput" value="${unitsStr.replace(/"/g, "&quot;")}"
               placeholder="Например: Ом, В, А, Ф, Гн, Гц, Вт, с" style="width:100%">
      </div>

      <h3>Песочница проверки суффиксов (эмуляция DFA)</h3>
      <div class="si-tester">
        <input type="text" id="siTestInput" placeholder="Введите значение: напр. 4.7мкФ, 10кОм, 50Hz" style="min-width:260px">
        <button type="button" class="btn btn-primary" id="siTestBtn">Проверить разбор</button>
        <span id="siTestResult" style="font-size:0.9rem"></span>
      </div>
    `;

    container.querySelectorAll("input[data-si-slot]").forEach(inp => {
      inp.addEventListener("input", () => {
        const slot = inp.getAttribute("data-si-slot");
        dict.si.prefixes[slot] = parseListInput(inp.value);
        if (onDirty) onDirty();
      });
    });

    const unitsInp = container.querySelector("#siUnitsInput");
    unitsInp.addEventListener("input", () => {
      dict.si.units = parseListInput(unitsInp.value);
      if (onDirty) onDirty();
    });

    const testBtn = container.querySelector("#siTestBtn");
    const testInp = container.querySelector("#siTestInput");
    const testRes = container.querySelector("#siTestResult");

    function runTest() {
      const raw = testInp.value.trim();
      const m = raw.match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*(.*)$/);
      if (!m) {
        testRes.innerHTML = `<span class="pill pill-err">Введите число с суффиксом (например, 10кОм)</span>`;
        return;
      }
      const num = parseFloat(m[1]);
      const suffix = m[2];
      const match = matchSuffix(dict, suffix);
      if (!match) {
        testRes.innerHTML = `<span class="pill pill-warn">Суффикс "${suffix}" не распознан (будет откат лексера)</span>`;
      } else {
        const total = num * match.mult;
        testRes.innerHTML = `<span class="pill pill-ok">Слот: <b>${match.slot}</b> (${match.desc}) → Значение: <b>${total}</b></span>`;
      }
    }

    testBtn.addEventListener("click", runTest);
    testInp.addEventListener("keydown", e => { if (e.key === "Enter") runTest(); });
  }

  function matchSuffix(dict, suffix) {
    if (!suffix) return { slot: "none", desc: "без суффикса", mult: 1 };
    const allUnits = new Set([...BASE_EN_UNITS, ...(dict.si.units || [])]);
    const candidates = [];

    // Чистые единицы (слот 13)
    for (const u of allUnits) {
      candidates.push({ text: u, slot: "unit", desc: `единица "${u}"`, mult: 1 });
    }
    // Приставки + опциональная единица
    for (const meta of SLOT_META) {
      const prefs = new Set([...(BASE_EN_PREFIXES[meta.key] || []), ...(dict.si.prefixes[meta.key] || [])]);
      for (const p of prefs) {
        candidates.push({ text: p, slot: meta.key, desc: `${meta.name}`, mult: meta.mult });
        for (const u of allUnits) {
          candidates.push({ text: p + u, slot: meta.key, desc: `${meta.name} + "${u}"`, mult: meta.mult });
        }
      }
    }
    // Longest-match как в DFA
    candidates.sort((a, b) => b.text.length - a.text.length);
    return candidates.find(c => suffix.startsWith(c.text)) || null;
  }

  return { renderPanel };
})();


