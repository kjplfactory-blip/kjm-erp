(function initializeKjmPerformanceAccelerator() {
  "use strict";

  const SAMPLE_LIMIT = 180;
  const LONG_TASK_MS = 120;
  const SESSION_KEY = "kjm-erp-performance-v813";
  const THUMBNAIL_PREFIX = "design-thumb-v813-";
  const samples = [];
  const thumbnailPromises = new Map();
  let persistTimer = 0;
  let cloudRenderTimer = 0;
  let cloudRenderFrame = 0;
  let backgroundTimer = 0;
  let backgroundIdleHandle = 0;
  const cloudRenderKeys = new Set();

  function now() {
    return globalThis.performance?.now?.() ?? Date.now();
  }

  function persistSummary() {
    persistTimer = 0;
    try {
      const groups = new Map();
      samples.forEach((sample) => {
        if (!groups.has(sample.operation)) groups.set(sample.operation, []);
        groups.get(sample.operation).push(sample.duration);
      });
      const summary = [...groups.entries()].map(([operation, durations]) => ({
        operation,
        count: durations.length,
        averageMs: Math.round(durations.reduce((total, value) => total + value, 0) / durations.length),
        maximumMs: Math.round(Math.max(...durations)),
      })).sort((left, right) => right.maximumMs - left.maximumMs);
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({
        build: globalThis.__KJM_ERP_BUILD__ || 813,
        recordedAt: new Date().toISOString(),
        summary,
      }));
    } catch (error) {
      // Diagnostics must never interrupt an ERP operation.
    }
  }

  function record(operation, duration, detail) {
    const elapsed = Math.max(0, Number(duration || 0));
    samples.push({
      operation: String(operation || "operation"),
      duration: elapsed,
      at: Date.now(),
      detail: detail || {},
    });
    if (samples.length > SAMPLE_LIMIT) samples.splice(0, samples.length - SAMPLE_LIMIT);
    if (elapsed >= LONG_TASK_MS && operation !== "browser-long-task") {
      console.warn(`[ERP performance] ${operation} took ${Math.round(elapsed)} ms.`, detail || {});
    }
    clearTimeout(persistTimer);
    persistTimer = setTimeout(persistSummary, 1200);
  }

  function measure(operation, callback, detail) {
    const startedAt = now();
    try {
      return callback();
    } finally {
      record(operation, now() - startedAt, detail);
    }
  }

  function scheduleBackground(changedKeys, callback) {
    clearTimeout(backgroundTimer);
    if (backgroundIdleHandle && typeof cancelIdleCallback === "function") cancelIdleCallback(backgroundIdleHandle);
    backgroundIdleHandle = 0;
    const keys = [...new Set(changedKeys || [])];
    backgroundTimer = setTimeout(() => {
      const run = () => {
        backgroundIdleHandle = 0;
        if (document.hidden || typeof callback !== "function") return;
        const startedAt = now();
        try {
          callback(keys);
        } catch (error) {
          console.warn("[ERP performance] Background calculation was skipped safely.", error);
        } finally {
          record("background-precompute", now() - startedAt, { changedKeys: keys.slice(0, 12) });
        }
      };
      if (typeof requestIdleCallback === "function") backgroundIdleHandle = requestIdleCallback(run, { timeout: 5000 });
      else setTimeout(run, 0);
    }, 900);
  }

  function scheduleCloudRender(changedKeys, callbacks) {
    (changedKeys || []).forEach((key) => cloudRenderKeys.add(key));
    clearTimeout(cloudRenderTimer);
    if (cloudRenderFrame) cancelAnimationFrame(cloudRenderFrame);
    cloudRenderTimer = setTimeout(() => {
      cloudRenderTimer = 0;
      cloudRenderFrame = requestAnimationFrame(() => {
        cloudRenderFrame = 0;
        const keys = new Set(cloudRenderKeys);
        cloudRenderKeys.clear();
        const relevant = callbacks?.affectsView?.(keys) !== false;
        if (relevant) callbacks?.render?.();
        else callbacks?.renderCloudState?.();
        scheduleBackground(keys, callbacks?.precompute);
      });
    }, 80);
  }

  function thumbnailDataUrl(imageData) {
    return new Promise((resolve) => {
      if (!imageData) {
        resolve("");
        return;
      }
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = 240;
        canvas.height = 360;
        const context = canvas.getContext("2d", { alpha: false });
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        const scale = Math.min(canvas.width / image.width, canvas.height / image.height);
        const width = Math.max(1, Math.round(image.width * scale));
        const height = Math.max(1, Math.round(image.height * scale));
        context.drawImage(image, Math.round((canvas.width - width) / 2), Math.round((canvas.height - height) / 2), width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.66));
      };
      image.onerror = () => resolve("");
      image.src = imageData;
    });
  }

  async function getDesignThumbnail(designId) {
    const id = String(designId || "");
    if (!id || typeof globalThis.getDesignImage !== "function") return "";
    if (thumbnailPromises.has(id)) return thumbnailPromises.get(id);
    const promise = (async () => {
      const thumbnailKey = `${THUMBNAIL_PREFIX}${id}`;
      const savedThumbnail = typeof globalThis.getDesignImageLocal === "function"
        ? await globalThis.getDesignImageLocal(thumbnailKey).catch(() => "")
        : "";
      if (savedThumbnail) return savedThumbnail;
      const fullImage = await globalThis.getDesignImage(id).catch(() => "");
      if (!fullImage) return "";
      const create = async () => {
        const thumbnail = await thumbnailDataUrl(fullImage);
        if (thumbnail && typeof globalThis.saveDesignImageLocal === "function") {
          await globalThis.saveDesignImageLocal(thumbnailKey, thumbnail).catch(() => {});
        }
      };
      if (typeof requestIdleCallback === "function") requestIdleCallback(create, { timeout: 8000 });
      else setTimeout(create, 250);
      return fullImage;
    })().finally(() => thumbnailPromises.delete(id));
    thumbnailPromises.set(id, promise);
    return promise;
  }

  function initializeLongTaskObserver() {
    if (typeof PerformanceObserver !== "function") return;
    try {
      const observer = new PerformanceObserver((list) => {
        list.getEntries().forEach((entry) => {
          if (entry.duration >= LONG_TASK_MS) record("browser-long-task", entry.duration, { startTime: Math.round(entry.startTime) });
        });
      });
      observer.observe({ type: "longtask", buffered: true });
    } catch (error) {
      // Long-task reporting is unavailable in some browsers.
    }
  }

  globalThis.KJMPerformanceAcceleratorV813 = {
    measure,
    record,
    scheduleBackground,
    scheduleCloudRender,
    getDesignThumbnail,
    diagnostics: () => samples.map((sample) => ({ ...sample })),
    clearDiagnostics: () => {
      samples.length = 0;
      try { sessionStorage.removeItem(SESSION_KEY); } catch (error) {}
    },
  };

  initializeLongTaskObserver();
})();
