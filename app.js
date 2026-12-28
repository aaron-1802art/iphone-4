/* CAMERA 01 — Single Signature Camera Controller
 * Physical camera -> adaptive GPU pipeline -> live viewfinder -> photo/video export.
 */
(() => {
  "use strict";

  const { SignatureCameraEngine } = window.Camera01Engine;

  // DOM References
  const stage = document.getElementById("stage");
  const videoEl = document.getElementById("cameraVideo");
  const sensorCanvas = document.getElementById("sensorCanvas");
  const viewfinder = document.getElementById("viewfinder");
  const formatFrame = document.getElementById("formatFrame");
  const cropVeilTop = document.getElementById("cropVeilTop");
  const cropVeilBottom = document.getElementById("cropVeilBottom");
  const cropOutline = document.getElementById("cropOutline");
  const horizonLevel = document.getElementById("horizonLevel");
  const levelBar = document.getElementById("levelBar");
  const timerCountdown = document.getElementById("timerCountdown");
  const modeThumb = document.getElementById("modeThumb");
  const cameraStatus = document.getElementById("cameraStatus");
  const cameraStatusMsg = document.getElementById("cameraStatusMsg");
  const cameraRetryBtn = document.getElementById("cameraRetryBtn");
  const shutterBlink = document.getElementById("shutterBlink");
  const screenFlash = document.getElementById("screenFlash");
  const focusControl = document.getElementById("focusControl");
  const expLineTop = document.getElementById("expLineTop");
  const expLineBottom = document.getElementById("expLineBottom");
  const exposureSun = document.getElementById("exposureSun");
  const exposureReadout = document.getElementById("exposureReadout");
  const aeafLockPill = document.getElementById("aeafLockPill");
  const evResetPill = document.getElementById("evResetPill");
  const zoomPillsWrap = document.getElementById("zoomPills");
  const zoomPills = Array.from(document.querySelectorAll(".zoom-pill"));
  const zoomBadge = document.getElementById("zoomBadge");

  const flashBtn = document.getElementById("flashBtn");
  const flashSlash = document.getElementById("flashSlash");
  const flashMiniBadge = document.getElementById("flashMiniBadge");
  const liveBtn = document.getElementById("liveBtn");
  const liveSlash = document.getElementById("liveSlash");
  const nightBtn = document.getElementById("nightBtn");
  const nightAutoMark = document.getElementById("nightAutoMark");
  const nightSlash = document.getElementById("nightSlash");
  const resBtn = document.getElementById("resBtn");
  const topResLabel = document.getElementById("topResLabel");
  const topResSub = document.getElementById("topResSub");
  const micBtn = document.getElementById("micBtn");
  const micSlash = document.getElementById("micSlash");
  const switchBtn = document.getElementById("switchBtn");
  const depthQuickBtn = document.getElementById("depthQuickBtn");
  const menuGridBtn = document.getElementById("menuGridBtn");
  const timerWrap = document.getElementById("timerWrap");
  const timerText = document.getElementById("timerText");

  const zoomBtn0 = document.getElementById("zoomBtn0");
  const zoomBtn1 = document.getElementById("zoomBtn1");
  const zoomBtn2 = document.getElementById("zoomBtn2");

  // Liquid Glass Control Sheet
  const sheetBackdrop = document.getElementById("sheetBackdrop");
  const controlSheet = document.getElementById("controlSheet");
  const sheetGrabber = document.getElementById("sheetGrabber");
  const sheetFlashBtn = document.getElementById("sheetFlashBtn");
  const sheetFlashSlash = document.getElementById("sheetFlashSlash");
  const sheetFlashLabel = document.getElementById("sheetFlashLabel");
  const sheetLiveBtn = document.getElementById("sheetLiveBtn");
  const sheetLiveSlash = document.getElementById("sheetLiveSlash");
  const sheetLiveLabel = document.getElementById("sheetLiveLabel");
  const sheetAspectBtn = document.getElementById("sheetAspectBtn");
  const sheetAspectText = document.getElementById("sheetAspectText");
  const sheetAspectLabel = document.getElementById("sheetAspectLabel");
  const sheetTimerBtn = document.getElementById("sheetTimerBtn");
  const sheetTimerSlash = document.getElementById("sheetTimerSlash");
  const sheetTimerLabel = document.getElementById("sheetTimerLabel");
  const sheetExposureBtn = document.getElementById("sheetExposureBtn");
  const sheetExposureGlyph = document.getElementById("sheetExposureGlyph");
  const sheetExposureLabel = document.getElementById("sheetExposureLabel");
  const sheetStylesBtn = document.getElementById("sheetStylesBtn");
  const sheetStylesLabel = document.getElementById("sheetStylesLabel");
  const sheetFilterBtn = document.getElementById("sheetFilterBtn");
  const sheetFilterLabel = document.getElementById("sheetFilterLabel");
  const sheetDepthBtn = document.getElementById("sheetDepthBtn");
  const sheetDepthSlash = document.getElementById("sheetDepthSlash");
  const sheetDepthLabel = document.getElementById("sheetDepthLabel");
  const sheetNightBtn = document.getElementById("sheetNightBtn");
  const sheetNightAutoMark = document.getElementById("sheetNightAutoMark");
  const sheetNightSlash = document.getElementById("sheetNightSlash");
  const sheetNightLabel = document.getElementById("sheetNightLabel");
  const sheetResBtn = document.getElementById("sheetResBtn");
  const sheetResTop = document.getElementById("sheetResTop");
  const sheetResSub = document.getElementById("sheetResSub");
  const sheetResLabel = document.getElementById("sheetResLabel");
  const camTiles = Array.from(document.querySelectorAll(".cam-tile"));

  const modeTrack = document.getElementById("modeTrack");
  const modeItems = Array.from(document.querySelectorAll(".mode-item"));
  const shutterBtn = document.getElementById("shutterBtn");
  const thumbBtn = document.getElementById("thumbBtn");
  const thumbImg = document.getElementById("thumbImg");

  const previewModal = document.getElementById("previewModal");
  const previewImg = document.getElementById("previewImg");
  const previewVideo = document.getElementById("previewVideo");
  const pvDate = document.getElementById("pvDate");
  const pvCarouselWrap = document.getElementById("pvCarouselWrap");
  const galleryStage = document.getElementById("galleryStage");
  const galleryThumbs = document.getElementById("galleryThumbs");
  const deleteMediaBtn = document.getElementById("deleteMediaBtn");
  const downloadLink = document.getElementById("downloadLink");
  const closePreviewBtn = document.getElementById("closePreviewBtn");
  const saveToast = document.getElementById("saveToast");

  // Camera Hardware & Recording State
  const camera = {
    stream: null,
    micStream: null,
    fxStream: null,
    initInFlight: null,
    facingMode: "environment",
    hardwareZoom: false,
    minZoom: 1.0,
    maxZoom: 2.5,
    hwExposureRange: null, // { min, max } if device supports native exposureCompensation
    zoomFactor: 1.0,
    exposureEV: 0.0,       // -2.0 to +2.0 EV (persists across captures until explicitly reset)
    focusX: 0.5,           // normalized (0..1) inside formatFrame
    focusY: 0.5,
    focusStrength: 0.0,    // smooth 0..1 rack transition
    targetFocusStrength: 0.0,
    aeafLocked: false,
    isRecording: false,
    isCapturing: false,
    mediaRecorder: null,
    recordedChunks: [],
    timerInterval: null,
    recStartMs: 0
  };

  // Single Signature GPU Engine
  const previewEngine = new SignatureCameraEngine(sensorCanvas);
  let offscreenPhotoCanvas = null;
  let photoEngine = null;
  let rafId = null;
  let emaFrameMs = 12;
  let adaptiveScale = 1.0;

  // Camera Control State (synced between top row & Liquid Glass control sheet)
  const flashModes = ["auto", "on", "off"];
  let flashIdx = 0;
  let liveEnabled = false;
  let liveRecordingActive = false;
  const timerOptions = [0, 3, 10];
  let timerIdx = 0;
  let timerCountdownId = null;
  let isCountingDown = false;
  const styleOptions = [
    { name: "STYLES", idx: 0.0, toast: "Style: CCD Signature" },
    { name: "WARM", idx: 1.0, toast: "Style: Golden Amber" },
    { name: "NATURAL", idx: 2.0, toast: "Style: Clean Natural" }
  ];
  let styleIdx = 0;
  const camOptions = [
    { idx: 0.0, tag: "dclassic", toast: "D classic • Signature CCD" },
    { idx: 1.0, tag: "grdr",     toast: "GRD R • 9031K Moody Night" },
    { idx: 2.0, tag: "s67",      toast: "S 67 • Daily Retro Film" },
    { idx: 3.0, tag: "hoga",     toast: "HOGA • Evening Bulb Glow" },
    { idx: 4.0, tag: "nt16",     toast: "NT16 • Blue Hour Contrast" },
    { idx: 5.0, tag: "fxnr",     toast: "FXN R • Universal Editorial" },
    { idx: 6.0, tag: "fqsr",     toast: "FQS R • Sunny 35mm Film" },
    { idx: 7.0, tag: "ccdr",     toast: "CCD R • Milky Skin Vibes" },
    { idx: 8.0, tag: "ct2f",     toast: "CT2F • Teal & Amber Cinema" }
  ];
  let camIdx = 0;
  try {
    const saved = parseInt(localStorage.getItem("camera01_cam_idx"), 10);
    if (!Number.isNaN(saved) && saved >= 0 && saved < camOptions.length) camIdx = saved;
  } catch { /* ignore storage errors */ }

  const filterOptions = [
    { name: "FILTER", idx: 0.0, toast: "Filter: Off" },
    { name: "VISTA", idx: 4.0, toast: "Filter: Teal Cinema (Vista)" },
    { name: "MONO", idx: 1.0, toast: "Filter: Silver Mono" },
    { name: "COOL", idx: 2.0, toast: "Filter: Cool Dusk" },
    { name: "FADE", idx: 3.0, toast: "Filter: Faded Film" }
  ];
  let filterIdx = 0;
  const depthOptions = [
    { name: "DEPTH", val: 0.0, toast: "Depth: Off" },
    { name: "ƒ 2.8", val: 0.55, toast: "Depth: Subtle ƒ/2.8" },
    { name: "ƒ 1.4", val: 1.0, toast: "Depth: Strong ƒ/1.4" }
  ];
  let depthIdx = 0;
  const nightOptions = [
    { mode: "auto", boost: 0.45, label: "NIGHT MODE", toast: "Night Mode: Auto" },
    { mode: "on", boost: 1.0, label: "NIGHT ON", toast: "Night Mode: On" },
    { mode: "off", boost: 0.0, label: "NIGHT OFF", toast: "Night Mode: Off" }
  ];
  let nightIdx = 0;
  const resOptions = [
    { top: "JPEG", sub: "48", maxDim: 3840, quality: 0.94, toast: "JPEG 48 (Max native res)" },
    { top: "JPEG", sub: "24", maxDim: 2560, quality: 0.90, toast: "JPEG 24 (Balanced)" },
    { top: "JPEG", sub: "12", maxDim: 1920, quality: 0.86, toast: "JPEG 12 (Compact)" }
  ];
  let resIdx = 0;
  let sheetOpen = false;
  let micEnabled = false;
  let currentMode = "photo";
  let currentFormat = "square"; // "square" (1:1) | "cinema" (2.39:1)
  let galleryItems = []; // newest first: [{ id, type, blob, url, thumbUrl, ext, mime, formatTag, createdAt }]
  let galleryIndex = 0;
  let carouselPos = 0; // continuous floating-point index for silky 3D cylinder scrubbing
  let carouselDragging = false;
  let carouselRaf = null;
  let carouselCardEls = [];
  let toastTimeout = null;
  let stabX = 0;
  let stabY = 0;
  let targetStabX = 0;
  let targetStabY = 0;
  let gyroActive = false;
  let focusDimTimeout = null;
  let focusHideTimeout = null;
  let longPressTimeout = null;
  let longPressFired = false;
  let focusActive = false;
  let lastTapMs = 0;
  let isDraggingExposure = false;
  let dragStartY = 0;
  let dragStartX = 0;
  let dragStartEV = 0;
  let dragAxisLocked = null; // "v" | "h" | null
  let didDragMove = false;
  let zoomTimeout = null;
  let pinchStartDist = 0;
  let pinchStartZoom = 1.0;

  // Persistent In-App Gallery (IndexedDB)
  const DB_NAME = "camera01_gallery_db";
  const STORE_NAME = "media";
  let dbPromise = null;

  function openGalleryDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      if (!window.indexedDB) {
        resolve(null);
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
    return dbPromise;
  }

  async function dbPutItem(record) {
    const db = await openGalleryDB();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async function dbDeleteItem(id) {
    const db = await openGalleryDB();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async function loadGalleryFromDB() {
    const db = await openGalleryDB();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => {
          const rows = Array.isArray(req.result) ? req.result : [];
          rows.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
          galleryItems = rows.map((r) => ({
            ...r,
            url: r.blob ? URL.createObjectURL(r.blob) : ""
          }));
          updateThumbnailFromGallery();
          resolve();
        };
        req.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  function updateThumbnailFromGallery() {
    if (galleryItems.length > 0 && galleryItems[0].thumbUrl) {
      thumbImg.src = galleryItems[0].thumbUrl;
    } else if (galleryItems.length > 0 && galleryItems[0].type === "photo") {
      thumbImg.src = galleryItems[0].url;
    } else {
      thumbImg.removeAttribute("src");
    }
  }

  function showToast(msg) {
    saveToast.textContent = msg;
    saveToast.classList.add("visible");
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => saveToast.classList.remove("visible"), 1900);
  }

  // Subtle gyro micro-stabilization (zero permission popup; active wherever devicemotion fires)
  window.addEventListener("devicemotion", (e) => {
    const rr = e.rotationRate;
    if (!rr || (rr.alpha === null && rr.beta === null)) return;
    gyroActive = true;
    const rx = (rr.beta || 0) * 0.00018;
    const ry = (rr.alpha || 0) * 0.00018;
    targetStabX = Math.max(-0.018, Math.min(0.018, targetStabX * 0.86 - ry));
    targetStabY = Math.max(-0.018, Math.min(0.018, targetStabY * 0.86 - rx));
  }, { passive: true });

  function haptic(ms = 10) {
    if (navigator.vibrate) navigator.vibrate(ms);
  }

  function showNotice(msg) {
    cameraStatusMsg.textContent = msg;
    cameraStatus.classList.remove("hidden");
  }

  function hideNotice() {
    cameraStatus.classList.add("hidden");
  }

  function stopTracks(stream) {
    if (!stream) return;
    stream.getTracks().forEach((t) => {
      try { t.stop(); } catch { /* noop */ }
    });
  }

  function ensurePhotoEngine() {
    if (!offscreenPhotoCanvas) {
      offscreenPhotoCanvas = document.createElement("canvas");
    }
    if (!photoEngine || !photoEngine.supported) {
      photoEngine = new SignatureCameraEngine(offscreenPhotoCanvas);
    }
    return photoEngine;
  }

  // Exact aspect ratio for each format (width / height)
  function getFormatTargetAspect() {
    return currentFormat === "cinema" ? 2.39 : 1.0;
  }

  // Compute exact cropped (outW, outH) inside (srcW, srcH) matching the chosen format
  function computeFormatOutput(srcW, srcH) {
    const targetAspect = getFormatTargetAspect();
    const srcAspect = srcW / Math.max(srcH, 1);
    let outW = srcW;
    let outH = srcH;
    if (srcAspect > targetAspect) {
      outW = Math.round(srcH * targetAspect);
    } else {
      outH = Math.round(srcW / targetAspect);
    }
    // Keep even dimensions for H.264/MP4 video encoders
    outW = Math.max(2, outW - (outW % 2));
    outH = Math.max(2, outH - (outH % 2));
    return { outW, outH };
  }

  // Full-bleed edge-to-edge camera with translucent sliding crop veils framing 1:1 or 2.39:1
  function updateFormatFrameLayout() {
    const vfRect = viewfinder.getBoundingClientRect();
    if (vfRect.width <= 0 || vfRect.height <= 0) return;

    formatFrame.style.width = "100%";
    formatFrame.style.height = "100%";

    const targetAspect = getFormatTargetAspect();
    const boxH = Math.min(vfRect.height, vfRect.width / targetAspect);
    const veilH = Math.max(0, (vfRect.height - boxH) / 2);

    cropVeilTop.style.height = `${veilH}px`;
    cropVeilBottom.style.height = `${veilH}px`;
    cropOutline.style.top = `${veilH}px`;
    cropOutline.style.height = `${boxH}px`;
    cropOutline.style.opacity = veilH > 4 ? "1" : "0";
    syncSlidingThumbs();
  }

  // Smooth Apple-style sliding glass indicator pills for VIDEO|PHOTO and 1:1|CINE
  function positionSlidingThumb(thumbEl, activeBtn) {
    if (!thumbEl || !activeBtn) return;
    thumbEl.style.width = `${activeBtn.offsetWidth}px`;
    thumbEl.style.transform = `translateX(${activeBtn.offsetLeft - (thumbEl.offsetLeft || 0)}px)`;
  }

  function syncSlidingThumbs() {
    const activeMode = modeItems.find((b) => b.dataset.mode === currentMode);
    if (activeMode) positionSlidingThumb(modeThumb, activeMode);
  }

  function syncAllControlUI() {
    // Flash
    const fm = flashModes[flashIdx];
    const flashOn = fm === "on";
    const flashOff = fm === "off";
    flashBtn.classList.toggle("is-yellow", flashOn);
    flashBtn.classList.toggle("is-off", flashOff);
    flashSlash.setAttribute("opacity", flashOff ? "1" : "0");
    flashMiniBadge.classList.toggle("visible", fm === "auto");
    sheetFlashBtn.classList.toggle("is-yellow", flashOn);
    sheetFlashSlash.setAttribute("opacity", flashOff ? "1" : "0");
    sheetFlashLabel.textContent = fm === "auto" ? "FLASH" : (flashOn ? "FLASH ON" : "FLASH OFF");
    sheetFlashLabel.classList.toggle("is-yellow", flashOn);

    // Live
    liveBtn.classList.toggle("is-yellow", liveEnabled);
    liveBtn.classList.toggle("is-off", !liveEnabled);
    liveSlash.setAttribute("opacity", liveEnabled ? "0" : "1");
    sheetLiveBtn.classList.toggle("is-yellow", liveEnabled);
    sheetLiveSlash.setAttribute("opacity", liveEnabled ? "0" : "1");
    sheetLiveLabel.textContent = liveEnabled ? "LIVE ON" : "LIVE";
    sheetLiveLabel.classList.toggle("is-yellow", liveEnabled);

    // Aspect (1:1 / CINE)
    const isCine = currentFormat === "cinema";
    sheetAspectText.textContent = isCine ? "2.39" : "1:1";
    sheetAspectLabel.textContent = isCine ? "CINE" : "ASPECT";
    sheetAspectBtn.classList.add("is-yellow");
    sheetAspectLabel.classList.toggle("is-yellow", isCine);

    // Timer
    const tSec = timerOptions[timerIdx];
    sheetTimerBtn.classList.toggle("is-yellow", tSec > 0);
    sheetTimerSlash.setAttribute("opacity", tSec > 0 ? "0" : "1");
    sheetTimerLabel.textContent = tSec > 0 ? `${tSec}S TIMER` : "TIMER";
    sheetTimerLabel.classList.toggle("is-yellow", tSec > 0);

    // Exposure
    const hasEV = Math.abs(camera.exposureEV) >= 0.05;
    sheetExposureBtn.classList.toggle("is-yellow", hasEV);
    sheetExposureGlyph.textContent = hasEV
      ? `${camera.exposureEV > 0 ? "+" : ""}${camera.exposureEV.toFixed(1)}`
      : "±";
    sheetExposureGlyph.style.fontSize = hasEV ? "18px" : "27px";
    sheetExposureLabel.classList.toggle("is-yellow", hasEV);

    // Styles
    const st = styleOptions[styleIdx];
    sheetStylesBtn.classList.toggle("is-yellow", styleIdx !== 0);
    sheetStylesLabel.textContent = st.name;
    sheetStylesLabel.classList.toggle("is-yellow", styleIdx !== 0);

    // Filter
    const fl = filterOptions[filterIdx];
    sheetFilterBtn.classList.toggle("is-yellow", filterIdx !== 0);
    sheetFilterLabel.textContent = fl.name;
    sheetFilterLabel.classList.toggle("is-yellow", filterIdx !== 0);

    // Depth (ƒ)
    const dp = depthOptions[depthIdx];
    const dpOn = dp.val > 0;
    depthQuickBtn.classList.toggle("is-yellow", dpOn);
    sheetDepthBtn.classList.toggle("is-yellow", dpOn);
    sheetDepthSlash.setAttribute("opacity", dpOn ? "0" : "1");
    sheetDepthLabel.textContent = dp.name;
    sheetDepthLabel.classList.toggle("is-yellow", dpOn);

    // Night Mode
    const nm = nightOptions[nightIdx];
    nightBtn.classList.toggle("is-yellow", nm.mode === "on");
    nightBtn.classList.toggle("is-off", nm.mode === "off");
    nightAutoMark.setAttribute("opacity", nm.mode === "auto" ? "1" : "0");
    nightSlash.setAttribute("opacity", nm.mode === "off" ? "1" : "0");
    sheetNightBtn.classList.toggle("is-yellow", nm.mode === "on");
    sheetNightAutoMark.setAttribute("opacity", nm.mode === "auto" ? "1" : "0");
    sheetNightSlash.setAttribute("opacity", nm.mode === "off" ? "1" : "0");
    sheetNightLabel.textContent = nm.label;
    sheetNightLabel.classList.toggle("is-yellow", nm.mode === "on");

    // Resolution
    const rs = resOptions[resIdx];
    topResLabel.textContent = rs.top;
    topResSub.textContent = rs.sub;
    sheetResTop.textContent = rs.top;
    sheetResSub.textContent = rs.sub;
    resBtn.classList.toggle("is-yellow", resIdx !== 0);
    sheetResBtn.classList.toggle("is-yellow", resIdx !== 0);
    sheetResLabel.classList.toggle("is-yellow", resIdx !== 0);
  }

  function updateZoomPillOptions() {
    if (camera.hardwareZoom && camera.minZoom < 0.9) {
      zoomBtn0.dataset.zoom = String(Math.max(0.5, Number(camera.minZoom.toFixed(1))));
      zoomBtn0.textContent = ".5";
      zoomBtn1.dataset.zoom = "1";
      zoomBtn1.textContent = "1x";
      zoomBtn2.dataset.zoom = "2";
      zoomBtn2.textContent = "2";
    } else {
      zoomBtn0.dataset.zoom = "1";
      zoomBtn0.textContent = "1x";
      zoomBtn1.dataset.zoom = "1.5";
      zoomBtn1.textContent = "1.5";
      zoomBtn2.dataset.zoom = "2";
      zoomBtn2.textContent = "2";
    }
    syncZoomPills();
  }

  function openControlSheet() {
    if (camera.isRecording) return;
    haptic(8);
    sheetOpen = true;
    stage.classList.add("sheet-open");
    menuGridBtn.classList.add("is-active");
    menuGridBtn.setAttribute("aria-expanded", "true");
    sheetBackdrop.hidden = false;
    controlSheet.hidden = false;
    controlSheet.style.transform = "";
    requestAnimationFrame(() => {
      sheetBackdrop.classList.add("is-open");
      controlSheet.classList.add("is-open");
    });
  }

  function closeControlSheet() {
    if (!sheetOpen) return;
    sheetOpen = false;
    stage.classList.remove("sheet-open");
    menuGridBtn.classList.remove("is-active");
    menuGridBtn.setAttribute("aria-expanded", "false");
    sheetBackdrop.classList.remove("is-open");
    controlSheet.classList.remove("is-open", "is-dragging");
    controlSheet.style.transform = "";
    setTimeout(() => {
      if (!sheetOpen) {
        controlSheet.hidden = true;
        sheetBackdrop.hidden = true;
      }
    }, 360);
  }

  // Real horizon level via deviceorientation (hides cleanly when unsupported)
  window.addEventListener("deviceorientation", (e) => {
    if (e.gamma === null || typeof e.gamma !== "number") return;
    const clamped = Math.max(-28, Math.min(28, e.gamma));
    const isLevel = Math.abs(e.gamma) <= 1.4;
    horizonLevel.classList.add("visible");
    horizonLevel.classList.toggle("is-level", isLevel);
    levelBar.style.transform = `rotate(${(-clamped).toFixed(1)}deg)`;
  }, { passive: true });

  // Offscreen exact-aspect canvas used only while recording video (zero black bars or veil baked in!)
  let recordCropCanvas = null;
  let recordCropCtx = null;

  function drawCroppedRecordFrame() {
    if (!recordCropCanvas || !recordCropCtx || sensorCanvas.width <= 0) return;
    const sw = sensorCanvas.width;
    const sh = sensorCanvas.height;
    const { outW, outH } = computeFormatOutput(sw, sh);
    if (recordCropCanvas.width !== outW || recordCropCanvas.height !== outH) {
      recordCropCanvas.width = outW;
      recordCropCanvas.height = outH;
    }
    const sx = Math.floor((sw - outW) / 2);
    const sy = Math.floor((sh - outH) / 2);
    recordCropCtx.drawImage(sensorCanvas, sx, sy, outW, outH, 0, 0, outW, outH);
  }

  // Full-bleed live preview resolution (matches entire viewfinder cleanly with zero black strips)
  function computePreviewSize() {
    const vfRect = viewfinder.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const maxW = window.innerWidth <= 600 ? 1080 : 1280;
    const baseW = Math.min(maxW, Math.round(vfRect.width * dpr));
    let w = Math.max(480, Math.round(baseW * adaptiveScale));
    const aspect = vfRect.height / Math.max(vfRect.width, 1);
    let h = Math.max(480, Math.round(w * aspect));
    w -= w % 2;
    h -= h % 2;
    return { w, h };
  }

  function renderLoop(ts) {
    rafId = requestAnimationFrame(renderLoop);
    if (!previewEngine.supported) return;
    if (!camera.stream || videoEl.readyState < 2 || videoEl.videoWidth === 0) return;

    const t0 = performance.now();
    const { w, h } = computePreviewSize();

    if (gyroActive) {
      stabX += (targetStabX - stabX) * 0.18;
      stabY += (targetStabY - stabY) * 0.18;
      targetStabX *= 0.90;
      targetStabY *= 0.90;
    }

    // Smooth optical focus rack interpolation (blends depth control & tap-to-focus)
    const desiredDepth = Math.max(camera.targetFocusStrength, depthOptions[depthIdx].val);
    camera.focusStrength += (desiredDepth - camera.focusStrength) * 0.16;

    previewEngine.render(videoEl, videoEl.videoWidth, videoEl.videoHeight, w, h, {
      time: ts * 0.001,
      mirror: camera.facingMode === "user",
      zoom: camera.hardwareZoom ? 1.0 : camera.zoomFactor,
      exposureEV: camera.hwExposureRange ? 0.0 : camera.exposureEV,
      nightBoost: nightOptions[nightIdx].boost,
      styleIdx: styleOptions[styleIdx].idx,
      filterIdx: filterOptions[filterIdx].idx,
      camIdx: camOptions[camIdx].idx,
      stabX: gyroActive ? stabX : 0,
      stabY: gyroActive ? stabY : 0,
      focusX: camera.focusX,
      focusY: 1.0 - camera.focusY, // flip Y to match WebGL v_uv bottom-left origin
      focusStrength: camera.focusStrength
    });

    if ((camera.isRecording || liveRecordingActive) && recordCropCanvas) {
      drawCroppedRecordFrame();
    }

    const elapsed = performance.now() - t0;
    emaFrameMs = emaFrameMs * 0.9 + elapsed * 0.1;

    if (emaFrameMs > 26 && adaptiveScale > 0.72) {
      adaptiveScale = Math.max(0.72, adaptiveScale - 0.05);
    } else if (emaFrameMs < 11 && adaptiveScale < 1.0) {
      adaptiveScale = Math.min(1.0, adaptiveScale + 0.02);
    }
  }

  function startRenderLoop() {
    if (!rafId) rafId = requestAnimationFrame(renderLoop);
  }

  function stopRenderLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  // Real device camera initialization (video-only by default — never interrupts background music)
  async function initCamera() {
    if (camera.initInFlight) return camera.initInFlight;

    camera.initInFlight = (async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showNotice("Camera API is unavailable in this browser.");
        return;
      }

      stopTracks(camera.stream);
      camera.stream = null;
      videoEl.srcObject = null;

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: camera.facingMode },
            width: { ideal: 3840 },
            height: { ideal: 2160 }
          },
          audio: false
        });

        if (document.hidden) {
          stopTracks(stream);
          return;
        }

        camera.stream = stream;
        videoEl.srcObject = stream;
        videoEl.classList.toggle("mirrored", camera.facingMode === "user");
        await videoEl.play().catch(() => { });

        const track = stream.getVideoTracks()[0];
        if (track) {
          const caps = track.getCapabilities ? track.getCapabilities() : {};
          camera.hardwareZoom = Boolean(caps && caps.zoom);
          camera.minZoom = (caps && caps.zoom && typeof caps.zoom.min === "number") ? caps.zoom.min : 1.0;
          camera.maxZoom = (caps && caps.zoom && typeof caps.zoom.max === "number") ? Math.min(caps.zoom.max, 4.0) : (camera.hardwareZoom ? 4.0 : 2.5);
          camera.hwExposureRange = (caps && caps.exposureCompensation && typeof caps.exposureCompensation.min === "number")
            ? { min: caps.exposureCompensation.min, max: caps.exposureCompensation.max }
            : null;
          track.addEventListener("ended", () => {
            if (!document.hidden && camera.stream === stream) {
              camera.stream = null;
              initCamera();
            }
          });
          // Reapply current user EV if hardware supports it
          if (camera.hwExposureRange && camera.exposureEV !== 0) {
            applyExposureEV(camera.exposureEV);
          }
        }

        sensorCanvas.hidden = !previewEngine.supported;
        camera.zoomFactor = 1.0;
        updateZoomPillOptions();
        hideNotice();
        startRenderLoop();
      } catch (err) {
        const name = err && err.name ? err.name : "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          showNotice("Camera permission denied. Enable Camera access in device Settings.");
        } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          showNotice("No camera hardware found on this device.");
        } else if (name === "NotReadableError" || name === "TrackStartError") {
          showNotice("Camera is in use by another app. Close it and tap Retry.");
        } else {
          showNotice("Unable to access camera. Check permissions in Settings.");
        }
      } finally {
        camera.initInFlight = null;
      }
    })();

    return camera.initInFlight;
  }

  function stopCamera() {
    if (camera.isRecording) stopRecording();
    stopRenderLoop();
    stopTracks(camera.stream);
    camera.stream = null;
    stopTracks(camera.micStream);
    camera.micStream = null;
    stopTracks(camera.fxStream);
    camera.fxStream = null;
    camera.hardwareZoom = false;
    camera.hwExposureRange = null;
    videoEl.srcObject = null;
  }

  function disposeResources() {
    stopCamera();
    previewEngine.dispose();
    if (photoEngine) photoEngine.dispose();
    photoEngine = null;
    offscreenPhotoCanvas = null;
  }

  function hasHardwareTorch() {
    const track = camera.stream && camera.stream.getVideoTracks()[0];
    return Boolean(track && track.getCapabilities && track.getCapabilities().torch);
  }

  function setTorch(enabled) {
    const track = camera.stream && camera.stream.getVideoTracks()[0];
    if (!track || !track.getCapabilities || !track.getCapabilities().torch) return;
    track.applyConstraints({ advanced: [{ torch: enabled }] }).catch(() => { });
  }

  // Native camera focus & exposure metering (only calls constraints actually supported by track)
  function applyNativeFocusAndMetering(nx, ny, lock = false) {
    const track = camera.stream && camera.stream.getVideoTracks()[0];
    if (!track || !track.getCapabilities) return;
    const caps = track.getCapabilities();
    const adv = {};

    if (caps.pointsOfInterest) {
      adv.pointsOfInterest = [{ x: nx, y: ny }];
    }
    if (Array.isArray(caps.focusMode)) {
      if (lock && caps.focusMode.includes("manual")) adv.focusMode = "manual";
      else if (caps.focusMode.includes("single-shot")) adv.focusMode = "single-shot";
      else if (caps.focusMode.includes("continuous")) adv.focusMode = "continuous";
    }
    if (Array.isArray(caps.exposureMode)) {
      if (lock && caps.exposureMode.includes("manual")) adv.exposureMode = "manual";
      else if (caps.exposureMode.includes("single-shot")) adv.exposureMode = "single-shot";
      else if (caps.exposureMode.includes("continuous")) adv.exposureMode = "continuous";
    }

    if (Object.keys(adv).length > 0) {
      track.applyConstraints({ advanced: [adv] }).catch(() => {});
    }
  }

  function setAEAFLocked(locked) {
    camera.aeafLocked = locked;
    aeafLockPill.classList.toggle("hidden", !locked);
    evResetPill.classList.toggle("shifted", locked);
    if (locked) {
      clearTimeout(focusDimTimeout);
      clearTimeout(focusHideTimeout);
      focusControl.classList.remove("dimmed");
      focusControl.classList.add("active");
    }
  }

  function applyExposureEV(ev) {
    const clamped = Math.max(-2.0, Math.min(2.0, Math.round(ev * 20) / 20));
    camera.exposureEV = clamped;

    // Hardware exposureCompensation if actually supported; otherwise GPU pipeline handles it smoothly
    if (camera.stream && camera.hwExposureRange) {
      const track = camera.stream.getVideoTracks()[0];
      if (track) {
        const hwVal = Math.max(camera.hwExposureRange.min, Math.min(camera.hwExposureRange.max, clamped));
        track.applyConstraints({ advanced: [{ exposureCompensation: hwVal }] }).catch(() => {});
      }
    }

    updateExposureVisuals();
  }

  function updateExposureVisuals() {
    const ev = camera.exposureEV;
    // Map +2 EV -> top (10%), 0 EV -> center (50%), -2 EV -> bottom (90%)
    const pct = 50 - (ev / 2.0) * 40;
    exposureSun.style.top = `${pct}%`;

    const gap = 11; // clear gap around sun icon
    const topH = Math.max(0, pct - gap);
    const botH = Math.max(0, 100 - pct - gap);
    expLineTop.style.height = `${topH}%`;
    expLineBottom.style.height = `${botH}%`;

    const formatted = `${ev > 0 ? "+" : ""}${ev.toFixed(1)}`;
    exposureReadout.textContent = formatted;
    evResetPill.textContent = `${formatted} EV`;
    evResetPill.classList.toggle("hidden", Math.abs(ev) < 0.05);
    syncAllControlUI();
  }

  function scheduleFocusDismiss() {
    clearTimeout(focusDimTimeout);
    clearTimeout(focusHideTimeout);
    focusControl.classList.remove("dimmed");
    if (camera.aeafLocked) return; // Locked AE/AF keeps yellow square pinned until unlocked

    focusDimTimeout = setTimeout(() => {
      if (!isDraggingExposure && !camera.aeafLocked) focusControl.classList.add("dimmed");
    }, 1800);

    focusHideTimeout = setTimeout(() => {
      if (!isDraggingExposure && !camera.aeafLocked) {
        focusControl.classList.remove("active", "dimmed", "adjusting", "pulsing");
        focusActive = false;
      }
    }, 3400);
  }

  function triggerTapToFocus(clientX, clientY, lock = false) {
    const rect = viewfinder.getBoundingClientRect();
    const frameRect = formatFrame.getBoundingClientRect();
    const rawX = clientX - rect.left;
    const rawY = clientY - rect.top;
    const marginX = Math.max(40, rect.width * 0.12);
    // Keep vertical exposure track completely inside the viewfinder
    const marginY = Math.max(66, rect.height * 0.22);
    const clampedX = Math.min(Math.max(rawX, marginX), rect.width - marginX);
    const clampedY = Math.min(Math.max(rawY, marginY), rect.height - marginY);

    focusControl.style.left = `${clampedX}px`;
    focusControl.style.top = `${clampedY}px`;
    // Flip sun slider to the left side when tapped near right edge
    focusControl.classList.toggle("flip-left", clampedX > rect.width * 0.68);
    focusControl.classList.remove("pulsing", "dimmed", "adjusting");
    void focusControl.offsetWidth;
    focusControl.classList.add("active", "pulsing");
    focusActive = true;

    // Update GPU selective focus point normalized to the active formatFrame
    let fx = Math.min(Math.max((clientX - frameRect.left) / Math.max(frameRect.width, 1), 0), 1);
    const fy = Math.min(Math.max((clientY - frameRect.top) / Math.max(frameRect.height, 1), 0), 1);
    camera.focusX = fx;
    camera.focusY = fy;
    camera.targetFocusStrength = 1.0;

    setAEAFLocked(lock);
    updateExposureVisuals();
    scheduleFocusDismiss();

    // Normalized device coordinates for physical camera metering
    let nx = fx;
    if (camera.facingMode === "user") nx = 1.0 - nx;
    applyNativeFocusAndMetering(nx, fy, lock);
  }

  function resetExposure() {
    haptic(6);
    applyExposureEV(0.0);
    if (focusActive) scheduleFocusDismiss();
  }

  function setZoom(nextZoom) {
    const minZoom = camera.hardwareZoom ? Math.max(0.5, camera.minZoom) : 1.0;
    const maxZoom = camera.hardwareZoom ? Math.min(4.0, camera.maxZoom) : 2.5;
    camera.zoomFactor = Math.max(minZoom, Math.min(maxZoom, nextZoom));
    if (camera.stream && camera.hardwareZoom) {
      const track = camera.stream.getVideoTracks()[0];
      const caps = track && track.getCapabilities ? track.getCapabilities() : null;
      if (caps && caps.zoom) {
        const hwMin = typeof caps.zoom.min === "number" ? caps.zoom.min : 1.0;
        const hwMax = Math.min(caps.zoom.max || 4.0, 4.0);
        const hwZoom = Math.max(hwMin, Math.min(camera.zoomFactor, hwMax));
        track.applyConstraints({ advanced: [{ zoom: hwZoom }] }).catch(() => { });
      }
    }
    zoomBadge.textContent = `${camera.zoomFactor.toFixed(1)}x`;
    zoomBadge.classList.add("visible");
    clearTimeout(zoomTimeout);
    zoomTimeout = setTimeout(() => zoomBadge.classList.remove("visible"), 1200);
    syncZoomPills();
  }

  function syncZoomPills() {
    zoomPills.forEach((btn) => {
      const z = parseFloat(btn.dataset.zoom);
      btn.classList.toggle("active", Math.abs(camera.zoomFactor - z) < 0.2);
    });
  }

  function centerActiveMode() {
    // VIDEO | PHOTO sits cleanly inside the fixed frosted capsule pill
  }

  function pulseModeView() {
    formatFrame.classList.remove("mode-pulse");
    void formatFrame.offsetWidth;
    formatFrame.classList.add("mode-pulse");
  }

  function setFormat(format) {
    if (camera.isRecording || format === currentFormat) return;
    haptic(6);
    currentFormat = format;
    updateFormatFrameLayout();
    syncAllControlUI();
  }

  function setMode(mode) {
    if (camera.isRecording || mode === currentMode) return;
    haptic(6);
    currentMode = mode;
    modeItems.forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
    syncSlidingThumbs();
    pulseModeView();
    shutterBtn.classList.toggle("photo-mode", mode !== "video");
    timerWrap.classList.toggle("hidden-mode", mode !== "video");
    micBtn.classList.toggle("hidden-mode", mode !== "video");
    updateFormatFrameLayout();
  }

  // Native-resolution signature photo processing matched EXACTLY to the selected format & resolution setting
  async function renderSignaturePhoto(source, srcW, srcH) {
    let { outW, outH } = computeFormatOutput(srcW, srcH);

    const rs = resOptions[resIdx];
    const maxDim = rs.maxDim;
    if (Math.max(outW, outH) > maxDim) {
      const s = maxDim / Math.max(outW, outH);
      outW = Math.round(outW * s);
      outH = Math.round(outH * s);
      outW -= outW % 2;
      outH -= outH % 2;
    }

    const eng = ensurePhotoEngine();
    if (eng && eng.supported) {
      const ok = eng.render(source, srcW, srcH, outW, outH, {
        time: performance.now() * 0.001,
        mirror: camera.facingMode === "user",
        zoom: camera.hardwareZoom ? 1.0 : camera.zoomFactor,
        exposureEV: camera.hwExposureRange ? 0.0 : camera.exposureEV,
        nightBoost: nightOptions[nightIdx].boost,
        styleIdx: styleOptions[styleIdx].idx,
        filterIdx: filterOptions[filterIdx].idx,
        camIdx: camOptions[camIdx].idx,
        focusX: camera.focusX,
        focusY: 1.0 - camera.focusY,
        focusStrength: Math.max(camera.targetFocusStrength, depthOptions[depthIdx].val)
      });
      if (ok) {
        return new Promise((res) => offscreenPhotoCanvas.toBlob(res, "image/jpeg", rs.quality));
      }
    }

    const fallbackCanvas = document.createElement("canvas");
    fallbackCanvas.width = outW;
    fallbackCanvas.height = outH;
    const ctx = fallbackCanvas.getContext("2d");
    const sx = (srcW - outW) / 2;
    const sy = (srcH - outH) / 2;
    if (camera.facingMode === "user") {
      ctx.translate(outW, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(source, sx, sy, outW, outH, 0, 0, outW, outH);
    return new Promise((res) => fallbackCanvas.toBlob(res, "image/jpeg", 0.95));
  }

  async function capturePhoto() {
    if (camera.isCapturing) return;
    if (!camera.stream || videoEl.videoWidth === 0) {
      await initCamera();
      return;
    }

    camera.isCapturing = true;
    const flashMode = flashModes[flashIdx];
    const shouldFlash = flashMode === "on" || (flashMode === "auto" && camera.facingMode === "user");

    try {
      if (shouldFlash) {
        if (camera.facingMode === "environment" && hasHardwareTorch()) {
          setTorch(true);
          await new Promise((r) => setTimeout(r, 180));
        } else {
          screenFlash.classList.add("active");
          await new Promise((r) => setTimeout(r, 140));
        }
      }

      closeControlSheet();
      haptic(15);
      shutterBlink.classList.remove("flash");
      void shutterBlink.offsetWidth;
      shutterBlink.classList.add("flash");

      let blob = null;
      const track = camera.stream.getVideoTracks()[0];

      if (track && typeof ImageCapture !== "undefined") {
        try {
          const ic = new ImageCapture(track);
          const rawBlob = await ic.takePhoto();
          const bitmap = await createImageBitmap(rawBlob);
          blob = await renderSignaturePhoto(bitmap, bitmap.width, bitmap.height);
          bitmap.close();
        } catch {
          blob = null;
        }
      }

      if (!blob && videoEl.videoWidth > 0) {
        blob = await renderSignaturePhoto(videoEl, videoEl.videoWidth, videoEl.videoHeight);
      }

      if (blob) {
        const url = URL.createObjectURL(blob);
        const item = {
          id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          type: "photo",
          url,
          blob,
          thumbUrl: url,
          ext: "jpg",
          mime: "image/jpeg",
          formatTag: formatTag(),
          createdAt: Date.now()
        };
        await addItemToGallery(item);
        saveMedia(item, true);

        // If Live mode is toggled ON, also capture a genuine short 1.2s motion clip from the camera canvas
        if (liveEnabled && previewEngine.supported && sensorCanvas.captureStream && typeof MediaRecorder !== "undefined") {
          captureLiveMotionClip(item.thumbUrl);
        }
      }
    } finally {
      if (shouldFlash) {
        setTimeout(() => {
          screenFlash.classList.remove("active");
          setTorch(false);
        }, 80);
      }
      camera.isCapturing = false;
    }
  }

  // Real 1.2s motion clip captured cleanly from the processed canvas when Live mode is ON
  function captureLiveMotionClip(posterThumb) {
    if (liveRecordingActive || camera.isRecording) return;
    if (!recordCropCanvas) {
      recordCropCanvas = document.createElement("canvas");
      recordCropCtx = recordCropCanvas.getContext("2d");
    }
    drawCroppedRecordFrame();
    let clipStream = null;
    try {
      clipStream = recordCropCanvas.captureStream(24);
    } catch {
      return;
    }
    const mimes = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp8", "video/webm"];
    const mimeType = mimes.find((m) => MediaRecorder.isTypeSupported(m)) || "";
    const chunks = [];
    let rec;
    try {
      rec = mimeType
        ? new MediaRecorder(clipStream, { mimeType, videoBitsPerSecond: 2400000 })
        : new MediaRecorder(clipStream);
    } catch {
      stopTracks(clipStream);
      return;
    }
    liveRecordingActive = true;
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    rec.onstop = async () => {
      liveRecordingActive = false;
      stopTracks(clipStream);
      if (chunks.length === 0) return;
      const bType = rec.mimeType || mimeType || "video/mp4";
      const ext = bType.includes("webm") ? "webm" : "mp4";
      const blob = new Blob(chunks, { type: bType });
      const url = URL.createObjectURL(blob);
      await addItemToGallery({
        id: `lv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: "video",
        url,
        blob,
        thumbUrl: posterThumb || "",
        ext,
        mime: bType,
        formatTag: `${formatTag()}_live`,
        createdAt: Date.now()
      });
    };
    rec.start(200);
    setTimeout(() => {
      if (rec.state !== "inactive") rec.stop();
    }, 1200);
  }

  function cancelTimerCountdown() {
    if (timerCountdownId) {
      clearInterval(timerCountdownId);
      timerCountdownId = null;
    }
    isCountingDown = false;
    timerCountdown.classList.remove("visible");
    timerCountdown.textContent = "";
  }

  function triggerShutterAction() {
    if (isCountingDown) {
      cancelTimerCountdown();
      showToast("Timer cancelled");
      return;
    }
    if (currentMode === "video") {
      toggleRecording();
      return;
    }
    const secs = timerOptions[timerIdx];
    if (secs <= 0) {
      capturePhoto();
      return;
    }
    isCountingDown = true;
    let remaining = secs;
    const tick = () => {
      haptic(8);
      timerCountdown.textContent = String(remaining);
      timerCountdown.classList.remove("visible");
      void timerCountdown.offsetWidth;
      timerCountdown.classList.add("visible");
    };
    tick();
    timerCountdownId = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        cancelTimerCountdown();
        capturePhoto();
      } else {
        tick();
      }
    }, 1000);
  }

  // Video recording with the exact same signature GPU pipeline
  function toggleRecording() {
    if (!camera.isRecording) {
      startRecording();
    } else {
      stopRecording();
    }
  }

  async function startRecording() {
    if (!camera.stream) {
      await initCamera();
      if (!camera.stream) return;
    }

    if (camera.isRecording) return;
    closeControlSheet();
    haptic(15);
    camera.recordedChunks = [];

    const useFX = previewEngine.supported && Boolean(sensorCanvas.captureStream);
    if (useFX) {
      if (!recordCropCanvas) {
        recordCropCanvas = document.createElement("canvas");
        recordCropCtx = recordCropCanvas.getContext("2d");
      }
      drawCroppedRecordFrame();
      camera.fxStream = recordCropCanvas.captureStream(30);
    } else {
      camera.fxStream = null;
    }
    const videoTracks = camera.fxStream
      ? camera.fxStream.getVideoTracks()
      : camera.stream.getVideoTracks();
    const tracks = [...videoTracks];

    if (micEnabled) {
      try {
        camera.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        camera.micStream.getAudioTracks().forEach((t) => tracks.push(t));
      } catch {
        camera.micStream = null;
      }
    }

    const recordStream = new MediaStream(tracks);
    const mimeTypes = [
      "video/mp4;codecs=avc1",
      "video/mp4",
      "video/webm;codecs=vp9,opus",
      "video/webm;codecs=vp8,opus",
      "video/webm"
    ];
    const mimeType = mimeTypes.find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) || "";

    const opts = mimeType
      ? { mimeType, videoBitsPerSecond: 3800000 }
      : { videoBitsPerSecond: 3800000 };

    try {
      camera.mediaRecorder = new MediaRecorder(recordStream, opts);
    } catch {
      try {
        camera.mediaRecorder = new MediaRecorder(recordStream);
      } catch {
        stopTracks(camera.micStream);
        camera.micStream = null;
        stopTracks(camera.fxStream);
        camera.fxStream = null;
        showNotice("Video recording is not supported in this browser.");
        return;
      }
    }

    camera.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) camera.recordedChunks.push(e.data);
    };

    camera.mediaRecorder.onstop = async () => {
      stopTracks(camera.micStream);
      camera.micStream = null;
      stopTracks(camera.fxStream);
      camera.fxStream = null;

      const blobType = camera.mediaRecorder.mimeType || (mimeType || "video/mp4");
      const ext = blobType.includes("webm") ? "webm" : "mp4";
      const blob = new Blob(camera.recordedChunks, { type: blobType });
      const url = URL.createObjectURL(blob);

      let thumbUrl = "";
      const thumbSource = useFX ? sensorCanvas : videoEl;
      const tw = thumbSource.width || thumbSource.videoWidth || 0;
      const th = thumbSource.height || thumbSource.videoHeight || 0;
      if (tw > 0 && th > 0) {
        const tc = document.createElement("canvas");
        tc.width = 160;
        tc.height = 160;
        const ctx = tc.getContext("2d");
        const side = Math.min(tw, th);
        ctx.drawImage(thumbSource, (tw - side) / 2, (th - side) / 2, side, side, 0, 0, 160, 160);
        thumbUrl = tc.toDataURL("image/jpeg", 0.90);
      }

      const item = {
        id: `v_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: "video",
        url,
        blob,
        thumbUrl,
        ext,
        mime: blobType,
        formatTag: formatTag(),
        createdAt: Date.now()
      };
      await addItemToGallery(item);
      saveMedia(item, true);
    };

    if (flashModes[flashIdx] === "on") setTorch(true);

    camera.mediaRecorder.start(250);
    camera.isRecording = true;
    stage.classList.add("is-recording");
    shutterBtn.classList.add("recording");

    camera.recStartMs = Date.now();
    timerText.textContent = "00:00:00";
    camera.timerInterval = setInterval(() => {
      const secs = Math.floor((Date.now() - camera.recStartMs) / 1000);
      const h = String(Math.floor(secs / 3600)).padStart(2, "0");
      const m = String(Math.floor((secs % 3600) / 60)).padStart(2, "0");
      const s = String(secs % 60).padStart(2, "0");
      timerText.textContent = `${h}:${m}:${s}`;
    }, 250);
  }

  function stopRecording() {
    haptic(15);
    setTorch(false);
    if (camera.mediaRecorder && camera.mediaRecorder.state !== "inactive") {
      camera.mediaRecorder.stop();
    } else {
      stopTracks(camera.micStream);
      camera.micStream = null;
      stopTracks(camera.fxStream);
      camera.fxStream = null;
    }
    camera.isRecording = false;
    stage.classList.remove("is-recording");
    shutterBtn.classList.remove("recording");
    clearInterval(camera.timerInterval);
    camera.timerInterval = null;
    timerText.textContent = "00:00:00";
  }

  async function addItemToGallery(item) {
    galleryItems.unshift(item);
    updateThumbnailFromGallery();
    await dbPutItem({
      id: item.id,
      type: item.type,
      blob: item.blob,
      thumbUrl: item.type === "video" ? item.thumbUrl : "",
      ext: item.ext,
      mime: item.mime,
      formatTag: item.formatTag,
      createdAt: item.createdAt
    });
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
    showToast(isIOS ? "Saved in app • Tap thumbnail to Save to Photos" : "Saved in app & downloaded");
  }

  function formatArchiveDate(ts) {
    const d = new Date(ts || Date.now());
    const day = d.getDate();
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${day} ${months[d.getMonth()]}, ${d.getFullYear()}`;
  }

  function layoutCarousel3D() {
    const count = carouselCardEls.length;
    if (count === 0) return;

    for (let i = 0; i < count; i++) {
      const card = carouselCardEls[i];
      const delta = i - carouselPos;
      const absD = Math.abs(delta);

      if (absD > 3.1) {
        card.style.opacity = "0";
        card.style.pointerEvents = "none";
        continue;
      }

      // 3D cylinder curve matching Pinterest_(3).mp4 reference
      const x = delta * 82 - Math.sign(delta) * Math.min(absD, 2.5) * absD * 3.5;
      const z = -absD * absD * 38;
      const rotY = Math.max(-52, Math.min(52, -delta * 19));
      const scale = Math.max(0.62, 1.0 - absD * 0.12);
      const opacity = Math.max(0, Math.min(1, 1.0 - Math.max(0, absD - 0.6) * 0.44));

      card.style.transform =
        `translate(-50%, -50%) translate3d(${x.toFixed(1)}px, 0px, ${z.toFixed(1)}px) rotateY(${rotY.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
      card.style.opacity = opacity.toFixed(3);
      card.style.zIndex = String(100 - Math.round(absD * 10));
      card.style.pointerEvents = absD < 2.6 ? "auto" : "none";
    }
  }

  function animateCarouselTo(targetIdx) {
    if (carouselRaf) cancelAnimationFrame(carouselRaf);
    const step = () => {
      if (carouselDragging) {
        carouselRaf = null;
        return;
      }
      const diff = targetIdx - carouselPos;
      if (Math.abs(diff) < 0.008) {
        carouselPos = targetIdx;
        layoutCarousel3D();
        carouselRaf = null;
        return;
      }
      carouselPos += diff * 0.20;
      layoutCarousel3D();
      carouselRaf = requestAnimationFrame(step);
    };
    carouselRaf = requestAnimationFrame(step);
  }

  function buildCarouselCards() {
    galleryThumbs.innerHTML = "";
    carouselCardEls = [];
    galleryItems.forEach((it, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pv-card";
      btn.setAttribute("aria-label", `Photo ${idx + 1}`);
      const img = document.createElement("img");
      img.src = it.thumbUrl || it.url;
      img.alt = "";
      btn.appendChild(img);
      btn.addEventListener("click", () => {
        if (Math.abs(carouselDragMoved) > 8) return;
        if (idx !== galleryIndex) {
          galleryIndex = idx;
          renderHeroOnly();
        }
        animateCarouselTo(idx);
      });
      galleryThumbs.appendChild(btn);
      carouselCardEls.push(btn);
    });
    layoutCarousel3D();
  }

  function renderHeroOnly() {
    if (galleryItems.length === 0) {
      previewVideo.pause();
      previewModal.hidden = true;
      updateThumbnailFromGallery();
      return;
    }
    galleryIndex = Math.max(0, Math.min(galleryIndex, galleryItems.length - 1));
    const item = galleryItems[galleryIndex];
    const isPhoto = item.type === "photo";

    previewImg.hidden = !isPhoto;
    previewVideo.hidden = isPhoto;
    if (isPhoto) {
      previewVideo.pause();
      previewImg.src = item.url;
    } else {
      previewVideo.src = item.url;
      previewVideo.play().catch(() => {});
    }
    pvDate.textContent = formatArchiveDate(item.createdAt);
    downloadLink.href = item.url;
    downloadLink.download = `camera01_${item.formatTag || formatTag()}_${item.createdAt || Date.now()}.${item.ext}`;
  }

  function renderGalleryModalItem() {
    if (galleryItems.length === 0) {
      previewVideo.pause();
      previewModal.hidden = true;
      updateThumbnailFromGallery();
      return;
    }
    galleryIndex = Math.max(0, Math.min(galleryIndex, galleryItems.length - 1));
    carouselPos = galleryIndex;
    buildCarouselCards();
    renderHeroOnly();
  }

  async function deleteCurrentGalleryItem() {
    if (galleryItems.length === 0) return;
    const item = galleryItems[galleryIndex];
    const ok = window.confirm(`Delete this ${item.type}? This cannot be undone.`);
    if (!ok) return;

    haptic(10);
    galleryItems.splice(galleryIndex, 1);
    if (item.url) URL.revokeObjectURL(item.url);
    await dbDeleteItem(item.id);
    if (galleryIndex >= galleryItems.length) {
      galleryIndex = Math.max(0, galleryItems.length - 1);
    }
    updateThumbnailFromGallery();
    renderGalleryModalItem();
  }

  function formatTag() {
    return currentFormat === "cinema" ? "cine" : "1x1";
  }

  async function saveMedia(media, autoOnlyDesktop) {
    if (!media || !media.blob || !media.url) return;
    const tag = media.formatTag || formatTag();
    const filename = `camera01_${tag}_${Date.now()}.${media.ext}`;
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);

    if (!autoOnlyDesktop && isIOS && navigator.canShare) {
      try {
        const file = new File([media.blob], filename, { type: media.mime || "application/octet-stream" });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: "CAMERA 01" });
          return;
        }
      } catch {
        // Cancelled or unsupported; fall back to download
      }
    }

    if (!isIOS || !autoOnlyDesktop) {
      const a = document.createElement("a");
      a.href = media.url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  }

  // Unified Control Actions (shared between top row & Liquid Glass control sheet)
  function cycleFlash() {
    if (camera.isRecording) return;
    haptic(6);
    flashIdx = (flashIdx + 1) % flashModes.length;
    syncAllControlUI();
    showToast(`Flash: ${flashModes[flashIdx].toUpperCase()}`);
  }

  function toggleLive() {
    if (camera.isRecording) return;
    haptic(6);
    liveEnabled = !liveEnabled;
    syncAllControlUI();
    showToast(liveEnabled ? "Live clip capture ON (1.2s)" : "Live capture OFF");
  }

  function toggleAspect() {
    if (camera.isRecording) return;
    setFormat(currentFormat === "square" ? "cinema" : "square");
    showToast(currentFormat === "cinema" ? "Aspect: CINE 2.39:1" : "Aspect: Square 1:1");
  }

  function cycleTimer() {
    if (camera.isRecording) return;
    haptic(6);
    timerIdx = (timerIdx + 1) % timerOptions.length;
    syncAllControlUI();
    const s = timerOptions[timerIdx];
    showToast(s > 0 ? `Timer: ${s}s` : "Timer: Off");
  }

  function openExposureControl() {
    if (camera.isRecording) return;
    haptic(6);
    closeControlSheet();
    const rect = viewfinder.getBoundingClientRect();
    triggerTapToFocus(rect.left + rect.width * 0.5, rect.top + rect.height * 0.5, camera.aeafLocked);
    focusControl.classList.add("adjusting");
  }

  function cycleStyles() {
    if (camera.isRecording) return;
    haptic(6);
    styleIdx = (styleIdx + 1) % styleOptions.length;
    syncAllControlUI();
    showToast(styleOptions[styleIdx].toast);
  }

  function cycleFilter() {
    if (camera.isRecording) return;
    haptic(6);
    filterIdx = (filterIdx + 1) % filterOptions.length;
    syncAllControlUI();
    showToast(filterOptions[filterIdx].toast);
  }

  function cycleDepth() {
    if (camera.isRecording) return;
    haptic(6);
    depthIdx = (depthIdx + 1) % depthOptions.length;
    syncAllControlUI();
    showToast(depthOptions[depthIdx].toast);
  }

  function cycleNightMode() {
    if (camera.isRecording) return;
    haptic(6);
    nightIdx = (nightIdx + 1) % nightOptions.length;
    syncAllControlUI();
    showToast(nightOptions[nightIdx].toast);
  }

  function cycleResolution() {
    if (camera.isRecording) return;
    haptic(6);
    resIdx = (resIdx + 1) % resOptions.length;
    syncAllControlUI();
    showToast(resOptions[resIdx].toast);
  }

  function setCameraLook(nextIdx) {
    if (camera.isRecording) return;
    haptic(8);
    camIdx = Math.max(0, Math.min(camOptions.length - 1, nextIdx));
    // Reset manual filter override when switching camera body so each camera renders its exact filter pure
    filterIdx = 0;
    try { localStorage.setItem("camera01_cam_idx", String(camIdx)); } catch { /* ignore */ }
    camTiles.forEach((btn) => {
      const active = Number(btn.dataset.cam) === camIdx;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    syncAllControlUI();
    showToast(camOptions[camIdx].toast);
  }

  camTiles.forEach((btn) => {
    btn.addEventListener("click", () => setCameraLook(Number(btn.dataset.cam)));
  });

  // Event Listeners
  flashBtn.addEventListener("click", cycleFlash);
  liveBtn.addEventListener("click", toggleLive);
  nightBtn.addEventListener("click", cycleNightMode);
  resBtn.addEventListener("click", cycleResolution);
  depthQuickBtn.addEventListener("click", cycleDepth);
  menuGridBtn.addEventListener("click", () => {
    if (sheetOpen) closeControlSheet();
    else openControlSheet();
  });
  sheetBackdrop.addEventListener("click", closeControlSheet);

  sheetFlashBtn.addEventListener("click", cycleFlash);
  sheetLiveBtn.addEventListener("click", toggleLive);
  sheetAspectBtn.addEventListener("click", toggleAspect);
  sheetTimerBtn.addEventListener("click", cycleTimer);
  sheetExposureBtn.addEventListener("click", openExposureControl);
  sheetStylesBtn.addEventListener("click", cycleStyles);
  sheetFilterBtn.addEventListener("click", cycleFilter);
  sheetDepthBtn.addEventListener("click", cycleDepth);
  sheetNightBtn.addEventListener("click", cycleNightMode);
  sheetResBtn.addEventListener("click", cycleResolution);

  // Interactive swipe-down dismiss for the Liquid Glass Control Sheet
  let sheetDragStartY = 0;
  let sheetDragDeltaY = 0;
  let sheetDragging = false;
  sheetGrabber.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1) return;
    sheetDragging = true;
    sheetDragStartY = e.touches[0].clientY;
    sheetDragDeltaY = 0;
    controlSheet.classList.add("is-dragging");
  }, { passive: true });
  sheetGrabber.addEventListener("touchmove", (e) => {
    if (!sheetDragging || e.touches.length !== 1) return;
    sheetDragDeltaY = Math.max(0, e.touches[0].clientY - sheetDragStartY);
    controlSheet.style.transform = `translateY(${sheetDragDeltaY}px)`;
  }, { passive: true });
  sheetGrabber.addEventListener("touchend", () => {
    if (!sheetDragging) return;
    sheetDragging = false;
    controlSheet.classList.remove("is-dragging");
    if (sheetDragDeltaY > 90) {
      closeControlSheet();
    } else {
      controlSheet.style.transform = "";
    }
  }, { passive: true });

  micBtn.addEventListener("click", () => {
    if (camera.isRecording || currentMode !== "video") return;
    haptic(6);
    micEnabled = !micEnabled;
    micBtn.classList.toggle("is-yellow", micEnabled);
    micBtn.classList.toggle("is-off", !micEnabled);
    micSlash.setAttribute("opacity", micEnabled ? "0" : "1");
    showToast(micEnabled ? "Mic ON for video" : "Mic OFF (music preserved)");
  });

  switchBtn.addEventListener("click", () => {
    if (camera.isRecording) return;
    haptic(6);
    camera.facingMode = camera.facingMode === "environment" ? "user" : "environment";
    initCamera();
  });

  cameraRetryBtn.addEventListener("click", () => {
    haptic(6);
    initCamera();
  });

  zoomPills.forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      haptic(6);
      setZoom(parseFloat(btn.dataset.zoom));
    });
  });

  modeItems.forEach((btn) => {
    btn.addEventListener("click", () => setMode(btn.dataset.mode));
  });

  shutterBtn.addEventListener("click", triggerShutterAction);

  // Explicit exposure reset (never auto-resets after capture)
  evResetPill.addEventListener("click", (e) => {
    e.stopPropagation();
    resetExposure();
  });

  // Prevent double-tap zoom / unwanted double-tap actions on viewfinder
  viewfinder.addEventListener("dblclick", (e) => {
    e.preventDefault();
  });

  // Unified pointer/touch handler:
  // - Single tap in viewfinder -> yellow focus square + native metering + sun slider
  // - Vertical drag (anywhere on viewfinder while focus active, or directly on sun icon) -> exposure -2..+2 EV
  // - Horizontal swipe (when not adjusting exposure) -> VIDEO / PHOTO / SQUARE mode switch
  // - 2-finger pinch -> zoom
  let activeTouchId = null;
  let startedOnSun = false;
  let lastTouchMs = 0;

  viewfinder.addEventListener("touchstart", (e) => {
    lastTouchMs = Date.now();
    if (cameraStatus.contains(e.target) || evResetPill.contains(e.target) || zoomPillsWrap.contains(e.target)) return;

    if (e.touches.length === 2) {
      clearTimeout(longPressTimeout);
      isDraggingExposure = false;
      activeTouchId = null;
      dragAxisLocked = null;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDist = Math.hypot(dx, dy);
      pinchStartZoom = camera.zoomFactor;
      return;
    }

    if (e.touches.length === 1) {
      const t = e.touches[0];
      activeTouchId = t.identifier;
      dragStartX = t.clientX;
      dragStartY = t.clientY;
      dragStartEV = camera.exposureEV;
      dragAxisLocked = null;
      didDragMove = false;
      longPressFired = false;
      startedOnSun = exposureSun.contains(e.target);
      if (startedOnSun) {
        isDraggingExposure = true;
        dragAxisLocked = "v";
        clearTimeout(focusDimTimeout);
        clearTimeout(focusHideTimeout);
        focusControl.classList.remove("dimmed");
        focusControl.classList.add("adjusting");
      } else {
        clearTimeout(longPressTimeout);
        longPressTimeout = setTimeout(() => {
          if (!didDragMove && activeTouchId === t.identifier) {
            longPressFired = true;
            haptic(22);
            triggerTapToFocus(t.clientX, t.clientY, true);
          }
        }, 500);
      }
    }
  }, { passive: false });

  viewfinder.addEventListener("touchmove", (e) => {
    if (e.touches.length === 2 && pinchStartDist > 0) {
      e.preventDefault();
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      setZoom(pinchStartZoom * (Math.hypot(dx, dy) / pinchStartDist));
      return;
    }

    if (e.touches.length !== 1 || activeTouchId === null) return;
    const t = e.touches[0];
    if (t.identifier !== activeTouchId) return;

    const dx = t.clientX - dragStartX;
    const dy = t.clientY - dragStartY;
    if (Math.hypot(dx, dy) > 8) {
      didDragMove = true;
      clearTimeout(longPressTimeout);
    }

    if (!dragAxisLocked && Math.hypot(dx, dy) > 6) {
      if ((startedOnSun || (focusActive && Math.abs(dy) >= Math.abs(dx) * 0.65)) && Math.abs(dy) > 6) {
        dragAxisLocked = "v";
        isDraggingExposure = true;
        clearTimeout(focusDimTimeout);
        clearTimeout(focusHideTimeout);
        focusControl.classList.remove("dimmed");
        focusControl.classList.add("adjusting");
      } else if (Math.abs(dx) > Math.abs(dy) * 1.4 && !camera.isRecording && !startedOnSun) {
        dragAxisLocked = "h";
      }
    }

    if (dragAxisLocked === "v" && isDraggingExposure) {
      e.preventDefault(); // Prevent Safari scroll/bounce while dragging exposure
      const sensitivity = Math.max(110, viewfinder.getBoundingClientRect().height * 0.38);
      const deltaEV = (-dy / sensitivity) * 4.0; // drag up = brighter (+EV), down = darker (-EV)
      applyExposureEV(dragStartEV + deltaEV);
    }
  }, { passive: false });

  viewfinder.addEventListener("touchend", (e) => {
    clearTimeout(longPressTimeout);
    if (e.touches.length < 2) pinchStartDist = 0;

    if (longPressFired) {
      longPressFired = false;
      activeTouchId = null;
      dragAxisLocked = null;
      return;
    }

    if (isDraggingExposure) {
      isDraggingExposure = false;
      focusControl.classList.remove("adjusting");
      if (focusActive) scheduleFocusDismiss();
      activeTouchId = null;
      dragAxisLocked = null;
      startedOnSun = false;
      return;
    }

    if (activeTouchId === null || e.changedTouches.length !== 1) return;
    const t = e.changedTouches[0];
    if (t.identifier !== activeTouchId) return;
    activeTouchId = null;

    const dx = t.clientX - dragStartX;
    if (dragAxisLocked === "h" && Math.abs(dx) >= 48) {
      dragAxisLocked = null;
      const order = ["video", "photo"];
      const idx = order.indexOf(currentMode);
      const nextIdx = dx < 0 ? idx + 1 : idx - 1;
      if (order[nextIdx]) setMode(order[nextIdx]);
      return;
    }

    dragAxisLocked = null;
    if (!didDragMove) {
      const now = Date.now();
      if (now - lastTapMs < 280) {
        lastTapMs = now; // Ignore rapid double-tap
        return;
      }
      lastTapMs = now;
      triggerTapToFocus(t.clientX, t.clientY);
    }
  }, { passive: false });

  viewfinder.addEventListener("touchcancel", () => {
    clearTimeout(longPressTimeout);
    longPressFired = false;
    isDraggingExposure = false;
    activeTouchId = null;
    dragAxisLocked = null;
    startedOnSun = false;
    pinchStartDist = 0;
    focusControl.classList.remove("adjusting");
    if (focusActive) scheduleFocusDismiss();
  }, { passive: true });

  // Desktop mouse support for tap-to-focus & vertical exposure drag
  let mouseDown = false;
  viewfinder.addEventListener("mousedown", (e) => {
    if (Date.now() - lastTouchMs < 600) return;
    if (e.button !== 0 || cameraStatus.contains(e.target) || evResetPill.contains(e.target) || zoomPillsWrap.contains(e.target)) return;
    mouseDown = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragStartEV = camera.exposureEV;
    didDragMove = false;
    startedOnSun = exposureSun.contains(e.target);
    if (startedOnSun) {
      isDraggingExposure = true;
      clearTimeout(focusDimTimeout);
      clearTimeout(focusHideTimeout);
      focusControl.classList.remove("dimmed");
      focusControl.classList.add("adjusting");
    }
  });

  window.addEventListener("mousemove", (e) => {
    if (!mouseDown) return;
    const dy = e.clientY - dragStartY;
    if (Math.abs(dy) > 6) didDragMove = true;
    if ((focusActive || startedOnSun) && didDragMove) {
      isDraggingExposure = true;
      clearTimeout(focusDimTimeout);
      clearTimeout(focusHideTimeout);
      focusControl.classList.remove("dimmed");
      focusControl.classList.add("adjusting");
      const sensitivity = Math.max(120, viewfinder.getBoundingClientRect().height * 0.42);
      applyExposureEV(dragStartEV + (-dy / sensitivity) * 4.0);
    }
  });

  window.addEventListener("mouseup", (e) => {
    if (!mouseDown) return;
    mouseDown = false;
    if (isDraggingExposure) {
      isDraggingExposure = false;
      focusControl.classList.remove("adjusting");
      if (focusActive) scheduleFocusDismiss();
      startedOnSun = false;
      return;
    }
    if (!didDragMove && viewfinder.contains(e.target)) {
      const now = Date.now();
      if (now - lastTapMs < 280) {
        lastTapMs = now;
        return;
      }
      lastTapMs = now;
      triggerTapToFocus(e.clientX, e.clientY);
    }
  });

  viewfinder.addEventListener("wheel", (e) => {
    e.preventDefault();
    setZoom(camera.zoomFactor - e.deltaY * 0.004);
  }, { passive: false });

  function openPhotoViewer() {
    if (camera.isRecording || galleryItems.length === 0) return;
    haptic(6);
    galleryIndex = 0;
    carouselPos = 0;
    renderGalleryModalItem();
    previewModal.hidden = false;
    requestAnimationFrame(() => {
      previewModal.classList.add("is-open");
    });
  }

  function closePhotoViewer() {
    previewVideo.pause();
    previewModal.classList.remove("is-open");
    setTimeout(() => {
      if (!previewModal.classList.contains("is-open")) {
        previewModal.hidden = true;
      }
    }, 340);
  }

  thumbBtn.addEventListener("click", openPhotoViewer);

  deleteMediaBtn.addEventListener("click", () => {
    deleteCurrentGalleryItem();
  });

  downloadLink.addEventListener("click", (e) => {
    const current = galleryItems[galleryIndex];
    if (/iPad|iPhone|iPod/.test(navigator.userAgent) && current) {
      e.preventDefault();
      saveMedia(current, false);
    }
  });

  closePreviewBtn.addEventListener("click", closePhotoViewer);

  // 3D Carousel Drag / Scrub (touch + mouse)
  let carouselStartX = 0;
  let carouselStartPos = 0;
  let carouselDragMoved = 0;

  function beginCarouselDrag(x) {
    if (carouselRaf) { cancelAnimationFrame(carouselRaf); carouselRaf = null; }
    carouselDragging = true;
    carouselStartX = x;
    carouselStartPos = carouselPos;
    carouselDragMoved = 0;
  }

  function moveCarouselDrag(x) {
    if (!carouselDragging || galleryItems.length === 0) return;
    const dx = x - carouselStartX;
    carouselDragMoved = Math.abs(dx);
    const raw = carouselStartPos - dx / 82;
    carouselPos = Math.max(-0.35, Math.min(galleryItems.length - 0.65, raw));
    layoutCarousel3D();
    const nearest = Math.max(0, Math.min(galleryItems.length - 1, Math.round(carouselPos)));
    if (nearest !== galleryIndex) {
      galleryIndex = nearest;
      renderHeroOnly();
    }
  }

  function endCarouselDrag() {
    if (!carouselDragging) return;
    carouselDragging = false;
    const target = Math.max(0, Math.min(galleryItems.length - 1, Math.round(carouselPos)));
    galleryIndex = target;
    renderHeroOnly();
    animateCarouselTo(target);
  }

  pvCarouselWrap.addEventListener("touchstart", (e) => {
    if (e.touches.length === 1) beginCarouselDrag(e.touches[0].clientX);
  }, { passive: true });
  pvCarouselWrap.addEventListener("touchmove", (e) => {
    if (e.touches.length === 1) {
      e.preventDefault();
      moveCarouselDrag(e.touches[0].clientX);
    }
  }, { passive: false });
  pvCarouselWrap.addEventListener("touchend", endCarouselDrag, { passive: true });
  pvCarouselWrap.addEventListener("touchcancel", endCarouselDrag, { passive: true });

  pvCarouselWrap.addEventListener("mousedown", (e) => beginCarouselDrag(e.clientX));
  window.addEventListener("mousemove", (e) => { if (carouselDragging) moveCarouselDrag(e.clientX); });
  window.addEventListener("mouseup", endCarouselDrag);

  pvCarouselWrap.addEventListener("wheel", (e) => {
    if (previewModal.hidden || galleryItems.length <= 1) return;
    e.preventDefault();
    const dir = (e.deltaX !== 0 ? e.deltaX : e.deltaY) > 0 ? 1 : -1;
    const next = Math.max(0, Math.min(galleryItems.length - 1, galleryIndex + dir));
    if (next !== galleryIndex) {
      galleryIndex = next;
      renderHeroOnly();
      animateCarouselTo(next);
    }
  }, { passive: false });

  // Keyboard navigation
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && sheetOpen) {
      closeControlSheet();
      return;
    }
    if (previewModal.hidden) return;
    if (e.key === "Escape") {
      closePhotoViewer();
    } else if (e.key === "ArrowRight" && galleryIndex < galleryItems.length - 1) {
      galleryIndex += 1;
      renderHeroOnly();
      animateCarouselTo(galleryIndex);
    } else if (e.key === "ArrowLeft" && galleryIndex > 0) {
      galleryIndex -= 1;
      renderHeroOnly();
      animateCarouselTo(galleryIndex);
    }
  });

  // Swipe left/right on hero photo
  let galSwipeX = null;
  galleryStage.addEventListener("touchstart", (e) => {
    if (e.touches.length === 1) galSwipeX = e.touches[0].clientX;
  }, { passive: true });
  galleryStage.addEventListener("touchend", (e) => {
    if (galSwipeX === null || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - galSwipeX;
    galSwipeX = null;
    if (Math.abs(dx) < 42) return;
    if (dx < 0 && galleryIndex < galleryItems.length - 1) {
      galleryIndex += 1;
      renderHeroOnly();
      animateCarouselTo(galleryIndex);
    } else if (dx > 0 && galleryIndex > 0) {
      galleryIndex -= 1;
      renderHeroOnly();
      animateCarouselTo(galleryIndex);
    }
  }, { passive: true });

  // Camera & GPU Lifecycle Cleanup
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stopCamera();
    } else {
      initCamera();
    }
  });

  window.addEventListener("pagehide", disposeResources);
  window.addEventListener("beforeunload", disposeResources);
  window.addEventListener("resize", () => {
    centerActiveMode();
    updateFormatFrameLayout();
  });

  // Instant Launch — opens directly to full-bleed PHOTO mode
  timerWrap.classList.add("hidden-mode");
  micBtn.classList.add("hidden-mode");
  syncAllControlUI();
  camTiles.forEach((btn) => {
    const active = Number(btn.dataset.cam) === camIdx;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
  updateZoomPillOptions();
  updateExposureVisuals();
  updateFormatFrameLayout();
  requestAnimationFrame(syncSlidingThumbs);
  loadGalleryFromDB();
  initCamera();
})();
