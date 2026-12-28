/* 研究報告圖片預覽：WebCrypto 解密、密碼 Modal、全螢幕檢視、縮放與 History API。
 * 此檔在 stock-dashboard 與 portfolio-dashboard 保持完全一致；
 * 各專案差異（manifest 索引方式、按鈕與標題副標）放在各自的 report-viewer-config.js。
 */
(function () {
  "use strict";

  const config = Object.assign({
    storageKey: "dashboardReportPasswordV1",
    manifestUrl: "reports/manifest.enc",
    availabilityUrl: null,
    readyEvent: "report-reports-ready",
    missingManifestHint: "請先同步研究報告圖片。",
    invalidRequestMessage: "缺少報告資訊，無法查詢報告。",
    emptyReportMessage: null,
    normalizeRequest: null,
    indexManifest: null,
    buildHeader: null
  }, window.REPORT_VIEWER_CONFIG || {});

  const REPORT_ZOOM_MAX = 4;
  const HISTORY_STATE_KEY = "__reportViewer";
  const TAP_MOVE_THRESHOLD = 8;
  const TAP_MAX_DURATION = 320;
  const DOUBLE_TAP_DELAY = 340;
  const DOUBLE_TAP_DISTANCE = 40;

  const reportState = {
    initialized: false,
    availabilityLoaded: false,
    availableStockIds: new Set(),
    password: null,
    manifest: null,
    manifestPassword: null,
    manifestKey: null,
    reportIndex: new Map(),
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
    metrics: { stageWidth: 0, stageHeight: 0, fitWidth: 0, fitHeight: 0 },
    lastTap: { time: 0, x: 0, y: 0 },
    historyId: null,
    scrollLocked: false,
    scrollLockY: 0,
    toastTimer: null
  };

  function normalizeStockId(value) {
    return String(value ?? "").trim().toUpperCase();
  }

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

  function formatReportDate(value) {
    const ymd = normalizeReportDate(value);
    if (!ymd) return String(value ?? "");
    return `${ymd.slice(0, 4)}/${ymd.slice(4, 6)}/${ymd.slice(6, 8)}`;
  }

  function clampNumber(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function currentImageMeta(report, index = reportState.lightboxIndex) {
    if (!report || !Array.isArray(report.image_meta)) return null;
    const meta = report.image_meta[index];
    return meta && typeof meta === "object" ? meta : null;
  }

  const adapterHelpers = {
    normalizeStockId,
    normalizeReportBroker,
    normalizeReportDate,
    formatReportDate,
    currentImageMeta
  };

  function normalizeRequest(request) {
    if (typeof config.normalizeRequest === "function") {
      return config.normalizeRequest(request, adapterHelpers);
    }
    const stockId = normalizeStockId(request && request.stockId);
    if (!stockId) return null;
    return {
      key: stockId,
      stockId,
      company: String(request && request.company ? request.company : "").trim()
    };
  }

  function indexManifest(manifest) {
    if (typeof config.indexManifest === "function") {
      return config.indexManifest(manifest, adapterHelpers);
    }
    const map = new Map();
    const reports = manifest && manifest.reports && typeof manifest.reports === "object"
      ? manifest.reports
      : {};
    Object.keys(reports).forEach((key) => {
      const report = reports[key];
      if (report && typeof report === "object" && Array.isArray(report.images) && report.images.length) {
        map.set(key, report);
      }
    });
    return map;
  }

  function buildHeader(report, index) {
    if (typeof config.buildHeader === "function") {
      return config.buildHeader(report, index, adapterHelpers);
    }
    return {
      title: report.company
        ? `${report.company}（${report.stock_id}）`
        : (report.title || report.stock_id || "研究報告"),
      sub: ""
    };
  }

  function hasReport(stockId) {
    if (!config.availabilityUrl) return true;
    if (!reportState.availabilityLoaded) return false;
    return reportState.availableStockIds.has(normalizeStockId(stockId));
  }

  function createReportButton(stockId, company) {
    const code = String(stockId ?? "").trim();
    if (!code || !hasReport(code)) return null;
    const companyName = String(company ?? "").trim();
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "report-preview-btn";
    btn.dataset.reportPreview = "1";
    btn.dataset.reportStock = code;
    btn.dataset.company = companyName;
    btn.textContent = "📄 報告";
    btn.title = "預覽研究報告截圖";
    const label = companyName ? `${companyName}（${code}）` : code;
    btn.setAttribute("aria-label", `預覽 ${label} 研究報告`);
    return btn;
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
      return window.localStorage.getItem(config.storageKey) || null;
    } catch (err) {
      return null;
    }
  }

  function saveReportPassword(password) {
    try {
      window.localStorage.setItem(config.storageKey, password);
    } catch (err) {
      console.info("無法寫入 localStorage，密碼僅保留於本次工作階段。", err);
    }
  }

  function clearSavedReportPassword() {
    try {
      window.localStorage.removeItem(config.storageKey);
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
      response = await fetch(`${config.manifestUrl}?t=${Date.now()}`, { cache: "no-store" });
    } catch (err) {
      throw makeReportError(`找不到報告索引（${config.manifestUrl}），${config.missingManifestHint}`, "manifest_fetch");
    }
    if (!response.ok) {
      throw makeReportError(`找不到報告索引（${config.manifestUrl}，HTTP ${response.status}），${config.missingManifestHint}`, "manifest_fetch");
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
    reportState.reportIndex = indexManifest(manifest);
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

  // ── Body scroll lock / visual viewport alignment ───────────────────

  function updateReportBodyLock() {
    if (!document.body || !document.documentElement) return;
    const shouldLock = reportState.passwordModalOpen || reportState.lightboxOpen;
    if (shouldLock === reportState.scrollLocked) return;
    const html = document.documentElement;
    const body = document.body;
    if (shouldLock) {
      reportState.scrollLockY = window.scrollY || window.pageYOffset || 0;
      body.style.top = `-${reportState.scrollLockY}px`;
      html.classList.add("report-modal-lock");
      body.classList.add("report-modal-lock");
      reportState.scrollLocked = true;
    } else {
      html.classList.remove("report-modal-lock");
      body.classList.remove("report-modal-lock");
      body.style.top = "";
      reportState.scrollLocked = false;
      window.scrollTo(0, reportState.scrollLockY);
    }
  }

  function applyVisualViewportBox(el) {
    if (!el) return;
    const vv = window.visualViewport;
    if (!vv) {
      el.style.left = "";
      el.style.top = "";
      el.style.right = "";
      el.style.bottom = "";
      el.style.width = "";
      el.style.height = "";
      return;
    }
    const left = Math.max(0, Math.round(vv.offsetLeft));
    const top = Math.max(0, Math.round(vv.offsetTop));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.right = "auto";
    el.style.bottom = "auto";
    el.style.width = `${Math.round(vv.width)}px`;
    el.style.height = `${Math.round(vv.height)}px`;
  }

  function syncViewportLayers() {
    const lightbox = document.getElementById("reportLightbox");
    const modal = document.getElementById("reportPasswordModal");
    if (reportState.lightboxOpen && lightbox) {
      applyVisualViewportBox(lightbox);
      layoutReportLightbox(false);
    }
    if (reportState.passwordModalOpen && modal) {
      applyVisualViewportBox(modal);
    }
  }

  function setupReportViewportSync() {
    window.addEventListener("resize", syncViewportLayers);
    window.addEventListener("orientationchange", () => {
      requestAnimationFrame(syncViewportLayers);
    });
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", syncViewportLayers);
      window.visualViewport.addEventListener("scroll", syncViewportLayers);
    }
  }

  // ── Password modal ─────────────────────────────────────────────────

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
    reportState.passwordModalOpen = true;
    modal.hidden = false;
    applyVisualViewportBox(modal);
    updateReportBodyLock();
    requestAnimationFrame(() => {
      applyVisualViewportBox(modal);
      if (input) input.focus();
    });
    window.setTimeout(syncViewportLayers, 260);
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
    reportState.reportIndex = new Map();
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

  // ── Report lookup / lightbox open ──────────────────────────────────

  function openReportPreview(request) {
    if (!reportCryptoAvailable()) {
      showReportToast("此瀏覽器環境不支援 WebCrypto（需 HTTPS 或 localhost），無法解密報告。", "error", 4500);
      return;
    }
    const pending = normalizeRequest(request);
    if (!pending) {
      showReportToast(config.invalidRequestMessage, "error", 3000);
      return;
    }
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
    try {
      await loadReportManifest(password);
    } catch (err) {
      if (err && err.code === "password") {
        const hadSaved = Boolean(readSavedReportPassword());
        clearSavedReportPassword();
        reportState.password = null;
        reportState.manifest = null;
        reportState.manifestPassword = null;
        reportState.manifestKey = null;
        reportState.reportIndex = new Map();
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

    const report = reportState.reportIndex.get(request.key);
    if (!report || !Array.isArray(report.images) || report.images.length === 0) {
      const message = typeof config.emptyReportMessage === "function"
        ? config.emptyReportMessage(report, request)
        : "📭 尚無同步截圖（可能尚未同步或截圖缺漏）";
      showReportToast(message, "warn", 4200);
      return;
    }
    openReportLightbox(request.key, report);
  }

  function updateReportLightboxHeader(report, index = reportState.lightboxIndex) {
    const titleEl = document.getElementById("reportLightboxTitle");
    const subEl = document.getElementById("reportLightboxSub");
    const header = buildHeader(report, index);
    if (titleEl) titleEl.textContent = header.title || "";
    if (subEl) subEl.textContent = header.sub || "";
  }

  function updateReportLightboxNav() {
    const total = reportState.lightboxImages.length;
    const index = reportState.lightboxIndex;
    const counter = document.getElementById("reportLightboxCounter");
    const prev = document.getElementById("reportLightboxPrev");
    const next = document.getElementById("reportLightboxNext");
    if (counter) counter.textContent = `${total ? index + 1 : 0} / ${total}`;
    const single = total <= 1;
    [prev, next].forEach((btn) => {
      if (!btn) return;
      btn.hidden = single;
      btn.disabled = single;
    });
  }

  function pushLightboxHistoryState() {
    if (reportState.historyId) return;
    const id = `rv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    try {
      const nextState = Object.assign({}, history.state || {}, { [HISTORY_STATE_KEY]: id });
      history.pushState(nextState, "", location.href);
      reportState.historyId = id;
    } catch (err) {
      reportState.historyId = null;
    }
  }

  function openReportLightbox(key, report) {
    reportState.lightboxKey = key;
    reportState.lightboxReport = report;
    reportState.lightboxImages = Array.isArray(report.images) ? report.images.slice() : [];
    reportState.lightboxIndex = 0;
    reportState.lastTap.time = 0;
    updateReportLightboxHeader(report, 0);
    updateReportLightboxNav();
    reportState.lightboxOpen = true;
    const box = document.getElementById("reportLightbox");
    if (box) {
      box.hidden = false;
      applyVisualViewportBox(box);
    }
    pushLightboxHistoryState();
    updateReportBodyLock();
    resetReportZoom();
    loadReportLightboxImage(0);
    requestAnimationFrame(syncViewportLayers);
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
    updateReportLightboxHeader(reportState.lightboxReport, normalized);
    resetReportZoom();
    if (img) {
      img.onload = null;
      img.hidden = true;
      img.removeAttribute("src");
      img.alt = "";
      img.style.width = "";
      img.style.height = "";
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
        img.onload = () => {
          if (token !== reportState.lightboxToken) return;
          layoutReportLightbox(true);
        };
        img.src = url;
        const header = buildHeader(reportState.lightboxReport, normalized);
        img.alt = `${header.title || "研究報告"} 第 ${normalized + 1} 張`;
        img.hidden = false;
      }
      if (status) status.hidden = true;
      if (spinner) spinner.hidden = true;
      if (retry) retry.hidden = true;
      resetReportZoom();
      layoutReportLightbox(true);
      if (img && img.complete && img.naturalWidth) {
        layoutReportLightbox(true);
      }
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

  function closeReportLightbox(options = {}) {
    const fromHistory = Boolean(options && options.fromHistory);
    const box = document.getElementById("reportLightbox");
    if (!box) return;
    const shouldGoBack = !fromHistory
      && reportState.historyId
      && history.state
      && history.state[HISTORY_STATE_KEY] === reportState.historyId;
    reportState.historyId = null;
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
      img.style.width = "";
      img.style.height = "";
    }
    const status = document.getElementById("reportLightboxStatus");
    if (status) status.hidden = true;
    const retry = document.getElementById("reportLightboxRetry");
    if (retry) retry.hidden = true;
    revokeReportBlobUrls();
    resetReportZoom();
    updateReportBodyLock();
    if (shouldGoBack) {
      try {
        history.back();
      } catch (err) {
        // ignore
      }
    }
  }

  // ── Zoom / pan ─────────────────────────────────────────────────────

  function applyReportZoom() {
    const img = document.getElementById("reportLightboxImage");
    const stage = document.getElementById("reportLightboxStage");
    if (!img) return;
    const { scale, tx, ty } = reportState.zoom;
    img.style.transform = `translate(-50%, -50%) translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
    if (stage) {
      stage.classList.toggle("is-zoomed", scale > 1.001);
      stage.classList.toggle("is-grabbing", scale > 1.001);
    }
  }

  function clampReportPan() {
    const zoom = reportState.zoom;
    const { stageWidth, stageHeight, fitWidth, fitHeight } = reportState.metrics;
    if (!stageWidth || !stageHeight || !fitWidth || !fitHeight) {
      zoom.tx = 0;
      zoom.ty = 0;
      return;
    }
    const scaledW = fitWidth * zoom.scale;
    const scaledH = fitHeight * zoom.scale;
    const maxTx = Math.max(0, (scaledW - stageWidth) / 2);
    const maxTy = Math.max(0, (scaledH - stageHeight) / 2);
    zoom.tx = clampNumber(zoom.tx, -maxTx, maxTx);
    zoom.ty = clampNumber(zoom.ty, -maxTy, maxTy);
  }

  function resetReportZoom() {
    reportState.zoom = { scale: 1, tx: 0, ty: 0 };
    reportState.pointers.clear();
    reportState.gesture = null;
    applyReportZoom();
  }

  function computeImageFit() {
    const img = document.getElementById("reportLightboxImage");
    const stage = document.getElementById("reportLightboxStage");
    if (!img || !stage || img.hidden) return false;
    const nw = img.naturalWidth;
    const nh = img.naturalHeight;
    const sw = stage.clientWidth;
    const sh = stage.clientHeight;
    if (!nw || !nh || !sw || !sh) return false;
    const scale = Math.min(sw / nw, sh / nh);
    const fitW = Math.max(1, nw * scale);
    const fitH = Math.max(1, nh * scale);
    reportState.metrics.stageWidth = sw;
    reportState.metrics.stageHeight = sh;
    reportState.metrics.fitWidth = fitW;
    reportState.metrics.fitHeight = fitH;
    img.style.width = `${fitW}px`;
    img.style.height = `${fitH}px`;
    return true;
  }

  function layoutReportLightbox(resetZoom) {
    if (!reportState.lightboxOpen) return;
    if (resetZoom) {
      reportState.zoom = { scale: 1, tx: 0, ty: 0 };
      reportState.pointers.clear();
      reportState.gesture = null;
    }
    if (!computeImageFit()) {
      if (resetZoom) applyReportZoom();
      return;
    }
    clampReportPan();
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
    else zoomReportAtPoint(2.5, clientX, clientY);
  }

  function registerReportTap(clientX, clientY) {
    const now = performance.now();
    const last = reportState.lastTap;
    if (
      last.time
      && now - last.time <= DOUBLE_TAP_DELAY
      && Math.hypot(clientX - last.x, clientY - last.y) <= DOUBLE_TAP_DISTANCE
    ) {
      last.time = 0;
      handleReportLightboxTap(clientX, clientY);
      return;
    }
    last.time = now;
    last.x = clientX;
    last.y = clientY;
  }

  function setupReportLightboxGestures() {
    const stage = document.getElementById("reportLightboxStage");
    const lightbox = document.getElementById("reportLightbox");
    if (!stage) return;

    const startPinch = () => {
      const pts = [...reportState.pointers.values()];
      if (pts.length < 2) return;
      const [a, b] = pts;
      const rect = stage.getBoundingClientRect();
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      reportState.gesture = {
        type: "pinch",
        startDist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        stageLeft: rect.left,
        stageTop: rect.top,
        startMidX: midX - rect.left,
        startMidY: midY - rect.top,
        startScale: reportState.zoom.scale,
        startTx: reportState.zoom.tx,
        startTy: reportState.zoom.ty
      };
    };

    const onPointerDown = (event) => {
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
    };

    const onPointerMove = (event) => {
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
        const midX = (a.x + b.x) / 2 - gesture.stageLeft;
        const midY = (a.y + b.y) / 2 - gesture.stageTop;
        const ratio = nextScale / gesture.startScale;
        reportState.zoom.scale = nextScale;
        reportState.zoom.tx = midX - ratio * (gesture.startMidX - gesture.startTx);
        reportState.zoom.ty = midY - ratio * (gesture.startMidY - gesture.startTy);
        clampReportPan();
        applyReportZoom();
        return;
      }

      if (gesture.type === "single" && gesture.id === event.pointerId) {
        const dx = event.clientX - gesture.startX;
        const dy = event.clientY - gesture.startY;
        if (Math.hypot(dx, dy) > TAP_MOVE_THRESHOLD) gesture.moved = true;
        if (gesture.moved && reportState.zoom.scale > 1.001) {
          reportState.zoom.tx = gesture.startTx + dx;
          reportState.zoom.ty = gesture.startTy + dy;
          clampReportPan();
          applyReportZoom();
        }
      }
    };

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
      if (reportState.pointers.size >= 2) {
        startPinch();
        return;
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
          if (duration < TAP_MAX_DURATION) registerReportTap(pointer.x, pointer.y);
        }
      }
    };

    stage.addEventListener("pointerdown", onPointerDown);
    stage.addEventListener("pointermove", onPointerMove);
    stage.addEventListener("pointerup", (event) => finishPointer(event, false));
    stage.addEventListener("pointercancel", (event) => finishPointer(event, true));
    stage.addEventListener("lostpointercapture", (event) => finishPointer(event, true));
    stage.addEventListener("wheel", (event) => {
      if (!reportState.lightboxOpen) return;
      const img = document.getElementById("reportLightboxImage");
      if (!img || img.hidden) return;
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
      zoomReportAtPoint(reportState.zoom.scale * factor, event.clientX, event.clientY);
    }, { passive: false });
    stage.addEventListener("contextmenu", (event) => event.preventDefault());
    stage.addEventListener("dragstart", (event) => event.preventDefault());
    stage.addEventListener("touchmove", (event) => {
      if (!reportState.lightboxOpen) return;
      event.preventDefault();
    }, { passive: false });
    ["gesturestart", "gesturechange", "gestureend"].forEach((type) => {
      (lightbox || stage).addEventListener(type, (event) => event.preventDefault(), { passive: false });
    });
    window.addEventListener("blur", () => {
      if (!reportState.lightboxOpen) return;
      reportState.pointers.clear();
      reportState.gesture = null;
    });
  }

  // ── Toast / availability ───────────────────────────────────────────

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

  async function loadReportAvailability() {
    const ids = [];
    try {
      const response = await fetch(`${config.availabilityUrl}?t=${Date.now()}`, { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (Array.isArray(data && data.stock_ids)) ids.push(...data.stock_ids);
    } catch (err) {
      console.info("尚未同步報告可用清單，將不顯示報告按鈕。", err);
    }
    reportState.availableStockIds = new Set(
      ids.map(normalizeStockId).filter(Boolean)
    );
    reportState.availabilityLoaded = true;
    document.dispatchEvent(new CustomEvent(config.readyEvent));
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
    if (lightboxClose) lightboxClose.addEventListener("click", () => closeReportLightbox());
    const prevBtn = document.getElementById("reportLightboxPrev");
    if (prevBtn) prevBtn.addEventListener("click", showPrevReportImage);
    const nextBtn = document.getElementById("reportLightboxNext");
    if (nextBtn) nextBtn.addEventListener("click", showNextReportImage);
    const retryBtn = document.getElementById("reportLightboxRetry");
    if (retryBtn) {
      retryBtn.addEventListener("click", () => loadReportLightboxImage(reportState.lightboxIndex));
    }

    setupReportLightboxGestures();
    setupReportViewportSync();

    document.addEventListener("click", (event) => {
      const target = event.target instanceof Element
        ? event.target.closest("[data-report-preview]")
        : null;
      if (!target) return;
      event.preventDefault();
      openReportPreview({
        stockId: target.dataset.reportStock || target.dataset.stockId || "",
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

    window.addEventListener("popstate", (event) => {
      if (!reportState.lightboxOpen) return;
      const stateId = event.state && event.state[HISTORY_STATE_KEY];
      if (reportState.historyId && stateId === reportState.historyId) return;
      closeReportLightbox({ fromHistory: true });
    });

    if (config.availabilityUrl) {
      loadReportAvailability();
    } else {
      reportState.availabilityLoaded = true;
    }
  }

  window.PortfolioReportViewer = {
    hasReport,
    createButton: createReportButton,
    lock: () => lockReports(false)
  };
  window.createPortfolioReportButton = createReportButton;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initReportPreview);
  } else {
    initReportPreview();
  }
})();
