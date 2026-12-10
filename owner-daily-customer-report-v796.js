(function setupOwnerDailyCustomerReport() {
  "use strict";

  const REPORT_HOUR = 18;
  const REPORT_MINUTE = 45;
  const HISTORY_KEY = "ownerDailyCustomerReports";
  const LOCAL_DOWNLOAD_PREFIX = "kjm-owner-customer-report-";
  const CHECK_INTERVAL_MS = 30 * 1000;
  let scheduledTimer = null;
  let reportInProgress = false;

  function localDateKey(value = new Date()) {
    const date = value instanceof Date ? value : new Date(value);
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
  }

  function dateFromKey(dateKey) {
    const parsed = new Date(`${dateKey}T00:00:00`);
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  }

  function shiftedDateKey(value, days) {
    const shifted = new Date(value);
    shifted.setDate(shifted.getDate() + days);
    return localDateKey(shifted);
  }

  function reportDateDueAt(now = new Date()) {
    const cutoff = new Date(now);
    cutoff.setHours(REPORT_HOUR, REPORT_MINUTE, 0, 0);
    return now >= cutoff ? localDateKey(now) : shiftedDateKey(now, -1);
  }

  function isOwnerSession() {
    return typeof isOwner === "function" && isOwner() && Boolean(currentUser && loginSessionValidated);
  }

  function reportHistory() {
    if (!Array.isArray(state[HISTORY_KEY])) state[HISTORY_KEY] = [];
    return state[HISTORY_KEY];
  }

  function reportWasGenerated(dateKey) {
    if (reportHistory().some((entry) => entry?.dateKey === dateKey)) return true;
    try {
      return localStorage.getItem(`${LOCAL_DOWNLOAD_PREFIX}${dateKey}`) === "1";
    } catch (error) {
      return false;
    }
  }

  function rememberLocalDownload(dateKey) {
    try {
      localStorage.setItem(`${LOCAL_DOWNLOAD_PREFIX}${dateKey}`, "1");
    } catch (error) {
      console.warn("The daily Customer Status Report download marker could not be stored locally.", error);
    }
  }

  function reportRows() {
    if (typeof customerOrderJobCards !== "function") return [];
    return customerOrderJobCards("").map((job) => ({
      priority: job.urgent ? "URGENT" : "NORMAL",
      priorityClass: job.urgent ? "urgent" : (typeof customerOrderDueClass === "function" ? customerOrderDueClass(job.dueDate) : "normal"),
      jobNumber: job.jobNumber || "-",
      customer: job.customer || "-",
      itemCount: (job.orders || []).length,
      categories: job.categories || "-",
      currentStage: job.currentStage || "Pending",
      dueDate: job.dueDate || "-",
      delivery: typeof daysRemainingText === "function" ? daysRemainingText(job.dueDate) : "-",
    }));
  }

  function reportSummary(rows) {
    return rows.reduce((summary, row) => {
      summary.jobs += 1;
      summary.items += Number(row.itemCount || 0);
      const delivery = String(row.delivery || "").toLowerCase();
      if (delivery.includes("overdue")) summary.overdue += 1;
      else if (delivery.includes("due today")) summary.dueToday += 1;
      else if (/^(1|2|3) day/.test(delivery)) summary.dueSoon += 1;
      return summary;
    }, { jobs: 0, items: 0, overdue: 0, dueToday: 0, dueSoon: 0 });
  }

  function fittedText(text, font, size, maxWidth) {
    const clean = String(text ?? "-").replace(/\s+/g, " ").trim() || "-";
    if (font.widthOfTextAtSize(clean, size) <= maxWidth) return clean;
    let shortened = clean;
    while (shortened.length > 1 && font.widthOfTextAtSize(`${shortened}...`, size) > maxWidth) {
      shortened = shortened.slice(0, -1);
    }
    return `${shortened.trim()}...`;
  }

  function drawCellText(page, text, x, y, width, font, size, color, padding = 3) {
    page.drawText(fittedText(text, font, size, Math.max(width - (padding * 2), 2)), {
      x: x + padding,
      y,
      size,
      font,
      color,
    });
  }

  function priorityColours(priorityClass, rgb) {
    if (priorityClass === "red" || priorityClass === "urgent") return { fill: rgb(1, 0.88, 0.88), text: rgb(0.65, 0.04, 0.08) };
    if (priorityClass === "orange") return { fill: rgb(1, 0.91, 0.78), text: rgb(0.66, 0.28, 0.02) };
    if (priorityClass === "yellow") return { fill: rgb(1, 0.97, 0.76), text: rgb(0.48, 0.38, 0.01) };
    if (priorityClass === "green") return { fill: rgb(0.86, 0.96, 0.88), text: rgb(0.05, 0.42, 0.19) };
    return { fill: rgb(0.94, 0.96, 0.98), text: rgb(0.24, 0.31, 0.39) };
  }

  async function buildReportPdf(rows, dateKey) {
    if (!globalThis.PDFLib?.PDFDocument) throw new Error("PDF component is not loaded.");
    const { PDFDocument, StandardFonts, rgb } = globalThis.PDFLib;
    const pdf = await PDFDocument.create();
    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const pageSize = [841.89, 595.28];
    const pageMargin = 26;
    const tableWidth = pageSize[0] - (pageMargin * 2);
    const columns = [
      { label: "PRIORITY", key: "priority", width: 58 },
      { label: "JOB CARD", key: "jobNumber", width: 76 },
      { label: "CUSTOMER", key: "customer", width: 132 },
      { label: "ITEMS", key: "itemCount", width: 39 },
      { label: "CATEGORY", key: "categories", width: 92 },
      { label: "CURRENT STAGE", key: "currentStage", width: 127 },
      { label: "DUE DATE", key: "dueDate", width: 72 },
      { label: "DELIVERY STATUS", key: "delivery", width: tableWidth - 596 },
    ];
    const summary = reportSummary(rows);
    const reportDate = dateFromKey(dateKey).toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" });
    const generatedAt = new Date().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
    const firstPageRows = 23;
    const laterPageRows = 29;
    const pageRows = [];
    let offset = 0;
    pageRows.push(rows.slice(0, firstPageRows));
    offset = firstPageRows;
    while (offset < rows.length) {
      pageRows.push(rows.slice(offset, offset + laterPageRows));
      offset += laterPageRows;
    }
    if (!pageRows.length) pageRows.push([]);

    for (let pageIndex = 0; pageIndex < pageRows.length; pageIndex += 1) {
      const page = pdf.addPage(pageSize);
      const pageHeight = pageSize[1];
      page.drawRectangle({ x: 0, y: pageHeight - 58, width: pageSize[0], height: 58, color: rgb(0.02, 0.31, 0.55) });
      page.drawText("KHUSHALI JEWELLS MANUFACTURING", { x: pageMargin, y: pageHeight - 28, size: 15, font: bold, color: rgb(1, 1, 1) });
      page.drawText("DAILY CUSTOMER ORDER STATUS REPORT", { x: pageMargin, y: pageHeight - 46, size: 9, font: bold, color: rgb(0.91, 0.97, 1) });
      const meta = `REPORT DATE: ${reportDate}   |   GENERATED: ${generatedAt}`;
      page.drawText(meta, { x: pageSize[0] - pageMargin - regular.widthOfTextAtSize(meta, 7), y: pageHeight - 39, size: 7, font: regular, color: rgb(1, 1, 1) });

      let tableTop = pageHeight - 76;
      if (pageIndex === 0) {
        const cards = [
          ["OPEN CUSTOMER JOBS", summary.jobs],
          ["OPEN ITEMS", summary.items],
          ["OVERDUE", summary.overdue],
          ["DUE TODAY / NEXT 3 DAYS", summary.dueToday + summary.dueSoon],
        ];
        const gap = 8;
        const cardWidth = (tableWidth - (gap * 3)) / 4;
        cards.forEach(([label, value], index) => {
          const x = pageMargin + (index * (cardWidth + gap));
          page.drawRectangle({ x, y: pageHeight - 119, width: cardWidth, height: 34, color: rgb(0.94, 0.98, 1), borderColor: rgb(0.64, 0.82, 0.93), borderWidth: 0.7 });
          page.drawText(String(value), { x: x + 8, y: pageHeight - 103, size: 12, font: bold, color: rgb(0.03, 0.26, 0.5) });
          page.drawText(label, { x: x + 8, y: pageHeight - 114, size: 5.8, font: bold, color: rgb(0.22, 0.36, 0.48) });
        });
        tableTop = pageHeight - 134;
      }

      const headerHeight = 18;
      const rowHeight = 15.5;
      let x = pageMargin;
      columns.forEach((column) => {
        page.drawRectangle({ x, y: tableTop - headerHeight, width: column.width, height: headerHeight, color: rgb(0.08, 0.44, 0.68), borderColor: rgb(1, 1, 1), borderWidth: 0.35 });
        drawCellText(page, column.label, x, tableTop - 12, column.width, bold, 6, rgb(1, 1, 1));
        x += column.width;
      });

      if (!pageRows[pageIndex].length) {
        page.drawRectangle({ x: pageMargin, y: tableTop - headerHeight - 34, width: tableWidth, height: 34, color: rgb(0.97, 0.98, 0.99), borderColor: rgb(0.8, 0.86, 0.9), borderWidth: 0.5 });
        page.drawText("No pending customer Job Cards. All customer orders with generated Bills are excluded.", { x: pageMargin + 8, y: tableTop - headerHeight - 21, size: 8, font: bold, color: rgb(0.2, 0.34, 0.45) });
      } else {
        pageRows[pageIndex].forEach((row, rowIndex) => {
          const y = tableTop - headerHeight - ((rowIndex + 1) * rowHeight);
          const stripe = rowIndex % 2 === 0 ? rgb(1, 1, 1) : rgb(0.965, 0.98, 0.99);
          x = pageMargin;
          columns.forEach((column, columnIndex) => {
            const priority = priorityColours(row.priorityClass, rgb);
            const fill = columnIndex === 0 ? priority.fill : stripe;
            page.drawRectangle({ x, y, width: column.width, height: rowHeight, color: fill, borderColor: rgb(0.77, 0.84, 0.89), borderWidth: 0.35 });
            drawCellText(page, row[column.key], x, y + 5.1, column.width, columnIndex === 1 || columnIndex === 2 ? bold : regular, 6.35, columnIndex === 0 ? priority.text : rgb(0.09, 0.18, 0.27));
            x += column.width;
          });
        });
      }

      const footer = `OPEN CUSTOMER ORDERS ONLY - BILLED JOBS EXCLUDED   |   OWNER REPORT   |   PAGE ${pageIndex + 1} OF ${pageRows.length}`;
      page.drawText(footer, { x: pageMargin, y: 17, size: 6.3, font: bold, color: rgb(0.24, 0.36, 0.46) });
    }

    pdf.setTitle(`KJPL Daily Customer Status ${dateKey}`);
    pdf.setAuthor("Khushali Jewells Manufacturing ERP");
    pdf.setSubject("Pending customer orders until Bill generation");
    return pdf.save();
  }

  function downloadPdf(bytes, dateKey) {
    const blob = new Blob([bytes], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `KJPL-Daily-Customer-Status-${dateKey}.pdf`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 15000);
  }

  async function generateDueReport(dateKey) {
    if (reportInProgress || !isOwnerSession() || reportWasGenerated(dateKey)) return false;
    reportInProgress = true;
    try {
      const rows = reportRows();
      const bytes = await buildReportPdf(rows, dateKey);
      downloadPdf(bytes, dateKey);
      rememberLocalDownload(dateKey);
      const summary = reportSummary(rows);
      const record = {
        id: `owner-customer-report-${dateKey}`,
        dateKey,
        generatedAt: new Date().toISOString(),
        generatedBy: typeof currentOperatorName === "function" ? currentOperatorName() : "Owner",
        openJobs: summary.jobs,
        openItems: summary.items,
        overdueJobs: summary.overdue,
        appVersion: typeof APP_VERSION === "string" ? APP_VERSION : "",
      };
      state[HISTORY_KEY] = [record, ...reportHistory().filter((entry) => entry?.dateKey !== dateKey)].slice(0, 120);
      if (typeof saveState === "function") {
        saveState({ changedStateKeys: [HISTORY_KEY], skipFineSheetSnapshot: true, context: "Owner Daily Customer Report" });
      }
      console.info(`Daily Customer Status Report downloaded for ${dateKey}.`);
      return true;
    } catch (error) {
      console.error("Daily Customer Status Report could not be downloaded.", error);
      return false;
    } finally {
      reportInProgress = false;
    }
  }

  function nextScheduledTime(now = new Date()) {
    const target = new Date(now);
    target.setHours(REPORT_HOUR, REPORT_MINUTE, 0, 0);
    if (target <= now) target.setDate(target.getDate() + 1);
    return target;
  }

  async function checkOwnerDailyReport() {
    window.clearTimeout(scheduledTimer);
    scheduledTimer = null;
    if (!isOwnerSession()) return;
    const now = new Date();
    const dueDateKey = reportDateDueAt(now);
    if (!reportWasGenerated(dueDateKey)) await generateDueReport(dueDateKey);
    const next = nextScheduledTime(new Date());
    scheduledTimer = window.setTimeout(checkOwnerDailyReport, Math.max(next.getTime() - Date.now(), 1000));
  }

  function startOwnerDailyReportScheduler() {
    window.setTimeout(checkOwnerDailyReport, 1200);
    window.setInterval(checkOwnerDailyReport, CHECK_INTERVAL_MS);
    window.addEventListener("focus", checkOwnerDailyReport);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) checkOwnerDailyReport();
    });
    document.getElementById("login-form")?.addEventListener("submit", () => window.setTimeout(checkOwnerDailyReport, 600));
    document.getElementById("logout")?.addEventListener("click", () => window.clearTimeout(scheduledTimer));
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startOwnerDailyReportScheduler, { once: true });
  } else {
    startOwnerDailyReportScheduler();
  }
}());
