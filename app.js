/* My iPhone 5c — Complete Unlocked Controller (Photo + Video + Unlimited Imports Free)
 * Uses real navigator.mediaDevices.getUserMedia() (video-only by default, no Web Audio API).
 */
(() => {
  "use strict";

  const { EraCam5cEngine } = window.EraCam5cEngine;

  // DOM References
  const settingsBtn = document.getElementById("settingsBtn");
  const eraBadgeBtn = document.getElementById("eraBadgeBtn");
  const recTimerPill = document.getElementById("recTimerPill");
  const timerText = document.getElementById("timerText");
  const flashBtn = document.getElementById("flashBtn");
  const flashSlash = document.getElementById("flashSlash");
  const flashAutoA = document.getElementById("flashAutoA");

  const viewfinder = document.getElementById("viewfinder");
  const videoEl = document.getElementById("cameraVideo");
  const sensorCanvas = document.getElementById("sensorCanvas");
  const ruleGrid = document.getElementById("ruleGrid");
  const shutterBlink = document.getElementById("shutterBlink");
  const screenFlash = document.getElementById("screenFlash");
  const cameraStatus = document.getElementById("cameraStatus");
  const cameraStatusMsg = document.getElementById("cameraStatusMsg");
  const cameraRetryBtn = document.getElementById("cameraRetryBtn");

  const focusControl = document.getElementById("focusControl");
  const expLineTop = document.getElementById("expLineTop");
  const expLineBottom = document.getElementById("expLineBottom");
  const exposureSun = document.getElementById("exposureSun");
  const exposureReadout = document.getElementById("exposureReadout");

  const zoomBtn0 = document.getElementById("zoomBtn0");
  const zoomBtn1 = document.getElementById("zoomBtn1");
  const zoomBtn2 = document.getElementById("zoomBtn2");
  const zoomPills = [zoomBtn0, zoomBtn1, zoomBtn2];

  const modeBtns = Array.from(document.querySelectorAll(".mode-btn"));
  const shutterBtn = document.getElementById("shutterBtn");
  const thumbBtn = document.getElementById("thumbBtn");
  const thumbImg = document.getElementById("thumbImg");
  const importBtn = document.getElementById("importBtn");
  const importFileInput = document.getElementById("importFileInput");
  const switchBtn = document.getElementById("switchBtn");

  const settingsSheet = document.getElementById("settingsSheet");
  const closeSettingsBtn = document.getElementById("closeSettingsBtn");
  const toggleGrid = document.getElementById("toggleGrid");
  const toggleDateStamp = document.getElementById("toggleDateStamp");
  const toggleMic = document.getElementById("toggleMic");
  const toggleKeepOriginal = document.getElementById("toggleKeepOriginal");
  const settingsImportBtn = document.getElementById("settingsImportBtn");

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

  // State
  const flashModes = ["off", "auto", "on"];
  const state = {
    mode: "photo", // "photo" | "video" (both 100% unlocked & free)
    flashIdx: 0,
    facingMode: "environment",
    zoomFactor: 1.0,
    hardwareZoom: false,
    minZoom: 1.0,
    maxZoom: 2.5,
    exposureEV: 0.0,
    focusX: 0.5,
    focusY: 0.5,
    focusStrength: 0.0,
    targetFocusStrength: 0.0,
    gridEnabled: false,
    dateStampEnabled: false,
    micEnabled: false,
    keepOriginal: false,
    isRecording: false,
    isCapturing: false,
    stream: null,
    micStream: null,
    fxStream: null,
    initInFlight: null,
    mediaRecorder: null,
    recordedChunks: [],
    recStartMs: 0,
    timerInterval: null
  };

  // Restore user preferences
  try {
    state.gridEnabled = localStorage.getItem("era5c_grid") === "1";
    state.dateStampEnabled = localStorage.getItem("era5c_stamp") === "1";
    state.keepOriginal = localStorage.getItem("era5c_orig") === "1";
  } catch { /* ignore */ }

  const previewEngine = new EraCam5cEngine(sensorCanvas);
  let offscreenPhotoCanvas = null;
  let photoEngine = null;
  let rafId = null;
  let toastTimeout = null;
  let focusDimTimeout = null;
  let focusHideTimeout = null;
  let focusActive = false;

  // IndexedDB Gallery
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

  // Subtle gyro stabilization
  let stabX = 0, stabY = 0, targetStabX = 0, targetStabY = 0, gyroActive = false;
  window.addEventListener("devicemotion", (e) => {
    const rr = e.rotationRate;
    if (!rr || (rr.alpha === null && rr.beta === null)) return;
    gyroActive = true;
    targetStabX = Math.max(-0.015, Math.min(0.015, targetStabX * 0.86 - (rr.alpha || 0) * 0.00014));
    targetStabY = Math.max(-0.015, Math.min(0.015, targetStabY * 0.86 - (rr.beta || 0) * 0.00014));
  }, { passive: true });

  function haptic(ms = 8) { if (navigator.vibrate) navigator.vibrate(ms); }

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

  function ensurePhotoEngine() {
    if (!offscreenPhotoCanvas) offscreenPhotoCanvas = document.createElement("canvas");
    if (!photoEngine || !photoEngine.supported) photoEngine = new EraCam5cEngine(offscreenPhotoCanvas);
    return photoEngine;
  }

  function syncUI() {
    const fm = flashModes[state.flashIdx];
    flashSlash.setAttribute("opacity", fm === "off" ? "1" : "0");
    flashAutoA.hidden = fm !== "auto";
    flashBtn.classList.toggle("is-yellow", fm !== "off");

    ruleGrid.hidden = !state.gridEnabled;
    toggleGrid.checked = state.gridEnabled;
    toggleDateStamp.checked = state.dateStampEnabled;
    toggleMic.checked = state.micEnabled;
    toggleKeepOriginal.checked = state.keepOriginal;

    modeBtns.forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
    shutterBtn.classList.toggle("video-mode", state.mode === "video");
    shutterBtn.classList.toggle("recording", state.isRecording);
    eraBadgeBtn.hidden = state.isRecording;
    recTimerPill.hidden = !state.isRecording;

    updateZoomPillsUI();
  }

  function updateZoomPillsUI() {
    if (state.hardwareZoom && state.minZoom < 0.9) {
      zoomBtn0.dataset.zoom = String(Math.max(0.5, Number(state.minZoom.toFixed(1))));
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
    zoomPills.forEach((b) => {
      const z = parseFloat(b.dataset.zoom);
      b.classList.toggle("active", Math.abs(state.zoomFactor - z) < 0.22);
    });
  }

  function setZoom(next) {
    const minZ = state.hardwareZoom ? Math.max(0.5, state.minZoom) : 1.0;
    const maxZ = state.hardwareZoom ? Math.min(4.0, state.maxZoom) : 2.5;
    state.zoomFactor = Math.max(minZ, Math.min(maxZ, next));
    if (state.stream && state.hardwareZoom) {
      const track = state.stream.getVideoTracks()[0];
      const caps = track && track.getCapabilities ? track.getCapabilities() : null;
      if (caps && caps.zoom) {
        const hw = Math.max(caps.zoom.min || 1, Math.min(state.zoomFactor, Math.min(caps.zoom.max || 4, 4)));
        track.applyConstraints({ advanced: [{ zoom: hw }] }).catch(() => {});
      }
    }
    updateZoomPillsUI();
  }

  function renderLoop(ts) {
    rafId = requestAnimationFrame(renderLoop);
    if (!previewEngine.supported) return;
    if (!state.stream || videoEl.readyState < 2 || videoEl.videoWidth === 0) return;

    if (gyroActive) {
      stabX += (targetStabX - stabX) * 0.18;
      stabY += (targetStabY - stabY) * 0.18;
      targetStabX *= 0.90;
      targetStabY *= 0.90;
    }
    state.focusStrength += (state.targetFocusStrength - state.focusStrength) * 0.16;

    const r = viewfinder.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = Math.max(400, Math.min(1080, Math.round(r.width * dpr)));
    let h = Math.max(400, Math.round(w * (r.height / Math.max(r.width, 1))));
    w -= w % 2;
    h -= h % 2;

    previewEngine.render(videoEl, videoEl.videoWidth, videoEl.videoHeight, w, h, {
      time: ts * 0.001,
      mirror: state.facingMode === "user",
      zoom: state.hardwareZoom ? 1.0 : state.zoomFactor,
      exposureEV: state.exposureEV,
      stabX: gyroActive ? stabX : 0,
      stabY: gyroActive ? stabY : 0,
      focusX: state.focusX,
      focusY: 1.0 - state.focusY,
      focusStrength: state.focusStrength
    });
  }

  function startRenderLoop() {
    if (!rafId) rafId = requestAnimationFrame(renderLoop);
  }

  // Real physical camera init (video-only by default — never interrupts background music)
  async function initCamera() {
    if (state.initInFlight) return state.initInFlight;
    state.initInFlight = (async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        cameraStatusMsg.textContent = "Camera unavailable in this browser.";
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
          track.addEventListener("ended", () => {
            if (!document.hidden && state.stream === stream) {
              state.stream = null;
              initCamera();
            }
          });
        }
        sensorCanvas.hidden = !previewEngine.supported;
        state.zoomFactor = 1.0;
        cameraStatus.hidden = true;
        updateZoomPillsUI();
        startRenderLoop();
      } catch {
        cameraStatusMsg.textContent = "Camera permission needed. Allow Camera in Settings.";
        cameraStatus.hidden = false;
      } finally {
        state.initInFlight = null;
      }
    })();
    return state.initInFlight;
  }

  function stopCamera() {
    if (state.isRecording) stopRecording();
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    stopTracks(state.stream); state.stream = null;
    stopTracks(state.micStream); state.micStream = null;
    stopTracks(state.fxStream); state.fxStream = null;
    videoEl.srcObject = null;
  }

  function drawDateStamp(ctx, w, h) {
    const d = new Date();
    const label = `${String(d.getDate()).padStart(2, "0")} ${String(d.getMonth() + 1).padStart(2, "0")} '${String(d.getFullYear()).slice(-2)}`;
    const fontSize = Math.max(18, Math.round(Math.min(w, h) * 0.036));
    ctx.save();
    ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.shadowColor = "rgba(255, 110, 0, 0.85)";
    ctx.shadowBlur = Math.round(fontSize * 0.25);
    ctx.fillStyle = "#ff9a3c";
    ctx.fillText(label, w - Math.round(fontSize * 0.9), h - Math.round(fontSize * 0.75));
    ctx.restore();
  }

  async function render5cPhoto(source, srcW, srcH, targetAspect = null) {
    let outW = srcW;
    let outH = srcH;
    if (targetAspect) {
      if (srcW / Math.max(srcH, 1) > targetAspect) outW = Math.round(srcH * targetAspect);
      else outH = Math.round(srcW / targetAspect);
    }
    const maxDim = 2560;
    if (Math.max(outW, outH) > maxDim) {
      const s = maxDim / Math.max(outW, outH);
      outW = Math.round(outW * s);
      outH = Math.round(outH * s);
    }
    outW = Math.max(2, outW - (outW % 2));
    outH = Math.max(2, outH - (outH % 2));

    const eng = ensurePhotoEngine();
    if (eng && eng.supported) {
      const ok = eng.render(source, srcW, srcH, outW, outH, {
        time: performance.now() * 0.001,
        mirror: state.facingMode === "user",
        zoom: state.hardwareZoom ? 1.0 : state.zoomFactor,
        exposureEV: state.exposureEV,
        focusX: state.focusX,
        focusY: 1.0 - state.focusY,
        focusStrength: state.targetFocusStrength
      });
      if (ok) {
        if (state.dateStampEnabled) {
          const tmp = document.createElement("canvas");
          tmp.width = outW; tmp.height = outH;
          const ctx = tmp.getContext("2d");
          ctx.drawImage(offscreenPhotoCanvas, 0, 0);
          drawDateStamp(ctx, outW, outH);
          return new Promise((res) => tmp.toBlob(res, "image/jpeg", 0.91));
        }
        return new Promise((res) => offscreenPhotoCanvas.toBlob(res, "image/jpeg", 0.91));
      }
    }
    return null;
  }

  async function saveOriginalIfEnabled(source, srcW, srcH) {
    if (!state.keepOriginal) return;
    const c = document.createElement("canvas");
    c.width = srcW; c.height = srcH;
    const ctx = c.getContext("2d");
    if (state.facingMode === "user") { ctx.translate(srcW, 0); ctx.scale(-1, 1); }
    ctx.drawImage(source, 0, 0, srcW, srcH);
    const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.92));
    if (blob) {
      const url = URL.createObjectURL(blob);
      await addItemToGallery({
        id: `orig_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        type: "photo", url, blob, thumbUrl: url, ext: "jpg", mime: "image/jpeg",
        formatTag: "orig", createdAt: Date.now()
      }, true);
    }
  }

  async function capturePhoto() {
    if (state.isCapturing) return;
    if (!state.stream || videoEl.videoWidth === 0) { await initCamera(); return; }
    state.isCapturing = true;
    const fm = flashModes[state.flashIdx];
    const shouldFlash = fm === "on";
    try {
      if (shouldFlash) {
        screenFlash.classList.add("active");
        const track = state.stream.getVideoTracks()[0];
        if (track && track.getCapabilities && track.getCapabilities().torch) {
          track.applyConstraints({ advanced: [{ torch: true }] }).catch(() => {});
        }
        await new Promise((r) => setTimeout(r, 120));
      }
      haptic(12);
      shutterBlink.classList.remove("flash");
      void shutterBlink.offsetWidth;
      shutterBlink.classList.add("flash");

      const vfR = viewfinder.getBoundingClientRect();
      const targetAspect = vfR.width / Math.max(vfR.height, 1);
      await saveOriginalIfEnabled(videoEl, videoEl.videoWidth, videoEl.videoHeight);
      const blob = await render5cPhoto(videoEl, videoEl.videoWidth, videoEl.videoHeight, targetAspect);
      if (blob) {
        const url = URL.createObjectURL(blob);
        await addItemToGallery({
          id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          type: "photo", url, blob, thumbUrl: url, ext: "jpg", mime: "image/jpeg",
          formatTag: "5c", createdAt: Date.now()
        });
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

  // Real UNLOCKED Video Recording (free, no padlock, no charges!)
  async function startRecording() {
    if (!state.stream) { await initCamera(); if (!state.stream) return; }
    haptic(14);
    state.recordedChunks = [];
    const useFX = previewEngine.supported && Boolean(sensorCanvas.captureStream);
    const vStream = useFX ? sensorCanvas.captureStream(30) : null;
    state.fxStream = vStream;
    const tracks = [...(vStream ? vStream.getVideoTracks() : state.stream.getVideoTracks())];

    if (state.micEnabled) {
      try {
        state.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        state.micStream.getAudioTracks().forEach((t) => tracks.push(t));
      } catch { state.micStream = null; }
    }

    const recStream = new MediaStream(tracks);
    const mimes = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
    const mimeType = mimes.find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) || "";

    try {
      state.mediaRecorder = new MediaRecorder(recStream, mimeType ? { mimeType, videoBitsPerSecond: 4200000 } : { videoBitsPerSecond: 4200000 });
    } catch {
      stopTracks(state.micStream); state.micStream = null;
      stopTracks(state.fxStream); state.fxStream = null;
      showToast("Video recording not supported here");
      return;
    }

    state.mediaRecorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) state.recordedChunks.push(e.data); };
    state.mediaRecorder.onstop = async () => {
      stopTracks(state.micStream); state.micStream = null;
      stopTracks(state.fxStream); state.fxStream = null;
      const bType = state.mediaRecorder.mimeType || mimeType || "video/mp4";
      const blob = new Blob(state.recordedChunks, { type: bType });
      const url = URL.createObjectURL(blob);
      const tc = document.createElement("canvas");
      tc.width = 160; tc.height = 160;
      const src = useFX ? sensorCanvas : videoEl;
      const sw = src.width || src.videoWidth || 0;
      const sh = src.height || src.videoHeight || 0;
      const side = Math.min(sw, sh);
      if (side > 0) tc.getContext("2d").drawImage(src, (sw - side) / 2, (sh - side) / 2, side, side, 0, 0, 160, 160);
      await addItemToGallery({
        id: `v_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: "video", url, blob, thumbUrl: tc.toDataURL("image/jpeg", 0.88),
        ext: bType.includes("webm") ? "webm" : "mp4", mime: bType,
        formatTag: "5c_vid", createdAt: Date.now()
      });
    };

    if (flashModes[state.flashIdx] === "on") {
      const track = state.stream.getVideoTracks()[0];
      if (track && track.getCapabilities && track.getCapabilities().torch) {
        track.applyConstraints({ advanced: [{ torch: true }] }).catch(() => {});
      }
    }

    state.mediaRecorder.start(250);
    state.isRecording = true;
    state.recStartMs = Date.now();
    timerText.textContent = "00:00";
    syncUI();
    state.timerInterval = setInterval(() => {
      const sec = Math.floor((Date.now() - state.recStartMs) / 1000);
      timerText.textContent = `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
    }, 250);
  }

  function stopRecording() {
    haptic(14);
    const track = state.stream && state.stream.getVideoTracks()[0];
    if (track && track.getCapabilities && track.getCapabilities().torch) {
      track.applyConstraints({ advanced: [{ torch: false }] }).catch(() => {});
    }
    if (state.mediaRecorder && state.mediaRecorder.state !== "inactive") state.mediaRecorder.stop();
    state.isRecording = false;
    clearInterval(state.timerInterval);
    syncUI();
  }

  // IndexedDB Gallery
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

  async function addItemToGallery(item, silent = false) {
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
    if (!silent) showToast(item.type === "video" ? "Video saved!" : "Photo saved!");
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
    downloadLink.download = `iphone5c_${it.createdAt}.${it.ext}`;
  }

  function openViewer() {
    if (state.isRecording || galleryItems.length === 0) { showToast("No captures yet"); return; }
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

  // Event Wiring
  function openSettings() {
    haptic(6);
    settingsSheet.hidden = false;
    requestAnimationFrame(() => settingsSheet.classList.add("is-open"));
  }
  function closeSettings() {
    settingsSheet.classList.remove("is-open");
    setTimeout(() => { if (!settingsSheet.classList.contains("is-open")) settingsSheet.hidden = true; }, 340);
  }

  settingsBtn.addEventListener("click", openSettings);
  eraBadgeBtn.addEventListener("click", openSettings);
  closeSettingsBtn.addEventListener("click", closeSettings);

  toggleGrid.addEventListener("change", () => {
    state.gridEnabled = toggleGrid.checked;
    try { localStorage.setItem("era5c_grid", state.gridEnabled ? "1" : "0"); } catch { /* noop */ }
    syncUI();
  });
  toggleDateStamp.addEventListener("change", () => {
    state.dateStampEnabled = toggleDateStamp.checked;
    try { localStorage.setItem("era5c_stamp", state.dateStampEnabled ? "1" : "0"); } catch { /* noop */ }
    syncUI();
  });
  toggleMic.addEventListener("change", () => {
    state.micEnabled = toggleMic.checked;
    syncUI();
    showToast(state.micEnabled ? "Video mic ON" : "Mic OFF (keeps music playing)");
  });
  toggleKeepOriginal.addEventListener("change", () => {
    state.keepOriginal = toggleKeepOriginal.checked;
    try { localStorage.setItem("era5c_orig", state.keepOriginal ? "1" : "0"); } catch { /* noop */ }
    syncUI();
  });

  flashBtn.addEventListener("click", () => {
    if (state.isRecording) return;
    haptic(6);
    state.flashIdx = (state.flashIdx + 1) % flashModes.length;
    syncUI();
    showToast(`Flash: ${flashModes[state.flashIdx].toUpperCase()}`);
  });

  zoomPills.forEach((b) => {
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      haptic(6);
      setZoom(parseFloat(b.dataset.zoom));
    });
  });

  modeBtns.forEach((b) => {
    b.addEventListener("click", () => {
      if (state.isRecording || state.mode === b.dataset.mode) return;
      haptic(6);
      state.mode = b.dataset.mode;
      syncUI();
    });
  });

  shutterBtn.addEventListener("click", () => {
    if (state.mode === "video") {
      if (state.isRecording) stopRecording();
      else startRecording();
    } else {
      capturePhoto();
    }
  });

  // Unlimited Free Photo Import
  function triggerImport() { importFileInput.click(); }
  importBtn.addEventListener("click", triggerImport);
  settingsImportBtn.addEventListener("click", () => { closeSettings(); triggerImport(); });
  importFileInput.addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const bmp = await createImageBitmap(file);
    const blob = await render5cPhoto(bmp, bmp.width, bmp.height, null);
    bmp.close();
    e.target.value = "";
    if (blob) {
      const url = URL.createObjectURL(blob);
      await addItemToGallery({
        id: `imp_${Date.now()}`, type: "photo", url, blob, thumbUrl: url,
        ext: "jpg", mime: "image/jpeg", formatTag: "5c_imp", createdAt: Date.now()
      });
    }
  });

  switchBtn.addEventListener("click", () => {
    if (state.isRecording) return;
    haptic(6);
    state.facingMode = state.facingMode === "environment" ? "user" : "environment";
    initCamera();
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
    if (galleryIndex >= galleryItems.length) galleryIndex = Math.max(0, galleryItems.length - 1);
    openViewer();
  });

  downloadLink.addEventListener("click", async (e) => {
    const it = galleryItems[galleryIndex];
    if (/iPad|iPhone|iPod/.test(navigator.userAgent) && it && navigator.canShare) {
      try {
        const f = new File([it.blob], `iphone5c_${it.createdAt}.${it.ext}`, { type: it.mime });
        if (navigator.canShare({ files: [f] })) {
          e.preventDefault();
          await navigator.share({ files: [f], title: "My iPhone 5c" });
        }
      } catch { /* cancel */ }
    }
  });

  // Carousel Drag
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

  // Tap-to-focus, vertical sun EV drag, pinch-to-zoom & horizontal mode swipe
  let vfStartY = 0, vfStartX = 0, vfStartEV = 0, vfDragging = false, vfPinchDist = 0, vfPinchZoom = 1, lastTouchMs = 0;
  function updateEVVisual() {
    const pct = 50 - (state.exposureEV / 2.0) * 40;
    exposureSun.style.top = `${pct}%`;
    expLineTop.style.height = `${Math.max(0, pct - 11)}%`;
    expLineBottom.style.height = `${Math.max(0, 100 - pct - 11)}%`;
    exposureReadout.textContent = `${state.exposureEV > 0 ? "+" : ""}${state.exposureEV.toFixed(1)}`;
  }
  function triggerFocus(cx, cy) {
    const r = viewfinder.getBoundingClientRect();
    const x = Math.max(40, Math.min(r.width - 40, cx - r.left));
    const y = Math.max(52, Math.min(r.height - 56, cy - r.top));
    focusControl.style.left = `${x}px`;
    focusControl.style.top = `${y}px`;
    focusControl.classList.toggle("flip-left", x > r.width * 0.68);
    focusControl.classList.remove("pulsing", "dimmed");
    void focusControl.offsetWidth;
    focusControl.classList.add("active", "pulsing");
    focusActive = true;
    state.focusX = x / r.width;
    state.focusY = y / r.height;
    state.targetFocusStrength = 0.65;
    updateEVVisual();
    clearTimeout(focusDimTimeout); clearTimeout(focusHideTimeout);
    focusDimTimeout = setTimeout(() => focusControl.classList.add("dimmed"), 1800);
    focusHideTimeout = setTimeout(() => { focusControl.classList.remove("active", "dimmed"); focusActive = false; }, 3200);
  }

  viewfinder.addEventListener("touchstart", (e) => {
    lastTouchMs = Date.now();
    if (e.target.closest("#zoomCapsule") || cameraStatus.contains(e.target)) return;
    if (e.touches.length === 2) {
      vfPinchDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      vfPinchZoom = state.zoomFactor;
      return;
    }
    if (e.touches.length === 1) {
      vfStartX = e.touches[0].clientX; vfStartY = e.touches[0].clientY; vfStartEV = state.exposureEV; vfDragging = false;
    }
  }, { passive: true });
  viewfinder.addEventListener("touchmove", (e) => {
    if (e.touches.length === 2 && vfPinchDist > 0) {
      e.preventDefault();
      setZoom(vfPinchZoom * (Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY) / vfPinchDist));
      return;
    }
    if (e.touches.length === 1 && focusActive) {
      const dy = e.touches[0].clientY - vfStartY;
      if (Math.abs(dy) > 8) {
        e.preventDefault();
        vfDragging = true;
        focusControl.classList.add("adjusting");
        state.exposureEV = Math.max(-2.0, Math.min(2.0, Math.round((vfStartEV + (-dy / 160) * 3.0) * 10) / 10));
        updateEVVisual();
      }
    }
  }, { passive: false });
  viewfinder.addEventListener("touchend", (e) => {
    if (e.touches.length < 2) vfPinchDist = 0;
    if (e.target.closest("#zoomCapsule") || cameraStatus.contains(e.target)) return;
    if (vfDragging) { vfDragging = false; focusControl.classList.remove("adjusting"); return; }
    if (e.changedTouches.length === 1) {
      const dx = e.changedTouches[0].clientX - vfStartX;
      if (!state.isRecording && Math.abs(dx) > 60) {
        state.mode = dx < 0 ? "video" : "photo";
        syncUI();
        return;
      }
      triggerFocus(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
    }
  }, { passive: true });
  viewfinder.addEventListener("click", (e) => {
    if (Date.now() - lastTouchMs < 600 || e.target.closest("#zoomCapsule") || cameraStatus.contains(e.target)) return;
    triggerFocus(e.clientX, e.clientY);
  });

  document.addEventListener("visibilitychange", () => { if (document.hidden) stopCamera(); else initCamera(); });
  window.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeSettings(); closeViewer(); } });

  // Boot My iPhone 5c (all features & video unlocked free!)
  syncUI();
  loadGallery();
  initCamera();
})();
