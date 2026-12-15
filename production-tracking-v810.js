(() => {
  "use strict";

  const TARGET_DAYS = 7;
  const TRACKING_VERSION = 1;

  function localIsoDate(date = new Date()) {
    const parsed = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(parsed.getTime())) return "";
    return new Date(parsed.getTime() - parsed.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  function isoDate(value = "") {
    const text = String(value || "").trim();
    if (!text) return "";
    const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    const indianMatch = text.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
    if (indianMatch) {
      return `${indianMatch[3]}-${String(indianMatch[2]).padStart(2, "0")}-${String(indianMatch[1]).padStart(2, "0")}`;
    }
    const parsed = new Date(text);
    return Number.isNaN(parsed.getTime()) ? "" : localIsoDate(parsed);
  }

  function dateLabel(value = "") {
    const dateKey = isoDate(value);
    if (!dateKey) return "-";
    return new Date(`${dateKey}T00:00:00`).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }

  function addCalendarDays(value = "", days = 0) {
    const dateKey = isoDate(value);
    if (!dateKey) return "";
    const parsed = new Date(`${dateKey}T00:00:00`);
    parsed.setDate(parsed.getDate() + Number(days || 0));
    return localIsoDate(parsed);
  }

  function orderReceivedDate(order = {}) {
    return isoDate(order.orderReceivedDate || order.createdAt || order.orderDate);
  }

  function startTracking(lot = {}, orders = [], grossIssuedWeight = 0, startedAt = new Date()) {
    if (!lot?.id) return lot;
    const startedDate = startedAt instanceof Date ? startedAt : new Date(startedAt);
    const safeStartedDate = Number.isNaN(startedDate.getTime()) ? new Date() : startedDate;
    const startDate = localIsoDate(safeStartedDate);
    lot.productionTrackingVersion = TRACKING_VERSION;
    lot.productionTrackingEventId = lot.id;
    lot.productionTrackingStartedAt = safeStartedDate.toISOString();
    lot.productionStartDate = startDate;
    lot.productionTargetDate = addCalendarDays(startDate, TARGET_DAYS);
    lot.productionTrackingIssuedWeight = Number(weight3(grossIssuedWeight));
    lot.productionTrackingOrderReceivedDate = (orders || [])
      .map(orderReceivedDate)
      .filter(Boolean)
      .sort()[0] || "";
    return lot;
  }

  function trackingLots(orders = [], providedLots = null) {
    const candidates = Array.isArray(providedLots)
      ? providedLots
      : (orders || []).flatMap((order) => lotsForOrder(order));
    const uniqueLots = new Map();
    candidates.forEach((lot) => {
      if (!lot?.id || lot.mergedIntoLotId || lot.status === "Merged") return;
      uniqueLots.set(lot.id, lot);
    });
    return [...uniqueLots.values()];
  }

  function summary(orders = [], providedLots = null) {
    const sourceOrders = Array.isArray(orders) ? orders.filter(Boolean) : [];
    const receivedDate = sourceOrders.map(orderReceivedDate).filter(Boolean).sort()[0] || "";
    const allLots = trackingLots(sourceOrders, providedLots);
    const events = new Map();
    allLots.forEach((lot) => {
      if (Number(lot.productionTrackingVersion || 0) < TRACKING_VERSION) return;
      const eventKey = lot.productionTrackingEventId || lot.id;
      const saved = events.get(eventKey);
      const lotTime = new Date(lot.productionTrackingStartedAt || lot.createdAt || 0).getTime() || 0;
      const savedTime = saved ? new Date(saved.productionTrackingStartedAt || saved.createdAt || 0).getTime() || 0 : -1;
      if (!saved || lotTime < savedTime) events.set(eventKey, lot);
    });
    const trackedLots = [...events.values()].sort((left, right) =>
      (new Date(left.productionTrackingStartedAt || left.createdAt || 0).getTime() || 0)
      - (new Date(right.productionTrackingStartedAt || right.createdAt || 0).getTime() || 0)
    );
    const firstLot = trackedLots[0] || null;
    const startDate = isoDate(firstLot?.productionStartDate || firstLot?.productionTrackingStartedAt);
    const targetDate = isoDate(firstLot?.productionTargetDate) || addCalendarDays(startDate, TARGET_DAYS);
    const issuedWeight = Number(weight3(trackedLots.reduce((total, lot) =>
      total + Number(lot.grossIssuedWeight ?? lot.productionTrackingIssuedWeight ?? lot.issuedWeight ?? 0), 0)));
    const completed = sourceOrders.length > 0 && sourceOrders.every(isCompletedOrder);
    return {
      orderReceivedDate: receivedDate,
      productionStartDate: startDate,
      productionTargetDate: targetDate,
      issuedWeight,
      completed,
      remainingDays: targetDate ? daysRemaining(targetDate) : null,
      started: Boolean(firstLot),
      hasUntrackedIssue: !firstLot && allLots.some((lot) => lot.issueDate || Number(lot.grossIssuedWeight || lot.issuedWeight || 0) > 0),
    };
  }

  function statusText(tracking = {}) {
    if (!tracking.started) return tracking.hasUntrackedIssue ? "Existing Gold Issue" : "Gold Not Issued";
    if (tracking.completed) return `Completed / Target ${dateLabel(tracking.productionTargetDate)}`;
    if (tracking.remainingDays === null) return "7-Day Target Pending";
    if (tracking.remainingDays < 0) {
      const overdueDays = Math.abs(tracking.remainingDays);
      return `${overdueDays} day${overdueDays === 1 ? "" : "s"} overdue`;
    }
    if (tracking.remainingDays === 0) return "Production due today";
    return `${tracking.remainingDays} day${tracking.remainingDays === 1 ? "" : "s"} remaining`;
  }

  function badgeHtml(orders = []) {
    const tracking = summary(orders);
    if (tracking.hasUntrackedIssue && !tracking.started) return "";
    const statusClass = !tracking.started
      ? "waiting"
      : tracking.completed
        ? "complete"
        : tracking.remainingDays !== null && tracking.remainingDays < 0
          ? "overdue"
          : tracking.remainingDays === 0
            ? "due-today"
            : "active";
    const title = tracking.started
      ? `Gold Issue ${dateLabel(tracking.productionStartDate)} / ${gram(tracking.issuedWeight)} / Target ${dateLabel(tracking.productionTargetDate)}`
      : `Order received ${dateLabel(tracking.orderReceivedDate)} / Gold not issued`;
    return `<span class="job-badge production-target ${statusClass}" title="${escapeHtml(title)}">${escapeHtml(statusText(tracking))}</span>`;
  }

  function statusCardsHtml(tracking = {}) {
    const receivedCard = `
      <article class="order-current-card">
        <span>Order Received</span>
        <strong>${escapeHtml(dateLabel(tracking.orderReceivedDate))}</strong>
        <small>Job Card creation date</small>
      </article>`;
    if (!tracking.started) return receivedCard;
    return `${receivedCard}
      <article class="order-current-card">
        <span>Gold Issue</span>
        <strong>${escapeHtml(dateLabel(tracking.productionStartDate))}</strong>
        <small>${gram(tracking.issuedWeight)} GW issued</small>
      </article>
      <article class="order-current-card production-target-card ${tracking.completed ? "complete" : tracking.remainingDays < 0 ? "overdue" : "active"}">
        <span>7-Day Production Target</span>
        <strong>${escapeHtml(dateLabel(tracking.productionTargetDate))}</strong>
        <small>${escapeHtml(statusText(tracking))}</small>
      </article>`;
  }

  window.__KJM_PRODUCTION_TRACKING_BUILD__ = 810;
  window.productionLocalIsoDate = localIsoDate;
  window.productionDateLabel = dateLabel;
  window.jobOrderReceivedDate = orderReceivedDate;
  window.startGoldIssueProductionTracking = startTracking;
  window.jobProductionTrackingSummary = summary;
  window.productionTargetStatusText = statusText;
  window.productionTargetBadgeHtml = badgeHtml;
  window.productionTrackingStatusCardsHtml = statusCardsHtml;
})();
