(() => {
  "use strict";

  const stage = document.getElementById("stage");
  const videoEl = document.getElementById("cameraVideo");
  const sensorCanvas = document.getElementById("sensorCanvas");
  const viewfinder = document.getElementById("viewfinder");
  const cameraStatus = document.getElementById("cameraStatus");
  const topMask = document.getElementById("topMask");
  const bottomMask = document.getElementById("bottomMask");
  const shutterBlink = document.getElementById("shutterBlink");
  const screenFlash = document.getElementById("screenFlash");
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
  const captureCanvas = document.getElementById("captureCanvas");

  // State
  let stream = null;
  let mediaRecorder = null;
  let recordedChunks = [];
  let facingMode = "environment";
  const flashModes = ["auto", "on", "off"];
  let flashIdx = 0;
  let currentMode = "video";
  let isRecording = false;
  let timerInterval = null;
  let recStartMs = 0;
  let latestMedia = null;
  let audioCtx = null;
  let focusTimeout = null;
  let badgeTimeout = null;
  let zoomTimeout = null;
  let zoomFactor = 1.0;
  let pinchStartDist = 0;
  let pinchStartZoom = 1.0;
  let rafId = null;

  // WebGL2 iPhone 4 Sensor Pipeline
  let gl = null;
  let glProgram = null;
  let glTexture = null;
  let glUniforms = {};
  let use2DFallback = false;

  const VERT_SRC = `#version 300 es
    in vec2 a_pos;
    out vec2 v_uv;
    void main() {
      v_uv = a_pos * 0.5 + 0.5;
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `;

  // Authentic 2010 iPhone 4 (OV5650) 5MP/720p CMOS sensor shader:
  // - True 480p-class organic softness + slight chroma bleed
  // - Narrow 2010 dynamic range: crushed shadows + early highlight clipping
  // - Strong optical bloom/halation on bright lights & sunlit edges
  // - Cool-neutral 2010 white balance (muted saturation, no modern oversaturation)
  // - Low-light CMOS luminance/chroma grain + subtle lens vignette
  const FRAG_SRC = `#version 300 es
    precision mediump float;
    in vec2 v_uv;
    uniform sampler2D u_tex;
    uniform vec2 u_texSize;
    uniform vec2 u_canvasSize;
    uniform float u_time;
    uniform float u_mirror;
    uniform float u_zoom;
    out vec4 outColor;

    float hash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    vec2 coverUV(vec2 uv) {
      float texAspect = u_texSize.x / max(u_texSize.y, 1.0);
      float canAspect = u_canvasSize.x / max(u_canvasSize.y, 1.0);
      vec2 res = (uv - 0.5) / max(u_zoom, 1.0) + 0.5;
      if (texAspect > canAspect) {
        float scale = canAspect / texAspect;
        res.x = (res.x - 0.5) * scale + 0.5;
      } else {
        float scale = texAspect / canAspect;
        res.y = (res.y - 0.5) * scale + 0.5;
      }
      res.y = 1.0 - res.y;
      if (u_mirror > 0.5) res.x = 1.0 - res.x;
      return clamp(res, 0.0, 1.0);
    }

    void main() {
      vec2 uv = coverUV(v_uv);
      vec2 texel = 1.9 / max(u_texSize, vec2(1.0));

      // 2010 lens softness + slight hazy micro-contrast
      vec3 c0 = texture(u_tex, uv).rgb;
      vec3 c1 = texture(u_tex, uv + vec2(texel.x, 0.0)).rgb;
      vec3 c2 = texture(u_tex, uv - vec2(texel.x, 0.0)).rgb;
      vec3 c3 = texture(u_tex, uv + vec2(0.0, texel.y)).rgb;
      vec3 c4 = texture(u_tex, uv - vec2(0.0, texel.y)).rgb;
      vec3 col = c0 * 0.36 + (c1 + c2 + c3 + c4) * 0.16;

      // 3-ring dreamy misty optical halation/bloom around bright lights & sky
      vec3 bloom = vec3(0.0);
      for (int i = 0; i < 8; i++) {
        float ang = float(i) * 0.785398;
        vec2 o1 = vec2(cos(ang), sin(ang)) * texel * 4.5;
        vec2 o2 = vec2(cos(ang + 0.39), sin(ang + 0.39)) * texel * 11.0;
        vec2 o3 = vec2(cos(ang + 0.19), sin(ang + 0.19)) * texel * 20.0;
        vec3 s1 = texture(u_tex, clamp(uv + o1, 0.0, 1.0)).rgb;
        vec3 s2 = texture(u_tex, clamp(uv + o2, 0.0, 1.0)).rgb;
        vec3 s3 = texture(u_tex, clamp(uv + o3, 0.0, 1.0)).rgb;
        float l1 = dot(s1, vec3(0.299, 0.587, 0.114));
        float l2 = dot(s2, vec3(0.299, 0.587, 0.114));
        float l3 = dot(s3, vec3(0.299, 0.587, 0.114));
        bloom += s1 * smoothstep(0.48, 0.92, l1) * 0.48
               + s2 * smoothstep(0.55, 0.96, l2) * 0.34
               + s3 * smoothstep(0.62, 1.00, l3) * 0.18;
      }
      bloom /= 8.0;
      col += bloom * 0.78;

      // Deep dark indigo-charcoal silhouettes + bright blooming point lights (matching Pin_on_Landscapes)
      col = max(col - vec3(0.018), vec3(0.0)) * 1.10;
      col = col / (col + vec3(0.16)) * 1.16;
      col = mix(vec3(0.012, 0.016, 0.028), col, 0.98);

      // Vibrant blues/reds in highlights & lights, deep moody shadows
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(luma), col, 1.10);
      vec3 highlightTone = vec3(1.03, 1.00, 0.94);
      vec3 shadowTone = vec3(0.92, 0.96, 1.08);
      col *= mix(shadowTone, highlightTone, smoothstep(0.15, 0.82, luma));

      // Visible organic 2010 CMOS low-light grain
      vec2 grainCell = floor(v_uv * u_canvasSize * 0.70);
      float nL = hash(grainCell + fract(u_time * 17.3) * 100.0) - 0.5;
      float nC = hash(grainCell + fract(u_time * 23.1) * 100.0 + 7.1) - 0.5;
      float grainAmt = mix(0.075, 0.018, smoothstep(0.04, 0.60, luma));
      col += vec3(nL * grainAmt + nC * grainAmt * 0.25, nL * grainAmt, nL * grainAmt - nC * grainAmt * 0.25);

      // Subtle 5-element lens vignette
      vec2 d = v_uv - 0.5;
      float vig = 1.0 - dot(d, d) * 0.40;
      col *= clamp(vig, 0.74, 1.0);

      outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `;

  function initWebGL() {
    gl = sensorCanvas.getContext("webgl2", { preserveDrawingBuffer: true, alpha: false });
    if (!gl) {
      use2DFallback = true;
      return;
    }

    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) return null;
      return s;
    };

    const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) {
      use2DFallback = true;
      return;
    }

    glProgram = gl.createProgram();
    gl.attachShader(glProgram, vs);
    gl.attachShader(glProgram, fs);
    gl.linkProgram(glProgram);
    if (!gl.getProgramParameter(glProgram, gl.LINK_STATUS)) {
      use2DFallback = true;
      return;
    }

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    const posLoc = gl.getAttribLocation(glProgram, "a_pos");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    glTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, glTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    glUniforms = {
      tex: gl.getUniformLocation(glProgram, "u_tex"),
      texSize: gl.getUniformLocation(glProgram, "u_texSize"),
      canvasSize: gl.getUniformLocation(glProgram, "u_canvasSize"),
      time: gl.getUniformLocation(glProgram, "u_time"),
      mirror: gl.getUniformLocation(glProgram, "u_mirror"),
      zoom: gl.getUniformLocation(glProgram, "u_zoom")
    };
  }

  function resizeSensorCanvas() {
    const rect = viewfinder.getBoundingClientRect();
    // Authentic 2010 360p-class low-res softness upscaled smoothly
    const targetW = Math.max(280, Math.min(360, Math.round(rect.width)));
    const targetH = Math.max(280, Math.round(targetW * (rect.height / Math.max(rect.width, 1))));
    if (sensorCanvas.width !== targetW || sensorCanvas.height !== targetH) {
      sensorCanvas.width = targetW;
      sensorCanvas.height = targetH;
    }
  }

  let lastFrameMs = 0;
  function renderFrame(ts) {
    rafId = requestAnimationFrame(renderFrame);
    // Authentic 24fps low-light shutter pacing
    if (ts - lastFrameMs < 40) return;
    lastFrameMs = ts;
    if (!stream || videoEl.readyState < 2 || videoEl.videoWidth === 0) return;

    resizeSensorCanvas();

    if (use2DFallback) {
      const ctx = sensorCanvas.getContext("2d");
      ctx.filter = "contrast(1.16) saturate(0.92) brightness(0.92)";
      ctx.drawImage(videoEl, 0, 0, sensorCanvas.width, sensorCanvas.height);
      return;
    }

    gl.viewport(0, 0, sensorCanvas.width, sensorCanvas.height);
    gl.useProgram(glProgram);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, glTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, videoEl);

    gl.uniform1i(glUniforms.tex, 0);
    gl.uniform2f(glUniforms.texSize, videoEl.videoWidth, videoEl.videoHeight);
    gl.uniform2f(glUniforms.canvasSize, sensorCanvas.width, sensorCanvas.height);
    gl.uniform1f(glUniforms.time, ts * 0.001);
    gl.uniform1f(glUniforms.mirror, facingMode === "user" ? 1.0 : 0.0);
    gl.uniform1f(glUniforms.zoom, zoomFactor);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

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
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: currentMode === "video"
      });
      videoEl.srcObject = stream;
      await videoEl.play().catch(() => {});
      cameraStatus.classList.add("hidden");
      applyTorchIfNeeded(false);
    } catch {
      cameraStatus.textContent = "TAP TO ALLOW CAMERA ACCESS";
      cameraStatus.classList.remove("hidden");
    }
  }

  function hasHardwareTorch() {
    if (!stream) return false;
    const track = stream.getVideoTracks()[0];
    if (!track || !track.getCapabilities) return false;
    return Boolean(track.getCapabilities().torch);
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

  function setZoom(nextZoom) {
    zoomFactor = Math.max(1.0, Math.min(4.0, nextZoom));
    if (stream) {
      const track = stream.getVideoTracks()[0];
      if (track && track.getCapabilities) {
        const caps = track.getCapabilities();
        if (caps.zoom) {
          const hwMax = Math.min(caps.zoom.max || 4.0, 4.0);
          const hwZoom = Math.max(caps.zoom.min || 1.0, Math.min(zoomFactor, hwMax));
          track.applyConstraints({ advanced: [{ zoom: hwZoom }] }).catch(() => {});
        }
      }
    }
    zoomBadge.textContent = `${zoomFactor.toFixed(1)}x`;
    zoomBadge.classList.add("visible");
    clearTimeout(zoomTimeout);
    zoomTimeout = setTimeout(() => zoomBadge.classList.remove("visible"), 1200);
  }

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

  // WYSIWYG Photo Capture from processed iPhone 4 sensorCanvas
  async function capturePhoto() {
    const flashMode = flashModes[flashIdx];
    const shouldFlash = flashMode === "on" || (flashMode === "auto" && facingMode === "user");

    if (shouldFlash) {
      if (facingMode === "environment" && hasHardwareTorch()) {
        applyTorchIfNeeded(true);
        await new Promise((r) => setTimeout(r, 180));
      } else {
        screenFlash.classList.add("active");
        await new Promise((r) => setTimeout(r, 140));
      }
    }

    playShutterSound();
    shutterBlink.classList.remove("flash");
    void shutterBlink.offsetWidth;
    shutterBlink.classList.add("flash");

    if (!stream || sensorCanvas.width === 0) {
      screenFlash.classList.remove("active");
      applyTorchIfNeeded(false);
      return;
    }

    const sw = sensorCanvas.width;
    const sh = sensorCanvas.height;
    let sx = 0, sy = 0, cw = sw, ch = sh;

    if (currentMode === "square") {
      const side = Math.min(sw, sh);
      sx = (sw - side) / 2;
      sy = (sh - side) / 2;
      cw = side;
      ch = side;
    }

    captureCanvas.width = cw;
    captureCanvas.height = ch;
    const ctx = captureCanvas.getContext("2d");
    ctx.drawImage(sensorCanvas, sx, sy, cw, ch, 0, 0, cw, ch);

    if (shouldFlash) {
      setTimeout(() => {
        screenFlash.classList.remove("active");
        applyTorchIfNeeded(false);
      }, 80);
    }

    captureCanvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      setLatestMedia({ type: "photo", url, blob, ext: "jpg", mime: "image/jpeg" }, url);
      saveMediaToDevice(latestMedia, true);
    }, "image/jpeg", 0.92);
  }

  // WYSIWYG Video Recording from processed iPhone 4 sensorCanvas + mic audio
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

    const canvasStream = sensorCanvas.captureStream ? sensorCanvas.captureStream(24) : stream;
    const combinedTracks = [...canvasStream.getVideoTracks()];
    stream.getAudioTracks().forEach((t) => combinedTracks.push(t));
    const recordStream = new MediaStream(combinedTracks);

    const mimeTypes = [
      "video/mp4;codecs=avc1",
      "video/webm;codecs=vp9,opus",
      "video/webm"
    ];
    const mimeType = mimeTypes.find((m) => MediaRecorder.isTypeSupported(m)) || "";

    const recOpts = mimeType
      ? { mimeType, videoBitsPerSecond: 900000 }
      : { videoBitsPerSecond: 900000 };
    try {
      mediaRecorder = new MediaRecorder(recordStream, recOpts);
    } catch {
      mediaRecorder = new MediaRecorder(recordStream);
    }

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) recordedChunks.push(e.data);
    };

    mediaRecorder.onstop = () => {
      const blobType = mediaRecorder.mimeType || "video/webm";
      const ext = blobType.includes("mp4") ? "mp4" : "webm";
      const blob = new Blob(recordedChunks, { type: blobType });
      const url = URL.createObjectURL(blob);

      captureCanvas.width = 160;
      captureCanvas.height = 160;
      const ctx = captureCanvas.getContext("2d");
      const side = Math.min(sensorCanvas.width, sensorCanvas.height);
      const sx = (sensorCanvas.width - side) / 2;
      const sy = (sensorCanvas.height - side) / 2;
      ctx.drawImage(sensorCanvas, sx, sy, side, side, 0, 0, 160, 160);
      const thumbUrl = captureCanvas.toDataURL("image/jpeg", 0.85);
      setLatestMedia({ type: "video", url, blob, ext, mime: blobType }, thumbUrl);
      saveMediaToDevice(latestMedia, true);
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

  async function saveMediaToDevice(media, autoOnlyDesktop = false) {
    if (!media || !media.blob) return;
    const filename = `iphone4cam_${Date.now()}.${media.ext}`;
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);

    if (!autoOnlyDesktop && isIOS && navigator.canShare) {
      try {
        const file = new File([media.blob], filename, { type: media.mime || "application/octet-stream" });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: "Camera 4" });
          return;
        }
      } catch {
        // User cancelled share sheet or unsupported; fall back to download
      }
    }

    // Automatic download on desktop or when Save is tapped
    if (!isIOS || !autoOnlyDesktop) {
      const a = document.createElement("a");
      a.href = media.url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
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

  let touchStartX = null;
  viewfinder.addEventListener("touchstart", (e) => {
    if (e.touches.length === 2) {
      touchStartX = null;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDist = Math.hypot(dx, dy);
      pinchStartZoom = zoomFactor;
    } else if (e.touches.length === 1) {
      touchStartX = e.touches[0].clientX;
    }
  }, { passive: true });

  viewfinder.addEventListener("touchmove", (e) => {
    if (e.touches.length === 2 && pinchStartDist > 0) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      setZoom(pinchStartZoom * (dist / pinchStartDist));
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
    e.preventDefault();
    const delta = -e.deltaY * 0.004;
    setZoom(zoomFactor + delta);
  }, { passive: false });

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

  downloadLink.addEventListener("click", (e) => {
    if (/iPad|iPhone|iPod/.test(navigator.userAgent) && latestMedia) {
      e.preventDefault();
      saveMediaToDevice(latestMedia, false);
    }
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
  initWebGL();
  centerActiveMode();
  startCamera();
  rafId = requestAnimationFrame(renderFrame);
})();
