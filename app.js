/* iPhone 6s Camera (iOS 9–12 UI/UX + Authentic 12MP f/2.2 & True Tone Flash Engine)
 * Real getUserMedia() camera only. Video-only by default (preserves Spotify/Apple Music).
 * Mic is opt-in inside VIDEO mode only. 100% free & unlocked.
 */
(() => {
  "use strict";

  const { IPhone6sCameraEngine } = window.IPhone6sEngine;

  // DOM References
  const stage = document.getElementById("stage");
  const topIconsRow = document.getElementById("topIconsRow");
  const topSubRow = document.getElementById("topSubRow");
  const topSubIcon = document.getElementById("topSubIcon");
  const topSubOptions = document.getElementById("topSubOptions");
  const videoTopRow = document.getElementById("videoTopRow");

  const flashBtn = document.getElementById("flashBtn");
  const flashSlash = document.getElementById("flashSlash");
  const flashSlashFg = document.getElementById("flashSlashFg");
  const videoFlashBtn = document.getElementById("videoFlashBtn");
  const vFlashSlash = document.getElementById("vFlashSlash");
  const vFlashSlashFg = document.getElementById("vFlashSlashFg");
  const hdrBtn = document.getElementById("hdrBtn");
  const hdrLabel = document.getElementById("hdrLabel");
  const liveBtn = document.getElementById("liveBtn");
  const timerBtn = document.getElementById("timerBtn");
  const timerBadge = document.getElementById("timerBadge");
  const filterBtn = document.getElementById("filterBtn");
  const micBtn = document.getElementById("micBtn");
  const micSlash = document.getElementById("micSlash");
  const micSlashFg = document.getElementById("micSlashFg");

  const recDot = document.getElementById("recDot");
  const timerText = document.getElementById("timerText");

  const vfRegion = document.getElementById("vfRegion");
  const viewfinder = document.getElementById("viewfinder");
  const videoEl = document.getElementById("cameraVideo");
  const sampleImg = document.getElementById("sampleImg");
  const sensorCanvas = document.getElementById("sensorCanvas");
  const ruleGrid = document.getElementById("ruleGrid");

  const liveBadge = document.getElementById("liveBadge");
  const aeafLockPill = document.getElementById("aeafLockPill");
  const hdrActivePill = document.getElementById("hdrActivePill");
  const flashLookPill = document.getElementById("flashLookPill");
  const sampleBadge = document.getElementById("sampleBadge");

  const zoomSliderWrap = document.getElementById("zoomSliderWrap");
  const zoomFill = document.getElementById("zoomFill");
  const zoomThumb = document.getElementById("zoomThumb");
  const filterStripWrap = document.getElementById("filterStripWrap");
  const filterStrip = document.getElementById("filterStrip");

  const timerCountdown = document.getElementById("timerCountdown");
  const shutterBlink = document.getElementById("shutterBlink");
  const screenFlash = document.getElementById("screenFlash");
  const cameraStatus = document.getElementById("cameraStatus");
  const cameraStatusMsg = document.getElementById("cameraStatusMsg");
  const cameraSampleBtn = document.getElementById("cameraSampleBtn");
  const cameraRetryBtn = document.getElementById("cameraRetryBtn");

  // Focus & Vertical Sun EV
  const focusControl = document.getElementById("focusControl");
  const expLineTop = document.getElementById("expLineTop");
  const expLineBottom = document.getElementById("expLineBottom");
  const exposureSun = document.getElementById("exposureSun");
  const exposureReadout = document.getElementById("exposureReadout");

  // Bottom Deck
  const modeTrack = document.getElementById("modeTrack");
  const modeBtns = Array.from(document.querySelectorAll(".mode-btn"));
  const thumbBtn = document.getElementById("thumbBtn");
  const thumbImg = document.getElementById("thumbImg");
  const shutterBtn = document.getElementById("shutterBtn");
  const switchBtn = document.getElementById("switchBtn");

  // Photos Viewer
  const previewModal = document.getElementById("previewModal");
  const previewImg = document.getElementById("previewImg");
  const previewVideo = document.getElementById("previewVideo");
  const pvDate = document.getElementById("pvDate");
  const pvCarouselWrap = document.getElementById("pvCarouselWrap");
  const galleryThumbs = document.getElementById("galleryThumbs");
  const deleteMediaBtn = document.getElementById("deleteMediaBtn");
  const downloadLink = document.getElementById("downloadLink");
  const closePreviewBtn = document.getElementById("closePreviewBtn");
  const saveToast = document.getElementById("saveToast");

  const MODES = ["video", "photo", "square"];
  const FLASH_MODES = ["auto", "on", "off"];
  const HDR_MODES = ["auto", "on", "off"];
  const TIMER_MODES = [0, 3, 10];
  const IOS9_FILTERS = ["None", "Golden", "Mono", "Tonal", "Noir", "Fade", "Chrome", "Process", "Transfer", "Instant"];
  const STREAK_LEVELS = [
    { label: "Streak Off", val: 0.0 },
    { label: "Streak", val: 0.65 },
    { label: "Streak+", val: 1.0 }
  ];

  const state = {
    mode: "photo",          // "video" | "photo" | "square"
    flashMode: "auto",      // "auto" | "on" | "off" (defaults Auto, tap to switch On for instant 6s + Flash!)
    hdrMode: "off",         // "auto" | "on" | "off" (default Off = pure authentic 6s curve)
    liveOn: false,          // Live Photos concentric rings indicator + capture pulse
    timerSec: 0,            // 0 | 3 | 10
    filterIdx: 0,           // 0 = None (pure iPhone 6s), 1 = Golden (Pinterest_(5).mp4)
    streakIdx: 1,           // 0 = Off, 1 = Soft natural old-iPhone lens streak (default ON), 2 = Strong
    filterOpen: false,
    subMenu: null,          // null | "flash" | "hdr" | "timer"
    gridVisible: true,      // ON by default matching iPhone 6s reference screen
    micEnabled: false,      // Opt-in inside VIDEO mode only (preserves background music!)
    facingMode: "environment",
    sampleMode: false,
    zoomFactor: 1.0,        // 1.0..5.0
    hwZoomApplied: 1.0,
    hardwareZoom: false,
    minZoom: 1.0,
    maxZoom: 5.0,
    focusX: 0.5,
    focusY: 0.5,
    focusStrength: 0.0,
    targetFocusStrength: 0.0,
    spotEV: 0.0,            // -2..+2 EV
    aeafLocked: false,
    isRecording: false,
    isCapturing: false,
    stream: null,
    audioStream: null,
    fxStream: null,
    initInFlight: null,
    mediaRecorder: null,
    recordedChunks: [],
    recStartMs: 0,
    timerInterval: null
  };

  // WebGL2 Engines (preview + lazy offscreen photo capture engine for 100% parity)
  const previewEngine = new IPhone6sCameraEngine(sensorCanvas);
  let offscreenPhotoCanvas = null;
  let photoEngine = null;
  let rafId = null;
  let toastTimeout = null;
  let zoomHideTimeout = null;
  let timerCountdownId = null;
  let isCountingDown = false;
  let focusDimTimeout = null;
  let focusHideTimeout = null;
  let focusActive = false;
  let longPressTimer = null;
  let viewerCloseTimer = null;
  let viewerOpen = false;

  // Recover gracefully if iOS Safari evicts the WebGL2 context under memory pressure
  sensorCanvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    previewEngine.supported = false;
  });
  sensorCanvas.addEventListener("webglcontextrestored", () => {
    previewEngine.supported = Boolean(previewEngine.gl);
    if (previewEngine.supported) {
      previewEngine.fbos = null;
      previewEngine._init();
      resumeCameraIfNeeded();
    }
  });

  // Persistent Gallery (IndexedDB)
  const DB_NAME = "camera01_gallery_db";
  const STORE_NAME = "media";
  let dbPromise = null;
  let galleryItems = [];
  let galleryIndex = 0;
  let carouselPos = 0;
  let carouselDragging = false;
  let carouselRaf = null;
  let carouselCardEls = [];
  let carouselDragMoved = 0;

  // Subtle gyro micro-stabilization
  let stabX = 0, stabY = 0, targetStabX = 0, targetStabY = 0, gyroActive = false;
  window.addEventListener("devicemotion", (e) => {
    const rr = e.rotationRate;
    if (!rr || (rr.alpha === null && rr.beta === null)) return;
    gyroActive = true;
    targetStabX = Math.max(-0.012, Math.min(0.012, targetStabX * 0.86 - (rr.alpha || 0) * 0.00014));
    targetStabY = Math.max(-0.012, Math.min(0.012, targetStabY * 0.86 - (rr.beta || 0) * 0.00014));
  }, { passive: true });

  function haptic(ms = 8) {
    if (navigator.vibrate) navigator.vibrate(ms);
  }

  function showToast(msg) {
    saveToast.textContent = msg;
    saveToast.classList.add("visible");
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => saveToast.classList.remove("visible"), 1600);
  }

  function stopTracks(stream) {
    if (!stream) return;
    stream.getTracks().forEach((t) => { try { t.stop(); } catch { /* noop */ } });
  }

  function getTargetAspect() {
    if (state.mode === "square") return 1.0;
    if (state.mode === "video") {
      const r = vfRegion.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? r.width / r.height : 9 / 16;
    }
    return 3 / 4; // Classic iPhone 6s 4:3 portrait photo aspect
  }

  function ensurePhotoEngine() {
    if (!offscreenPhotoCanvas) offscreenPhotoCanvas = document.createElement("canvas");
    if (!photoEngine || !photoEngine.supported) photoEngine = new IPhone6sCameraEngine(offscreenPhotoCanvas);
    return photoEngine;
  }

  function getShaderZoom() {
    if (state.sampleMode || !state.hardwareZoom) {
      return Math.max(1.0, Math.min(5.0, state.zoomFactor));
    }
    const applied = Math.max(1.0, state.hwZoomApplied || 1.0);
    return Math.max(1.0, Math.min(5.0, state.zoomFactor / applied));
  }

  function applyZoom(targetZoom) {
    const z = Math.max(1.0, Math.min(5.0, targetZoom));
    state.zoomFactor = z;
    const track = state.stream && state.stream.getVideoTracks()[0];
    if (!state.sampleMode && state.hardwareZoom && track && track.applyConstraints) {
      const hwTarget = Math.max(state.minZoom, Math.min(state.maxZoom, z));
      state.hwZoomApplied = hwTarget;
      track.applyConstraints({ advanced: [{ zoom: hwTarget }] }).catch(() => {
        state.hwZoomApplied = 1.0;
      });
    } else {
      state.hwZoomApplied = 1.0;
    }
    const pct = ((z - 1.0) / 4.0) * 100;
    zoomFill.style.width = `${pct.toFixed(1)}%`;
    zoomThumb.style.left = `${pct.toFixed(1)}%`;
    zoomSliderWrap.classList.add("visible");
    clearTimeout(zoomHideTimeout);
    zoomHideTimeout = setTimeout(() => zoomSliderWrap.classList.remove("visible"), 1400);
  }

  function getLiveSource() {
    if (state.sampleMode && sampleImg.complete && sampleImg.naturalWidth > 0) {
      return { el: sampleImg, w: sampleImg.naturalWidth, h: sampleImg.naturalHeight };
    }
    if (state.stream && videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
      return { el: videoEl, w: videoEl.videoWidth, h: videoEl.videoHeight };
    }
    return null;
  }

  function getFlashLook(isCapture = false, autoFired = false) {
    if (state.mode === "video") return 0.0;
    if (state.flashMode === "on") return isCapture ? 1.0 : 0.60;
    if (state.flashMode === "auto" && autoFired) return 1.0;
    return 0.0;
  }

  function getRenderOpts(timeSec, isCapture = false, autoFired = false) {
    const hdrAmt = state.hdrMode === "on" ? 1.0 : (state.hdrMode === "auto" ? 0.52 : 0.0);
    return {
      time: timeSec,
      mirror: !state.sampleMode && state.facingMode === "user",
      zoom: getShaderZoom(),
      exposureEV: state.spotEV,
      flashLook: getFlashLook(isCapture, autoFired),
      hdrAmount: hdrAmt,
      filterIdx: state.filterIdx,
      streakAmount: STREAK_LEVELS[state.streakIdx].val,
      stabX: gyroActive && !state.sampleMode ? stabX : 0,
      stabY: gyroActive && !state.sampleMode ? stabY : 0,
      focusX: state.focusX,
      focusY: 1.0 - state.focusY,
      focusStrength: state.focusStrength
    };
  }

  function layoutViewfinder() {
    const shellW = stage.getBoundingClientRect().width;
    const regionRect = vfRegion.getBoundingClientRect();
    const availW = Math.max(200, shellW);
    const availH = Math.max(200, regionRect.height);

    if (state.mode === "video") {
      viewfinder.style.width = `${Math.round(availW)}px`;
      viewfinder.style.height = `${Math.round(stage.getBoundingClientRect().height)}px`;
    } else if (state.mode === "square") {
      const side = Math.min(availW, availH);
      viewfinder.style.width = `${Math.round(side)}px`;
      viewfinder.style.height = `${Math.round(side)}px`;
    } else {
      // Classic 4:3 iPhone 6s photo frame
      let w = availW;
      let h = w * (4 / 3);
      if (h > availH) {
        h = availH;
        w = h * (3 / 4);
      }
      viewfinder.style.width = `${Math.round(w)}px`;
      viewfinder.style.height = `${Math.round(h)}px`;
    }
    centerModeRail();
  }

  function centerModeRail() {
    const activeBtn = modeBtns.find((b) => b.dataset.mode === state.mode);
    if (!activeBtn) return;
    const railW = modeTrack.parentElement.getBoundingClientRect().width;
    const btnCenter = activeBtn.offsetLeft + activeBtn.offsetWidth / 2;
    const trackW = modeTrack.scrollWidth;
    const offset = (railW / 2) - btnCenter - (railW - trackW) / 2;
    modeTrack.style.transform = `translateX(${offset.toFixed(1)}px)`;
  }

  function renderNow() {
    if (!previewEngine.supported) return;
    const src = getLiveSource();
    if (!src) return;
    const rect = viewfinder.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let outW = Math.max(320, Math.min(1080, Math.round(rect.width * dpr)));
    let outH = Math.max(320, Math.min(1920, Math.round(rect.height * dpr)));
    outW -= outW % 2;
    outH -= outH % 2;
    previewEngine.render(src.el, src.w, src.h, outW, outH, getRenderOpts(performance.now() * 0.001, false, false));
  }

  function renderLoop(ts) {
    rafId = requestAnimationFrame(renderLoop);
    if (viewerOpen || document.hidden || !previewEngine.supported) return;
    const src = getLiveSource();
    if (!src) return;

    if (gyroActive) {
      stabX += (targetStabX - stabX) * 0.18;
      stabY += (targetStabY - stabY) * 0.18;
      targetStabX *= 0.90;
      targetStabY *= 0.90;
    }
    state.focusStrength += (state.targetFocusStrength - state.focusStrength) * 0.16;

    const rect = viewfinder.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let outW = Math.max(320, Math.min(1080, Math.round(rect.width * dpr)));
    let outH = Math.max(320, Math.min(1920, Math.round(rect.height * dpr)));
    outW -= outW % 2;
    outH -= outH % 2;

    previewEngine.render(src.el, src.w, src.h, outW, outH, getRenderOpts(ts * 0.001, false, false));
  }

  function startRenderLoop() {
    if (!rafId) rafId = requestAnimationFrame(renderLoop);
  }

  // Real Device Camera Initialization (video-only by default — preserves background Spotify / Apple Music)
  async function initCamera() {
    if (state.initInFlight) return state.initInFlight;
    state.initInFlight = (async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        cameraStatusMsg.textContent = "Camera unavailable — tap Sample to preview.";
        cameraStatus.hidden = false;
        return;
      }
      stopTracks(state.stream);
      state.stream = null;
      videoEl.srcObject = null;

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: state.facingMode }, width: { ideal: 3840 }, height: { ideal: 2160 } },
          audio: false
        });
        if (document.hidden) { stopTracks(stream); return; }
        state.stream = stream;
        videoEl.srcObject = stream;
        videoEl.classList.toggle("mirrored", state.facingMode === "user");
        await videoEl.play().catch(() => {});

        const track = stream.getVideoTracks()[0];
        if (track) {
          track.addEventListener("ended", () => {
            if (!document.hidden && !viewerOpen && !state.sampleMode) {
              initCamera();
            }
          });
          track.addEventListener("unmute", () => {
            if (!document.hidden && !state.sampleMode) {
              videoEl.play().catch(() => {});
              startRenderLoop();
              renderNow();
            }
          });
          const caps = track.getCapabilities ? track.getCapabilities() : {};
          state.hardwareZoom = Boolean(caps && caps.zoom);
          state.minZoom = caps && caps.zoom && typeof caps.zoom.min === "number" ? caps.zoom.min : 1.0;
          state.maxZoom = caps && caps.zoom && typeof caps.zoom.max === "number" ? Math.min(caps.zoom.max, 5.0) : 5.0;
        }
        sensorCanvas.hidden = !previewEngine.supported;
        cameraStatus.hidden = true;
        startRenderLoop();
      } catch {
        cameraStatusMsg.textContent = "Camera access denied or unavailable.";
        cameraStatus.hidden = false;
        startRenderLoop();
      } finally {
        state.initInFlight = null;
      }
    })();
    return state.initInFlight;
  }

  function isStreamAlive() {
    if (!state.stream) return false;
    const tracks = state.stream.getVideoTracks();
    return tracks.length > 0 && tracks.some((t) => t.readyState === "live" && t.enabled);
  }

  function resumeCameraIfNeeded() {
    if (document.hidden || viewerOpen) return;
    if (state.sampleMode) {
      startRenderLoop();
      renderNow();
      return;
    }
    if (!isStreamAlive()) {
      initCamera();
      return;
    }
    if (videoEl.srcObject !== state.stream) {
      videoEl.srcObject = state.stream;
    }
    if (videoEl.paused || videoEl.readyState < 2) {
      videoEl.play().then(() => {
        startRenderLoop();
        renderNow();
      }).catch(() => {
        initCamera();
      });
    } else {
      startRenderLoop();
      renderNow();
    }
  }

  function stopCamera() {
    if (state.isRecording) stopRecording();
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    stopTracks(state.stream);
    stopTracks(state.audioStream);
    stopTracks(state.fxStream);
    state.stream = null;
    state.audioStream = null;
    state.fxStream = null;
    videoEl.srcObject = null;
  }

  // Build Optional Classic iOS 9 Filter Strip + old-iPhone Light Streak toggle
  let streakChipEl = null;
  function buildFilterStrip() {
    filterStrip.innerHTML = "";
    streakChipEl = document.createElement("button");
    streakChipEl.type = "button";
    streakChipEl.className = "filter-chip streak-chip";
    streakChipEl.addEventListener("click", (e) => {
      e.stopPropagation();
      haptic(6);
      state.streakIdx = (state.streakIdx + 1) % STREAK_LEVELS.length;
      syncUI();
      renderNow();
      showToast(STREAK_LEVELS[state.streakIdx].label);
    });
    filterStrip.appendChild(streakChipEl);

    IOS9_FILTERS.forEach((name, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "filter-chip";
      btn.textContent = name;
      btn.dataset.idx = String(idx);
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        haptic(6);
        state.filterIdx = idx;
        syncUI();
        renderNow();
      });
      filterStrip.appendChild(btn);
    });
  }

  // Inline iOS 9–12 Top Sub-Menus (Flash / HDR / Timer)
  function openSubMenu(kind) {
    if (state.subMenu === kind) {
      state.subMenu = null;
      syncUI();
      return;
    }
    state.subMenu = kind;
    state.filterOpen = false;
    topSubOptions.innerHTML = "";

    let options = [];
    let current = "";
    let iconSvg = "";

    if (kind === "flash") {
      iconSvg = `<svg viewBox="0 0 24 24" width="20" height="20"><path d="M13.5 2L5.5 13h5.5l-1 9 8.5-11h-5.5l0.5-9z" fill="currentColor"/></svg>`;
      options = FLASH_MODES.map((m) => ({ val: m, label: m[0].toUpperCase() + m.slice(1) }));
      current = state.flashMode;
    } else if (kind === "hdr") {
      iconSvg = `<span style="font-size:12px;font-weight:600">HDR</span>`;
      options = HDR_MODES.map((m) => ({ val: m, label: m[0].toUpperCase() + m.slice(1) }));
      current = state.hdrMode;
    } else if (kind === "timer") {
      iconSvg = `<svg viewBox="0 0 24 24" width="19" height="19"><circle cx="12" cy="13" r="7.2" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="12" y1="13" x2="12" y2="8.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><line x1="9.5" y1="3" x2="14.5" y2="3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
      options = TIMER_MODES.map((s) => ({ val: String(s), label: s === 0 ? "Off" : `${s}s` }));
      current = String(state.timerSec);
    }

    topSubIcon.innerHTML = iconSvg;
    options.forEach((opt) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "sub-opt-btn";
      b.textContent = opt.label;
      if (opt.val === current) b.classList.add("active");
      b.addEventListener("click", () => {
        haptic(6);
        if (kind === "flash") {
          state.flashMode = opt.val;
          if (state.flashMode === "on") showToast("Flash On — True Tone look active");
        } else if (kind === "hdr") {
          state.hdrMode = opt.val;
        } else if (kind === "timer") {
          state.timerSec = Number(opt.val);
        }
        state.subMenu = null;
        syncUI();
        renderNow();
      });
      topSubOptions.appendChild(b);
    });
    syncUI();
  }

  function syncUI() {
    const isVideo = state.mode === "video";
    stage.classList.toggle("mode-video", isVideo);
    stage.classList.toggle("mode-photo", state.mode === "photo");
    stage.classList.toggle("mode-square", state.mode === "square");

    // Top Bar Switching
    topIconsRow.hidden = isVideo || Boolean(state.subMenu);
    topSubRow.hidden = isVideo || !state.subMenu;
    videoTopRow.hidden = !isVideo;

    // Flash icon state
    const flashOn = state.flashMode === "on";
    const flashOff = state.flashMode === "off";
    flashBtn.classList.toggle("is-on", flashOn);
    flashBtn.classList.toggle("is-off", flashOff);
    flashSlash.setAttribute("opacity", flashOff ? "1" : "0");
    flashSlashFg.setAttribute("opacity", flashOff ? "1" : "0");
    videoFlashBtn.classList.toggle("is-on", flashOn);
    videoFlashBtn.classList.toggle("is-off", flashOff);
    vFlashSlash.setAttribute("opacity", flashOff ? "1" : "0");
    vFlashSlashFg.setAttribute("opacity", flashOff ? "1" : "0");

    // HDR state
    hdrBtn.classList.toggle("is-on", state.hdrMode === "on");
    hdrBtn.classList.toggle("is-off", state.hdrMode === "off");
    hdrLabel.textContent = state.hdrMode === "off" ? "HDR" : (state.hdrMode === "auto" ? "HDR A" : "HDR");
    hdrActivePill.hidden = isVideo || state.hdrMode !== "on";

    // Live Photos
    liveBtn.classList.toggle("is-on", state.liveOn);
    liveBadge.hidden = isVideo || !state.liveOn;

    // Timer
    timerBtn.classList.toggle("is-on", state.timerSec > 0);
    timerBadge.hidden = state.timerSec <= 0;
    timerBadge.textContent = `${state.timerSec}s`;

    // Filters & Light Streak
    filterBtn.classList.toggle("is-on", state.filterIdx > 0 || state.filterOpen);
    filterStripWrap.hidden = isVideo || !state.filterOpen;
    if (streakChipEl) {
      streakChipEl.textContent = STREAK_LEVELS[state.streakIdx].label;
      streakChipEl.classList.toggle("active", state.streakIdx > 0);
    }
    filterStrip.querySelectorAll(".filter-chip[data-idx]").forEach((el) => {
      el.classList.toggle("active", Number(el.dataset.idx) === state.filterIdx);
    });

    // Mic (opt-in inside VIDEO mode)
    micBtn.classList.toggle("is-on", state.micEnabled);
    micSlash.setAttribute("opacity", state.micEnabled ? "0" : "1");
    micSlashFg.setAttribute("opacity", state.micEnabled ? "0" : "1");

    // Viewfinder badges
    flashLookPill.hidden = isVideo || !flashOn;
    sampleImg.hidden = !state.sampleMode;
    sampleBadge.hidden = !state.sampleMode;
    aeafLockPill.hidden = !state.aeafLocked;
    ruleGrid.classList.toggle("hidden-grid", !state.gridVisible);

    // Bottom mode rail & shutter
    modeBtns.forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
    shutterBtn.classList.toggle("video-mode", isVideo);
    shutterBtn.setAttribute("aria-label", isVideo ? (state.isRecording ? "Stop Video" : "Record Video") : "Take Photo");
    centerModeRail();
  }

  function setMode(nextMode) {
    if (state.isRecording || !MODES.includes(nextMode) || state.mode === nextMode) return;
    haptic(6);
    state.mode = nextMode;
    state.subMenu = null;
    if (nextMode === "video") state.filterOpen = false;
    syncUI();
    layoutViewfinder();
    renderNow();
  }

  async function toggleTorch(on) {
    const track = state.stream && state.stream.getVideoTracks()[0];
    if (track && track.getCapabilities && track.getCapabilities().torch) {
      try { await track.applyConstraints({ advanced: [{ torch: on }] }); } catch { /* ignore */ }
    }
  }

  async function renderProcessedPhoto(source, srcW, srcH, autoFired) {
    const targetAspect = getTargetAspect();
    let outW = srcW;
    let outH = srcH;
    if (srcW / Math.max(srcH, 1) > targetAspect) {
      outW = Math.round(srcH * targetAspect);
    } else {
      outH = Math.round(srcW / targetAspect);
    }
    const maxDim = 2048;
    if (Math.max(outW, outH) > maxDim) {
      const s = maxDim / Math.max(outW, outH);
      outW = Math.round(outW * s);
      outH = Math.round(outH * s);
    }
    outW = Math.max(2, outW - (outW % 2));
    outH = Math.max(2, outH - (outH % 2));

    const eng = ensurePhotoEngine();
    if (eng && eng.supported) {
      const ok = eng.render(source, srcW, srcH, outW, outH, getRenderOpts(performance.now() * 0.001, true, autoFired));
      if (ok) {
        return new Promise((res) => offscreenPhotoCanvas.toBlob(res, "image/jpeg", 0.92));
      }
    }
    return null;
  }

  async function capturePhoto() {
    if (state.isCapturing) return;
    const src = getLiveSource();
    if (!src) {
      showToast("No camera — tap Sample to preview");
      return;
    }

    state.isCapturing = true;
    const sceneLum = previewEngine.sampleSceneLuma();
    const autoFired = state.flashMode === "auto" && sceneLum < 0.28;
    const shouldFlash = state.flashMode === "on" || autoFired;

    try {
      if (shouldFlash) {
        screenFlash.classList.add("active");
        if (!state.sampleMode && state.facingMode === "environment") {
          toggleTorch(true);
        }
        await new Promise((r) => setTimeout(r, 110));
      }

      haptic(12);
      shutterBlink.classList.remove("flash");
      void shutterBlink.offsetWidth;
      shutterBlink.classList.add("flash");

      const blob = await renderProcessedPhoto(src.el, src.w, src.h, autoFired);
      if (blob) {
        const url = URL.createObjectURL(blob);
        // Generate compact square thumbnail so Photos carousel never spikes iOS Safari memory
        let thumbUrl = url;
        if (offscreenPhotoCanvas && offscreenPhotoCanvas.width > 0) {
          const tc = document.createElement("canvas");
          tc.width = 160; tc.height = 160;
          const sw = offscreenPhotoCanvas.width, sh = offscreenPhotoCanvas.height, s = Math.min(sw, sh);
          if (s > 0) {
            tc.getContext("2d").drawImage(offscreenPhotoCanvas, (sw - s) / 2, (sh - s) / 2, s, s, 0, 0, 160, 160);
            thumbUrl = tc.toDataURL("image/jpeg", 0.80);
          }
        }
        await addItemToGallery({
          id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          type: "photo",
          url,
          blob,
          thumbUrl,
          ext: "jpg",
          mime: "image/jpeg",
          modeTag: state.mode,
          createdAt: Date.now()
        });
      }
    } finally {
      if (shouldFlash) {
        setTimeout(() => {
          screenFlash.classList.remove("active");
          toggleTorch(false);
        }, 70);
      }
      state.isCapturing = false;
    }
  }

  async function startRecording() {
    if (!previewEngine.supported || !sensorCanvas.captureStream) {
      showToast("Video recording unavailable");
      return;
    }
    const videoStream = sensorCanvas.captureStream(30);
    const tracks = [...videoStream.getVideoTracks()];

    // Only request microphone if user explicitly toggled Mic ON inside VIDEO mode
    if (state.micEnabled && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        const aStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        state.audioStream = aStream;
        aStream.getAudioTracks().forEach((t) => tracks.push(t));
      } catch {
        showToast("Mic denied — recording silent video");
      }
    }

    if (state.flashMode === "on" && state.facingMode === "environment") {
      toggleTorch(true);
    }

    const combined = new MediaStream(tracks);
    state.fxStream = videoStream;
    state.recordedChunks = [];
    const mimes = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp8", "video/webm"];
    const mimeType = mimes.find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) || "";

    try {
      state.mediaRecorder = new MediaRecorder(combined, mimeType ? { mimeType, videoBitsPerSecond: 4500000 } : undefined);
    } catch {
      stopTracks(videoStream);
      stopTracks(state.audioStream);
      state.audioStream = null;
      showToast("MediaRecorder unsupported");
      return;
    }

    state.mediaRecorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) state.recordedChunks.push(e.data); };
    state.mediaRecorder.onstop = async () => {
      toggleTorch(false);
      stopTracks(state.fxStream);
      stopTracks(state.audioStream);
      state.fxStream = null;
      state.audioStream = null;
      const bType = state.mediaRecorder.mimeType || mimeType || "video/mp4";
      const blob = new Blob(state.recordedChunks, { type: bType });
      const url = URL.createObjectURL(blob);
      const tc = document.createElement("canvas");
      tc.width = 160; tc.height = 160;
      const sw = sensorCanvas.width, sh = sensorCanvas.height, s = Math.min(sw, sh);
      if (s > 0) tc.getContext("2d").drawImage(sensorCanvas, (sw - s) / 2, (sh - s) / 2, s, s, 0, 0, 160, 160);
      await addItemToGallery({
        id: `v_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: "video",
        url,
        blob,
        thumbUrl: tc.toDataURL("image/jpeg", 0.85),
        ext: bType.includes("webm") ? "webm" : "mp4",
        mime: bType,
        modeTag: "video",
        createdAt: Date.now()
      });
    };

    state.mediaRecorder.start(250);
    state.isRecording = true;
    shutterBtn.classList.add("recording");
    recDot.hidden = false;
    state.recStartMs = Date.now();
    timerText.textContent = "00:00:00";
    state.timerInterval = setInterval(() => {
      const sec = Math.floor((Date.now() - state.recStartMs) / 1000);
      timerText.textContent = [Math.floor(sec / 3600), Math.floor((sec % 3600) / 60), sec % 60]
        .map((v) => String(v).padStart(2, "0")).join(":");
    }, 250);
  }

  function stopRecording() {
    if (state.mediaRecorder && state.mediaRecorder.state !== "inactive") state.mediaRecorder.stop();
    state.isRecording = false;
    shutterBtn.classList.remove("recording");
    recDot.hidden = true;
    timerText.textContent = "00:00:00";
    clearInterval(state.timerInterval);
  }

  function triggerShutter() {
    if (isCountingDown) {
      clearInterval(timerCountdownId);
      isCountingDown = false;
      timerCountdown.classList.remove("visible");
      return;
    }
    if (state.mode === "video") {
      if (state.isRecording) stopRecording();
      else startRecording();
      return;
    }
    if (state.timerSec <= 0) {
      capturePhoto();
      return;
    }
    isCountingDown = true;
    let rem = state.timerSec;
    const step = () => {
      haptic(8);
      timerCountdown.textContent = String(rem);
      timerCountdown.classList.remove("visible");
      void timerCountdown.offsetWidth;
      timerCountdown.classList.add("visible");
    };
    step();
    timerCountdownId = setInterval(() => {
      rem -= 1;
      if (rem <= 0) {
        clearInterval(timerCountdownId);
        isCountingDown = false;
        timerCountdown.classList.remove("visible");
        capturePhoto();
      } else step();
    }, 1000);
  }

  // Persistent IndexedDB Gallery
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((res) => {
      if (!window.indexedDB) return res(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE_NAME)) req.result.createObjectStore(STORE_NAME, { keyPath: "id" });
      };
      req.onsuccess = () => res(req.result);
      req.onerror = () => res(null);
    });
    return dbPromise;
  }

  async function addItemToGallery(item) {
    galleryItems.unshift(item);
    thumbImg.src = item.thumbUrl || item.url;
    const db = await openDB();
    if (db) {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put({
        id: item.id, type: item.type, blob: item.blob,
        thumbUrl: item.type === "video" ? item.thumbUrl : "",
        ext: item.ext, mime: item.mime, modeTag: item.modeTag, createdAt: item.createdAt
      });
    }
    showToast(item.type === "video" ? "Video saved" : "Saved");
  }

  async function loadGallery() {
    const db = await openDB();
    if (!db) return;
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => {
      const rows = Array.isArray(req.result) ? req.result : [];
      rows.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      galleryItems = rows.map((r) => ({ ...r, url: r.blob ? URL.createObjectURL(r.blob) : "" }));
      if (galleryItems.length > 0) thumbImg.src = galleryItems[0].thumbUrl || galleryItems[0].url;
    };
  }

  function layoutCarousel() {
    carouselCardEls.forEach((card, i) => {
      const d = i - carouselPos;
      const ad = Math.abs(d);
      if (ad > 3.6) { card.style.opacity = "0"; card.style.pointerEvents = "none"; return; }
      const x = d * 64;
      const sc = ad < 0.5 ? 1.08 : 0.94;
      card.style.transform = `translate(-50%, -50%) translateX(${x.toFixed(1)}px) scale(${sc.toFixed(2)})`;
      card.style.opacity = String(Math.max(0.25, 1.0 - ad * 0.16).toFixed(2));
      card.style.borderColor = ad < 0.5 ? "#ffd60a" : "rgba(255,255,255,0.16)";
      card.style.zIndex = String(100 - Math.round(ad * 10));
      card.style.pointerEvents = "auto";
    });
  }

  function animateCarouselTo(target) {
    if (carouselRaf) cancelAnimationFrame(carouselRaf);
    const step = () => {
      if (carouselDragging) return;
      const diff = target - carouselPos;
      if (Math.abs(diff) < 0.01) { carouselPos = target; layoutCarousel(); return; }
      carouselPos += diff * 0.22;
      layoutCarousel();
      carouselRaf = requestAnimationFrame(step);
    };
    carouselRaf = requestAnimationFrame(step);
  }

  function releasePreviewVideo() {
    previewVideo.pause();
    previewVideo.removeAttribute("src");
    previewVideo.load();
  }

  function renderHero() {
    if (galleryItems.length === 0) {
      closeViewer();
      thumbImg.removeAttribute("src");
      return;
    }
    galleryIndex = Math.max(0, Math.min(galleryIndex, galleryItems.length - 1));
    const it = galleryItems[galleryIndex];
    const isP = it.type === "photo";
    previewImg.hidden = !isP;
    previewVideo.hidden = isP;
    if (isP) {
      releasePreviewVideo();
      previewImg.src = it.url;
    } else {
      previewImg.removeAttribute("src");
      previewVideo.src = it.url;
      previewVideo.play().catch(() => {});
    }
    const d = new Date(it.createdAt || Date.now());
    pvDate.textContent = `${d.getDate()} ${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][d.getMonth()]} ${d.getFullYear()}`;
    downloadLink.href = it.url;
    downloadLink.download = `iphone6s_${it.createdAt}.${it.ext}`;
  }

  function populateViewerCards() {
    galleryThumbs.innerHTML = "";
    carouselCardEls = [];
    galleryItems.forEach((it, idx) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pv-card";
      b.innerHTML = `<img src="${it.thumbUrl || it.url}" alt="" decoding="async" />`;
      b.addEventListener("click", () => {
        if (Math.abs(carouselDragMoved) > 8) return;
        galleryIndex = idx;
        renderHero();
        animateCarouselTo(idx);
      });
      galleryThumbs.appendChild(b);
      carouselCardEls.push(b);
    });
  }

  function openViewer() {
    if (state.isRecording || galleryItems.length === 0) {
      showToast("No photos yet");
      return;
    }
    clearTimeout(viewerCloseTimer);
    viewerOpen = true;
    // Free secondary offscreen WebGL2 context so iOS Safari never evicts the live camera decoder/context
    if (photoEngine) {
      try { photoEngine.dispose(); } catch { /* noop */ }
      photoEngine = null;
      offscreenPhotoCanvas = null;
    }
    galleryIndex = 0;
    carouselPos = 0;
    populateViewerCards();
    renderHero();
    layoutCarousel();
    previewModal.hidden = false;
    previewModal.style.pointerEvents = "";
    requestAnimationFrame(() => {
      if (viewerOpen) previewModal.classList.add("is-open");
    });
  }

  function closeViewer() {
    clearTimeout(viewerCloseTimer);
    viewerOpen = false;
    carouselDragging = false;
    if (carouselRaf) { cancelAnimationFrame(carouselRaf); carouselRaf = null; }
    releasePreviewVideo();
    previewImg.removeAttribute("src");
    previewModal.classList.remove("is-open");
    previewModal.style.pointerEvents = "none";
    viewerCloseTimer = setTimeout(() => {
      if (!viewerOpen) {
        previewModal.hidden = true;
        galleryThumbs.innerHTML = "";
        carouselCardEls = [];
      }
    }, 280);
    // Immediately resume camera video & WebGL loop (handles iOS Safari pause/track-end after viewing media!)
    requestAnimationFrame(() => {
      layoutViewfinder();
      resumeCameraIfNeeded();
    });
    setTimeout(() => {
      if (!viewerOpen) resumeCameraIfNeeded();
    }, 320);
  }

  // Wire Top Bar Controls
  flashBtn.addEventListener("click", () => openSubMenu("flash"));
  hdrBtn.addEventListener("click", () => openSubMenu("hdr"));
  timerBtn.addEventListener("click", () => openSubMenu("timer"));

  videoFlashBtn.addEventListener("click", () => {
    haptic(6);
    state.flashMode = state.flashMode === "on" ? "off" : "on";
    toggleTorch(state.flashMode === "on" && state.facingMode === "environment");
    syncUI();
  });

  liveBtn.addEventListener("click", () => {
    haptic(6);
    state.liveOn = !state.liveOn;
    syncUI();
    showToast(state.liveOn ? "Live On" : "Live Off");
  });

  filterBtn.addEventListener("click", () => {
    haptic(6);
    state.subMenu = null;
    state.filterOpen = !state.filterOpen;
    syncUI();
  });

  micBtn.addEventListener("click", () => {
    haptic(6);
    state.micEnabled = !state.micEnabled;
    syncUI();
    showToast(state.micEnabled ? "Video mic On" : "Video mic Off (music safe)");
  });

  // Mode rail (tap to switch; double-tap PHOTO toggles 3×3 grid!)
  let lastModeTap = 0;
  modeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const m = btn.dataset.mode;
      const now = Date.now();
      if (m === state.mode && now - lastModeTap < 340) {
        state.gridVisible = !state.gridVisible;
        syncUI();
        showToast(state.gridVisible ? "Grid On" : "Grid Off");
        lastModeTap = 0;
        return;
      }
      lastModeTap = now;
      setMode(m);
    });
  });

  shutterBtn.addEventListener("click", triggerShutter);
  switchBtn.addEventListener("click", () => {
    if (state.isRecording) return;
    haptic(8);
    switchBtn.classList.add("spinning");
    setTimeout(() => switchBtn.classList.remove("spinning"), 280);
    state.facingMode = state.facingMode === "environment" ? "user" : "environment";
    if (!state.sampleMode) initCamera();
  });

  cameraSampleBtn.addEventListener("click", () => {
    state.sampleMode = true;
    cameraStatus.hidden = true;
    syncUI();
    startRenderLoop();
    renderNow();
  });
  cameraRetryBtn.addEventListener("click", initCamera);

  thumbBtn.addEventListener("click", openViewer);
  closePreviewBtn.addEventListener("click", closeViewer);
  deleteMediaBtn.addEventListener("click", async () => {
    if (galleryItems.length === 0) return;
    const it = galleryItems[galleryIndex];
    if (!window.confirm(`Delete this ${it.type}?`)) return;
    galleryItems.splice(galleryIndex, 1);
    if (it.url) URL.revokeObjectURL(it.url);
    const db = await openDB();
    if (db) {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(it.id);
    }
    if (galleryItems.length === 0) {
      thumbImg.removeAttribute("src");
      closeViewer();
      return;
    }
    if (galleryIndex >= galleryItems.length) galleryIndex = galleryItems.length - 1;
    carouselPos = galleryIndex;
    populateViewerCards();
    renderHero();
    layoutCarousel();
    thumbImg.src = galleryItems[0].thumbUrl || galleryItems[0].url;
  });

  downloadLink.addEventListener("click", async (e) => {
    const it = galleryItems[galleryIndex];
    if (/iPad|iPhone|iPod/.test(navigator.userAgent) && it && navigator.canShare) {
      try {
        const f = new File([it.blob], `iphone6s_${it.createdAt}.${it.ext}`, { type: it.mime });
        if (navigator.canShare({ files: [f] })) {
          e.preventDefault();
          await navigator.share({ files: [f], title: "iPhone 6s Photo" });
        }
      } catch { /* user cancelled */ }
    }
  });

  // Carousel drag
  let cStartX = 0, cStartPos = 0;
  pvCarouselWrap.addEventListener("pointerdown", (e) => {
    carouselDragging = true; cStartX = e.clientX; cStartPos = carouselPos; carouselDragMoved = 0;
    pvCarouselWrap.setPointerCapture(e.pointerId);
  });
  pvCarouselWrap.addEventListener("pointermove", (e) => {
    if (!carouselDragging) return;
    const dx = e.clientX - cStartX; carouselDragMoved = Math.abs(dx);
    carouselPos = Math.max(-0.35, Math.min(galleryItems.length - 0.65, cStartPos - dx / 64));
    layoutCarousel();
    const near = Math.max(0, Math.min(galleryItems.length - 1, Math.round(carouselPos)));
    if (near !== galleryIndex) { galleryIndex = near; renderHero(); }
  });
  pvCarouselWrap.addEventListener("pointerup", () => {
    if (!carouselDragging) return;
    carouselDragging = false;
    const t = Math.max(0, Math.min(galleryItems.length - 1, Math.round(carouselPos)));
    galleryIndex = t; renderHero(); animateCarouselTo(t);
  });

  // Tap-to-focus, long-press AE/AF LOCK, vertical EV drag, horizontal mode swipe, pinch-to-zoom
  let vfStartX = 0, vfStartY = 0, vfStartEV = 0, vfDraggingEV = false, vfPinchDist = 0, vfPinchZoom = 1, vfLastTouchMs = 0, vfLongFired = false;

  function updateSpotEVVisual() {
    const pct = 50 - (state.spotEV / 2.0) * 40;
    exposureSun.style.top = `${pct}%`;
    expLineTop.style.height = `${Math.max(0, pct - 11)}%`;
    expLineBottom.style.height = `${Math.max(0, 100 - pct - 11)}%`;
    exposureReadout.textContent = `${state.spotEV > 0 ? "+" : ""}${state.spotEV.toFixed(1)}`;
  }

  function triggerFocus(cx, cy, lock = false) {
    const r = viewfinder.getBoundingClientRect();
    const x = Math.max(38, Math.min(r.width - 38, cx - r.left));
    const y = Math.max(50, Math.min(r.height - 50, cy - r.top));
    focusControl.style.left = `${x}px`;
    focusControl.style.top = `${y}px`;
    focusControl.classList.toggle("flip-left", x > r.width * 0.68);
    focusControl.classList.remove("pulsing", "dimmed");
    void focusControl.offsetWidth;
    focusControl.classList.add("active", "pulsing");
    focusActive = true;
    state.focusX = x / r.width;
    state.focusY = y / r.height;
    state.targetFocusStrength = 0.72;
    state.aeafLocked = lock;
    syncUI();
    updateSpotEVVisual();
    renderNow();
    clearTimeout(focusDimTimeout); clearTimeout(focusHideTimeout);
    if (!lock) {
      focusDimTimeout = setTimeout(() => focusControl.classList.add("dimmed"), 1900);
      focusHideTimeout = setTimeout(() => { focusControl.classList.remove("active", "dimmed"); focusActive = false; }, 3400);
    }
  }

  viewfinder.addEventListener("touchstart", (e) => {
    if (filterStripWrap.contains(e.target) || cameraStatus.contains(e.target)) return;
    vfLastTouchMs = Date.now();
    state.subMenu = null;
    if (e.touches.length === 2) {
      clearTimeout(longPressTimer);
      vfPinchDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      vfPinchZoom = state.zoomFactor;
      return;
    }
    if (e.touches.length === 1) {
      vfStartX = e.touches[0].clientX;
      vfStartY = e.touches[0].clientY;
      vfStartEV = state.spotEV;
      vfDraggingEV = false;
      vfLongFired = false;
      const lx = vfStartX, ly = vfStartY;
      clearTimeout(longPressTimer);
      longPressTimer = setTimeout(() => {
        vfLongFired = true;
        haptic(16);
        triggerFocus(lx, ly, true);
      }, 520);
    }
  }, { passive: true });

  viewfinder.addEventListener("touchmove", (e) => {
    if (e.touches.length === 2 && vfPinchDist > 0) {
      e.preventDefault();
      clearTimeout(longPressTimer);
      const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      applyZoom(vfPinchZoom * (d / vfPinchDist));
      renderNow();
      return;
    }
    if (e.touches.length === 1) {
      const dx = e.touches[0].clientX - vfStartX;
      const dy = e.touches[0].clientY - vfStartY;
      if (Math.hypot(dx, dy) > 8) clearTimeout(longPressTimer);
      if (focusActive && Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        e.preventDefault();
        vfDraggingEV = true;
        focusControl.classList.add("adjusting");
        state.spotEV = Math.max(-2.0, Math.min(2.0, Math.round((vfStartEV + (-dy / 160) * 3.0) * 10) / 10));
        updateSpotEVVisual();
        renderNow();
      }
    }
  }, { passive: false });

  viewfinder.addEventListener("touchend", (e) => {
    clearTimeout(longPressTimer);
    if (filterStripWrap.contains(e.target) || cameraStatus.contains(e.target)) return;
    if (e.touches.length < 2) vfPinchDist = 0;
    if (vfDraggingEV) { vfDraggingEV = false; focusControl.classList.remove("adjusting"); return; }
    if (vfLongFired) return;
    if (e.changedTouches.length === 1) {
      const dx = e.changedTouches[0].clientX - vfStartX;
      const dy = e.changedTouches[0].clientY - vfStartY;
      if (Math.abs(dx) > 58 && Math.abs(dx) > Math.abs(dy) * 1.4 && !state.isRecording) {
        const cur = MODES.indexOf(state.mode);
        const next = dx < 0 ? Math.min(MODES.length - 1, cur + 1) : Math.max(0, cur - 1);
        setMode(MODES[next]);
        return;
      }
      triggerFocus(e.changedTouches[0].clientX, e.changedTouches[0].clientY, false);
    }
  }, { passive: true });

  viewfinder.addEventListener("wheel", (e) => {
    e.preventDefault();
    applyZoom(state.zoomFactor - e.deltaY * 0.003);
    renderNow();
  }, { passive: false });

  viewfinder.addEventListener("click", (e) => {
    if (Date.now() - vfLastTouchMs < 600) return;
    if (filterStripWrap.contains(e.target) || cameraStatus.contains(e.target)) return;
    state.subMenu = null;
    triggerFocus(e.clientX, e.clientY, false);
  });

  sampleImg.addEventListener("load", () => { if (state.sampleMode) renderNow(); });
  window.addEventListener("resize", layoutViewfinder);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stopCamera();
    } else {
      resumeCameraIfNeeded();
    }
  });
  window.addEventListener("pageshow", () => {
    resumeCameraIfNeeded();
  });
  window.addEventListener("focus", () => {
    resumeCameraIfNeeded();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { state.subMenu = null; state.filterOpen = false; closeViewer(); syncUI(); }
  });

  // Boot iPhone 6s Camera
  buildFilterStrip();
  syncUI();
  requestAnimationFrame(layoutViewfinder);
  loadGallery();
  initCamera();
})();
