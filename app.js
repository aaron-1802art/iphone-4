/* CAMERA 01 — Camera Lifecycle, Dual Capture & UI Controller */
(() => {
  "use strict";

  const { PRESETS, CameraVisualEngine } = window.Camera01Engine;

  // Control metadata (all 10 independent GPU controls)
  const CONTROL_SPECS = [
    { key: "bloom", label: "BLOOM", min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}` },
    { key: "grain", label: "GRAIN", min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}` },
    { key: "softFocus", label: "SOFT FOCUS", min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}` },
    { key: "chromaticAberration", label: "CHROMA AB.", min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}` },
    { key: "exposure", label: "EXPOSURE", min: -1, max: 1, step: 0.02, fmt: (v) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}` },
    { key: "temperature", label: "TEMP", min: -1, max: 1, step: 0.02, fmt: (v) => `${v >= 0 ? "+" : ""}${Math.round(v * 100)}` },
    { key: "contrast", label: "CONTRAST", min: -0.5, max: 0.5, step: 0.01, fmt: (v) => `${v >= 0 ? "+" : ""}${Math.round(v * 100)}` },
    { key: "saturation", label: "SATURATION", min: 0.4, max: 1.6, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: "vignette", label: "VIGNETTE", min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}` },
    { key: "highlights", label: "HIGHLIGHTS", min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}` }
  ];

  // DOM References
  const stage = document.getElementById("stage");
  const videoEl = document.getElementById("cameraVideo");
  const sensorCanvas = document.getElementById("sensorCanvas");
  const viewfinder = document.getElementById("viewfinder");
  const cameraStatus = document.getElementById("cameraStatus");
  const cameraStatusMsg = document.getElementById("cameraStatusMsg");
  const cameraRetryBtn = document.getElementById("cameraRetryBtn");
  const topMask = document.getElementById("topMask");
  const bottomMask = document.getElementById("bottomMask");
  const shutterBlink = document.getElementById("shutterBlink");
  const screenFlash = document.getElementById("screenFlash");
  const focusReticle = document.getElementById("focusReticle");
  const zoomBadge = document.getElementById("zoomBadge");

  const flashBtn = document.getElementById("flashBtn");
  const flashSlash = document.getElementById("flashSlash");
  const flashBadge = document.getElementById("flashBadge");
  const micBtn = document.getElementById("micBtn");
  const micSlash = document.getElementById("micSlash");
  const switchBtn = document.getElementById("switchBtn");
  const timerWrap = document.getElementById("timerWrap");
  const timerText = document.getElementById("timerText");

  const presetStrip = document.getElementById("presetStrip");
  const tuneBtn = document.getElementById("tuneBtn");
  const tuningDrawer = document.getElementById("tuningDrawer");
  const tuningTitle = document.getElementById("tuningTitle");
  const tuningGrid = document.getElementById("tuningGrid");
  const videoSourceToggle = document.getElementById("videoSourceToggle");
  const resetPresetBtn = document.getElementById("resetPresetBtn");
  const closeTuningBtn = document.getElementById("closeTuningBtn");

  const modeTrack = document.getElementById("modeTrack");
  const modeItems = Array.from(document.querySelectorAll(".mode-item"));
  const shutterBtn = document.getElementById("shutterBtn");
  const thumbBtn = document.getElementById("thumbBtn");
  const thumbImg = document.getElementById("thumbImg");

  const previewModal = document.getElementById("previewModal");
  const previewImg = document.getElementById("previewImg");
  const previewVideo = document.getElementById("previewVideo");
  const previewVersionToggle = document.getElementById("previewVersionToggle");
  const viewProcessedBtn = document.getElementById("viewProcessedBtn");
  const viewOriginalBtn = document.getElementById("viewOriginalBtn");
  const downloadLink = document.getElementById("downloadLink");
  const closePreviewBtn = document.getElementById("closePreviewBtn");

  // Reusable Camera Engine State (separated from UI)
  const camera = {
    stream: null,
    micStream: null,
    fxStream: null,
    initInFlight: null,
    facingMode: "environment",
    hardwareZoom: false,
    zoomFactor: 1.0,
    isRecording: false,
    isCapturing: false,
    mediaRecorder: null,
    recordedChunks: [],
    timerInterval: null,
    recStartMs: 0,
    recordOriginal: false
  };

  // GPU Visual Engine State
  let previewEngine = new CameraVisualEngine(sensorCanvas);
  let offscreenPhotoCanvas = null;
  let photoEngine = null;
  let rafId = null;
  let emaFrameMs = 12;
  let adaptiveScale = 1.0;
  let activePreset = PRESETS[0]; // BLUE HOUR default signature look
  let currentParams = { ...activePreset.params };

  // UI State
  const flashModes = ["auto", "on", "off"];
  let flashIdx = 0;
  let micEnabled = false;
  let currentMode = "video";
  let latestMedia = null; // { type, url, blob, origUrl, origBlob, ext, mime }
  let previewShowingOrig = false;
  let focusTimeout = null;
  let badgeTimeout = null;
  let zoomTimeout = null;
  let pinchStartDist = 0;
  let pinchStartZoom = 1.0;
  let sliderInputs = {};
  let sliderValueEls = {};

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

  // Reusable offscreen GPU engine for full-resolution photos (prevents WebGL context leaks)
  function ensurePhotoEngine() {
    if (!offscreenPhotoCanvas) {
      offscreenPhotoCanvas = document.createElement("canvas");
    }
    if (!photoEngine || !photoEngine.supported) {
      photoEngine = new CameraVisualEngine(offscreenPhotoCanvas);
    }
    return photoEngine;
  }

  // Build Preset Selector Strip & 10-Control Tuning Drawer
  function buildPresetUI() {
    presetStrip.innerHTML = "";
    PRESETS.forEach((preset) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "preset-pill" + (preset.id === activePreset.id ? " active" : "");
      btn.dataset.presetId = preset.id;
      btn.textContent = preset.short;
      btn.addEventListener("click", () => selectPreset(preset.id));
      presetStrip.appendChild(btn);
    });

    tuningGrid.innerHTML = "";
    sliderInputs = {};
    sliderValueEls = {};

    CONTROL_SPECS.forEach((spec) => {
      const row = document.createElement("div");
      row.className = "slider-row";

      const meta = document.createElement("div");
      meta.className = "slider-meta";
      const lbl = document.createElement("span");
      lbl.textContent = spec.label;
      const val = document.createElement("span");
      val.className = "slider-val";
      val.textContent = spec.fmt(currentParams[spec.key]);
      meta.append(lbl, val);

      const input = document.createElement("input");
      input.type = "range";
      input.className = "slider-input";
      input.min = String(spec.min);
      input.max = String(spec.max);
      input.step = String(spec.step);
      input.value = String(currentParams[spec.key]);
      input.addEventListener("input", () => {
        const v = parseFloat(input.value);
        currentParams[spec.key] = v;
        val.textContent = spec.fmt(v);
      });

      row.append(meta, input);
      tuningGrid.appendChild(row);
      sliderInputs[spec.key] = input;
      sliderValueEls[spec.key] = val;
    });
  }

  function syncSliders() {
    CONTROL_SPECS.forEach((spec) => {
      const v = currentParams[spec.key];
      if (sliderInputs[spec.key]) sliderInputs[spec.key].value = String(v);
      if (sliderValueEls[spec.key]) sliderValueEls[spec.key].textContent = spec.fmt(v);
    });
    tuningTitle.textContent = activePreset.name;
  }

  // Zero-restart instant preset switching
  function selectPreset(presetId) {
    const found = PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    haptic(6);
    activePreset = found;
    currentParams = { ...found.params };
    if (previewEngine && previewEngine.supported) {
      previewEngine.resetTrails();
    }
    Array.from(presetStrip.querySelectorAll(".preset-pill")).forEach((el) => {
      el.classList.toggle("active", el.dataset.presetId === presetId);
    });
    syncSliders();
  }

  // Adaptive preview resolution (high clarity on iPhone 15, auto-scales smoothly under heavy load)
  function computePreviewSize() {
    const rect = viewfinder.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const maxW = window.innerWidth <= 600 ? 960 : 1280;
    const baseW = Math.min(maxW, Math.round(rect.width * dpr));
    const w = Math.max(480, Math.round(baseW * adaptiveScale));
    const aspect = rect.height / Math.max(rect.width, 1);
    const h = Math.max(480, Math.round(w * aspect));
    return { w, h };
  }

  function renderLoop(ts) {
    rafId = requestAnimationFrame(renderLoop);
    if (!previewEngine || !previewEngine.supported) return;
    if (!camera.stream || videoEl.readyState < 2 || videoEl.videoWidth === 0) return;

    const t0 = performance.now();
    const { w, h } = computePreviewSize();

    previewEngine.render(videoEl, videoEl.videoWidth, videoEl.videoHeight, w, h, {
      params: currentParams,
      grade: activePreset.grade,
      time: ts * 0.001,
      mirror: camera.facingMode === "user",
      zoom: camera.hardwareZoom ? 1.0 : camera.zoomFactor,
      enableTrails: true
    });

    const elapsed = performance.now() - t0;
    emaFrameMs = emaFrameMs * 0.9 + elapsed * 0.1;

    // Gentle adaptive scaling keeps frame rate rock solid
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

  // Real Device Camera Initialization (video-only by default — never interrupts background music)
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
            width: { ideal: 1920 },
            height: { ideal: 1080 }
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
        await videoEl.play().catch(() => {});

        const track = stream.getVideoTracks()[0];
        if (track) {
          const caps = track.getCapabilities ? track.getCapabilities() : {};
          camera.hardwareZoom = Boolean(caps && caps.zoom);
          track.addEventListener("ended", () => {
            if (!document.hidden && camera.stream === stream) {
              camera.stream = null;
              initCamera();
            }
          });
        }

        if (previewEngine && previewEngine.supported) {
          sensorCanvas.hidden = false;
          previewEngine.resetTrails();
        } else {
          sensorCanvas.hidden = true;
        }

        camera.zoomFactor = 1.0;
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
    camera.hardwareZoom = false;
    videoEl.srcObject = null;
  }

  function disposeResources() {
    stopCamera();
    if (previewEngine) previewEngine.dispose();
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
    track.applyConstraints({ advanced: [{ torch: enabled }] }).catch(() => {});
  }

  function setZoom(nextZoom) {
    camera.zoomFactor = Math.max(1.0, Math.min(4.0, nextZoom));
    if (camera.stream && camera.hardwareZoom) {
      const track = camera.stream.getVideoTracks()[0];
      const caps = track && track.getCapabilities ? track.getCapabilities() : null;
      if (caps && caps.zoom) {
        const hwMax = Math.min(caps.zoom.max || 4.0, 4.0);
        const hwZoom = Math.max(caps.zoom.min || 1.0, Math.min(camera.zoomFactor, hwMax));
        track.applyConstraints({ advanced: [{ zoom: hwZoom }] }).catch(() => {});
      }
    }
    zoomBadge.textContent = `${camera.zoomFactor.toFixed(1)}x`;
    zoomBadge.classList.add("visible");
    clearTimeout(zoomTimeout);
    zoomTimeout = setTimeout(() => zoomBadge.classList.remove("visible"), 1200);
  }

  function centerActiveMode() {
    const activeBtn = modeItems.find((b) => b.dataset.mode === currentMode);
    if (!activeBtn) return;
    const offset = activeBtn.offsetLeft + activeBtn.offsetWidth / 2;
    modeTrack.style.transform = `translateX(${-offset}px)`;
  }

  function setMode(mode) {
    if (camera.isRecording || mode === currentMode) return;
    haptic(6);
    currentMode = mode;
    modeItems.forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
    centerActiveMode();
    shutterBtn.classList.toggle("photo-mode", mode !== "video");
    timerWrap.classList.toggle("hidden-mode", mode !== "video");
    micBtn.classList.toggle("hidden-mode", mode !== "video");
    updateSquareMasks();
  }

  function updateSquareMasks() {
    if (currentMode !== "square") {
      topMask.style.height = "0px";
      bottomMask.style.height = "0px";
      return;
    }
    const vfRect = viewfinder.getBoundingClientRect();
    const diff = Math.max(0, (vfRect.height - vfRect.width) / 2);
    topMask.style.height = `${diff}px`;
    bottomMask.style.height = `${diff}px`;
  }

  // Full-resolution photo processing + original preservation (reuses single offscreen GPU context)
  async function encodePhotoPair(source, srcW, srcH, rawOrigBlob) {
    let outW = srcW;
    let outH = srcH;
    if (currentMode === "square") {
      const side = Math.min(srcW, srcH);
      outW = side;
      outH = side;
    }

    // Clamp only extreme >4K canvases to stay safely within mobile GPU texture limits
    const maxDim = 2560;
    if (Math.max(outW, outH) > maxDim) {
      const s = maxDim / Math.max(outW, outH);
      outW = Math.round(outW * s);
      outH = Math.round(outH * s);
    }

    // Original unprocessed capture blob
    let origBlob = rawOrigBlob;
    if (!origBlob) {
      const origCanvas = document.createElement("canvas");
      origCanvas.width = outW;
      origCanvas.height = outH;
      const octx = origCanvas.getContext("2d");
      const sx = (srcW - outW) / 2;
      const sy = (srcH - outH) / 2;
      if (camera.facingMode === "user") {
        octx.translate(outW, 0);
        octx.scale(-1, 1);
      }
      octx.drawImage(source, sx, sy, outW, outH, 0, 0, outW, outH);
      origBlob = await new Promise((res) => origCanvas.toBlob(res, "image/jpeg", 0.95));
    }

    // Processed GPU preset version (high quality JPEG 0.95)
    const eng = ensurePhotoEngine();
    let fxBlob = null;
    if (eng && eng.supported) {
      const ok = eng.render(source, srcW, srcH, outW, outH, {
        params: currentParams,
        grade: activePreset.grade,
        time: performance.now() * 0.001,
        mirror: camera.facingMode === "user",
        zoom: camera.hardwareZoom ? 1.0 : camera.zoomFactor,
        enableTrails: false
      });
      if (ok) {
        fxBlob = await new Promise((res) => offscreenPhotoCanvas.toBlob(res, "image/jpeg", 0.95));
      }
    }

    return { fxBlob: fxBlob || origBlob, origBlob };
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

      haptic(15);
      shutterBlink.classList.remove("flash");
      void shutterBlink.offsetWidth;
      shutterBlink.classList.add("flash");

      let pair = null;
      const track = camera.stream.getVideoTracks()[0];

      if (track && typeof ImageCapture !== "undefined") {
        try {
          const ic = new ImageCapture(track);
          const rawBlob = await ic.takePhoto();
          const bitmap = await createImageBitmap(rawBlob);
          pair = await encodePhotoPair(bitmap, bitmap.width, bitmap.height, rawBlob);
          bitmap.close();
        } catch {
          pair = null;
        }
      }

      if (!pair && videoEl.videoWidth > 0) {
        pair = await encodePhotoPair(videoEl, videoEl.videoWidth, videoEl.videoHeight, null);
      }

      if (pair && pair.fxBlob) {
        const fxUrl = URL.createObjectURL(pair.fxBlob);
        const origUrl = pair.origBlob ? URL.createObjectURL(pair.origBlob) : null;
        setLatestMedia({
          type: "photo",
          url: fxUrl,
          blob: pair.fxBlob,
          origUrl,
          origBlob: pair.origBlob,
          ext: "jpg",
          mime: "image/jpeg"
        }, fxUrl);
        saveMedia(latestMedia, false, true);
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

  // Video Recording (supports live processed GPU stream OR raw original camera stream)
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

    haptic(15);
    camera.recordedChunks = [];

    const useFX = !camera.recordOriginal && previewEngine && previewEngine.supported && Boolean(sensorCanvas.captureStream);
    camera.fxStream = useFX ? sensorCanvas.captureStream(30) : null;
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
      ? { mimeType, videoBitsPerSecond: 4500000 }
      : { videoBitsPerSecond: 4500000 };

    try {
      camera.mediaRecorder = new MediaRecorder(recordStream, opts);
    } catch {
      try {
        camera.mediaRecorder = new MediaRecorder(recordStream);
      } catch {
        stopTracks(camera.micStream);
        camera.micStream = null;
        showNotice("Video recording is not supported in this browser.");
        return;
      }
    }

    camera.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) camera.recordedChunks.push(e.data);
    };

    camera.mediaRecorder.onstop = () => {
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

      setLatestMedia({
        type: "video",
        url,
        blob,
        origUrl: null,
        origBlob: null,
        ext,
        mime: blobType
      }, thumbUrl);
      saveMedia(latestMedia, false, true);
    };

    if (flashModes[flashIdx] === "on") setTorch(true);

    tuningDrawer.hidden = true;
    tuneBtn.classList.remove("active");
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

  function setLatestMedia(media, thumbUrl) {
    if (latestMedia) {
      if (latestMedia.url && latestMedia.url !== media.url) URL.revokeObjectURL(latestMedia.url);
      if (latestMedia.origUrl && latestMedia.origUrl !== media.origUrl) URL.revokeObjectURL(latestMedia.origUrl);
    }
    latestMedia = media;
    if (thumbUrl) thumbImg.src = thumbUrl;
  }

  async function saveMedia(media, useOrig, autoOnlyDesktop) {
    const blob = (useOrig && media.origBlob) ? media.origBlob : media.blob;
    const url = (useOrig && media.origUrl) ? media.origUrl : media.url;
    if (!blob || !url) return;

    const suffix = useOrig ? "_orig" : `_${activePreset.id}`;
    const filename = `camera01_${Date.now()}${suffix}.${media.ext}`;
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);

    if (!autoOnlyDesktop && isIOS && navigator.canShare) {
      try {
        const file = new File([blob], filename, { type: media.mime || "application/octet-stream" });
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
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  }

  function updatePreviewVersion(showOrig) {
    if (!latestMedia) return;
    previewShowingOrig = showOrig && Boolean(latestMedia.origUrl);
    viewProcessedBtn.classList.toggle("active", !previewShowingOrig);
    viewOriginalBtn.classList.toggle("active", previewShowingOrig);
    const activeUrl = previewShowingOrig ? latestMedia.origUrl : latestMedia.url;
    previewImg.src = activeUrl;
    downloadLink.href = activeUrl;
    downloadLink.download = `camera01_${Date.now()}${previewShowingOrig ? "_orig" : `_${activePreset.id}`}.${latestMedia.ext}`;
  }

  // Event Listeners
  flashBtn.addEventListener("click", () => {
    if (camera.isRecording) return;
    haptic(6);
    flashIdx = (flashIdx + 1) % flashModes.length;
    const mode = flashModes[flashIdx];
    flashBtn.classList.toggle("is-on", mode === "on");
    flashBtn.classList.toggle("is-off", mode === "off");
    flashSlash.setAttribute("opacity", mode === "off" ? "1" : "0");
    flashBadge.textContent = mode.toUpperCase();
    flashBadge.classList.add("visible");
    clearTimeout(badgeTimeout);
    badgeTimeout = setTimeout(() => flashBadge.classList.remove("visible"), 1100);
  });

  micBtn.addEventListener("click", () => {
    if (camera.isRecording || currentMode !== "video") return;
    haptic(6);
    micEnabled = !micEnabled;
    micBtn.classList.toggle("is-on", micEnabled);
    micBtn.classList.toggle("is-off", !micEnabled);
    micSlash.setAttribute("opacity", micEnabled ? "0" : "1");
  });

  switchBtn.addEventListener("click", () => {
    if (camera.isRecording) return;
    haptic(6);
    camera.facingMode = camera.facingMode === "environment" ? "user" : "environment";
    initCamera();
  });

  tuneBtn.addEventListener("click", () => {
    if (camera.isRecording) return;
    haptic(6);
    const opening = tuningDrawer.hidden;
    tuningDrawer.hidden = !opening;
    tuneBtn.classList.toggle("active", opening);
  });

  closeTuningBtn.addEventListener("click", () => {
    tuningDrawer.hidden = true;
    tuneBtn.classList.remove("active");
  });

  resetPresetBtn.addEventListener("click", () => {
    haptic(6);
    currentParams = { ...activePreset.params };
    syncSliders();
  });

  videoSourceToggle.addEventListener("click", () => {
    haptic(6);
    camera.recordOriginal = !camera.recordOriginal;
    videoSourceToggle.textContent = camera.recordOriginal ? "REC: ORIG" : "REC: FX";
    videoSourceToggle.classList.toggle("is-orig", camera.recordOriginal);
  });

  cameraRetryBtn.addEventListener("click", () => {
    haptic(6);
    initCamera();
  });

  modeItems.forEach((btn) => {
    btn.addEventListener("click", () => setMode(btn.dataset.mode));
  });

  shutterBtn.addEventListener("click", () => {
    if (currentMode === "video") {
      toggleRecording();
    } else {
      capturePhoto();
    }
  });

  viewfinder.addEventListener("click", (e) => {
    if (
      cameraStatus.contains(e.target) ||
      presetStrip.contains(e.target) ||
      tuningDrawer.contains(e.target)
    ) {
      return;
    }
    if (!tuningDrawer.hidden) {
      tuningDrawer.hidden = true;
      tuneBtn.classList.remove("active");
      return;
    }
    const rect = viewfinder.getBoundingClientRect();
    const x = Math.min(Math.max(e.clientX - rect.left, 36), rect.width - 36);
    const y = Math.min(Math.max(e.clientY - rect.top, 36), rect.height - 36);
    focusReticle.style.left = `${x}px`;
    focusReticle.style.top = `${y}px`;
    focusReticle.classList.remove("active");
    void focusReticle.offsetWidth;
    focusReticle.classList.add("active");
    clearTimeout(focusTimeout);
    focusTimeout = setTimeout(() => focusReticle.classList.remove("active"), 1300);
  });

  let touchStartX = null;
  viewfinder.addEventListener("touchstart", (e) => {
    if (presetStrip.contains(e.target) || tuningDrawer.contains(e.target)) return;
    if (e.touches.length === 2) {
      touchStartX = null;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDist = Math.hypot(dx, dy);
      pinchStartZoom = camera.zoomFactor;
    } else if (e.touches.length === 1) {
      touchStartX = e.touches[0].clientX;
    }
  }, { passive: true });

  viewfinder.addEventListener("touchmove", (e) => {
    if (e.touches.length === 2 && pinchStartDist > 0) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      setZoom(pinchStartZoom * (Math.hypot(dx, dy) / pinchStartDist));
    }
  }, { passive: true });

  viewfinder.addEventListener("touchend", (e) => {
    if (e.touches.length < 2) pinchStartDist = 0;
    if (touchStartX === null || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - touchStartX;
    touchStartX = null;
    if (Math.abs(dx) < 48) return;
    const order = ["video", "photo", "square"];
    const idx = order.indexOf(currentMode);
    const nextIdx = dx < 0 ? idx + 1 : idx - 1;
    if (order[nextIdx]) setMode(order[nextIdx]);
  }, { passive: true });

  viewfinder.addEventListener("wheel", (e) => {
    if (tuningDrawer.contains(e.target) || presetStrip.contains(e.target)) return;
    e.preventDefault();
    setZoom(camera.zoomFactor - e.deltaY * 0.004);
  }, { passive: false });

  thumbBtn.addEventListener("click", () => {
    if (camera.isRecording || !latestMedia) return;
    haptic(6);
    const isPhoto = latestMedia.type === "photo";
    previewImg.hidden = !isPhoto;
    previewVideo.hidden = isPhoto;
    previewVersionToggle.hidden = !(isPhoto && latestMedia.origUrl);

    if (isPhoto) {
      updatePreviewVersion(false);
    } else {
      previewShowingOrig = false;
      previewVideo.src = latestMedia.url;
      previewVideo.play().catch(() => {});
      downloadLink.href = latestMedia.url;
      downloadLink.download = `camera01_${Date.now()}.${latestMedia.ext}`;
    }
    previewModal.hidden = false;
  });

  viewProcessedBtn.addEventListener("click", () => updatePreviewVersion(false));
  viewOriginalBtn.addEventListener("click", () => updatePreviewVersion(true));

  downloadLink.addEventListener("click", (e) => {
    if (/iPad|iPhone|iPod/.test(navigator.userAgent) && latestMedia) {
      e.preventDefault();
      saveMedia(latestMedia, previewShowingOrig, false);
    }
  });

  closePreviewBtn.addEventListener("click", () => {
    previewVideo.pause();
    previewModal.hidden = true;
  });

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
    updateSquareMasks();
  });

  // Instant Launch
  buildPresetUI();
  centerActiveMode();
  initCamera();
})();
