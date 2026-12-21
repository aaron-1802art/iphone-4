(() => {
  "use strict";

  const stage = document.getElementById("stage");
  const videoEl = document.getElementById("cameraVideo");
  const viewfinder = document.getElementById("viewfinder");
  const cameraStatus = document.getElementById("cameraStatus");
  const topMask = document.getElementById("topMask");
  const bottomMask = document.getElementById("bottomMask");
  const shutterBlink = document.getElementById("shutterBlink");
  const focusReticle = document.getElementById("focusReticle");
  const zoomBadge = document.getElementById("zoomBadge");

  const flashBtn = document.getElementById("flashBtn");
  const flashSlash = document.getElementById("flashSlash");
  const flashBadge = document.getElementById("flashBadge");
  const switchBtn = document.getElementById("switchBtn");
  const timerWrap = document.getElementById("timerWrap");
  const timerText = document.getElementById("timerText");

  const modeTrack = document.getElementById("modeTrack");
  const modeItems = Array.from(document.querySelectorAll(".mode-item"));
  const shutterBtn = document.getElementById("shutterBtn");
  const thumbBtn = document.getElementById("thumbBtn");
  const thumbImg = document.getElementById("thumbImg");

  const previewModal = document.getElementById("previewModal");
  const previewImg = document.getElementById("previewImg");
  const previewVideo = document.getElementById("previewVideo");
  const downloadLink = document.getElementById("downloadLink");
  const closePreviewBtn = document.getElementById("closePreviewBtn");
  const canvas = document.getElementById("captureCanvas");

  // State
  let stream = null;
  let mediaRecorder = null;
  let recordedChunks = [];
  let facingMode = "environment";
  let flashModes = ["auto", "on", "off"];
  let flashIdx = 0;
  let currentMode = "video";
  let isRecording = false;
  let timerInterval = null;
  let recStartMs = 0;
  let latestMedia = null; // { type: 'photo'|'video', url: string, ext: string }
  let audioCtx = null;
  let focusTimeout = null;
  let badgeTimeout = null;

  // Synthesized vintage iOS camera sounds via Web Audio API
  function ensureAudio() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
  }

  function playTone(freq, duration, delay = 0, gainVal = 0.12) {
    ensureAudio();
    if (!audioCtx) return;
    const now = audioCtx.currentTime + delay;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  function playShutterSound() {
    ensureAudio();
    if (!audioCtx) return;
    const clickAt = (offset) => {
      const len = Math.floor(audioCtx.sampleRate * 0.045);
      const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const env = Math.exp((-i / audioCtx.sampleRate) * 140);
        data[i] = (Math.random() * 2 - 1) * env * 0.55;
      }
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      const filter = audioCtx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 1800;
      src.connect(filter);
      filter.connect(audioCtx.destination);
      src.start(audioCtx.currentTime + offset);
    };
    clickAt(0);
    clickAt(0.048);
    if (navigator.vibrate) navigator.vibrate(15);
  }

  function playRecordStartSound() {
    playTone(880, 0.07, 0, 0.14);
    playTone(1174.66, 0.09, 0.065, 0.14);
    if (navigator.vibrate) navigator.vibrate(15);
  }

  function playRecordStopSound() {
    playTone(1174.66, 0.07, 0, 0.14);
    playTone(783.99, 0.09, 0.065, 0.14);
    if (navigator.vibrate) navigator.vibrate(15);
  }

  function playTickSound() {
    playTone(1200, 0.025, 0, 0.06);
    if (navigator.vibrate) navigator.vibrate(6);
  }

  // Camera Initialization
  async function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      cameraStatus.textContent = "CAMERA UNAVAILABLE IN THIS BROWSER";
      cameraStatus.classList.remove("hidden");
      return;
    }

    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1920 },
          height: { ideal: 1080 }
        },
        audio: currentMode === "video"
      });
      videoEl.srcObject = stream;
      videoEl.classList.toggle("mirrored", facingMode === "user");
      cameraStatus.classList.add("hidden");
      applyTorchIfNeeded(false);
    } catch (err) {
      cameraStatus.textContent = "TAP TO ALLOW CAMERA ACCESS";
      cameraStatus.classList.remove("hidden");
    }
  }

  function applyTorchIfNeeded(enabled) {
    if (!stream) return;
    const track = stream.getVideoTracks()[0];
    if (!track || !track.getCapabilities) return;
    const caps = track.getCapabilities();
    if (caps.torch) {
      track.applyConstraints({ advanced: [{ torch: enabled }] }).catch(() => {});
    }
  }

  // Mode Selector Centering
  function centerActiveMode() {
    const activeBtn = modeItems.find((b) => b.dataset.mode === currentMode);
    if (!activeBtn) return;
    const trackCenterOffset = activeBtn.offsetLeft + activeBtn.offsetWidth / 2;
    modeTrack.style.transform = `translateX(${-trackCenterOffset}px)`;
  }

  function setMode(mode) {
    if (isRecording || mode === currentMode) return;
    playTickSound();
    currentMode = mode;
    modeItems.forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
    centerActiveMode();

    shutterBtn.classList.toggle("photo-mode", mode !== "video");
    timerWrap.classList.toggle("hidden-mode", mode !== "video");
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

  // Photo Capture
  function capturePhoto() {
    playShutterSound();
    shutterBlink.classList.remove("flash");
    void shutterBlink.offsetWidth;
    shutterBlink.classList.add("flash");

    if (!stream || videoEl.videoWidth === 0) return;

    const vw = videoEl.videoWidth;
    const vh = videoEl.videoHeight;
    let sx = 0, sy = 0, sw = vw, sh = vh;

    if (currentMode === "square") {
      const side = Math.min(vw, vh);
      sx = (vw - side) / 2;
      sy = (vh - side) / 2;
      sw = side;
      sh = side;
    }

    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext("2d");
    if (facingMode === "user") {
      ctx.translate(sw, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, sw, sh);

    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      setLatestMedia({ type: "photo", url, ext: "jpg" }, url);
    }, "image/jpeg", 0.94);
  }

  // Video Recording
  function toggleRecording() {
    if (!isRecording) {
      startRecording();
    } else {
      stopRecording();
    }
  }

  function startRecording() {
    if (!stream) {
      startCamera();
      return;
    }
    playRecordStartSound();
    recordedChunks = [];

    const mimeTypes = [
      "video/mp4;codecs=avc1",
      "video/webm;codecs=vp9,opus",
      "video/webm"
    ];
    const mimeType = mimeTypes.find((m) => MediaRecorder.isTypeSupported(m)) || "";

    try {
      mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    } catch {
      mediaRecorder = new MediaRecorder(stream);
    }

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) recordedChunks.push(e.data);
    };

    mediaRecorder.onstop = () => {
      const blobType = mediaRecorder.mimeType || "video/webm";
      const ext = blobType.includes("mp4") ? "mp4" : "webm";
      const blob = new Blob(recordedChunks, { type: blobType });
      const url = URL.createObjectURL(blob);

      // Capture frame for bottom-left thumbnail
      if (videoEl.videoWidth > 0) {
        canvas.width = 160;
        canvas.height = 160;
        const ctx = canvas.getContext("2d");
        const side = Math.min(videoEl.videoWidth, videoEl.videoHeight);
        const sx = (videoEl.videoWidth - side) / 2;
        const sy = (videoEl.videoHeight - side) / 2;
        ctx.drawImage(videoEl, sx, sy, side, side, 0, 0, 160, 160);
        const thumbUrl = canvas.toDataURL("image/jpeg", 0.85);
        setLatestMedia({ type: "video", url, ext }, thumbUrl);
      } else {
        setLatestMedia({ type: "video", url, ext }, "");
      }
    };

    if (flashModes[flashIdx] === "on") {
      applyTorchIfNeeded(true);
    }

    mediaRecorder.start(250);
    isRecording = true;
    stage.classList.add("is-recording");
    shutterBtn.classList.add("recording");

    recStartMs = Date.now();
    timerText.textContent = "00:00:00";
    timerInterval = setInterval(() => {
      const secs = Math.floor((Date.now() - recStartMs) / 1000);
      const h = String(Math.floor(secs / 3600)).padStart(2, "0");
      const m = String(Math.floor((secs % 3600) / 60)).padStart(2, "0");
      const s = String(secs % 60).padStart(2, "0");
      timerText.textContent = `${h}:${m}:${s}`;
    }, 250);
  }

  function stopRecording() {
    playRecordStopSound();
    applyTorchIfNeeded(false);
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.stop();
    }
    isRecording = false;
    stage.classList.remove("is-recording");
    shutterBtn.classList.remove("recording");
    clearInterval(timerInterval);
    timerText.textContent = "00:00:00";
  }

  function setLatestMedia(media, thumbUrl) {
    if (latestMedia && latestMedia.url && latestMedia.url !== media.url) {
      URL.revokeObjectURL(latestMedia.url);
    }
    latestMedia = media;
    if (thumbUrl) thumbImg.src = thumbUrl;
  }

  // Event Listeners
  flashBtn.addEventListener("click", () => {
    if (isRecording) return;
    playTickSound();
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

  switchBtn.addEventListener("click", () => {
    if (isRecording) return;
    playTickSound();
    facingMode = facingMode === "environment" ? "user" : "environment";
    startCamera();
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
    if (e.target === cameraStatus) {
      startCamera();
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

  // Swipe left/right on viewfinder to switch modes
  let touchStartX = null;
  viewfinder.addEventListener("touchstart", (e) => {
    if (e.touches.length === 1) touchStartX = e.touches[0].clientX;
  }, { passive: true });

  viewfinder.addEventListener("touchend", (e) => {
    if (touchStartX === null || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - touchStartX;
    touchStartX = null;
    if (Math.abs(dx) < 48) return;
    const order = ["video", "photo", "square"];
    const idx = order.indexOf(currentMode);
    const nextIdx = dx < 0 ? idx + 1 : idx - 1;
    if (order[nextIdx]) setMode(order[nextIdx]);
  }, { passive: true });

  thumbBtn.addEventListener("click", () => {
    if (isRecording || !latestMedia) return;
    playTickSound();
    previewImg.hidden = latestMedia.type !== "photo";
    previewVideo.hidden = latestMedia.type !== "video";
    if (latestMedia.type === "photo") {
      previewImg.src = latestMedia.url;
    } else {
      previewVideo.src = latestMedia.url;
      previewVideo.play().catch(() => {});
    }
    downloadLink.href = latestMedia.url;
    downloadLink.download = `iphone4cam_${Date.now()}.${latestMedia.ext}`;
    previewModal.hidden = false;
  });

  closePreviewBtn.addEventListener("click", () => {
    previewVideo.pause();
    previewModal.hidden = true;
  });

  window.addEventListener("resize", () => {
    centerActiveMode();
    updateSquareMasks();
  });

  // Init
  centerActiveMode();
  startCamera();
})();
