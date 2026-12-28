/* 研究報告資料 adapter（stock-dashboard） */
(function () {
  "use strict";

  window.REPORT_VIEWER_CONFIG = {
    storageKey: "stockDashboardReportPasswordV1",
    manifestUrl: "reports/manifest.enc",
    availabilityUrl: null,
    readyEvent: "stock-reports-ready",
    missingManifestHint: "請先執行週末同步腳本。",
    invalidRequestMessage: "此列缺少股票代號、券商或報告日期，無法查詢報告。",

    emptyReportMessage(report, request) {
      const label = request && request.company
        ? `${request.company}（${request.stockId}）`
        : request.stockId;
      return `📭 ${label} 尚無同步截圖（可能尚未同步或截圖缺漏）`;
    },

    normalizeRequest(request, helpers) {
      const stockId = String(request && request.stockId != null ? request.stockId : "").trim();
      const broker = helpers.normalizeReportBroker(request && request.broker);
      const reportDate = helpers.normalizeReportDate(request && request.reportDate);
      if (!stockId || !broker || !reportDate) return null;
      return {
        key: `${stockId}|${broker}|${reportDate}`,
        stockId,
        broker,
        reportDate,
        company: String(request && request.company ? request.company : "").trim()
      };
    },

    indexManifest(manifest) {
      const map = new Map();
      const reports = manifest && manifest.reports && typeof manifest.reports === "object"
        ? manifest.reports
        : {};
      Object.keys(reports).forEach((key) => {
        const report = reports[key];
        if (!report || typeof report !== "object" || !Array.isArray(report.images) || !report.images.length) {
          return;
        }
        map.set(key, report);
      });
      return map;
    },

    buildHeader(report) {
      const title = report.company
        ? `${report.company}（${report.stock_id}）`
        : (report.title || report.stock_id || "研究報告");
      const parts = [];
      if (report.broker_label || report.broker) parts.push(report.broker_label || report.broker);
      if (report.report_date_display) parts.push(report.report_date_display);
      if (Array.isArray(report.row_ids) && report.row_ids.length) {
        parts.push(`編號 ${report.row_ids.join("、")}`);
      }
      return { title, sub: parts.join("｜") };
    }
  };
})();
