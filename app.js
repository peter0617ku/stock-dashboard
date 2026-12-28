let table;
let allStockData = [];
let activeFilterState = {};
let aiPicksByStockId = new Map();

const columnOrder = [
  "編號", "報告日期", "投顧機構", "公司名稱", "stock_id",
  "26年eps", "26年eps yoy", "26年本益比", "26年本益比(修正)", "26年PEG",
  "27年eps", "27年eps yoy", "27年本益比", "27年本益比(修正)", "27年PEG",
  "28年eps", "28年eps yoy", "28年本益比", "28年本益比(修正)", "28年PEG",
  "投資價值分數", "Price(Est)", "ref_price",
  "above_ma20", "above_ma60", "above_ma120", "above_ma240", "In Portfolio?"
];

const columnTitleMap = {
  "ref_price": "Ref Price",
  "26年本益比(修正)": "26年本益比(修正)",
  "27年本益比(修正)": "27年本益比(修正)",
  "28年本益比(修正)": "28年本益比(修正)",
  "above_ma20": "above_ma20",
  "above_ma60": "above_ma60",
  "above_ma120": "above_ma120",
  "above_ma240": "above_ma240"
};

function numeric(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const n = Number(String(value).replace(/,/g, "").replace(/%/g, "").trim());
  return Number.isFinite(n) ? n : null;
}

function addBoundOptions(id, values, suffix = "") {
  const select = document.getElementById(id);
  if (!select) return;
  select.innerHTML = '<option value="">不限</option>' + values.map(v =>
    `<option value="${v}">${v}${suffix}</option>`
  ).join("");
}

function initFilterOptions() {
  const pe = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50];
  ["pe26Min","pe26Max","pe27Min","pe27Max","pe28Min","pe28Max"].forEach(id => addBoundOptions(id, pe, " 倍"));
  const yoy = [-100, -50, -20, -10, 0, 10, 20, 30, 50, 75, 100, 150, 200, 300];
  ["yoy26Min","yoy26Max","yoy27Min","yoy27Max","yoy28Min","yoy28Max"].forEach(id => addBoundOptions(id, yoy, "%"));
  const peg = [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 5, 10];
  ["peg26Min","peg26Max","peg27Min","peg27Max","peg28Min","peg28Max"].forEach(id => addBoundOptions(id, peg, ""));
  const scores = [0, 10, 20, 30, 35, 40, 50, 60, 65, 70, 80, 90, 100];
  ["scoreMin","scoreMax"].forEach(id => addBoundOptions(id, scores, ""));
}

function getPEValue(row, year, forceAdjusted = false) {
  const useAdjusted = forceAdjusted || document.getElementById("peType").value === "adjusted";
  const raw = numeric(row[`${year}年本益比`]);
  const adjusted = numeric(row[`${year}年本益比(修正)`]);
  // 修正後本益比優先；只有修正值缺失或非數字時才回退原始本益比。
  if (useAdjusted) return adjusted !== null ? adjusted : raw;
  return raw;
}

function readFilters() {
  const read = id => {
    const v = document.getElementById(id)?.value ?? "";
    return v === "" ? null : Number(v);
  };
  return {
    pe26Min: read("pe26Min"), pe26Max: read("pe26Max"),
    pe27Min: read("pe27Min"), pe27Max: read("pe27Max"),
    pe28Min: read("pe28Min"), pe28Max: read("pe28Max"),
    yoy26Min: read("yoy26Min"), yoy26Max: read("yoy26Max"),
    yoy27Min: read("yoy27Min"), yoy27Max: read("yoy27Max"),
    yoy28Min: read("yoy28Min"), yoy28Max: read("yoy28Max"),
    peg26Min: read("peg26Min"), peg26Max: read("peg26Max"),
    peg27Min: read("peg27Min"), peg27Max: read("peg27Max"),
    peg28Min: read("peg28Min"), peg28Max: read("peg28Max"),
    scoreMin: read("scoreMin"), scoreMax: read("scoreMax"),
    portfolio: document.getElementById("portfolioFilter").value,
    ma: document.getElementById("maFilter").value
  };
}

function inRange(value, min, max) {
  if (min === null && max === null) return true;
  if (value === null) return false;
  if (min !== null && value < min) return false;
  if (max !== null && value > max) return false;
  return true;
}

function rowPassesFilters(row, f) {
  const pe26 = numeric(getPEValue(row, "26"));
  const pe27 = numeric(getPEValue(row, "27"));
  const pe28 = numeric(getPEValue(row, "28"));
  const yoy26 = numeric(row["26年eps yoy"]);
  const yoy27 = numeric(row["27年eps yoy"]);
  const yoy28 = numeric(row["28年eps yoy"]);
  const peg26 = numeric(row["26年PEG"]);
  const peg27 = numeric(row["27年PEG"]);
  const peg28 = numeric(row["28年PEG"]);
  const score = numeric(row["投資價值分數"]);

  if (!inRange(pe26, f.pe26Min, f.pe26Max)) return false;
  if (!inRange(pe27, f.pe27Min, f.pe27Max)) return false;
  if (!inRange(pe28, f.pe28Min, f.pe28Max)) return false;
  if (!inRange(yoy26, f.yoy26Min, f.yoy26Max)) return false;
  if (!inRange(yoy27, f.yoy27Min, f.yoy27Max)) return false;
  if (!inRange(yoy28, f.yoy28Min, f.yoy28Max)) return false;
  if (!inRange(peg26, f.peg26Min, f.peg26Max)) return false;
  if (!inRange(peg27, f.peg27Min, f.peg27Max)) return false;
  if (!inRange(peg28, f.peg28Min, f.peg28Max)) return false;
  if (!inRange(score, f.scoreMin, f.scoreMax)) return false;

  const portfolio = String(row["In Portfolio?"] ?? "").trim().toUpperCase();
  if (f.portfolio && portfolio !== f.portfolio) return false;
  if (f.ma === "below_any_ma") {
    const maCols = ["above_ma20", "above_ma60", "above_ma120", "above_ma240"];
    const isBelow = maCols.some(col => {
      const value = row[col];
      return value === false
        || String(value).trim().toLowerCase() === "false"
        || String(value).trim() === "0";
    });
    if (!isBelow) return false;
  } else if (f.ma && !(
    row[f.ma] === true ||
    String(row[f.ma]).trim().toLowerCase() === "true" ||
    String(row[f.ma]).trim() === "1"
  )) return false;
  return true;
}

function updateFilterSummary() {
  const f = activeFilterState;
  const labels = [];
  const add = (name, min, max, suffix = "") => {
    if (min !== null && max !== null) labels.push(`${name} ${min}～${max}${suffix}`);
    else if (min !== null) labels.push(`${name} ≥ ${min}${suffix}`);
    else if (max !== null) labels.push(`${name} ≤ ${max}${suffix}`);
  };
  add("26 PE", f.pe26Min, f.pe26Max, "x");
  add("27 PE", f.pe27Min, f.pe27Max, "x");
  add("28 PE", f.pe28Min, f.pe28Max, "x");
  add("26 YoY", f.yoy26Min, f.yoy26Max, "%");
  add("27 YoY", f.yoy27Min, f.yoy27Max, "%");
  add("28 YoY", f.yoy28Min, f.yoy28Max, "%");
  add("26 PEG", f.peg26Min, f.peg26Max);
  add("27 PEG", f.peg27Min, f.peg27Max);
  add("28 PEG", f.peg28Min, f.peg28Max);
  add("分數", f.scoreMin, f.scoreMax);
  if (f.portfolio) labels.push(f.portfolio === "YES" ? "僅在庫存" : "僅不在庫存");
  if (f.ma === "below_any_ma") labels.push("跌破任一均線");
  else if (f.ma) labels.push(`站上 ${f.ma.replace("above_ma","MA")}`);
  const peType = document.getElementById("peType").value === "adjusted"
    ? "修正 PE（缺值回退原始 PE）" : "原始 PE";
  if (labels.some(x => x.includes("PE"))) labels.push(`使用${peType}`);
  document.getElementById("filterSummary").textContent = labels.length ? labels.join("　｜　") : "尚未套用額外條件";
  const visible = table ? table.rows({ filter: "applied" }).count() : 0;
  document.getElementById("resultCount").textContent = `顯示 ${visible} / ${allStockData.length} 檔`;
}

function updateConfiguredFilterUI() {
  const groups = document.querySelectorAll(".filter-group");
  let totalConfigured = 0;
  groups.forEach(group => {
    const selects = [...group.querySelectorAll("select")];
    let configured = 0;
    selects.forEach(select => {
      // PE 欄位版本是計算模式，不算作額外篩選門檻。
      const isConfigured = select.id !== "peType" && select.value !== "";
      select.classList.toggle("is-configured", isConfigured);
      const label = group.querySelector(`label[for="${select.id}"]`);
      if (label) label.classList.toggle("is-configured-label", isConfigured);
      if (isConfigured) configured++;
    });
    totalConfigured += configured;
    let indicator = group.querySelector(".group-configured-count");
    if (!indicator) {
      indicator = document.createElement("span");
      indicator.className = "group-configured-count";
      const heading = group.querySelector("h3");
      if (heading) heading.appendChild(indicator);
    }
    indicator.textContent = configured ? `已設定 ${configured}` : "尚未設定";
    indicator.classList.toggle("has-configured", configured > 0);
  });
  const panel = document.querySelector(".filter-panel");
  if (panel) panel.classList.toggle("has-configured-filters", totalConfigured > 0);
  const filterTitle = document.getElementById("filterPanelTitle");
  if (filterTitle) {
    filterTitle.textContent = `🔍 進階選股條件（已設定 ${totalConfigured} 項條件）`;
  }
}

function applyAdvancedFilters() {
  activeFilterState = readFilters();
  updateConfiguredFilterUI();
  if (table) table.draw();
  updateFilterSummary();
}

function clearAdvancedFilters() {
  document.querySelectorAll(".filter-panel select").forEach(el => el.value = "");
  document.getElementById("peType").value = "adjusted";
  activeFilterState = readFilters();
  updateConfiguredFilterUI();
  if (table) table.draw();
  updateFilterSummary();
}

function applyPreset(name) {
  clearAdvancedFilters();
  // 每次點擊快速策略，都明確切換為修正後本益比版本。
  // 若個別股票缺少修正後本益比，getPEValue() 會自動回退原始本益比。
  document.getElementById("peType").value = "adjusted";
  const set = (id, value) => document.getElementById(id).value = String(value);
  if (name === "convergence") {
    set("pe26Min", 25); set("pe27Max", 20); set("yoy27Min", 50);
  } else if (name === "growth") {
    set("pe27Max", 25); set("yoy27Min", 20); set("peg27Max", 1.5);
  } else if (name === "lowpe") {
    set("pe26Max", 15); set("pe27Max", 15);
  } else if (name === "highgrowth") {
    set("yoy27Min", 50); set("peg27Max", 1);
  } else if (name === "leftside") {
    set("pe27Max", 20); set("yoy27Min", 30);
  }
  applyAdvancedFilters();
}

function formatNumber(value, decimals = 2) {
  const n = numeric(value);
  return n === null ? "" : n.toFixed(decimals);
}

function badge(text, cls = "") {
  return `<span class="badge ${cls}">${text}</span>`;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[ch]));
}

function renderCell(key, value, row, type) {
  if (value === null || value === undefined || value === "") return "";
  if (type === "sort" || type === "type") {
    const n = numeric(value);
    if (n !== null) return n;
  }

  if (key === "Price(Est)") return formatNumber(value, 2);
  if (key === "ref_price") {
    const ref = numeric(value), est = numeric(row["Price(Est)"]);
    let cls = "";
    if (ref !== null && est !== null) cls = ref > est ? "badge-true" : ref < est ? "badge-false" : "";
    return ref === null ? "" : badge(ref.toFixed(2), cls);
  }
  if (key.includes("本益比(修正)")) {
    const adj = numeric(value), raw = numeric(row[key.replace("(修正)", "")]);
    const cls = adj === null || raw === null ? "" : adj < raw ? "badge-true" : adj > raw ? "badge-false" : "";
    return adj === null ? "" : badge(adj.toFixed(2), cls);
  }
  if (key === "26年eps yoy" || key === "27年eps yoy" || key === "28年eps yoy") {
    const n = numeric(value);
    if (n === null) return "";
    return badge(`${n.toFixed(1)}%`, n >= 50 ? "badge-true" : n >= 0 ? "peg-mid" : "badge-false");
  }
  if (key === "投資價值分數") {
    const n = numeric(value);
    if (n === null) return "";
    return badge(n.toFixed(1), n >= 65 ? "badge-true" : n >= 35 ? "peg-mid" : "badge-false");
  }
  if (key.includes("PEG")) {
    const n = numeric(value);
    if (n === null) return "";
    return badge(n.toFixed(3), n < 0.3 ? "peg-low" : n < 0.7 ? "peg-mid" : "peg-high");
  }
  if (key === "In Portfolio?") {
    const v = String(value).trim().toUpperCase();
    return v === "YES" ? badge("🟢 YES", "badge-true") : badge("🔴 NO", "badge-false");
  }
  if (["above_ma20","above_ma60","above_ma120","above_ma240"].includes(key)) {
    const b = value === true || String(value).toLowerCase() === "true" || String(value) === "1";
    return b ? badge("✔ True", "badge-true") : badge("✘ False", "badge-false");
  }
  if (key === "stock_id") return `<span class="stock-id">${escapeHtml(value)}</span>`;
  if (key === "公司名稱") {
    const safeName = escapeHtml(value);
    const stockId = String(row?.stock_id ?? "").trim();
    const aiBadge = aiPicksByStockId.has(stockId)
      ? ' <span class="ai-pick-badge" title="AI 推薦標的">🤖 AI</span>'
      : "";
    const reportButton = renderReportPreviewButton(row);
    return `<span class="company-name">${safeName}</span>${aiBadge}${reportButton}`;
  }
  return escapeHtml(value);
}

function filterPortfolio(value) {
  const el = document.getElementById("portfolioFilter");
  if (el) el.value = value;
  applyAdvancedFilters();
}

function createEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
}

function formatAiTimestamp(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
}

function aiStanceClass(stance) {
  if (stance === "偏多觀察") return "ai-stance-bullish";
  if (stance === "風險觀察") return "ai-stance-risk";
  return "ai-stance-neutral";
}

function focusStockInTable(stockId) {
  const id = String(stockId ?? "").trim();
  if (!id || !table) return;
  if (typeof clearAdvancedFilters === "function") clearAdvancedFilters();
  table.search(id).draw();
  const searchInput = document.querySelector("#stockTable_wrapper input[type='search']")
    || document.querySelector(".dt-search input");
  if (searchInput) searchInput.value = id;
  const tableEl = document.getElementById("stockTable_wrapper")
    || document.getElementById("stockTable");
  if (tableEl && typeof tableEl.scrollIntoView === "function") {
    requestAnimationFrame(() => {
      tableEl.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }
}

function renderAiCard(pick) {
  const card = createEl("article", "ai-card");
  const head = createEl("div", "ai-card-head");
  const rank = numeric(pick.rank);
  const rankEl = createEl("span", "ai-rank", `#${rank !== null ? rank : "-"}`);
  const titleWrap = createEl("div", "ai-card-title");
  titleWrap.appendChild(createEl("div", "ai-company", pick.name || "未命名公司"));

  const meta = createEl("div", "ai-meta");
  meta.appendChild(createEl("span", "ai-stock-id", pick.stock_id));
  const stanceText = String(pick.stance ?? "").trim();
  if (stanceText) {
    meta.appendChild(createEl("span", `ai-stance ${aiStanceClass(stanceText)}`, stanceText));
  }
  const score = numeric(pick.score);
  if (score !== null) {
    meta.appendChild(createEl("span", "ai-score", `投資價值分數 ${score.toFixed(1)}`));
  }
  titleWrap.appendChild(meta);
  head.append(rankEl, titleWrap);
  card.appendChild(head);

  const tags = Array.isArray(pick.tags)
    ? pick.tags.map(tag => String(tag).trim()).filter(Boolean)
    : [];
  if (tags.length) {
    const tagsWrap = createEl("div", "ai-tags");
    tags.forEach(tag => tagsWrap.appendChild(createEl("span", "ai-tag", tag)));
    card.appendChild(tagsWrap);
  }

  const addListBlock = (heading, items, className) => {
    const values = Array.isArray(items)
      ? items.map(item => String(item).trim()).filter(Boolean)
      : [];
    if (!values.length) return;
    const block = createEl("div", `ai-block ${className}`);
    block.appendChild(createEl("h4", "", heading));
    const list = document.createElement("ul");
    values.forEach(value => list.appendChild(createEl("li", "", value)));
    block.appendChild(list);
    card.appendChild(block);
  };
  addListBlock("亮點", pick.highlights, "ai-highlights");
  addListBlock("風險提醒", pick.risks, "ai-risks");

  const viewBtn = createEl("button", "ai-view-btn", "在表格中查看");
  viewBtn.type = "button";
  viewBtn.addEventListener("click", () => focusStockInTable(pick.stock_id));
  card.appendChild(viewBtn);
  return card;
}

function renderWarningCard(warning) {
  const actionText = String(warning.action ?? "").trim();
  const severe = actionText.includes("停損");
  const card = createEl("article", `ai-warning-card${severe ? " ai-warning-severe" : ""}`);
  const head = createEl("div", "ai-warning-head");
  const titleWrap = createEl("div", "ai-card-title");
  titleWrap.appendChild(createEl("div", "ai-company", warning.name || "未命名公司"));

  const meta = createEl("div", "ai-meta");
  meta.appendChild(createEl("span", "ai-stock-id", warning.stock_id));
  if (actionText) {
    meta.appendChild(createEl("span", "ai-warning-action", actionText));
  }
  titleWrap.appendChild(meta);
  head.appendChild(titleWrap);
  card.appendChild(head);

  const reasons = Array.isArray(warning.reasons)
    ? warning.reasons.map(reason => String(reason).trim()).filter(Boolean)
    : (typeof warning.reasons === "string" && warning.reasons.trim()
        ? [warning.reasons.trim()]
        : []);
  if (reasons.length) {
    const block = createEl("div", "ai-warning-reasons");
    block.appendChild(createEl("h4", "", "轉弱理由與提醒"));
    const list = document.createElement("ul");
    reasons.forEach(reason => list.appendChild(createEl("li", "", reason)));
    block.appendChild(list);
    card.appendChild(block);
  }

  const viewBtn = createEl("button", "ai-view-btn ai-warning-view-btn", "在表格中查看");
  viewBtn.type = "button";
  viewBtn.addEventListener("click", () => focusStockInTable(warning.stock_id));
  card.appendChild(viewBtn);
  return card;
}

function hideAiAnalysis() {
  const section = document.getElementById("aiAnalysisSection");
  if (section) section.hidden = true;
  const picksPanel = document.getElementById("aiPicksPanel");
  if (picksPanel) picksPanel.open = false;
  const warningsPanel = document.getElementById("aiWarningsPanel");
  if (warningsPanel) {
    warningsPanel.open = false;
    warningsPanel.hidden = true;
    warningsPanel.setAttribute("hidden", "");
  }
}

function renderAiAnalysis(data) {
  const section = document.getElementById("aiAnalysisSection");
  if (!section) return false;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    hideAiAnalysis();
    return false;
  }

  const validPicks = Array.isArray(data.picks)
    ? data.picks.filter(pick =>
        pick && typeof pick === "object" && !Array.isArray(pick)
        && String(pick.stock_id ?? "").trim() !== ""
      )
    : [];
  if (!validPicks.length) {
    hideAiAnalysis();
    return false;
  }

  const sortedPicks = validPicks
    .map((pick, index) => ({ pick, index }))
    .sort((a, b) => {
      const ra = numeric(a.pick.rank), rb = numeric(b.pick.rank);
      if (ra === null && rb === null) return a.index - b.index;
      if (ra === null) return 1;
      if (rb === null) return -1;
      return ra - rb || a.index - b.index;
    })
    .map(item => item.pick);

  const generatedEl = document.getElementById("aiGeneratedAt");
  const summaryEl = document.getElementById("aiSummary");
  const picksEl = document.getElementById("aiPicks");
  const picksPanel = document.getElementById("aiPicksPanel");
  const picksTitleEl = document.getElementById("aiPicksTitle");
  const warningsEl = document.getElementById("aiWarnings");
  const warningsPanel = document.getElementById("aiWarningsPanel");
  const warningsTitleEl = document.getElementById("aiWarningsTitle");
  const disclaimerEl = document.getElementById("aiDisclaimer");
  if (!generatedEl || !summaryEl || !picksEl || !disclaimerEl) return false;

  const warnings = Array.isArray(data.inventory_warnings)
    ? data.inventory_warnings.filter(warning =>
        warning && typeof warning === "object" && !Array.isArray(warning)
        && String(warning.stock_id ?? "").trim() !== ""
        && String(warning.action ?? "").trim() !== ""
      )
    : [];

  aiPicksByStockId = new Map(
    sortedPicks.map(pick => [String(pick.stock_id).trim(), pick])
  );
  if (picksTitleEl) {
    picksTitleEl.textContent = `🤖 AI 精選推薦標的（共 ${sortedPicks.length} 檔）`;
  }
  if (warningsTitleEl) {
    warningsTitleEl.textContent = `⚠️ AI 庫存體檢與警示（共 ${warnings.length} 檔）`;
  }
  generatedEl.textContent = data.generated_at
    ? `更新時間：${formatAiTimestamp(data.generated_at)}`
    : "";
  summaryEl.textContent = typeof data.summary === "string" ? data.summary.trim() : "";
  summaryEl.hidden = !summaryEl.textContent;
  picksEl.replaceChildren(...sortedPicks.map(renderAiCard));

  if (warningsEl) {
    if (warnings.length) {
      const note = createEl(
        "p",
        "ai-warnings-note",
        "以下依基本面、估值與技術面數據檢視目前庫存持股，提醒優先檢視或調整的標的；僅供參考，不構成投資建議。"
      );
      const cards = createEl("div", "ai-warning-cards");
      warnings.forEach(warning => cards.appendChild(renderWarningCard(warning)));
      warningsEl.replaceChildren(note, cards);
      warningsEl.hidden = false;
    } else {
      warningsEl.replaceChildren();
      warningsEl.hidden = true;
    }
  }

  disclaimerEl.textContent = typeof data.disclaimer === "string" && data.disclaimer.trim()
    ? data.disclaimer.trim()
    : "AI 分析僅供參考，不構成投資建議。";
  if (picksPanel) picksPanel.open = false;
  if (warningsPanel) {
    warningsPanel.open = false;
    if (warnings.length) {
      warningsPanel.hidden = false;
      warningsPanel.removeAttribute("hidden");
    } else {
      warningsPanel.hidden = true;
      warningsPanel.setAttribute("hidden", "");
    }
  }
  section.hidden = false;

  if (table) {
    table.rows().invalidate().draw(false);
  }
  return true;
}

function loadAiAnalysis() {
  hideAiAnalysis();
  fetch("ai_analysis.json?t=" + Date.now(), { cache: "no-store" })
    .then(response => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    })
    .then(data => {
      if (!renderAiAnalysis(data)) {
        console.warn("AI 分析資料格式無效或沒有推薦標的，已隱藏區塊。");
      }
    })
    .catch(err => {
      console.info("AI 分析未載入，已隱藏區塊：", err.message);
      hideAiAnalysis();
    });
}

// ── Market indices & market AI section ─────────────────────────────

const MARKET_US_KEYS = ["dji", "ixic", "sox"];
const MARKET_ALL_KEYS = ["taiex", "dji", "ixic", "sox"];
const MARKET_MA_PERIODS = ["20", "60", "120", "240"];
const MARKET_DEFAULT_NAMES = {
  taiex: "台灣加權指數",
  dji: "道瓊工業指數",
  ixic: "那斯達克指數",
  sox: "費城半導體指數"
};
const MARKET_CATEGORY_LABELS = {
  valuation: "台股整體評價",
  foreign_flows: "外資籌碼動向",
  fed_rates_sox: "Fed／美債／費半連動",
  exports_semiconductor: "台灣出口／半導體景氣"
};
let marketIndicesState = "loading";
let marketAiState = "loading";

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim() !== "";
}

function safeHttpUrl(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;
  try {
    const parsed = new URL(text);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname) return null;
    return text;
  } catch (err) {
    return null;
  }
}

function stringList(value) {
  return Array.isArray(value)
    ? value.map(item => String(item ?? "").trim()).filter(Boolean)
    : [];
}

function formatMarketFixed(value, decimals = 2) {
  const fixed = Math.abs(value).toFixed(decimals);
  const parts = fixed.split(".");
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return parts.join(".");
}

function formatMarketValue(value, decimals = 2) {
  const n = numeric(value);
  if (n === null) return "—";
  const threshold = 0.5 * Math.pow(10, -decimals);
  const normalized = Math.abs(n) < threshold ? 0 : n;
  const sign = normalized < 0 ? "-" : "";
  return `${sign}${formatMarketFixed(normalized, decimals)}`;
}

function formatMarketSigned(value, decimals = 2, suffix = "") {
  const n = numeric(value);
  if (n === null) return "—";
  const threshold = 0.5 * Math.pow(10, -decimals);
  const normalized = Math.abs(n) < threshold ? 0 : n;
  const sign = normalized > 0 ? "+" : normalized < 0 ? "-" : "";
  return `${sign}${formatMarketFixed(normalized, decimals)}${suffix}`;
}

function formatMarketPercent(value, signed = true) {
  const n = numeric(value);
  if (n === null) return "—";
  return signed
    ? formatMarketSigned(n, 2, "%")
    : `${formatMarketValue(n, 2)}%`;
}

function formatMarketDays(value) {
  const n = numeric(value);
  return n === null ? "—" : String(Math.round(n));
}

const MARGIN_WARNING_DEFS = [
  { key: "below_120", label: "維持率低於120%", level: "danger" },
  { key: "below_130", label: "維持率低於130%", level: "danger" },
  { key: "below_140", label: "維持率低於140%", level: "warn" },
  { key: "rapid_drop_1d", label: "單日快跌警戒", level: "danger" },
  { key: "rapid_drop_5d", label: "5日快跌警戒", level: "warn" }
];

const MARGIN_CONFIDENCE_LABELS = {
  warming_up: "暖機中",
  provisional: "初步估算",
  mature: "較成熟估算"
};

function formatMarginLotsWan(value) {
  const n = numeric(value);
  if (n === null) return "—";
  if (Math.abs(n) >= 10000) return `${formatMarketValue(n / 10000, 1)} 萬張`;
  return `${formatMarketValue(n, 0)} 張`;
}

function formatMarginAmountYi(value, signed = false) {
  const n = numeric(value);
  if (n === null) return "—";
  return signed ? formatMarketSigned(n, 1, " 億") : `${formatMarketValue(n, 1)} 億`;
}

function formatMarginPp(value) {
  const n = numeric(value);
  return n === null ? "—" : formatMarketSigned(n, 2, "pp");
}

function marginWarningBadges(margin, maintenance) {
  const results = [];
  const maint = maintenance && typeof maintenance === "object" ? maintenance : {};
  const twseWarnings = maint.twse && typeof maint.twse === "object" && maint.twse.warnings
    ? maint.twse.warnings : {};
  const tpexWarnings = maint.tpex && typeof maint.tpex === "object" && maint.tpex.warnings
    ? maint.tpex.warnings : {};
  const combinedWarnings = maint.warnings && typeof maint.warnings === "object"
    ? maint.warnings : {};
  MARGIN_WARNING_DEFS.forEach(def => {
    const twseHit = twseWarnings[def.key] === true;
    const tpexHit = tpexWarnings[def.key] === true;
    const combinedHit = combinedWarnings[def.key] === true
      || maint[def.key] === true
      || (margin && margin[def.key] === true);
    if (!twseHit && !tpexHit && !combinedHit) return;
    let suffix = "";
    if (twseHit && !tpexHit) suffix = "（上市）";
    else if (!twseHit && tpexHit) suffix = "（上櫃）";
    results.push({ label: `${def.label}${suffix}`, level: def.level });
  });
  return results;
}

function marginCallMetricsSummary(maintenance) {
  const maint = maintenance && typeof maintenance === "object" ? maintenance : {};
  const parts = [];
  for (const [key, label] of [["twse", "上市"], ["tpex", "上櫃"]]) {
    const market = maint[key];
    if (!market || typeof market !== "object") continue;
    const metrics = market.call_metrics;
    if (!metrics || typeof metrics !== "object") continue;
    const call = numeric(metrics.call_acc_num);
    const dispose = numeric(metrics.dispose_acc_num);
    if (call === null && dispose === null) continue;
    const callText = call === null ? "N/A" : `${formatMarketValue(call, 0)} 戶`;
    const disposeText = dispose === null ? "N/A" : `${formatMarketValue(dispose, 0)} 戶`;
    parts.push(`${label} 追繳 ${callText}／處分 ${disposeText}`);
  }
  return parts;
}

function buildMarginOfficialLine(label, market, fallbackRate, fallbackChange1d, fallbackChange5d) {
  const rate = numeric(market && market.keep_rate) ?? numeric(fallbackRate);
  if (rate === null) return null;
  const change1d = numeric(market && market.change_1d_pp) ?? numeric(fallbackChange1d);
  const change5d = numeric(market && market.change_5d_pp) ?? numeric(fallbackChange5d);
  const line = createEl("div", "margin-official-line");
  line.appendChild(createEl("span", "margin-official-market", label));
  line.appendChild(createEl("strong", "margin-official-rate", `${formatMarketValue(rate, 2)}%`));
  line.appendChild(createEl(
    "span",
    "margin-official-change",
    `（1日 ${formatMarginPp(change1d)} / 5日 ${formatMarginPp(change5d)}）`
  ));
  return line;
}

function renderMarginWaterline(margin) {
  const card = document.getElementById("marginWaterlineCard");
  if (!card) return false;
  card.replaceChildren();
  if (!margin || typeof margin !== "object" || Array.isArray(margin)) {
    card.hidden = true;
    return false;
  }

  const maintenance = margin.maintenance && typeof margin.maintenance === "object"
    ? margin.maintenance : {};
  const twseMarket = maintenance.twse && typeof maintenance.twse === "object"
    ? maintenance.twse : {};
  const tpexMarket = maintenance.tpex && typeof maintenance.tpex === "object"
    ? maintenance.tpex : {};
  const total = margin.total && typeof margin.total === "object" ? margin.total : {};

  const twseRate = numeric(twseMarket.keep_rate)
    ?? numeric(maintenance.twse_all_keep_rate)
    ?? numeric(margin.twse_all_keep_rate);
  const tpexRate = numeric(tpexMarket.keep_rate)
    ?? numeric(maintenance.tpex_keep_rate)
    ?? numeric(margin.tpex_keep_rate);
  const hasOfficial = twseRate !== null || tpexRate !== null;
  const hasPureStock = margin.available !== false && numeric(total.today_balance) !== null;
  if (!hasOfficial && !hasPureStock) {
    card.hidden = true;
    return false;
  }

  const header = createEl("div", "margin-waterline-head");
  const heading = createEl("div", "margin-waterline-heading");
  heading.appendChild(createEl("span", "margin-waterline-title", "💰 籌碼與融資水位"));
  const dataDate = isNonEmptyString(margin.date) ? margin.date.trim()
    : (isNonEmptyString(maintenance.date) ? maintenance.date.trim() : "");
  if (dataDate) heading.appendChild(createEl("span", "margin-waterline-date", `資料日期 ${dataDate}`));
  header.appendChild(heading);

  const badges = createEl("div", "margin-badge-row");
  if (hasOfficial) {
    const alerts = marginWarningBadges(margin, maintenance);
    if (alerts.length) {
      alerts.forEach(item => badges.appendChild(
        createEl("span", `margin-badge ${item.level}`, item.label)
      ));
    } else {
      badges.appendChild(createEl("span", "margin-badge ok", "維持率正常"));
    }
    if (maintenance.stale === true || twseMarket.stale === true || tpexMarket.stale === true) {
      badges.appendChild(createEl("span", "margin-badge warn", "非最新交易日"));
    }
  }
  if (badges.childElementCount) header.appendChild(badges);
  card.appendChild(header);

  const grid = createEl("div", "margin-waterline-grid");
  if (hasOfficial) {
    const officialBlock = createEl("div", "margin-waterline-block");
    officialBlock.appendChild(createEl("div", "margin-waterline-block-title", "官方融資維持率"));
    const twseLine = buildMarginOfficialLine(
      "上市", twseMarket, twseRate, maintenance.twse_change_1d_pp, maintenance.twse_change_5d_pp
    );
    const tpexLine = buildMarginOfficialLine(
      "上櫃", tpexMarket, tpexRate, maintenance.tpex_change_1d_pp, maintenance.tpex_change_5d_pp
    );
    if (twseLine) officialBlock.appendChild(twseLine);
    if (tpexLine) officialBlock.appendChild(tpexLine);
    const callParts = marginCallMetricsSummary(maintenance);
    if (callParts.length) {
      officialBlock.appendChild(createEl(
        "div", "margin-waterline-sub", `追繳／處分：${callParts.join("；")}`
      ));
    }
    grid.appendChild(officialBlock);
  }

  if (hasPureStock) {
    const pureBlock = createEl("div", "margin-waterline-block");
    pureBlock.appendChild(createEl("div", "margin-waterline-block-title", "排除 ETF 純個股融資"));
    const balance = numeric(total.today_balance);
    const dailyChange = numeric(total.daily_change);
    const dailyPct = numeric(total.daily_change_pct);
    const pureLine = createEl("div", "margin-pure-line");
    pureLine.appendChild(document.createTextNode("純個股融資 "));
    pureLine.appendChild(createEl("strong", "", formatMarginLotsWan(balance)));
    const changeClass = dailyChange === null ? "" : dailyChange > 0 ? " up" : dailyChange < 0 ? " down" : "";
    pureLine.appendChild(createEl(
      "span",
      `margin-pure-change${changeClass}`,
      `（${dailyChange === null ? "—" : formatMarketSigned(dailyChange, 0, " 張")} / ${formatMarketPercent(dailyPct)}）`
    ));
    pureBlock.appendChild(pureLine);

    const amount = numeric(total.collateral_value_bn) ?? numeric(total.today_amount_bn);
    const amountChange = numeric(total.daily_amount_change_bn);
    if (amount !== null) {
      const amountLine = createEl("div", "margin-pure-line margin-pure-amount");
      amountLine.appendChild(document.createTextNode("擔保市值 "));
      amountLine.appendChild(createEl("strong", "", formatMarginAmountYi(amount)));
      if (amountChange !== null) {
        const amountClass = amountChange > 0 ? " up" : amountChange < 0 ? " down" : "";
        amountLine.appendChild(createEl(
          "span", `margin-pure-change${amountClass}`, `（${formatMarginAmountYi(amountChange, true)}）`
        ));
      }
      pureBlock.appendChild(amountLine);
    }

    const estRatio = numeric(total.maintenance_ratio_est_pct);
    const confidence = isNonEmptyString(total.confidence)
      ? total.confidence.trim()
      : (isNonEmptyString(margin.estimation && margin.estimation.confidence)
        ? margin.estimation.confidence.trim() : "");
    const warmupDays = numeric(total.warmup_days)
      ?? numeric(margin.estimation && margin.estimation.warmup_days);
    if (estRatio !== null || confidence) {
      const estimateParts = [];
      if (estRatio !== null) estimateParts.push(`自算維持率 ${formatMarketValue(estRatio, 2)}%`);
      if (confidence) {
        const label = MARGIN_CONFIDENCE_LABELS[confidence] || confidence;
        const warmupText = warmupDays !== null ? `暖機 ${formatMarketDays(warmupDays)} 日・` : "";
        estimateParts.push(`${warmupText}${confidence}（${label}，非官方估算）`);
      }
      pureBlock.appendChild(createEl("div", "margin-waterline-sub", estimateParts.join(" ")));
    }
    grid.appendChild(pureBlock);
  }
  card.appendChild(grid);

  const footnote = createEl(
    "div",
    "margin-waterline-footnote",
    "現行整戶追繳門檻 120%（舊制參考 130%、預警 140%）；上市維持率為官方整戶合併口徑，純個股已排除 ETF／TDR 雜訊。"
  );
  card.appendChild(footnote);
  card.hidden = false;
  return true;
}

function isValidMarketIndexEntry(entry) {
  return Boolean(
    entry && typeof entry === "object" && !Array.isArray(entry)
    && isNonEmptyString(entry.trade_date)
    && numeric(entry.close) !== null
  );
}

function appendMarketRangeBox(grid, title, entry, key) {
  const box = createEl("div", "index-range-box");
  box.appendChild(createEl("div", "index-range-title", title));
  const swing = entry.swing_stats && typeof entry.swing_stats === "object"
    ? entry.swing_stats[key] : null;
  const stats = swing && typeof swing === "object" ? swing : {};
  const closeHigh = stats.close_high && typeof stats.close_high === "object" ? stats.close_high : {};
  const closeLow = stats.close_low && typeof stats.close_low === "object" ? stats.close_low : {};
  const intradayHigh = stats.intraday_high && typeof stats.intraday_high === "object" ? stats.intraday_high : {};
  const intradayLow = stats.intraday_low && typeof stats.intraday_low === "object" ? stats.intraday_low : {};

  const addValueLine = (label, value, date) => {
    const line = createEl("div", "index-range-line");
    line.appendChild(document.createTextNode(`${label} `));
    line.appendChild(createEl("strong", "", value));
    if (isNonEmptyString(date)) {
      line.appendChild(document.createTextNode(`（${date.trim()}）`));
    }
    box.appendChild(line);
  };
  addValueLine("收盤高", formatMarketValue(closeHigh.value), closeHigh.date);
  addValueLine("收盤低", formatMarketValue(closeLow.value), closeLow.date);
  addValueLine("日內高", formatMarketValue(intradayHigh.value), intradayHigh.date);
  addValueLine("日內低", formatMarketValue(intradayLow.value), intradayLow.date);

  const drawdown = entry.drawdown_from_high_pct && typeof entry.drawdown_from_high_pct === "object"
    ? entry.drawdown_from_high_pct[key] : null;
  const rebound = entry.rebound_from_low_pct && typeof entry.rebound_from_low_pct === "object"
    ? entry.rebound_from_low_pct[key] : null;
  const rangePos = entry.range_position_pct && typeof entry.range_position_pct === "object"
    ? entry.range_position_pct[key] : null;
  box.appendChild(createEl(
    "div", "index-range-line",
    `回檔 ${formatMarketPercent(drawdown)}｜反彈 ${formatMarketPercent(rebound)}`
  ));
  box.appendChild(createEl(
    "div", "index-range-line",
    `振幅 ${formatMarketPercent(stats.amplitude_close_pct, false)}｜區間位置 ${formatMarketPercent(rangePos, false)}`
  ));
  grid.appendChild(box);
}

function buildMarketIndexCard(key, entry, isTaiex) {
  const card = createEl("article", `index-card${isTaiex ? " taiex-card" : ""}`);
  card.dataset.index = key;

  const head = createEl("div", "index-card-head");
  const titleWrap = createEl("div", "index-title-wrap");
  const nameEl = createEl("div", "index-name");
  nameEl.appendChild(document.createTextNode(
    isNonEmptyString(entry.name) ? entry.name.trim() : (MARKET_DEFAULT_NAMES[key] || key)
  ));
  if (isNonEmptyString(entry.symbol)) {
    nameEl.appendChild(createEl("span", "index-symbol", entry.symbol.trim()));
  }
  titleWrap.appendChild(nameEl);
  head.appendChild(titleWrap);
  head.appendChild(createEl("span", "index-date", `交易日 ${entry.trade_date.trim()}`));
  card.appendChild(head);

  const priceRow = createEl("div", "index-price-row");
  priceRow.appendChild(createEl("span", "index-close", formatMarketValue(entry.close)));
  const change = numeric(entry.change);
  const changePct = numeric(entry.change_pct);
  const directionValue = change !== null ? change : changePct;
  const direction = directionValue === null ? "flat"
    : directionValue > 0 ? "up" : directionValue < 0 ? "down" : "flat";
  const arrow = direction === "up" ? "▲" : direction === "down" ? "▼" : "—";
  priceRow.appendChild(createEl(
    "span", `index-change ${direction}`,
    `${arrow} ${formatMarketSigned(change, 2)} 點（${formatMarketPercent(changePct)}）`
  ));
  card.appendChild(priceRow);

  const sourceText = isNonEmptyString(entry.source) ? entry.source.trim() : "N/A";
  const sourceParts = [`資料來源：${sourceText}`];
  if (entry.fallback_used) sourceParts.push("Yahoo ^TWII 備援");
  if (entry.cache_used && !sourceText.includes("快取")) sourceParts.push("本機快取");
  card.appendChild(createEl(
    "div",
    `index-source${entry.fallback_used || entry.cache_used ? " index-source-warn" : ""}`,
    sourceParts.join("｜")
  ));

  // 美股卡只保留名稱、收盤、漲跌點數／幅度、交易日與來源；
  // 台股加權卡保留完整技術指標與區間統計。
  if (isTaiex) {
    const metrics = createEl("div", "index-metrics");
    const prevDate = isNonEmptyString(entry.prev_date) ? `（${entry.prev_date.trim()}）` : "";
    metrics.appendChild(createEl(
      "div", "index-consolidation",
      `開盤 ${formatMarketValue(entry.open)}｜最高 ${formatMarketValue(entry.high)}｜最低 ${formatMarketValue(entry.low)}｜前收 ${formatMarketValue(entry.prev_close)}${prevDate}`
    ));

    const maGrid = createEl("div", "index-ma-grid");
    const maData = entry.ma && typeof entry.ma === "object" ? entry.ma : {};
    const maDevData = entry.ma_deviation_pct && typeof entry.ma_deviation_pct === "object"
      ? entry.ma_deviation_pct : {};
    const aboveMa = entry.above_ma && typeof entry.above_ma === "object" ? entry.above_ma : {};
    MARKET_MA_PERIODS.forEach(period => {
      const above = aboveMa[period] === true;
      const below = aboveMa[period] === false;
      const chip = createEl("div", `index-ma-chip${above ? " above" : below ? " below" : ""}`);
      const periodLabel = period === "60" ? "MA60（季線）"
        : period === "120" ? "MA120（半年線）"
        : period === "240" ? "MA240（年線）"
        : `MA${period}`;
      chip.appendChild(createEl("span", "index-ma-label", periodLabel));
      chip.appendChild(createEl("span", "index-ma-value", formatMarketValue(maData[period])));
      const dev = numeric(maDevData[period]);
      const devClass = dev === null ? "" : dev > 0 ? " up" : dev < 0 ? " down" : "";
      chip.appendChild(createEl("span", `index-ma-dev${devClass}`, formatMarketPercent(dev)));
      maGrid.appendChild(chip);
    });
    metrics.appendChild(maGrid);

    const rangeGrid = createEl("div", "index-range-grid");
    appendMarketRangeBox(rangeGrid, "近 6 個月（120 日）", entry, "6m");
    appendMarketRangeBox(rangeGrid, "近 1 年（252 日）", entry, "1y");
    metrics.appendChild(rangeGrid);

    const consolidation = entry.consolidation && typeof entry.consolidation === "object"
      ? entry.consolidation : {};
    const band = consolidation.days_within_ma20_band && typeof consolidation.days_within_ma20_band === "object"
      ? consolidation.days_within_ma20_band : {};
    const recent20 = consolidation.recent_20d && typeof consolidation.recent_20d === "object"
      ? consolidation.recent_20d : {};
    const recent10 = consolidation.recent_10d && typeof consolidation.recent_10d === "object"
      ? consolidation.recent_10d : {};
    const consolidationEl = createEl("div", "index-consolidation");
    consolidationEl.appendChild(createEl(
      "div", "index-range-line",
      `連續收盤於 MA20 ±5% 內：${formatMarketDays(band["5pct"])} 日｜±3% 內：${formatMarketDays(band["3pct"])} 日｜距近 60 日高點：${formatMarketDays(consolidation.days_since_60d_high)} 日`
    ));
    consolidationEl.appendChild(createEl(
      "div", "index-range-line",
      `近 20 日區間 ${formatMarketValue(recent20.low)}～${formatMarketValue(recent20.high)}（振幅 ${formatMarketPercent(recent20.amplitude_pct, false)}，位置 ${formatMarketPercent(recent20.position_pct, false)}）`
    ));
    consolidationEl.appendChild(createEl(
      "div", "index-range-line",
      `近 10 日區間 ${formatMarketValue(recent10.low)}～${formatMarketValue(recent10.high)}（振幅 ${formatMarketPercent(recent10.amplitude_pct, false)}，位置 ${formatMarketPercent(recent10.position_pct, false)}）`
    ));
    metrics.appendChild(consolidationEl);

    card.appendChild(metrics);
  }
  return card;
}

function renderMarketIndices(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const indices = data.indices;
  if (!indices || typeof indices !== "object" || Array.isArray(indices)) return false;
  if (!MARKET_ALL_KEYS.every(key => isValidMarketIndexEntry(indices[key]))) return false;

  const usRow = document.getElementById("usMarketRow");
  const taiexRow = document.getElementById("taiexMarketRow");
  const techSummary = document.getElementById("marketTechSummary");
  if (!usRow || !taiexRow) return false;

  usRow.replaceChildren(
    ...MARKET_US_KEYS.map(key => buildMarketIndexCard(key, indices[key], false))
  );
  taiexRow.replaceChildren(buildMarketIndexCard("taiex", indices.taiex, true));
  renderMarginWaterline(data.margin_summary);

  const preview = document.getElementById("marketOverviewPreview");
  if (preview) {
    const taiex = indices.taiex;
    const taiexChangePct = numeric(taiex.change_pct);
    const previewChange = numeric(taiex.change);
    const previewDirectionValue = previewChange !== null ? previewChange : taiexChangePct;
    const previewDirection = previewDirectionValue === null ? "flat"
      : previewDirectionValue > 0 ? "up" : previewDirectionValue < 0 ? "down" : "flat";
    const previewArrow = previewDirection === "up" ? "▲" : previewDirection === "down" ? "▼" : "—";
    preview.className = `market-overview-preview ${previewDirection}`;
    preview.textContent = `台股 ${formatMarketValue(taiex.close)} ${previewArrow} ${formatMarketPercent(taiexChangePct)}`;
    preview.hidden = false;
  }

  if (techSummary) {
    const taiwanDate = isNonEmptyString(data.taiwan_trade_date)
      ? data.taiwan_trade_date.trim() : indices.taiex.trade_date.trim();
    const usDate = isNonEmptyString(data.us_trade_date)
      ? data.us_trade_date.trim() : indices.ixic.trade_date.trim();
    techSummary.textContent = `台股交易日 ${taiwanDate}｜美股交易日 ${usDate}｜技術指標由 Python 依公開日線計算：6m = 120 個交易日、1y = 252 個交易日；回檔／反彈以收盤價口徑計算。`;
    techSummary.hidden = false;
  }
  return true;
}

function hideMarketIndices() {
  marketIndicesState = "failed";
  const usRow = document.getElementById("usMarketRow");
  const taiexRow = document.getElementById("taiexMarketRow");
  const techSummary = document.getElementById("marketTechSummary");
  const preview = document.getElementById("marketOverviewPreview");
  if (usRow) usRow.replaceChildren();
  if (taiexRow) taiexRow.replaceChildren();
  renderMarginWaterline(null);
  if (techSummary) {
    techSummary.textContent = "";
    techSummary.hidden = true;
  }
  if (preview) {
    preview.textContent = "";
    preview.className = "market-overview-preview";
    preview.hidden = true;
  }
  updateMarketSectionVisibility();
}

function updateMarketSectionVisibility() {
  const section = document.getElementById("marketSection");
  if (!section) return;
  const indicesEl = document.getElementById("marketIndices");
  const indicesNote = document.getElementById("marketUnavailable");
  const aiSection = document.getElementById("marketAiSection");
  const aiNote = document.getElementById("marketAiUnavailable");
  const indicesOk = marketIndicesState === "ok";
  const indicesFailed = marketIndicesState === "failed";
  const aiOk = marketAiState === "ok";
  const aiFailed = marketAiState === "failed";
  if (indicesEl) indicesEl.hidden = !indicesOk;
  if (indicesNote) indicesNote.hidden = !indicesFailed;
  if (aiSection) aiSection.hidden = !aiOk;
  if (aiNote) aiNote.hidden = !(aiFailed && indicesOk);
  section.hidden = !(indicesOk || aiOk || indicesFailed);
}

function loadMarketIndices() {
  marketIndicesState = "loading";
  updateMarketSectionVisibility();
  fetch("market_indices.json?t=" + Date.now(), { cache: "no-store" })
    .then(response => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    })
    .then(data => {
      if (!renderMarketIndices(data)) {
        console.warn("大盤指數資料格式無效，已隱藏大盤指數卡片。");
        hideMarketIndices();
        return;
      }
      marketIndicesState = "ok";
      updateMarketSectionVisibility();
    })
    .catch(err => {
      console.info("大盤指數資料未載入，已隱藏大盤指數卡片：", err.message);
      hideMarketIndices();
    });
}

function renderMarketListBlock(container, heading, items) {
  if (!container) return;
  container.replaceChildren();
  const values = stringList(items);
  if (!values.length) {
    container.hidden = true;
    return;
  }
  container.hidden = false;
  container.appendChild(createEl("h4", "", heading));
  const list = document.createElement("ul");
  values.forEach(value => list.appendChild(createEl("li", "", value)));
  container.appendChild(list);
}

function renderMarketFundamentalBlock(container, items) {
  if (!container) return;
  container.replaceChildren();
  const validItems = Array.isArray(items)
    ? items.filter(item =>
        item && typeof item === "object" && !Array.isArray(item) && isNonEmptyString(item.text)
      )
    : [];
  if (!validItems.length) {
    container.hidden = true;
    return;
  }
  container.hidden = false;
  container.appendChild(createEl("h4", "", "📊 基本面與總經觀察"));
  validItems.forEach(item => {
    const wrap = createEl("div", "market-fundamental-item");
    const category = isNonEmptyString(item.category) ? item.category.trim() : "";
    wrap.appendChild(createEl(
      "span", "market-category-tag",
      MARKET_CATEGORY_LABELS[category] || category || "其他"
    ));
    wrap.appendChild(createEl("div", "market-claim-text", item.text.trim()));
    if (isNonEmptyString(item.source_name) || isNonEmptyString(item.source_date) || isNonEmptyString(item.source_url)) {
      const inline = createEl("span", "market-inline-source");
      inline.appendChild(document.createTextNode("來源："));
      const name = isNonEmptyString(item.source_name) ? item.source_name.trim() : "未標示來源";
      const dateText = isNonEmptyString(item.source_date) ? item.source_date.trim() : "日期未標示";
      const label = `${name}（${dateText}）`;
      const url = safeHttpUrl(item.source_url);
      if (url) {
        const link = createEl("a", "", label);
        link.href = url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        inline.appendChild(link);
      } else {
        inline.appendChild(document.createTextNode(label));
      }
      wrap.appendChild(inline);
    }
    container.appendChild(wrap);
  });
}

function renderMarketSourcesBlock(container, sources) {
  if (!container) return;
  container.replaceChildren();
  if (!sources.length) {
    container.hidden = true;
    return;
  }
  container.hidden = false;
  container.appendChild(createEl("h4", "", "🔗 參考來源"));
  const list = createEl("ul", "market-source-list");
  sources.forEach(source => {
    const li = document.createElement("li");
    const name = source.name.trim();
    const dateText = source.date.trim();
    const url = safeHttpUrl(source.url);
    if (url) {
      const link = createEl("a", "", name);
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      li.appendChild(link);
    } else {
      li.appendChild(document.createTextNode(name));
    }
    li.appendChild(createEl("span", "market-source-meta", `（${dateText}）`));
    if (isNonEmptyString(source.title) && source.title.trim() !== name) {
      li.appendChild(createEl("span", "market-source-meta", ` — ${source.title.trim()}`));
    }
    list.appendChild(li);
  });
  container.appendChild(list);
}

function marketRegimeClass(regime) {
  const text = String(regime ?? "").trim();
  if (text.startsWith("回檔")) return "market-regime-pullback";
  if (text.startsWith("盤整")) return "market-regime-range";
  if (text.startsWith("反彈")) return "market-regime-rebound";
  return "market-regime-trend";
}

function hideMarketAi() {
  marketAiState = "failed";
  const panel = document.getElementById("marketAiPanel");
  if (panel) panel.open = false;
  updateMarketSectionVisibility();
}

function renderMarketAi(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  if (!isNonEmptyString(data.data_date) || !isNonEmptyString(data.summary)) return false;
  if (!Array.isArray(data.technical_position)
    || !Array.isArray(data.fundamental_macro)
    || !Array.isArray(data.left_side_view)
    || !Array.isArray(data.risks)
    || !Array.isArray(data.sources)) return false;
  const sources = data.sources.filter(source =>
    source && typeof source === "object" && !Array.isArray(source)
    && isNonEmptyString(source.name) && isNonEmptyString(source.date)
  );
  if (!sources.length) return false;

  const titleEl = document.getElementById("marketAiTitle");
  const generatedEl = document.getElementById("marketAiGeneratedAt");
  const regimeRow = document.getElementById("marketAiRegimeRow");
  const regimeEl = document.getElementById("marketAiRegime");
  const summaryEl = document.getElementById("marketAiSummary");
  const technicalEl = document.getElementById("marketAiTechnical");
  const fundamentalEl = document.getElementById("marketAiFundamental");
  const leftSideEl = document.getElementById("marketAiLeftSide");
  const risksEl = document.getElementById("marketAiRisks");
  const sourcesEl = document.getElementById("marketAiSources");
  const disclaimerEl = document.getElementById("marketAiDisclaimer");
  const panel = document.getElementById("marketAiPanel");
  if (!titleEl || !summaryEl || !technicalEl || !fundamentalEl || !leftSideEl
    || !risksEl || !sourcesEl || !disclaimerEl) return false;

  titleEl.textContent = `🌎 大盤 AI 分析（${data.data_date.trim()}）`;
  if (generatedEl) {
    const metaParts = [];
    if (isNonEmptyString(data.generated_at)) {
      metaParts.push(`更新時間：${formatAiTimestamp(data.generated_at)}`);
    }
    if (isNonEmptyString(data.model)) metaParts.push(`模型：${data.model.trim()}`);
    if (isNonEmptyString(data.taiwan_trade_date) || isNonEmptyString(data.us_trade_date)) {
      metaParts.push(
        `台股交易日 ${isNonEmptyString(data.taiwan_trade_date) ? data.taiwan_trade_date.trim() : "—"}`
        + `｜美股交易日 ${isNonEmptyString(data.us_trade_date) ? data.us_trade_date.trim() : "—"}`
      );
    }
    generatedEl.textContent = metaParts.join("｜");
    generatedEl.hidden = !metaParts.length;
  }
  if (regimeRow && regimeEl) {
    if (isNonEmptyString(data.regime)) {
      const regimeText = data.regime.trim();
      regimeEl.className = `market-regime-badge ${marketRegimeClass(regimeText)}`;
      regimeEl.textContent = regimeText;
      regimeRow.hidden = false;
    } else {
      regimeEl.textContent = "";
      regimeRow.hidden = true;
    }
  }
  summaryEl.textContent = data.summary.trim();
  summaryEl.hidden = false;

  renderMarketListBlock(technicalEl, "📐 技術位階解讀", data.technical_position);
  renderMarketFundamentalBlock(fundamentalEl, data.fundamental_macro);
  renderMarketListBlock(leftSideEl, "🧭 左側價值觀察", data.left_side_view);
  renderMarketListBlock(risksEl, "⚠️ 風險與追蹤訊號", data.risks);
  renderMarketSourcesBlock(sourcesEl, sources);

  disclaimerEl.textContent = isNonEmptyString(data.disclaimer)
    ? data.disclaimer.trim()
    : "AI 分析僅供參考，不構成投資建議。";
  if (panel) panel.open = true;
  return true;
}

function loadMarketAi() {
  marketAiState = "loading";
  updateMarketSectionVisibility();
  fetch("market_ai_analysis.json?t=" + Date.now(), { cache: "no-store" })
    .then(response => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    })
    .then(data => {
      if (!renderMarketAi(data)) {
        console.warn("大盤 AI 分析格式無效，已隱藏大盤 AI 區塊。");
        hideMarketAi();
        return;
      }
      marketAiState = "ok";
      updateMarketSectionVisibility();
    })
    .catch(err => {
      console.info("大盤 AI 分析未載入，已隱藏大盤 AI 區塊：", err.message);
      hideMarketAi();
    });
}

(function initMarketOverviewAccordion() {
  const overviewPanel = document.getElementById("marketOverviewPanel");
  const overviewHint = document.getElementById("marketOverviewHint");
  if (!overviewPanel || !overviewHint) return;
  overviewPanel.addEventListener("toggle", () => {
    overviewHint.textContent = overviewPanel.open ? "（點擊收合）" : "（點擊展開）";
  });
})();

function initDashboard(data) {
  allStockData = data;
  const total = data.length;
  const portfolioCount = data.filter(x => String(x["In Portfolio?"]).trim().toUpperCase() === "YES").length;
  document.getElementById("summaryBar").innerHTML =
    `📊 共 <b>${total}</b> 檔股票　｜　🟢 在庫存 <b>${portfolioCount}</b> 檔　｜　🔴 不在庫存 <b>${total - portfolioCount}</b> 檔`;

  const columns = columnOrder.filter(col => data.some(row => Object.prototype.hasOwnProperty.call(row, col))).map(key => ({
    title: columnTitleMap[key] || key,
    data: key,
    render: (value, type, row) => renderCell(key, value, row, type)
  }));

  DataTable.ext.search.push(function(settings, searchData, dataIndex) {
    if (!table || settings.nTable.id !== "stockTable") return true;
    const row = table.row(dataIndex).data();
    return row ? rowPassesFilters(row, activeFilterState) : true;
  });

  table = new DataTable("#stockTable", {
    data,
    columns,
    pageLength: 200,
    lengthMenu: [25, 50, 100, 200],
    scrollX: true,
    autoWidth: false,
    order: [],
    destroy: true,
    language: {
      search: "表格搜尋：",
      lengthMenu: "每頁顯示 _MENU_ 筆",
      info: "顯示第 _START_ 至 _END_ 筆，共 _TOTAL_ 筆",
      infoEmpty: "沒有符合資料",
      zeroRecords: "找不到符合條件的股票",
      paginate: { first: "第一頁", last: "最後一頁", next: "下一頁", previous: "上一頁" }
    },
    drawCallback: function() { updateFilterSummary(); }
  });
  activeFilterState = readFilters();
  updateConfiguredFilterUI();
  updateFilterSummary();
}

document.addEventListener("DOMContentLoaded", () => {
  initFilterOptions();
  updateConfiguredFilterUI();
  document.getElementById("applyFilters").addEventListener("click", applyAdvancedFilters);
  document.getElementById("clearFilters").addEventListener("click", clearAdvancedFilters);
  document.querySelectorAll(".preset-btn").forEach(btn =>
    btn.addEventListener("click", () => applyPreset(btn.dataset.preset))
  );
  document.querySelectorAll(".filter-panel select").forEach(el => {
    el.addEventListener("change", applyAdvancedFilters);
  });

  loadMarketIndices();
  loadMarketAi();
  loadAiAnalysis();

  fetch("stocks_dashboard.json?t=" + Date.now())
    .then(response => {
      if (!response.ok) throw new Error(`HTTP ${response.status}：無法讀取 stocks_dashboard.json`);
      return response.json();
    })
    .then(data => {
      if (!Array.isArray(data) || data.length === 0) {
        document.getElementById("summaryBar").textContent = "⚠️ 沒有資料";
        return;
      }
      initDashboard(data);
    })
    .catch(err => {
      console.error(err);
      document.getElementById("summaryBar").textContent = "⚠️ 載入資料失敗：" + err.message;
    });
});

// ── Encrypted report preview & lightbox ─────────────────────────────

const REPORT_MANIFEST_URL = "reports/manifest.enc";
const REPORT_STORAGE_KEY = "stockDashboardReportPasswordV1";
const REPORT_ZOOM_MAX = 4;

const reportState = {
  initialized: false,
  password: null,
  manifest: null,
  manifestPassword: null,
  manifestKey: null,
  pendingRequest: null,
  passwordModalOpen: false,
  lightboxOpen: false,
  lightboxKey: null,
  lightboxReport: null,
  lightboxImages: [],
  lightboxIndex: 0,
  lightboxToken: 0,
  blobUrls: new Map(),
  pointers: new Map(),
  gesture: null,
  zoom: { scale: 1, tx: 0, ty: 0 },
  toastTimer: null
};

function normalizeReportBroker(value) {
  let text = String(value ?? "").replace(/\s+/g, "");
  if (text.endsWith("投顧")) text = text.slice(0, -2);
  return text;
}

function normalizeReportDate(value) {
  const text = String(value ?? "").trim();
  let match = text.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
  if (!match) match = text.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!match) return "";
  return `${match[1]}${match[2].padStart(2, "0")}${match[3].padStart(2, "0")}`;
}

function reportKeyFor(request) {
  const stockId = String(request?.stockId ?? "").trim();
  const broker = normalizeReportBroker(request?.broker);
  const reportDate = normalizeReportDate(request?.reportDate);
  if (!stockId || !broker || !reportDate) return "";
  return `${stockId}|${broker}|${reportDate}`;
}

function renderReportPreviewButton(row) {
  const stockId = String(row?.stock_id ?? "").trim();
  const broker = normalizeReportBroker(row?.["投顧機構"]);
  const reportDate = normalizeReportDate(row?.["報告日期"]);
  if (!stockId || !broker || !reportDate) return "";
  const company = String(row?.["公司名稱"] ?? "").trim();
  const safeLabel = escapeHtml(company || stockId);
  return `<button type="button" class="report-preview-btn" data-report-preview="1" data-stock-id="${escapeHtml(stockId)}" data-broker="${escapeHtml(broker)}" data-report-date="${escapeHtml(reportDate)}" data-company="${escapeHtml(company)}" title="預覽研究報告截圖" aria-label="預覽 ${safeLabel} 研究報告">📄 報告</button>`;
}

function reportCryptoAvailable() {
  return typeof window !== "undefined"
    && Boolean(window.crypto)
    && Boolean(window.crypto.subtle)
    && typeof window.crypto.subtle.decrypt === "function";
}

function makeReportError(message, code) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function bytesStartWith(bytes, text) {
  if (!bytes || bytes.length < text.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (bytes[i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function readSavedReportPassword() {
  try {
    return window.localStorage.getItem(REPORT_STORAGE_KEY) || null;
  } catch (err) {
    return null;
  }
}

function saveReportPassword(password) {
  try {
    window.localStorage.setItem(REPORT_STORAGE_KEY, password);
  } catch (err) {
    console.info("無法寫入 localStorage，密碼僅保留於本次工作階段。", err);
  }
}

function clearSavedReportPassword() {
  try {
    window.localStorage.removeItem(REPORT_STORAGE_KEY);
  } catch (err) {
    // ignore
  }
}

async function deriveReportKey(password, salt, iterations) {
  const encoder = new TextEncoder();
  const material = await window.crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return window.crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );
}

async function loadReportManifest(password) {
  if (
    reportState.manifest
    && reportState.manifestPassword === password
    && reportState.manifestKey
  ) {
    return reportState.manifest;
  }

  let response;
  try {
    response = await fetch(`${REPORT_MANIFEST_URL}?t=${Date.now()}`, { cache: "no-store" });
  } catch (err) {
    throw makeReportError("找不到報告索引（reports/manifest.enc），請先執行週末同步腳本。", "manifest_fetch");
  }
  if (!response.ok) {
    throw makeReportError(`找不到報告索引（reports/manifest.enc，HTTP ${response.status}），請先執行週末同步腳本。`, "manifest_fetch");
  }

  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 36 + 16 || !bytesStartWith(bytes, "SDR1")) {
    throw makeReportError("報告索引格式無效（manifest.enc）。", "manifest_invalid");
  }
  const salt = bytes.slice(4, 20);
  const iv = bytes.slice(20, 32);
  const iterations = new DataView(buffer).getUint32(32, false);
  if (iterations < 1000 || iterations > 10000000) {
    throw makeReportError("報告索引的加密參數無效。", "manifest_invalid");
  }
  const header = bytes.slice(0, 36);
  const ciphertext = bytes.slice(36);
  const key = await deriveReportKey(password, salt, iterations);

  let plainBuffer;
  try {
    plainBuffer = await window.crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: header, tagLength: 128 },
      key,
      ciphertext
    );
  } catch (err) {
    throw makeReportError("密碼錯誤，請再試一次。", "password");
  }

  let manifest;
  try {
    manifest = JSON.parse(new TextDecoder().decode(plainBuffer));
  } catch (err) {
    throw makeReportError("報告索引內容無效。", "manifest_invalid");
  }
  if (!manifest || typeof manifest !== "object" || !manifest.reports || typeof manifest.reports !== "object") {
    throw makeReportError("報告索引內容無效。", "manifest_invalid");
  }
  reportState.manifest = manifest;
  reportState.manifestPassword = password;
  reportState.manifestKey = key;
  return manifest;
}

async function decryptReportImage(file) {
  if (reportState.blobUrls.has(file)) return reportState.blobUrls.get(file);
  if (!reportState.manifestKey) {
    throw makeReportError("尚未解鎖報告，請重新輸入密碼。", "password");
  }
  let response;
  try {
    response = await fetch(`reports/${encodeURIComponent(file)}?t=${Date.now()}`, { cache: "no-store" });
  } catch (err) {
    throw makeReportError("找不到加密報告檔案，可能尚未同步完成。", "missing_file");
  }
  if (!response.ok) {
    throw makeReportError("找不到加密報告檔案，可能尚未同步完成。", "missing_file");
  }
  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 16 + 16 || !bytesStartWith(bytes, "SDB1")) {
    throw makeReportError("加密報告檔案格式無效。", "bad_file");
  }
  const magic = bytes.slice(0, 4);
  const iv = bytes.slice(4, 16);
  const ciphertext = bytes.slice(16);
  const fileBytes = new TextEncoder().encode(file);
  const aad = new Uint8Array(magic.length + fileBytes.length);
  aad.set(magic, 0);
  aad.set(fileBytes, magic.length);

  let plainBuffer;
  try {
    plainBuffer = await window.crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: aad, tagLength: 128 },
      reportState.manifestKey,
      ciphertext
    );
  } catch (err) {
    throw makeReportError("圖片解密失敗，請重新輸入密碼或重新同步報告。", "decrypt_failed");
  }
  const url = URL.createObjectURL(new Blob([plainBuffer], { type: "image/webp" }));
  reportState.blobUrls.set(file, url);
  return url;
}

function revokeReportBlobUrls() {
  for (const url of reportState.blobUrls.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch (err) {
      // ignore
    }
  }
  reportState.blobUrls.clear();
}

function updateReportBodyLock() {
  if (!document.body) return;
  document.body.classList.toggle(
    "report-modal-lock",
    reportState.passwordModalOpen || reportState.lightboxOpen
  );
}

function setReportPasswordError(message) {
  const errorEl = document.getElementById("reportPasswordError");
  if (!errorEl) return;
  errorEl.textContent = message || "";
  errorEl.hidden = !message;
}

function updateReportLockButton() {
  const btn = document.getElementById("reportLockBtn");
  if (!btn) return;
  const unlocked = Boolean(reportState.password);
  btn.textContent = unlocked ? "🔓 鎖定報告" : "🔒 報告解鎖";
  btn.classList.toggle("is-unlocked", unlocked);
  btn.title = unlocked ? "清除報告密碼並鎖定預覽" : "輸入密碼解鎖研究報告";
  btn.setAttribute("aria-label", unlocked ? "鎖定報告並清除密碼" : "解鎖研究報告");
}

function openReportPasswordModal(pending = null, message = "") {
  const modal = document.getElementById("reportPasswordModal");
  if (!modal) return;
  if (pending) reportState.pendingRequest = pending;
  else if (!reportState.passwordModalOpen) reportState.pendingRequest = null;

  const input = document.getElementById("reportPasswordInput");
  const remember = document.getElementById("reportRememberPassword");
  const submit = document.getElementById("reportPasswordSubmit");
  const toggle = document.getElementById("reportPasswordToggle");
  if (input) {
    input.value = "";
    input.type = "password";
  }
  if (toggle) {
    toggle.textContent = "顯示";
    toggle.setAttribute("aria-label", "顯示密碼");
  }
  if (remember) remember.checked = false;
  if (submit) {
    submit.disabled = false;
    submit.textContent = "解鎖";
  }
  setReportPasswordError(message);
  modal.hidden = false;
  reportState.passwordModalOpen = true;
  updateReportBodyLock();
  requestAnimationFrame(() => {
    if (input) input.focus();
  });
}

function closeReportPasswordModal() {
  const modal = document.getElementById("reportPasswordModal");
  if (modal) modal.hidden = true;
  reportState.passwordModalOpen = false;
  reportState.pendingRequest = null;
  const input = document.getElementById("reportPasswordInput");
  if (input) input.value = "";
  setReportPasswordError("");
  updateReportBodyLock();
}

async function handleReportPasswordSubmit(event) {
  event.preventDefault();
  if (!reportCryptoAvailable()) {
    setReportPasswordError("此瀏覽器環境不支援 WebCrypto（需 HTTPS 或 localhost），無法解密報告。");
    return;
  }
  const input = document.getElementById("reportPasswordInput");
  const remember = document.getElementById("reportRememberPassword");
  const submit = document.getElementById("reportPasswordSubmit");
  const password = String(input ? input.value : "").trim();
  if (!password) {
    setReportPasswordError("請輸入報告密碼。");
    if (input) input.focus();
    return;
  }
  if (submit) {
    submit.disabled = true;
    submit.textContent = "解鎖中…";
  }
  setReportPasswordError("");
  try {
    await loadReportManifest(password);
  } catch (err) {
    const message = err && err.code === "password"
      ? "密碼錯誤，請再試一次。"
      : (err && err.message) || "無法載入報告索引。";
    setReportPasswordError(message);
    if (submit) {
      submit.disabled = false;
      submit.textContent = "解鎖";
    }
    if (input) {
      input.focus();
      input.select();
    }
    return;
  }

  reportState.password = password;
  if (remember && remember.checked) saveReportPassword(password);
  else clearSavedReportPassword();
  const pending = reportState.pendingRequest;
  closeReportPasswordModal();
  updateReportLockButton();
  if (pending) {
    openReportPreviewWithSession(pending);
  } else {
    showReportToast("🔓 報告已解鎖", "success", 1800);
  }
}

function lockReports(showNotice = true) {
  reportState.password = null;
  reportState.manifest = null;
  reportState.manifestPassword = null;
  reportState.manifestKey = null;
  clearSavedReportPassword();
  closeReportLightbox();
  const modal = document.getElementById("reportPasswordModal");
  if (modal && !modal.hidden) closeReportPasswordModal();
  updateReportLockButton();
  if (showNotice) showReportToast("🔒 已鎖定並清除報告密碼", "info", 2000);
}

function handleReportLockClick() {
  if (!reportCryptoAvailable()) {
    showReportToast("此瀏覽器環境不支援 WebCrypto（需 HTTPS 或 localhost），無法解密報告。", "error", 4500);
    return;
  }
  if (reportState.password) {
    lockReports(true);
  } else {
    openReportPasswordModal(null);
  }
}

function openReportPreview(request) {
  if (!reportCryptoAvailable()) {
    showReportToast("此瀏覽器環境不支援 WebCrypto（需 HTTPS 或 localhost），無法解密報告。", "error", 4500);
    return;
  }
  const key = reportKeyFor(request);
  if (!key) {
    showReportToast("此列缺少股票代號、券商或報告日期，無法查詢報告。", "error", 3000);
    return;
  }
  const pending = { ...request, key };
  if (!reportState.password) {
    openReportPasswordModal(pending);
    return;
  }
  openReportPreviewWithSession(pending);
}

async function openReportPreviewWithSession(request) {
  const password = reportState.password;
  if (!password) {
    openReportPasswordModal(request);
    return;
  }
  let manifest;
  try {
    manifest = await loadReportManifest(password);
  } catch (err) {
    if (err && err.code === "password") {
      const hadSaved = Boolean(readSavedReportPassword());
      clearSavedReportPassword();
      reportState.password = null;
      reportState.manifest = null;
      reportState.manifestPassword = null;
      reportState.manifestKey = null;
      updateReportLockButton();
      openReportPasswordModal(
        request,
        hadSaved ? "記住的密碼已失效或密碼已變更，請重新輸入。" : "密碼錯誤，請重新輸入。"
      );
    } else {
      showReportToast((err && err.message) || "無法載入報告索引。", "error", 4800);
    }
    return;
  }

  const reports = manifest && manifest.reports && typeof manifest.reports === "object"
    ? manifest.reports
    : {};
  const report = reports[request.key];
  if (!report || !Array.isArray(report.images) || report.images.length === 0) {
    const label = request.company
      ? `${request.company}（${request.stockId}）`
      : request.stockId;
    showReportToast(`📭 ${label} 尚無同步截圖（可能尚未同步或截圖缺漏）`, "warn", 4200);
    return;
  }
  openReportLightbox(request.key, report);
}

function updateReportLightboxHeader(report) {
  const titleEl = document.getElementById("reportLightboxTitle");
  const subEl = document.getElementById("reportLightboxSub");
  if (titleEl) {
    titleEl.textContent = report.company
      ? `${report.company}（${report.stock_id}）`
      : (report.title || report.stock_id || "研究報告");
  }
  if (subEl) {
    const parts = [];
    if (report.broker_label || report.broker) parts.push(report.broker_label || report.broker);
    if (report.report_date_display) parts.push(report.report_date_display);
    if (Array.isArray(report.row_ids) && report.row_ids.length) {
      parts.push(`編號 ${report.row_ids.join("、")}`);
    }
    subEl.textContent = parts.join("｜");
  }
}

function updateReportLightboxNav() {
  const total = reportState.lightboxImages.length;
  const index = reportState.lightboxIndex;
  const counter = document.getElementById("reportLightboxCounter");
  const prev = document.getElementById("reportLightboxPrev");
  const next = document.getElementById("reportLightboxNext");
  if (counter) counter.textContent = `${total ? index + 1 : 0} / ${total}`;
  const single = total <= 1;
  [prev, next].forEach(btn => {
    if (!btn) return;
    btn.hidden = single;
    btn.disabled = single;
  });
}

function openReportLightbox(key, report) {
  reportState.lightboxKey = key;
  reportState.lightboxReport = report;
  reportState.lightboxImages = Array.isArray(report.images) ? report.images.slice() : [];
  reportState.lightboxIndex = 0;
  updateReportLightboxHeader(report);
  updateReportLightboxNav();
  const box = document.getElementById("reportLightbox");
  if (box) box.hidden = false;
  reportState.lightboxOpen = true;
  updateReportBodyLock();
  resetReportZoom();
  loadReportLightboxImage(0);
}

function showReportLightboxError(message, token = reportState.lightboxToken) {
  if (token !== reportState.lightboxToken) return;
  const img = document.getElementById("reportLightboxImage");
  const status = document.getElementById("reportLightboxStatus");
  const spinner = document.getElementById("reportLightboxSpinner");
  const statusText = document.getElementById("reportLightboxStatusText");
  const retry = document.getElementById("reportLightboxRetry");
  if (img) img.hidden = true;
  if (spinner) spinner.hidden = true;
  if (status) status.hidden = false;
  if (statusText) statusText.textContent = message;
  if (retry) retry.hidden = false;
}

async function loadReportLightboxImage(index) {
  const images = reportState.lightboxImages;
  if (!images.length) return;
  const normalized = ((index % images.length) + images.length) % images.length;
  reportState.lightboxIndex = normalized;
  const token = ++reportState.lightboxToken;
  const file = images[normalized];
  const img = document.getElementById("reportLightboxImage");
  const status = document.getElementById("reportLightboxStatus");
  const spinner = document.getElementById("reportLightboxSpinner");
  const statusText = document.getElementById("reportLightboxStatusText");
  const retry = document.getElementById("reportLightboxRetry");
  updateReportLightboxNav();
  resetReportZoom();
  if (img) {
    img.hidden = true;
    img.removeAttribute("src");
    img.alt = "";
  }
  if (status) status.hidden = false;
  if (spinner) spinner.hidden = false;
  if (statusText) statusText.textContent = "解密載入中…";
  if (retry) retry.hidden = true;

  if (!reportState.manifestKey) {
    showReportLightboxError("尚未解鎖報告，請重新輸入密碼。", token);
    return;
  }

  try {
    const url = await decryptReportImage(file);
    if (token !== reportState.lightboxToken) return;
    await new Promise((resolve, reject) => {
      const probe = new Image();
      probe.onload = () => resolve();
      probe.onerror = () => reject(new Error("image_decode"));
      probe.src = url;
    });
    if (token !== reportState.lightboxToken) return;
    if (img) {
      img.src = url;
      img.alt = `${reportState.lightboxReport?.title || "研究報告"} 第 ${normalized + 1} 張`;
      img.hidden = false;
    }
    if (status) status.hidden = true;
    if (spinner) spinner.hidden = true;
    if (retry) retry.hidden = true;
    resetReportZoom();
  } catch (err) {
    if (token !== reportState.lightboxToken) return;
    const message = err && err.code === "missing_file"
      ? "找不到加密報告檔案，可能尚未同步完成。"
      : err && err.code === "bad_file"
        ? "加密報告檔案格式無效。"
        : err && err.message === "image_decode"
          ? "圖片解碼失敗，請重試。"
          : (err && err.message) || "解密失敗，請重試。";
    showReportLightboxError(message, token);
  }
}

function showPrevReportImage() {
  if (!reportState.lightboxOpen || reportState.lightboxImages.length <= 1) return;
  loadReportLightboxImage(reportState.lightboxIndex - 1);
}

function showNextReportImage() {
  if (!reportState.lightboxOpen || reportState.lightboxImages.length <= 1) return;
  loadReportLightboxImage(reportState.lightboxIndex + 1);
}

function closeReportLightbox() {
  const box = document.getElementById("reportLightbox");
  if (!box) return;
  reportState.lightboxToken += 1;
  box.hidden = true;
  reportState.lightboxOpen = false;
  reportState.lightboxKey = null;
  reportState.lightboxReport = null;
  reportState.lightboxImages = [];
  reportState.lightboxIndex = 0;
  const img = document.getElementById("reportLightboxImage");
  if (img) {
    img.onload = null;
    img.onerror = null;
    img.hidden = true;
    img.removeAttribute("src");
    img.alt = "";
  }
  const status = document.getElementById("reportLightboxStatus");
  if (status) status.hidden = true;
  const retry = document.getElementById("reportLightboxRetry");
  if (retry) retry.hidden = true;
  revokeReportBlobUrls();
  resetReportZoom();
  updateReportBodyLock();
}

function clampNumber(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function applyReportZoom() {
  const img = document.getElementById("reportLightboxImage");
  const stage = document.getElementById("reportLightboxStage");
  if (!img) return;
  const { scale, tx, ty } = reportState.zoom;
  img.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
  if (stage) stage.classList.toggle("is-zoomed", scale > 1.001);
}

function clampReportPan() {
  const img = document.getElementById("reportLightboxImage");
  const stage = document.getElementById("reportLightboxStage");
  const zoom = reportState.zoom;
  if (!img || !stage || img.hidden) return;
  const scaledW = img.clientWidth * zoom.scale;
  const scaledH = img.clientHeight * zoom.scale;
  const maxTx = Math.max(0, (scaledW - stage.clientWidth) / 2);
  const maxTy = Math.max(0, (scaledH - stage.clientHeight) / 2);
  zoom.tx = clampNumber(zoom.tx, -maxTx, maxTx);
  zoom.ty = clampNumber(zoom.ty, -maxTy, maxTy);
}

function resetReportZoom() {
  reportState.zoom = { scale: 1, tx: 0, ty: 0 };
  reportState.pointers.clear();
  reportState.gesture = null;
  applyReportZoom();
}

function zoomReportAtPoint(targetScale, clientX, clientY) {
  const stage = document.getElementById("reportLightboxStage");
  const img = document.getElementById("reportLightboxImage");
  if (!stage || !img || img.hidden) return;
  const zoom = reportState.zoom;
  const nextScale = clampNumber(targetScale, 1, REPORT_ZOOM_MAX);
  const rect = stage.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const pointX = clientX - centerX;
  const pointY = clientY - centerY;
  const contentX = (pointX - zoom.tx) / zoom.scale;
  const contentY = (pointY - zoom.ty) / zoom.scale;
  zoom.scale = nextScale;
  if (nextScale <= 1.001) {
    zoom.scale = 1;
    zoom.tx = 0;
    zoom.ty = 0;
  } else {
    zoom.tx = pointX - nextScale * contentX;
    zoom.ty = pointY - nextScale * contentY;
    clampReportPan();
  }
  applyReportZoom();
}

function handleReportLightboxTap(clientX, clientY) {
  if (reportState.zoom.scale > 1.05) resetReportZoom();
  else zoomReportAtPoint(2.2, clientX, clientY);
}

function setupReportLightboxGestures() {
  const stage = document.getElementById("reportLightboxStage");
  if (!stage) return;

  const startPinch = () => {
    const pts = [...reportState.pointers.values()];
    if (pts.length < 2) return;
    const [a, b] = pts;
    const rect = stage.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    reportState.gesture = {
      type: "pinch",
      startDist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      startMidRelX: midX - centerX,
      startMidRelY: midY - centerY,
      startScale: reportState.zoom.scale,
      startTx: reportState.zoom.tx,
      startTy: reportState.zoom.ty
    };
  };

  stage.addEventListener("pointerdown", (event) => {
    if (!reportState.lightboxOpen) return;
    const img = document.getElementById("reportLightboxImage");
    if (!img || img.hidden) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    try {
      stage.setPointerCapture(event.pointerId);
    } catch (err) {
      // ignore
    }
    reportState.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (reportState.pointers.size === 1) {
      reportState.gesture = {
        type: "single",
        id: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startTx: reportState.zoom.tx,
        startTy: reportState.zoom.ty,
        moved: false,
        startTime: performance.now()
      };
    } else if (reportState.pointers.size === 2) {
      startPinch();
    }
  });

  stage.addEventListener("pointermove", (event) => {
    if (!reportState.lightboxOpen) return;
    const pointer = reportState.pointers.get(event.pointerId);
    if (!pointer) return;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    const gesture = reportState.gesture;
    if (!gesture) return;

    if (gesture.type === "pinch" && reportState.pointers.size >= 2) {
      const pts = [...reportState.pointers.values()];
      const [a, b] = pts;
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (distance <= 0) return;
      const nextScale = clampNumber(
        gesture.startScale * (distance / gesture.startDist),
        1,
        REPORT_ZOOM_MAX
      );
      const rect = stage.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const midX = (a.x + b.x) / 2 - centerX;
      const midY = (a.y + b.y) / 2 - centerY;
      const ratio = nextScale / gesture.startScale;
      reportState.zoom.scale = nextScale;
      reportState.zoom.tx = midX - ratio * (gesture.startMidRelX - gesture.startTx);
      reportState.zoom.ty = midY - ratio * (gesture.startMidRelY - gesture.startTy);
      clampReportPan();
      applyReportZoom();
      return;
    }

    if (gesture.type === "single" && gesture.id === event.pointerId) {
      const dx = event.clientX - gesture.startX;
      const dy = event.clientY - gesture.startY;
      if (Math.hypot(dx, dy) > 6) gesture.moved = true;
      if (gesture.moved && reportState.zoom.scale > 1.001) {
        reportState.zoom.tx = gesture.startTx + dx;
        reportState.zoom.ty = gesture.startTy + dy;
        clampReportPan();
        applyReportZoom();
      }
    }
  });

  const finishPointer = (event, cancelled) => {
    const pointer = reportState.pointers.get(event.pointerId);
    if (!pointer) return;
    const gesture = reportState.gesture;
    const wasPinch = gesture && gesture.type === "pinch";
    reportState.pointers.delete(event.pointerId);
    try {
      if (stage.hasPointerCapture(event.pointerId)) {
        stage.releasePointerCapture(event.pointerId);
      }
    } catch (err) {
      // ignore
    }
    if (reportState.pointers.size === 1) {
      const [remainingId, remaining] = [...reportState.pointers.entries()][0];
      reportState.gesture = {
        type: "single",
        id: remainingId,
        startX: remaining.x,
        startY: remaining.y,
        startTx: reportState.zoom.tx,
        startTy: reportState.zoom.ty,
        moved: true,
        startTime: performance.now()
      };
      return;
    }
    if (reportState.pointers.size === 0) {
      reportState.gesture = null;
      if (
        !cancelled
        && !wasPinch
        && gesture
        && gesture.type === "single"
        && gesture.id === event.pointerId
        && !gesture.moved
      ) {
        const duration = performance.now() - gesture.startTime;
        if (duration < 450) handleReportLightboxTap(pointer.x, pointer.y);
      }
    }
  };

  stage.addEventListener("pointerup", (event) => finishPointer(event, false));
  stage.addEventListener("pointercancel", (event) => finishPointer(event, true));
  stage.addEventListener("wheel", (event) => {
    if (!reportState.lightboxOpen) return;
    const img = document.getElementById("reportLightboxImage");
    if (!img || img.hidden) return;
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
    zoomReportAtPoint(reportState.zoom.scale * factor, event.clientX, event.clientY);
  }, { passive: false });
  stage.addEventListener("contextmenu", (event) => event.preventDefault());
  window.addEventListener("resize", () => {
    if (!reportState.lightboxOpen) return;
    clampReportPan();
    applyReportZoom();
  });
}

function showReportToast(message, kind = "info", duration = 2600) {
  const el = document.getElementById("reportToast");
  if (!el) return;
  if (reportState.toastTimer) {
    clearTimeout(reportState.toastTimer);
    reportState.toastTimer = null;
  }
  el.textContent = message;
  el.className = `report-toast ${kind}`;
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add("visible"));
  reportState.toastTimer = setTimeout(() => {
    el.classList.remove("visible");
    reportState.toastTimer = setTimeout(() => {
      el.hidden = true;
      reportState.toastTimer = null;
    }, 220);
  }, duration);
}

function initReportPreview() {
  if (reportState.initialized) return;
  reportState.initialized = true;

  if (reportCryptoAvailable()) {
    const saved = readSavedReportPassword();
    if (saved) reportState.password = saved;
  }
  updateReportLockButton();

  const lockBtn = document.getElementById("reportLockBtn");
  if (lockBtn) lockBtn.addEventListener("click", handleReportLockClick);

  const modal = document.getElementById("reportPasswordModal");
  if (modal) {
    modal.addEventListener("click", (event) => {
      if (event.target === modal) closeReportPasswordModal();
    });
  }
  const form = document.getElementById("reportPasswordForm");
  if (form) form.addEventListener("submit", handleReportPasswordSubmit);
  const closeBtn = document.getElementById("reportPasswordClose");
  if (closeBtn) closeBtn.addEventListener("click", closeReportPasswordModal);
  const cancelBtn = document.getElementById("reportPasswordCancel");
  if (cancelBtn) cancelBtn.addEventListener("click", closeReportPasswordModal);
  const toggleBtn = document.getElementById("reportPasswordToggle");
  if (toggleBtn) {
    toggleBtn.addEventListener("click", () => {
      const input = document.getElementById("reportPasswordInput");
      if (!input) return;
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      toggleBtn.textContent = show ? "隱藏" : "顯示";
      toggleBtn.setAttribute("aria-label", show ? "隱藏密碼" : "顯示密碼");
      input.focus();
    });
  }

  const lightboxClose = document.getElementById("reportLightboxClose");
  if (lightboxClose) lightboxClose.addEventListener("click", closeReportLightbox);
  const prevBtn = document.getElementById("reportLightboxPrev");
  if (prevBtn) prevBtn.addEventListener("click", showPrevReportImage);
  const nextBtn = document.getElementById("reportLightboxNext");
  if (nextBtn) nextBtn.addEventListener("click", showNextReportImage);
  const retryBtn = document.getElementById("reportLightboxRetry");
  if (retryBtn) {
    retryBtn.addEventListener("click", () => loadReportLightboxImage(reportState.lightboxIndex));
  }

  setupReportLightboxGestures();

  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element
      ? event.target.closest("[data-report-preview]")
      : null;
    if (!target) return;
    event.preventDefault();
    openReportPreview({
      stockId: target.dataset.stockId || "",
      broker: target.dataset.broker || "",
      reportDate: target.dataset.reportDate || "",
      company: target.dataset.company || ""
    });
  });

  document.addEventListener("keydown", (event) => {
    if (reportState.lightboxOpen) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeReportLightbox();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        showPrevReportImage();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        showNextReportImage();
      }
      return;
    }
    if (reportState.passwordModalOpen && event.key === "Escape") {
      event.preventDefault();
      closeReportPasswordModal();
    }
  });
}

document.addEventListener("DOMContentLoaded", initReportPreview);
