/* AM Cam — Unified Multi-Camera Controller
 * Atomic camera switching (W170, GRD R, FXN R, OFM R, iPhone 5c) -> real-time WebGL2 DSP
 * -> .5 / 1x / 2x zoom steps -> WB XY Pad -> exact live/still/video parity.
 * All cameras & video recording 100% free and unlocked. Preserves background music (audio: false, no Web Audio API).
 */
(() => {
  "use strict";

  const { SignatureCameraEngine } = window.Camera01Engine;
  const { CAMERAS, RATIOS, WB_ORBS, LENS_ORBS, FOCAL_STEPS, ZOOM_STEPS, getCameraById } = window.AMCamRegistry;

  // DOM References
  const stage = document.getElementById("stage");
  const vfRegion = document.getElementById("vfRegion");
  const viewfinder = document.getElementById("viewfinder");
  const focalReadout = document.getElementById("focalReadout");
  const activeCamChip = document.getElementById("activeCamChip");
  const modeSeg = document.getElementById("modeSeg");
  const modeSegPhoto = document.getElementById("modeSegPhoto");
  const modeSegVideo = document.getElementById("modeSegVideo");
  const videoEl = document.getElementById("cameraVideo");
  const sampleImg = document.getElementById("sampleImg");
  const sensorCanvas = document.getElementById("sensorCanvas");
  const ruleGrid = document.getElementById("ruleGrid");
  const zoomPillBar = document.getElementById("zoomPillBar");
  const zoomStepBtns = Array.from(document.querySelectorAll(".zoom-step-btn"));
  const doubleBadge = document.getElementById("doubleBadge");
  const sampleBadge = document.getElementById("sampleBadge");
  const aeafLockPill = document.getElementById("aeafLockPill");
  const zoomBadge = document.getElementById("zoomBadge");
  const timerWrap = document.getElementById("timerWrap");
  const timerText = document.getElementById("timerText");
  const timerCountdown = document.getElementById("timerCountdown");
  const shutterBlink = document.getElementById("shutterBlink");
  const screenFlash = document.getElementById("screenFlash");
  const cameraStatus = document.getElementById("cameraStatus");
  const cameraStatusMsg = document.getElementById("cameraStatusMsg");
  const cameraSampleBtn = document.getElementById("cameraSampleBtn");
  const cameraRetryBtn = document.getElementById("cameraRetryBtn");

  // Focus & Spot-EV
  const focusControl = document.getElementById("focusControl");
  const expLineTop = document.getElementById("expLineTop");
  const expLineBottom = document.getElementById("expLineBottom");
  const exposureSun = document.getElementById("exposureSun");
  const exposureReadout = document.getElementById("exposureReadout");

  // Parameter Bar & Secondary Strips
  const moreMenuBtn = document.getElementById("moreMenuBtn");
  const profileSheetBtn = document.getElementById("profileSheetBtn");
  const profileSlash = document.getElementById("profileSlash");
  const wbPadToggleBtn = document.getElementById("wbPadToggleBtn");
  const focalBtn = document.getElementById("focalBtn");
  const evPillBtn = document.getElementById("evPillBtn");
  const evPillText = document.getElementById("evPillText");
  const wbOrbsToggleBtn = document.getElementById("wbOrbsToggleBtn");
  const orbMiniPreview = document.getElementById("orbMiniPreview");

  const stripTools = document.getElementById("stripTools");
  const stripWBPad = document.getElementById("stripWBPad");
  const stripWBOrbs = document.getElementById("stripWBOrbs");
  const wbOrbsRow = document.getElementById("wbOrbsRow");

  // Tool Buttons
  const importPhotoBtn = document.getElementById("importPhotoBtn");
  const importFileInput = document.getElementById("importFileInput");
  const doubleExpBtn = document.getElementById("doubleExpBtn");
  const timerBtn = document.getElementById("timerBtn");
  const timerBadge = document.getElementById("timerBadge");
  const flashBtn = document.getElementById("flashBtn");
  const flashSlash = document.getElementById("flashSlash");
  const switchBtn = document.getElementById("switchBtn");

  // WB XY Pad
  const wbReadout = document.getElementById("wbReadout");
  const wbXYPad = document.getElementById("wbXYPad");
  const wbKnob = document.getElementById("wbKnob");
  const wbAutoBtn = document.getElementById("wbAutoBtn");
  const wbDaylightBtn = document.getElementById("wbDaylightBtn");
  const wbTungstenBtn = document.getElementById("wbTungstenBtn");

  // Bottom Shutter Dock
  const thumbBtn = document.getElementById("thumbBtn");
  const thumbImg = document.getElementById("thumbImg");
  const shutterBtn = document.getElementById("shutterBtn");
  const camDrawerBtn = document.getElementById("camDrawerBtn");
  const activeCamIcon = document.getElementById("activeCamIcon");
  const dockCollapseBtn = document.getElementById("dockCollapseBtn");

  // Sheets & Camera Drawer
  const sheetBackdrop = document.getElementById("sheetBackdrop");
  const profileSheet = document.getElementById("profileSheet");
  const fxnCards = Array.from(document.querySelectorAll(".fxn-card"));
  const fxnDesc = document.getElementById("fxnDesc");
  const ratioCards = Array.from(document.querySelectorAll(".ratio-card"));

  const cameraDrawer = document.getElementById("cameraDrawer");
  const amStudioBanner = document.getElementById("amStudioBanner");
  const proStatusText = document.getElementById("proStatusText");
  const proStatusPill = document.getElementById("proStatusPill");
  const sampleModeBtn = document.getElementById("sampleModeBtn");
  const sampleBtnLabel = document.getElementById("sampleBtnLabel");
  const drawerResetBtn = document.getElementById("drawerResetBtn");
  const camRow1 = document.getElementById("camRow1");
  const lensOrbsGroup = document.getElementById("lensOrbsGroup");
  const frameBorderBtn = document.getElementById("frameBorderBtn");
  const rgbSplitBtn = document.getElementById("rgbSplitBtn");
  const drawerDismissBtn = document.getElementById("drawerDismissBtn");
  const smearControlRow = document.getElementById("smearControlRow");
  const smearSlider = document.getElementById("smearSlider");
  const smearValue = document.getElementById("smearValue");

  // Photo Viewer Modal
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

  // Atomic App State
  const state = {
    camId: "w170",
    captureMode: "photo", // "photo" | "video" (both 100% unlocked & free)
    ratioKey: "4:3",
    focalIdx: 1,
    evStep: 0,            // -8..+6 UI readout (* 0.14 EV)
    spotEV: 0.0,          // -2..+2 tap-to-focus spot EV
    fxnProfile: 1,        // 1 = FXN 2, 0 = FXN
    wbTemp: 5500,         // 2500..9500K
    wbTint: 0,            // -10..+10
    smearAmount: 0.65,    // 0.0..1.0 W170-only point-source smear intensity
    wbMode: "auto",       // "auto" | "daylight" | "tungsten" | "manual"
    activeOrbIdx: 0,
    lensOrb: 0,           // 0..4
    frameBorder: false,
    rgbSplit: false,
    gridVisible: true,
    stripMode: "tools",   // "tools" | "wb-pad" | "wb-orbs"
    stripCollapsed: false,
    sampleMode: false,
    flashIdx: 0,          // 0=auto, 1=on, 2=off
    timerIdx: 0,          // 0=off, 1=3s, 2=10s
    doubleExpOn: false,
    doubleShotCanvas: null,
    facingMode: "environment",
    zoomFactor: 1.0,      // requested logical zoom (0.5, 1.0, 2.0, or pinch 0.5..2.5)
    hwZoomApplied: 1.0,   // actual hardware track zoom currently applied
    hardwareZoom: false,
    minZoom: 1.0,
    maxZoom: 2.5,
    focusX: 0.5,
    focusY: 0.5,
    focusStrength: 0.0,
    targetFocusStrength: 0.0,
    isRecording: false,
    isCapturing: false,
    stream: null,
    fxStream: null,
    initInFlight: null,
    mediaRecorder: null,
    recordedChunks: [],
    recStartMs: 0,
    timerInterval: null
  };

  // Restore last selected camera safely
  try {
    const savedCam = localStorage.getItem("amcam_v12_cam_id") || localStorage.getItem("amcam_v7_cam_id");
    const c = getCameraById(savedCam || "w170");
    state.camId = c.id;
    state.ratioKey = c.defaultRatio;
    state.wbTemp = c.defaultWB.temp;
    state.wbTint = c.defaultWB.tint;
    state.evStep = c.defaultEV;
    const fIdx = FOCAL_STEPS.indexOf(c.defaultFocal);
    if (fIdx >= 0) state.focalIdx = fIdx;
  } catch { /* ignore */ }

  const flashModes = ["auto", "on", "off"];
  const timerOptions = [0, 3, 10];
  const evStepsCycle = [-8, -6, -4, -2, 0, 2, 4, 6];

  // WebGL2 Engines (preview + dedicated offscreen photo capture engine for exact parity)
  const previewEngine = new SignatureCameraEngine(sensorCanvas);
  let offscreenPhotoCanvas = null;
  let photoEngine = null;
  let rafId = null;
  let toastTimeout = null;
  let zoomTimeout = null;
  let timerCountdownId = null;
  let isCountingDown = false;
  let focusDimTimeout = null;
  let focusHideTimeout = null;
  let focusActive = false;
  let activeSheet = null;
  let camTileEls = [];
  let lensOrbEls = [];
  let wbOrbEls = [];

  // Gallery State (IndexedDB)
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

  // Device gyro micro-stabilization
  let stabX = 0, stabY = 0, targetStabX = 0, targetStabY = 0, gyroActive = false;
  window.addEventListener("devicemotion", (e) => {
    const rr = e.rotationRate;
    if (!rr || (rr.alpha === null && rr.beta === null)) return;
    gyroActive = true;
    targetStabX = Math.max(-0.015, Math.min(0.015, targetStabX * 0.86 - (rr.alpha || 0) * 0.00016));
    targetStabY = Math.max(-0.015, Math.min(0.015, targetStabY * 0.86 - (rr.beta || 0) * 0.00016));
  }, { passive: true });

  function haptic(ms = 8) {
    if (navigator.vibrate) navigator.vibrate(ms);
  }

  function showToast(msg) {
    saveToast.textContent = msg;
    saveToast.classList.add("visible");
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => saveToast.classList.remove("visible"), 1900);
  }

  function stopTracks(stream) {
    if (!stream) return;
    stream.getTracks().forEach((t) => { try { t.stop(); } catch { /* noop */ } });
  }

  function getActiveCamera() {
    return getCameraById(state.camId);
  }

  function getCurrentEV() {
    return state.evStep * 0.14 + state.spotEV;
  }

  function getRatioAspect() {
    const r = RATIOS[state.ratioKey];
    return r ? r.aspect : 3 / 4;
  }

  function ensurePhotoEngine() {
    if (!offscreenPhotoCanvas) offscreenPhotoCanvas = document.createElement("canvas");
    if (!photoEngine || !photoEngine.supported) photoEngine = new SignatureCameraEngine(offscreenPhotoCanvas);
    return photoEngine;
  }

  // Compute exact shader zoom crop (identical across preview, still capture & video recording!)
  function getShaderZoom() {
    if (state.sampleMode || !state.hardwareZoom) {
      return Math.max(1.0, Math.min(2.5, state.zoomFactor));
    }
    const desired = Math.max(state.minZoom, Math.min(2.5, state.zoomFactor));
    const applied = Math.max(0.5, state.hwZoomApplied || 1.0);
    return Math.max(1.0, Math.min(2.5, desired / applied));
  }

  function applyHardwareZoomIfPossible(targetZoom) {
    const clampedLogical = Math.max(0.5, Math.min(2.5, targetZoom));
    state.zoomFactor = clampedLogical;
    const track = state.stream && state.stream.getVideoTracks()[0];
    if (!state.sampleMode && state.hardwareZoom && track && track.applyConstraints) {
      const hwTarget = Math.max(state.minZoom, Math.min(state.maxZoom, clampedLogical));
      state.hwZoomApplied = hwTarget;
      track.applyConstraints({ advanced: [{ zoom: hwTarget }] }).catch(() => {
        state.hwZoomApplied = 1.0;
      });
    } else {
      state.hwZoomApplied = 1.0;
    }
  }

  function setZoomStep(stepVal, fromUser = true) {
    const z = Math.max(0.5, Math.min(2.5, Number(stepVal) || 1.0));
    applyHardwareZoomIfPossible(z);
    updateZoomReadout();
    renderNow();
    if (fromUser && z < 0.9 && (!state.hardwareZoom || state.minZoom > 0.85)) {
      showToast(".5x wide (max sensor FOV)");
    }
  }

  function updateZoomReadout() {
    const baseMm = getActiveCamera().id === "iphone-5c" ? 26 : 24;
    const shownFactor = state.zoomFactor < 0.9 && (!state.hardwareZoom || state.minZoom > 0.85)
      ? 1.0
      : state.zoomFactor;
    const mm = Math.round(baseMm * shownFactor);
    focalReadout.textContent = `${mm}mm`;
    focalBtn.textContent = String(mm);

    // Highlight closest quick zoom step (.5 / 1x / 2)
    let closest = ZOOM_STEPS[1].value;
    let bestDist = Infinity;
    ZOOM_STEPS.forEach((s) => {
      const d = Math.abs(state.zoomFactor - s.value);
      if (d < bestDist) { bestDist = d; closest = s.value; }
    });
    zoomStepBtns.forEach((btn) => {
      btn.classList.toggle("active", Math.abs(Number(btn.dataset.zoom) - closest) < 0.01);
    });
  }

  // Dynamic viewport-accurate viewfinder sizing (never clips or overlaps on any phone!)
  function layoutViewfinder() {
    const rect = vfRegion.getBoundingClientRect();
    const availW = Math.max(180, rect.width - 32);
    const availH = Math.max(160, rect.height - 34);
    const targetAspect = getRatioAspect();

    let w = availW;
    let h = w / targetAspect;
    if (h > availH) {
      h = availH;
      w = h * targetAspect;
    }
    viewfinder.style.width = `${Math.round(w)}px`;
    viewfinder.style.height = `${Math.round(h)}px`;
    updateZoomReadout();
  }

  // SINGLE source of truth for preview, offscreen photo capture, AND video recording uniforms!
  function getRenderOpts(timeSec) {
    const cam = getActiveCamera();
    return {
      time: timeSec,
      mirror: !state.sampleMode && state.facingMode === "user",
      zoom: getShaderZoom(),
      exposureEV: getCurrentEV(),
      camIdx: cam.camIdx,
      smearAmount: cam.supportsSmear ? state.smearAmount : 0.0,
      fxnProfile: cam.supportsFXN ? state.fxnProfile : 0,
      wbTemp: state.wbTemp,
      wbTint: state.wbTint,
      lensOrb: state.lensOrb,
      frameBorder: state.frameBorder,
      rgbSplit: state.rgbSplit,
      stabX: gyroActive && !state.sampleMode ? stabX : 0,
      stabY: gyroActive && !state.sampleMode ? stabY : 0,
      focusX: state.focusX,
      focusY: 1.0 - state.focusY,
      focusStrength: state.focusStrength
    };
  }

  function renderNow() {
    if (!previewEngine.supported) return;
    const src = getLiveSource();
    if (!src) return;
    const rect = viewfinder.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let outW = Math.max(320, Math.min(1080, Math.round(rect.width * dpr)));
    let outH = Math.max(320, Math.round(outW / getRatioAspect()));
    outW -= outW % 2;
    outH -= outH % 2;
    previewEngine.render(src.el, src.w, src.h, outW, outH, getRenderOpts(performance.now() * 0.001));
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

  function renderLoop(ts) {
    rafId = requestAnimationFrame(renderLoop);
    if (!previewEngine.supported) return;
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
    let outH = Math.max(320, Math.round(outW / getRatioAspect()));
    outW -= outW % 2;
    outH -= outH % 2;

    previewEngine.render(src.el, src.w, src.h, outW, outH, getRenderOpts(ts * 0.001));
  }

  function startRenderLoop() {
    if (!rafId) rafId = requestAnimationFrame(renderLoop);
  }

  // Real Device Camera Initialization (video-only, no Web Audio API — preserves Spotify / Apple Music)
  async function initCamera() {
    if (state.initInFlight) return state.initInFlight;
    state.initInFlight = (async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        cameraStatusMsg.textContent = "Camera unavailable — try Sample preview.";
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
          const caps = track.getCapabilities ? track.getCapabilities() : {};
          state.hardwareZoom = Boolean(caps && caps.zoom);
          state.minZoom = caps && caps.zoom && typeof caps.zoom.min === "number" ? caps.zoom.min : 1.0;
          state.maxZoom = caps && caps.zoom && typeof caps.zoom.max === "number" ? Math.min(caps.zoom.max, 4.0) : 2.5;
          applyHardwareZoomIfPossible(state.zoomFactor);
        }
        sensorCanvas.hidden = !previewEngine.supported;
        cameraStatus.hidden = true;
        startRenderLoop();
      } catch {
        cameraStatusMsg.textContent = "Camera access denied or missing.";
        cameraStatus.hidden = false;
        startRenderLoop();
      } finally {
        state.initInFlight = null;
      }
    })();
    return state.initInFlight;
  }

  function stopCamera() {
    if (state.isRecording) stopRecording();
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    stopTracks(state.stream);
    state.stream = null;
    stopTracks(state.fxStream);
    state.fxStream = null;
    videoEl.srcObject = null;
  }

  // Build 5-Camera Row & Orbs from AMCamRegistry
  function buildCameraDrawer() {
    camRow1.innerHTML = "";
    camTileEls = [];

    CAMERAS.forEach((cam) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cam-drawer-tile";
      btn.dataset.camId = cam.id;
      btn.innerHTML = `
        <span class="cam-drawer-img"><img src="${cam.icon}" alt="${cam.name}" /></span>
        <span class="cam-drawer-name">${cam.shortName}</span>
      `;
      btn.addEventListener("click", () => selectCamera(cam.id));
      camRow1.appendChild(btn);
      camTileEls.push(btn);
    });

    // Optical Lens Filter Orbs
    lensOrbsGroup.innerHTML = "";
    lensOrbEls = [];
    LENS_ORBS.filter((o) => o.id > 0).forEach((orb) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "lens-orb-btn";
      btn.dataset.orb = String(orb.id);
      btn.style.background = orb.css;
      btn.setAttribute("aria-label", orb.name);
      btn.addEventListener("click", () => {
        haptic(6);
        state.lensOrb = state.lensOrb === orb.id ? 0 : orb.id;
        syncUI();
        renderNow();
        showToast(state.lensOrb ? `Lens: ${orb.name}` : "Lens filter off");
      });
      lensOrbsGroup.appendChild(btn);
      lensOrbEls.push(btn);
    });

    // 5 Glowing WB Orbs Strip
    wbOrbsRow.innerHTML = "";
    wbOrbEls = [];
    WB_ORBS.forEach((orb, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "wb-orb-btn";
      btn.setAttribute("aria-label", orb.label);
      btn.innerHTML = `<span class="wb-orb-dot" style="background:${orb.css}"></span>`;
      btn.addEventListener("click", () => {
        haptic(6);
        state.activeOrbIdx = idx;
        state.wbTemp = orb.temp;
        state.wbTint = orb.tint;
        state.wbMode = idx === 0 ? "auto" : "manual";
        syncUI();
        renderNow();
        showToast(`WB: ${orb.label} (${orb.temp}K)`);
      });
      wbOrbsRow.appendChild(btn);
      wbOrbEls.push(btn);
    });
  }

  // Atomic Camera Profile Transition (updates shader, ratio, EV, WB, zoom, dock icon, and clears W170 smear FBO!)
  function selectCamera(camId) {
    if (state.isRecording) return;
    const cam = getCameraById(camId);
    haptic(8);
    state.camId = cam.id;
    state.ratioKey = cam.defaultRatio;
    state.wbTemp = cam.defaultWB.temp;
    state.wbTint = cam.defaultWB.tint;
    state.wbMode = "auto";
    state.evStep = cam.defaultEV;
    state.frameBorder = Boolean(cam.defaultFrameBorder);
    state.spotEV = 0.0;

    if (cam.id === "iphone-5c") {
      applyHardwareZoomIfPossible(1.0);
    } else {
      const fIdx = FOCAL_STEPS.indexOf(cam.defaultFocal);
      if (fIdx >= 0) state.focalIdx = fIdx;
      applyHardwareZoomIfPossible(1.0);
    }

    try { localStorage.setItem("amcam_v12_cam_id", cam.id); } catch { /* ignore */ }
    syncUI();
    layoutViewfinder();
    renderNow();
    const tintStr = cam.defaultWB.tint > 0 ? `+${cam.defaultWB.tint}` : `${cam.defaultWB.tint}`;
    showToast(`${cam.name} • ${cam.defaultRatio} • ${cam.defaultWB.temp}K ${tintStr}`);
  }

  function setCaptureMode(mode) {
    if (state.isRecording || (mode !== "photo" && mode !== "video")) return;
    haptic(6);
    state.captureMode = mode;
    syncUI();
    showToast(mode === "video" ? `${getActiveCamera().name} Video` : `${getActiveCamera().name} Photo`);
  }

  // Sync Every UI Element to Current State
  function syncUI() {
    const cam = getActiveCamera();
    activeCamChip.textContent = cam.shortName;
    activeCamIcon.src = cam.icon;
    activeCamIcon.alt = cam.name;

    // Segmented PHOTO | VIDEO toggle (both 100% free & unlocked)
    const isVideo = state.captureMode === "video";
    modeSegPhoto.classList.toggle("active", !isVideo);
    modeSegVideo.classList.toggle("active", isVideo);
    modeSegPhoto.setAttribute("aria-selected", String(!isVideo));
    modeSegVideo.setAttribute("aria-selected", String(isVideo));
    modeSeg.hidden = state.isRecording;

    updateZoomReadout();
    evPillText.textContent = state.evStep > 0 ? `+${state.evStep}` : String(state.evStep);
    shutterBtn.classList.toggle("video-mode", isVideo);

    // Strip mode
    stage.classList.toggle("strip-wb-pad", state.stripMode === "wb-pad" && !state.stripCollapsed);
    stage.classList.toggle("strip-wb-orbs", state.stripMode === "wb-orbs" && !state.stripCollapsed);
    stage.classList.toggle("strip-collapsed", state.stripCollapsed);
    stripTools.classList.toggle("active", state.stripMode === "tools");
    stripWBPad.classList.toggle("active", state.stripMode === "wb-pad");
    stripWBOrbs.classList.toggle("active", state.stripMode === "wb-orbs");

    // WB Readout & Knob Position
    wbReadout.textContent = `${Math.round(state.wbTemp)}K ${state.wbTint > 0 ? "+" : ""}${state.wbTint}`;
    const kx = ((state.wbTemp - 2500) / (9500 - 2500)) * 100;
    const ky = (1 - (state.wbTint + 10) / 20) * 100;
    wbKnob.style.left = `${Math.max(5, Math.min(95, kx))}%`;
    wbKnob.style.top = `${Math.max(10, Math.min(90, ky))}%`;
    wbAutoBtn.classList.toggle("active", state.wbMode === "auto");
    wbDaylightBtn.classList.toggle("active", state.wbMode === "daylight");
    wbTungstenBtn.classList.toggle("active", state.wbMode === "tungsten");
    orbMiniPreview.style.background = WB_ORBS[state.activeOrbIdx].css;
    wbOrbEls.forEach((el, idx) => el.classList.toggle("active", idx === state.activeOrbIdx));

    // FXN Color Profile Sheet
    fxnCards.forEach((btn) => btn.classList.toggle("active", Number(btn.dataset.fxn) === state.fxnProfile));
    fxnDesc.textContent = cam.supportsFXN
      ? "Compared to FXN, FXN2 offers smoother tones and colors, with slightly lower contrast."
      : `${cam.name} uses its dedicated sensor pipeline. Switch to OFM R or FXN R for FXN / FXN 2 sub-profiles.`;
    profileSlash.setAttribute("opacity", cam.supportsFXN ? "0" : "0.7");

    // Ratio cards
    ratioCards.forEach((btn) => btn.classList.toggle("active", btn.dataset.ratio === state.ratioKey));

    // Camera Drawer tiles + lens orbs + smear slider (W170 ONLY — hidden on iPhone 5c!)
    camTileEls.forEach((el) => el.classList.toggle("active", el.dataset.camId === cam.id));
    lensOrbEls.forEach((el) => el.classList.toggle("active", Number(el.dataset.orb) === state.lensOrb));
    frameBorderBtn.classList.toggle("active", state.frameBorder);
    rgbSplitBtn.classList.toggle("active", state.rgbSplit);

    if (smearControlRow) {
      smearControlRow.hidden = !cam.supportsSmear;
    }
    if (smearSlider && smearValue) {
      const pct = Math.round(state.smearAmount * 100);
      smearSlider.value = String(pct);
      smearValue.textContent = `${pct}%`;
    }

    // Sample & Grid & Tool states
    sampleImg.hidden = !state.sampleMode;
    sampleBadge.hidden = !state.sampleMode;
    sampleModeBtn.classList.toggle("active", state.sampleMode);
    sampleBtnLabel.textContent = state.sampleMode ? "LIVE CAM" : "SAMPLE";
    ruleGrid.classList.toggle("hidden-grid", !state.gridVisible);

    const fm = flashModes[state.flashIdx];
    flashSlash.setAttribute("opacity", fm === "off" ? "1" : "0");
    flashBtn.classList.toggle("is-active", fm === "on");
    flashBtn.classList.toggle("is-off", fm === "off");

    const tSec = timerOptions[state.timerIdx];
    timerBadge.hidden = tSec <= 0;
    timerBadge.textContent = String(tSec);
    timerBtn.classList.toggle("is-active", tSec > 0);

    doubleExpBtn.classList.toggle("is-active", state.doubleExpOn);
    doubleBadge.hidden = !state.doubleExpOn;
    doubleBadge.textContent = state.doubleShotCanvas ? "DBL 2/2" : "DBL 1/2";

    proStatusText.textContent = "All 5 Cameras & Video Free & Unlocked";
    proStatusPill.textContent = "FREE";
  }

  // Sheet open / close
  function openSheet(name) {
    closeSheets();
    haptic(6);
    activeSheet = name;
    sheetBackdrop.hidden = false;
    const el = name === "profileSheet" ? profileSheet : cameraDrawer;
    el.hidden = false;
    requestAnimationFrame(() => {
      sheetBackdrop.classList.add("is-open");
      el.classList.add("is-open");
    });
  }

  function closeSheets() {
    if (!activeSheet) return;
    const name = activeSheet;
    activeSheet = null;
    sheetBackdrop.classList.remove("is-open");
    profileSheet.classList.remove("is-open");
    cameraDrawer.classList.remove("is-open");
    setTimeout(() => {
      if (!activeSheet) {
        sheetBackdrop.hidden = true;
        if (name === "profileSheet" || profileSheet.hidden === false) profileSheet.hidden = true;
        if (name === "cameraDrawer" || cameraDrawer.hidden === false) cameraDrawer.hidden = true;
      }
    }, 320);
  }

  // Interactive WB XY Pad Scrubbing
  let scrubbingWB = false;
  function updateWBFromPointer(clientX, clientY) {
    const rect = wbXYPad.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(rect.width, 1)));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(rect.height, 1)));
    state.wbTemp = Math.round((2500 + nx * 7000) / 100) * 100;
    state.wbTint = Math.round((1 - ny * 2) * 10);
    state.wbMode = "manual";
    syncUI();
    renderNow();
  }
  wbXYPad.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    scrubbingWB = true;
    wbXYPad.setPointerCapture(e.pointerId);
    updateWBFromPointer(e.clientX, e.clientY);
  });
  wbXYPad.addEventListener("pointermove", (e) => {
    if (scrubbingWB) updateWBFromPointer(e.clientX, e.clientY);
  });
  wbXYPad.addEventListener("pointerup", () => { scrubbingWB = false; });
  wbXYPad.addEventListener("pointercancel", () => { scrubbingWB = false; });

  // Capture Exact-Parity Processed Photo (identical shader, WB, EV, zoom, smear=0 for iPhone 5c, grain pitch & ratio crop)
  async function renderProcessedPhoto(source, srcW, srcH) {
    const targetAspect = getRatioAspect();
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
      eng.setDoubleExposureSource(state.doubleShotCanvas);
      const ok = eng.render(source, srcW, srcH, outW, outH, getRenderOpts(performance.now() * 0.001));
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
      showToast("No camera — tap SAMPLE to test");
      return;
    }

    state.isCapturing = true;
    const fm = flashModes[state.flashIdx];
    const shouldFlash = fm === "on";
    try {
      if (shouldFlash) {
        screenFlash.classList.add("active");
        const track = state.stream && state.stream.getVideoTracks()[0];
        if (track && track.getCapabilities && track.getCapabilities().torch) {
          track.applyConstraints({ advanced: [{ torch: true }] }).catch(() => {});
        }
        await new Promise((r) => setTimeout(r, 120));
      }

      haptic(14);
      shutterBlink.classList.remove("flash");
      void shutterBlink.offsetWidth;
      shutterBlink.classList.add("flash");

      if (state.doubleExpOn && !state.doubleShotCanvas) {
        const snap = document.createElement("canvas");
        snap.width = sensorCanvas.width;
        snap.height = sensorCanvas.height;
        snap.getContext("2d").drawImage(sensorCanvas, 0, 0);
        state.doubleShotCanvas = snap;
        previewEngine.setDoubleExposureSource(snap);
        syncUI();
        showToast("Double Exposure 1/2 saved — take shot 2");
        return;
      }

      const blob = await renderProcessedPhoto(src.el, src.w, src.h);
      if (state.doubleExpOn && state.doubleShotCanvas) {
        state.doubleShotCanvas = null;
        previewEngine.setDoubleExposureSource(null);
        state.doubleExpOn = false;
        syncUI();
      }
      if (blob) {
        const url = URL.createObjectURL(blob);
        const item = {
          id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          type: "photo",
          url,
          blob,
          thumbUrl: url,
          ext: "jpg",
          mime: "image/jpeg",
          formatTag: `${state.camId}_${state.ratioKey.replace(":", "x")}`,
          createdAt: Date.now()
        };
        await addItemToGallery(item);
      }
    } finally {
      if (shouldFlash) {
        setTimeout(() => {
          screenFlash.classList.remove("active");
          const track = state.stream && state.stream.getVideoTracks()[0];
          if (track && track.getCapabilities && track.getCapabilities().torch) {
            track.applyConstraints({ advanced: [{ torch: false }] }).catch(() => {});
          }
        }, 70);
      }
      state.isCapturing = false;
    }
  }

  // Video Recording (exact processed live canvas stream — zero crop jump, no Web Audio API)
  function startRecording() {
    if (!previewEngine.supported || !sensorCanvas.captureStream) {
      showToast("Video recording unavailable");
      return;
    }
    const stream = sensorCanvas.captureStream(30);
    state.fxStream = stream;
    state.recordedChunks = [];
    const mimes = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp8", "video/webm"];
    const mimeType = mimes.find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) || "";
    try {
      state.mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 4000000 } : undefined);
    } catch {
      stopTracks(stream);
      showToast("MediaRecorder unsupported");
      return;
    }
    state.mediaRecorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) state.recordedChunks.push(e.data); };
    state.mediaRecorder.onstop = async () => {
      stopTracks(state.fxStream);
      state.fxStream = null;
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
        formatTag: state.camId,
        createdAt: Date.now()
      });
    };
    state.mediaRecorder.start(250);
    state.isRecording = true;
    shutterBtn.classList.add("recording");
    modeSeg.hidden = true;
    timerWrap.hidden = false;
    state.recStartMs = Date.now();
    timerText.textContent = "00:00:00";
    state.timerInterval = setInterval(() => {
      const sec = Math.floor((Date.now() - state.recStartMs) / 1000);
      timerText.textContent = [Math.floor(sec / 3600), Math.floor((sec % 3600) / 60), sec % 60].map((v) => String(v).padStart(2, "0")).join(":");
    }, 250);
  }

  function stopRecording() {
    if (state.mediaRecorder && state.mediaRecorder.state !== "inactive") state.mediaRecorder.stop();
    state.isRecording = false;
    shutterBtn.classList.remove("recording");
    timerWrap.hidden = true;
    modeSeg.hidden = false;
    clearInterval(state.timerInterval);
  }

  function triggerShutter() {
    if (isCountingDown) {
      clearInterval(timerCountdownId);
      isCountingDown = false;
      timerCountdown.classList.remove("visible");
      showToast("Timer cancelled");
      return;
    }
    if (state.captureMode === "video") {
      if (state.isRecording) stopRecording();
      else startRecording();
      return;
    }
    const secs = timerOptions[state.timerIdx];
    if (secs <= 0) {
      capturePhoto();
      return;
    }
    isCountingDown = true;
    let rem = secs;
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
        ext: item.ext, mime: item.mime, formatTag: item.formatTag, createdAt: item.createdAt
      });
    }
    showToast(`Saved (${getActiveCamera().name})`);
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

  function layoutCarousel3D() {
    carouselCardEls.forEach((card, i) => {
      const d = i - carouselPos;
      const ad = Math.abs(d);
      if (ad > 3.1) { card.style.opacity = "0"; card.style.pointerEvents = "none"; return; }
      const x = d * 78 - Math.sign(d) * Math.min(ad, 2.5) * ad * 3.2;
      const z = -ad * ad * 36;
      const ry = Math.max(-52, Math.min(52, -d * 19));
      const sc = Math.max(0.62, 1.0 - ad * 0.12);
      card.style.transform = `translate(-50%, -50%) translate3d(${x.toFixed(1)}px,0,${z.toFixed(1)}px) rotateY(${ry.toFixed(1)}deg) scale(${sc.toFixed(3)})`;
      card.style.opacity = String(Math.max(0, Math.min(1, 1.0 - Math.max(0, ad - 0.6) * 0.44)).toFixed(3));
      card.style.zIndex = String(100 - Math.round(ad * 10));
      card.style.pointerEvents = ad < 2.6 ? "auto" : "none";
    });
  }

  function animateCarouselTo(target) {
    if (carouselRaf) cancelAnimationFrame(carouselRaf);
    const step = () => {
      if (carouselDragging) return;
      const diff = target - carouselPos;
      if (Math.abs(diff) < 0.01) { carouselPos = target; layoutCarousel3D(); return; }
      carouselPos += diff * 0.2;
      layoutCarousel3D();
      carouselRaf = requestAnimationFrame(step);
    };
    carouselRaf = requestAnimationFrame(step);
  }

  function renderHero() {
    if (galleryItems.length === 0) {
      previewVideo.pause();
      previewModal.hidden = true;
      thumbImg.removeAttribute("src");
      return;
    }
    galleryIndex = Math.max(0, Math.min(galleryIndex, galleryItems.length - 1));
    const it = galleryItems[galleryIndex];
    const isP = it.type === "photo";
    previewImg.hidden = !isP;
    previewVideo.hidden = isP;
    if (isP) { previewVideo.pause(); previewImg.src = it.url; }
    else { previewVideo.src = it.url; previewVideo.play().catch(() => {}); }
    const d = new Date(it.createdAt || Date.now());
    pvDate.textContent = `${d.getDate()} ${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][d.getMonth()]}, ${d.getFullYear()}`;
    downloadLink.href = it.url;
    downloadLink.download = `amcam_${it.formatTag || "shot"}_${it.createdAt}.${it.ext}`;
  }

  function openViewer() {
    if (state.isRecording || galleryItems.length === 0) {
      showToast("No saved captures yet");
      return;
    }
    galleryIndex = 0; carouselPos = 0;
    galleryThumbs.innerHTML = ""; carouselCardEls = [];
    galleryItems.forEach((it, idx) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "pv-card";
      b.innerHTML = `<img src="${it.thumbUrl || it.url}" alt="" />`;
      b.addEventListener("click", () => {
        if (Math.abs(carouselDragMoved) > 8) return;
        galleryIndex = idx; renderHero(); animateCarouselTo(idx);
      });
      galleryThumbs.appendChild(b);
      carouselCardEls.push(b);
    });
    renderHero();
    layoutCarousel3D();
    previewModal.hidden = false;
    requestAnimationFrame(() => previewModal.classList.add("is-open"));
  }

  function closeViewer() {
    previewVideo.pause();
    previewModal.classList.remove("is-open");
    setTimeout(() => { if (!previewModal.classList.contains("is-open")) previewModal.hidden = true; }, 320);
  }

  // Wire ALL Interactive Controls
  modeSegPhoto.addEventListener("click", () => setCaptureMode("photo"));
  modeSegVideo.addEventListener("click", () => setCaptureMode("video"));

  zoomStepBtns.forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      haptic(6);
      setZoomStep(Number(btn.dataset.zoom), true);
    });
  });

  moreMenuBtn.addEventListener("click", () => openSheet("profileSheet"));
  profileSheetBtn.addEventListener("click", () => openSheet("profileSheet"));
  camDrawerBtn.addEventListener("click", () => openSheet("cameraDrawer"));
  drawerDismissBtn.addEventListener("click", closeSheets);
  sheetBackdrop.addEventListener("click", closeSheets);
  document.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", closeSheets));

  wbPadToggleBtn.addEventListener("click", () => {
    haptic(6);
    state.stripCollapsed = false;
    state.stripMode = state.stripMode === "wb-pad" ? "tools" : "wb-pad";
    syncUI();
  });

  wbOrbsToggleBtn.addEventListener("click", () => {
    haptic(6);
    state.stripCollapsed = false;
    state.stripMode = state.stripMode === "wb-orbs" ? "tools" : "wb-orbs";
    syncUI();
  });

  dockCollapseBtn.addEventListener("click", () => {
    haptic(6);
    state.stripCollapsed = !state.stripCollapsed;
    syncUI();
  });

  focalBtn.addEventListener("click", () => {
    haptic(6);
    state.focalIdx = (state.focalIdx + 1) % FOCAL_STEPS.length;
    const mm = FOCAL_STEPS[state.focalIdx];
    applyHardwareZoomIfPossible(mm / 24);
    updateZoomReadout();
    renderNow();
    showToast(`Zoom: ${mm}mm (${state.zoomFactor.toFixed(1)}x)`);
  });

  evPillBtn.addEventListener("click", () => {
    haptic(6);
    const cur = evStepsCycle.indexOf(state.evStep);
    state.evStep = evStepsCycle[(cur + 1) % evStepsCycle.length];
    syncUI();
    renderNow();
  });

  wbAutoBtn.addEventListener("click", () => {
    haptic(6);
    const cam = getActiveCamera();
    state.wbTemp = cam.defaultWB.temp;
    state.wbTint = cam.defaultWB.tint;
    state.wbMode = "auto";
    syncUI();
    renderNow();
    showToast(`WB Auto: ${state.wbTemp}K ${state.wbTint}`);
  });
  wbDaylightBtn.addEventListener("click", () => {
    haptic(6);
    const cam = getActiveCamera();
    state.wbTemp = 5500;
    state.wbTint = cam.id === "grd-r" ? -8 : 0;
    state.wbMode = "daylight";
    syncUI();
    renderNow();
    showToast(`Daylight: 5500K ${state.wbTint}`);
  });
  wbTungstenBtn.addEventListener("click", () => {
    haptic(6);
    state.wbTemp = 3200;
    state.wbTint = -2;
    state.wbMode = "tungsten";
    syncUI();
    renderNow();
    showToast("Tungsten: 3200K -2");
  });

  importPhotoBtn.addEventListener("click", () => importFileInput.click());
  importFileInput.addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const bitmap = await createImageBitmap(file);
    const blob = await renderProcessedPhoto(bitmap, bitmap.width, bitmap.height);
    bitmap.close();
    e.target.value = "";
    if (blob) {
      const url = URL.createObjectURL(blob);
      await addItemToGallery({
        id: `imp_${Date.now()}`, type: "photo", url, blob, thumbUrl: url,
        ext: "jpg", mime: "image/jpeg", formatTag: state.camId, createdAt: Date.now()
      });
    }
  });

  doubleExpBtn.addEventListener("click", () => {
    haptic(6);
    state.doubleExpOn = !state.doubleExpOn;
    if (!state.doubleExpOn) {
      state.doubleShotCanvas = null;
      previewEngine.setDoubleExposureSource(null);
    }
    syncUI();
    showToast(state.doubleExpOn ? "Double Exposure ON" : "Double Exposure OFF");
  });

  timerBtn.addEventListener("click", () => {
    haptic(6);
    state.timerIdx = (state.timerIdx + 1) % timerOptions.length;
    syncUI();
    showToast(timerOptions[state.timerIdx] ? `Timer: ${timerOptions[state.timerIdx]}s` : "Timer OFF");
  });

  flashBtn.addEventListener("click", () => {
    haptic(6);
    state.flashIdx = (state.flashIdx + 1) % flashModes.length;
    syncUI();
    showToast(`Flash: ${flashModes[state.flashIdx].toUpperCase()}`);
  });

  switchBtn.addEventListener("click", () => {
    if (state.isRecording) return;
    haptic(6);
    state.facingMode = state.facingMode === "environment" ? "user" : "environment";
    if (!state.sampleMode) initCamera();
  });

  fxnCards.forEach((btn) => {
    btn.addEventListener("click", () => {
      haptic(6);
      state.fxnProfile = Number(btn.dataset.fxn);
      syncUI();
      renderNow();
      showToast(state.fxnProfile === 1 ? "Color Profile: FXN 2" : "Color Profile: FXN");
    });
  });

  ratioCards.forEach((btn) => {
    btn.addEventListener("click", () => {
      haptic(6);
      state.ratioKey = btn.dataset.ratio;
      syncUI();
      layoutViewfinder();
      renderNow();
      showToast(`Ratio: ${state.ratioKey}`);
    });
  });

  if (amStudioBanner) {
    amStudioBanner.addEventListener("click", () => {
      haptic(6);
      showToast("All 5 cameras & video recording unlocked");
    });
  }

  sampleModeBtn.addEventListener("click", () => {
    haptic(6);
    state.sampleMode = !state.sampleMode;
    syncUI();
    closeSheets();
    if (!state.sampleMode && !state.stream) initCamera();
    else { startRenderLoop(); renderNow(); }
    showToast(state.sampleMode ? "Sample preview active" : "Live camera active");
  });

  cameraSampleBtn.addEventListener("click", () => {
    state.sampleMode = true;
    cameraStatus.hidden = true;
    syncUI();
    startRenderLoop();
    renderNow();
  });

  cameraRetryBtn.addEventListener("click", initCamera);

  drawerResetBtn.addEventListener("click", () => {
    haptic(6);
    state.gridVisible = !state.gridVisible;
    syncUI();
    showToast(state.gridVisible ? "Grid ON" : "Grid OFF");
  });

  frameBorderBtn.addEventListener("click", () => {
    haptic(6);
    state.frameBorder = !state.frameBorder;
    syncUI();
    renderNow();
    showToast(state.frameBorder ? "Frame border ON" : "Frame border OFF");
  });

  if (smearSlider) {
    smearSlider.addEventListener("input", () => {
      state.smearAmount = Number(smearSlider.value) / 100;
      if (smearValue) smearValue.textContent = `${smearSlider.value}%`;
      renderNow();
    });
  }

  rgbSplitBtn.addEventListener("click", () => {
    haptic(6);
    state.rgbSplit = !state.rgbSplit;
    syncUI();
    renderNow();
    showToast(state.rgbSplit ? "RGB Prism ON" : "RGB Prism OFF");
  });

  shutterBtn.addEventListener("click", triggerShutter);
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
    if (galleryIndex >= galleryItems.length) galleryIndex = Math.max(0, galleryItems.length - 1);
    openViewer();
  });

  downloadLink.addEventListener("click", async (e) => {
    const it = galleryItems[galleryIndex];
    if (/iPad|iPhone|iPod/.test(navigator.userAgent) && it && navigator.canShare) {
      try {
        const f = new File([it.blob], `amcam_${it.createdAt}.${it.ext}`, { type: it.mime });
        if (navigator.canShare({ files: [f] })) {
          e.preventDefault();
          await navigator.share({ files: [f], title: "AM Cam" });
        }
      } catch { /* cancel */ }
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
    carouselPos = Math.max(-0.35, Math.min(galleryItems.length - 0.65, cStartPos - dx / 78));
    layoutCarousel3D();
    const near = Math.max(0, Math.min(galleryItems.length - 1, Math.round(carouselPos)));
    if (near !== galleryIndex) { galleryIndex = near; renderHero(); }
  });
  pvCarouselWrap.addEventListener("pointerup", () => {
    if (!carouselDragging) return;
    carouselDragging = false;
    const t = Math.max(0, Math.min(galleryItems.length - 1, Math.round(carouselPos)));
    galleryIndex = t; renderHero(); animateCarouselTo(t);
  });

  // Viewfinder Tap-to-Focus, Spot-EV Vertical Drag & Pinch-to-Zoom
  let vfStartY = 0, vfStartEV = 0, vfDragging = false, vfPinchDist = 0, vfPinchZoom = 1, vfLastTouchMs = 0;
  function updateSpotEVVisual() {
    const pct = 50 - (state.spotEV / 2.0) * 40;
    exposureSun.style.top = `${pct}%`;
    expLineTop.style.height = `${Math.max(0, pct - 11)}%`;
    expLineBottom.style.height = `${Math.max(0, 100 - pct - 11)}%`;
    exposureReadout.textContent = `${state.spotEV > 0 ? "+" : ""}${state.spotEV.toFixed(1)}`;
  }
  function triggerFocus(cx, cy) {
    const r = viewfinder.getBoundingClientRect();
    const x = Math.max(36, Math.min(r.width - 36, cx - r.left));
    const y = Math.max(48, Math.min(r.height - 48, cy - r.top));
    focusControl.style.left = `${x}px`;
    focusControl.style.top = `${y}px`;
    focusControl.classList.toggle("flip-left", x > r.width * 0.68);
    focusControl.classList.remove("pulsing", "dimmed");
    void focusControl.offsetWidth;
    focusControl.classList.add("active", "pulsing");
    focusActive = true;
    state.focusX = x / r.width;
    state.focusY = y / r.height;
    state.targetFocusStrength = 0.85;
    updateSpotEVVisual();
    clearTimeout(focusDimTimeout); clearTimeout(focusHideTimeout);
    focusDimTimeout = setTimeout(() => focusControl.classList.add("dimmed"), 1800);
    focusHideTimeout = setTimeout(() => { focusControl.classList.remove("active", "dimmed"); focusActive = false; }, 3200);
  }
  viewfinder.addEventListener("touchstart", (e) => {
    if (zoomPillBar.contains(e.target)) return;
    vfLastTouchMs = Date.now();
    if (e.touches.length === 2) {
      vfPinchDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      vfPinchZoom = state.zoomFactor;
      return;
    }
    if (e.touches.length === 1 && !cameraStatus.contains(e.target)) {
      vfStartY = e.touches[0].clientY; vfStartEV = state.spotEV; vfDragging = false;
    }
  }, { passive: true });
  viewfinder.addEventListener("touchmove", (e) => {
    if (e.touches.length === 2 && vfPinchDist > 0) {
      e.preventDefault();
      const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      const next = Math.max(0.5, Math.min(2.5, vfPinchZoom * (d / vfPinchDist)));
      applyHardwareZoomIfPossible(next);
      updateZoomReadout();
      renderNow();
      zoomBadge.hidden = false;
      zoomBadge.textContent = `${state.zoomFactor.toFixed(1)}x`;
      clearTimeout(zoomTimeout); zoomTimeout = setTimeout(() => { zoomBadge.hidden = true; }, 1100);
      return;
    }
    if (e.touches.length === 1 && focusActive) {
      const dy = e.touches[0].clientY - vfStartY;
      if (Math.abs(dy) > 8) {
        e.preventDefault();
        vfDragging = true;
        focusControl.classList.add("adjusting");
        state.spotEV = Math.max(-2.0, Math.min(2.0, Math.round((vfStartEV + (-dy / 160) * 3.0) * 10) / 10));
        updateSpotEVVisual();
        renderNow();
      }
    }
  }, { passive: false });
  viewfinder.addEventListener("touchend", (e) => {
    if (zoomPillBar.contains(e.target)) return;
    if (e.touches.length < 2) vfPinchDist = 0;
    if (vfDragging) { vfDragging = false; focusControl.classList.remove("adjusting"); return; }
    if (e.changedTouches.length === 1 && !cameraStatus.contains(e.target)) {
      triggerFocus(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
    }
  }, { passive: true });
  viewfinder.addEventListener("wheel", (e) => {
    e.preventDefault();
    const next = Math.max(0.5, Math.min(2.5, state.zoomFactor - e.deltaY * 0.002));
    applyHardwareZoomIfPossible(next);
    updateZoomReadout();
    renderNow();
    zoomBadge.hidden = false;
    zoomBadge.textContent = `${state.zoomFactor.toFixed(1)}x`;
    clearTimeout(zoomTimeout); zoomTimeout = setTimeout(() => { zoomBadge.hidden = true; }, 1100);
  }, { passive: false });
  viewfinder.addEventListener("click", (e) => {
    if (Date.now() - vfLastTouchMs < 600) return;
    if (zoomPillBar.contains(e.target) || cameraStatus.contains(e.target)) return;
    triggerFocus(e.clientX, e.clientY);
  });
  sampleImg.addEventListener("load", () => { if (state.sampleMode) renderNow(); });

  window.addEventListener("resize", layoutViewfinder);
  document.addEventListener("visibilitychange", () => { if (document.hidden) stopCamera(); else if (!state.sampleMode) initCamera(); });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closeSheets(); closeViewer(); }
  });

  // Boot AM Cam
  buildCameraDrawer();
  syncUI();
  requestAnimationFrame(layoutViewfinder);
  loadGallery();
  initCamera();
})();
