(() => {
  "use strict";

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

  // Camera Engine State
  let cameraStream = null;
  let micStream = null;
  let initInFlight = null;
  let mediaRecorder = null;
  let recordedChunks = [];
  let facingMode = "environment";
  const flashModes = ["auto", "on", "off"];
  let flashIdx = 0;
  let micEnabled = false; // Video audio disabled by default to never interrupt background music
  let currentMode = "video";
  let isRecording = false;
  let isCapturingPhoto = false;
  let timerInterval = null;
  let recStartMs = 0;
  let latestMedia = null;
  let focusTimeout = null;
  let badgeTimeout = null;
  let zoomTimeout = null;
  let zoomFactor = 1.0;
  let hardwareZoomSupported = false;
  let pinchStartDist = 0;
  let pinchStartZoom = 1.0;
  let rafId = null;

  // WebGL2 iPhone 4 Sensor Pipeline (live viewfinder & full-res photo processing)
  let gl = null;
  let glProgram = null;
  let glTexture = null;
  let glUniforms = {};
  let webglReady = false;

  const VERT_SRC = `#version 300 es
    in vec2 a_pos;
    out vec2 v_uv;
    void main() {
      v_uv = a_pos * 0.5 + 0.5;
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `;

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

      vec3 c0 = texture(u_tex, uv).rgb;
      vec3 c1 = texture(u_tex, uv + vec2(texel.x, 0.0)).rgb;
      vec3 c2 = texture(u_tex, uv - vec2(texel.x, 0.0)).rgb;
      vec3 c3 = texture(u_tex, uv + vec2(0.0, texel.y)).rgb;
      vec3 c4 = texture(u_tex, uv - vec2(0.0, texel.y)).rgb;
      vec3 col = c0 * 0.36 + (c1 + c2 + c3 + c4) * 0.16;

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

      col = max(col - vec3(0.018), vec3(0.0)) * 1.10;
      col = col / (col + vec3(0.16)) * 1.16;
      col = mix(vec3(0.012, 0.016, 0.028), col, 0.98);

      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(luma), col, 1.10);
      vec3 highlightTone = vec3(1.03, 1.00, 0.94);
      vec3 shadowTone = vec3(0.92, 0.96, 1.08);
      col *= mix(shadowTone, highlightTone, smoothstep(0.15, 0.82, luma));

      vec2 grainCell = floor(v_uv * u_canvasSize * 0.70);
      float nL = hash(grainCell + fract(u_time * 17.3) * 100.0) - 0.5;
      float nC = hash(grainCell + fract(u_time * 23.1) * 100.0 + 7.1) - 0.5;
      float grainAmt = mix(0.075, 0.018, smoothstep(0.04, 0.60, luma));
      col += vec3(nL * grainAmt + nC * grainAmt * 0.25, nL * grainAmt, nL * grainAmt - nC * grainAmt * 0.25);

      vec2 d = v_uv - 0.5;
      float vig = 1.0 - dot(d, d) * 0.40;
      col *= clamp(vig, 0.74, 1.0);

      outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `;

  function createPipeline(canvasEl) {
    const ctx = canvasEl.getContext("webgl2", { preserveDrawingBuffer: true, alpha: false });
    if (!ctx) return null;

    const compile = (type, src) => {
      const s = ctx.createShader(type);
      ctx.shaderSource(s, src);
      ctx.compileShader(s);
      if (!ctx.getShaderParameter(s, ctx.COMPILE_STATUS)) return null;
      return s;
    };

    const vs = compile(ctx.VERTEX_SHADER, VERT_SRC);
    const fs = compile(ctx.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return null;

    const prog = ctx.createProgram();
    ctx.attachShader(prog, vs);
    ctx.attachShader(prog, fs);
    ctx.linkProgram(prog);
    if (!ctx.getProgramParameter(prog, ctx.LINK_STATUS)) return null;

    const buf = ctx.createBuffer();
    ctx.bindBuffer(ctx.ARRAY_BUFFER, buf);
    ctx.bufferData(ctx.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), ctx.STATIC_DRAW);

    const posLoc = ctx.getAttribLocation(prog, "a_pos");
    ctx.enableVertexAttribArray(posLoc);
    ctx.vertexAttribPointer(posLoc, 2, ctx.FLOAT, false, 0, 0);

    const tex = ctx.createTexture();
    ctx.bindTexture(ctx.TEXTURE_2D, tex);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.LINEAR);

    return {
      gl: ctx,
      program: prog,
      texture: tex,
      uniforms: {
        tex: ctx.getUniformLocation(prog, "u_tex"),
        texSize: ctx.getUniformLocation(prog, "u_texSize"),
        canvasSize: ctx.getUniformLocation(prog, "u_canvasSize"),
        time: ctx.getUniformLocation(prog, "u_time"),
        mirror: ctx.getUniformLocation(prog, "u_mirror"),
        zoom: ctx.getUniformLocation(prog, "u_zoom")
      }
    };
  }

  function initViewfinderShader() {
    const pipeline = createPipeline(sensorCanvas);
    if (!pipeline) {
      sensorCanvas.hidden = true;
      webglReady = false;
      return;
    }
    gl = pipeline.gl;
    glProgram = pipeline.program;
    glTexture = pipeline.texture;
    glUniforms = pipeline.uniforms;
    webglReady = true;
  }

  function resizeSensorCanvas() {
    const rect = viewfinder.getBoundingClientRect();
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
    if (!webglReady || !cameraStream || videoEl.readyState < 2 || videoEl.videoWidth === 0) return;
    if (ts - lastFrameMs < 40) return;
    lastFrameMs = ts;

    resizeSensorCanvas();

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
    gl.uniform1f(glUniforms.zoom, hardwareZoomSupported ? 1.0 : zoomFactor);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function startRenderLoop() {
    if (!rafId) {
      rafId = requestAnimationFrame(renderFrame);
    }
  }

  function stopRenderLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  // Subtle silent tactile haptic (never uses AudioContext so background music is untouched)
  function haptic(ms = 10) {
    if (navigator.vibrate) {
      navigator.vibrate(ms);
    }
  }

  function showCameraNotice(message) {
    cameraStatusMsg.textContent = message;
    cameraStatus.classList.remove("hidden");
  }

  function hideCameraNotice() {
    cameraStatus.classList.add("hidden");
  }

  function stopStreamTracks(targetStream) {
    if (!targetStream) return;
    targetStream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Ignore stop errors on already-ended tracks
      }
    });
  }

  function stopCamera() {
    if (isRecording) {
      stopRecording();
    }
    stopRenderLoop();
    stopStreamTracks(cameraStream);
    cameraStream = null;
    stopStreamTracks(micStream);
    micStream = null;
    hardwareZoomSupported = false;
    videoEl.srcObject = null;
  }

  // Real Device Camera Initialization (video-only by default to preserve background audio)
  async function initCamera() {
    if (initInFlight) return initInFlight;

    initInFlight = (async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showCameraNotice("Camera API is unavailable in this browser.");
        return;
      }

      // Always stop old tracks before opening a new stream
      stopStreamTracks(cameraStream);
      cameraStream = null;
      videoEl.srcObject = null;

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1920 },
            height: { ideal: 1080 }
          },
          audio: false
        });

        // If page was backgrounded while awaiting permission, release immediately
        if (document.hidden) {
          stopStreamTracks(stream);
          return;
        }

        cameraStream = stream;
        videoEl.srcObject = stream;
        videoEl.classList.toggle("mirrored", facingMode === "user");
        await videoEl.play().catch(() => {});

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          const caps = videoTrack.getCapabilities ? videoTrack.getCapabilities() : {};
          hardwareZoomSupported = Boolean(caps && caps.zoom);
          videoTrack.addEventListener("ended", () => {
            if (!document.hidden && cameraStream === stream) {
              cameraStream = null;
              initCamera();
            }
          });
        }

        hideCameraNotice();
        zoomFactor = 1.0;
        startRenderLoop();
      } catch (err) {
        const name = err && err.name ? err.name : "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          showCameraNotice("Camera permission denied. Enable Camera access in device Settings.");
        } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          showCameraNotice("No camera hardware found on this device.");
        } else if (name === "NotReadableError" || name === "TrackStartError") {
          showCameraNotice("Camera is in use by another app. Close it and tap Retry.");
        } else {
          showCameraNotice("Unable to access camera. Check permissions in Settings.");
        }
      } finally {
        initInFlight = null;
      }
    })();

    return initInFlight;
  }

  function hasHardwareTorch() {
    if (!cameraStream) return false;
    const track = cameraStream.getVideoTracks()[0];
    if (!track || !track.getCapabilities) return false;
    return Boolean(track.getCapabilities().torch);
  }

  function applyTorchIfNeeded(enabled) {
    if (!cameraStream) return;
    const track = cameraStream.getVideoTracks()[0];
    if (!track || !track.getCapabilities) return;
    const caps = track.getCapabilities();
    if (caps.torch) {
      track.applyConstraints({ advanced: [{ torch: enabled }] }).catch(() => {});
    }
  }

  function setZoom(nextZoom) {
    zoomFactor = Math.max(1.0, Math.min(4.0, nextZoom));
    if (cameraStream && hardwareZoomSupported) {
      const track = cameraStream.getVideoTracks()[0];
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

  // Real Full-Resolution Image Processing helper (preserves real camera resolution & aspect ratio)
  function processImageSourceToBlob(source, srcW, srcH) {
    return new Promise((resolve) => {
      let outW = srcW;
      let outH = srcH;
      if (currentMode === "square") {
        const side = Math.min(srcW, srcH);
        outW = side;
        outH = side;
      }

      const offCanvas = document.createElement("canvas");
      offCanvas.width = outW;
      offCanvas.height = outH;
      const pipeline = createPipeline(offCanvas);

      if (pipeline) {
        const pgl = pipeline.gl;
        pgl.viewport(0, 0, outW, outH);
        pgl.useProgram(pipeline.program);
        pgl.activeTexture(pgl.TEXTURE0);
        pgl.bindTexture(pgl.TEXTURE_2D, pipeline.texture);
        pgl.texImage2D(pgl.TEXTURE_2D, 0, pgl.RGBA, pgl.RGBA, pgl.UNSIGNED_BYTE, source);

        pgl.uniform1i(pipeline.uniforms.tex, 0);
        pgl.uniform2f(pipeline.uniforms.texSize, srcW, srcH);
        pgl.uniform2f(pipeline.uniforms.canvasSize, outW, outH);
        pgl.uniform1f(pipeline.uniforms.time, performance.now() * 0.001);
        pgl.uniform1f(pipeline.uniforms.mirror, facingMode === "user" ? 1.0 : 0.0);
        pgl.uniform1f(pipeline.uniforms.zoom, hardwareZoomSupported ? 1.0 : zoomFactor);
        pgl.drawArrays(pgl.TRIANGLE_STRIP, 0, 4);

        offCanvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.92);
        return;
      }

      // 2D fallback at actual camera resolution
      captureCanvas.width = outW;
      captureCanvas.height = outH;
      const ctx = captureCanvas.getContext("2d");
      const sx = (srcW - outW) / 2;
      const sy = (srcH - outH) / 2;
      if (facingMode === "user") {
        ctx.translate(outW, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(source, sx, sy, outW, outH, 0, 0, outW, outH);
      captureCanvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.92);
    });
  }

  // Real Photo Capture (uses ImageCapture.takePhoto when supported, else full-res videoEl stream)
  async function capturePhoto() {
    if (isCapturingPhoto) return;
    if (!cameraStream || videoEl.videoWidth === 0) {
      await initCamera();
      return;
    }

    isCapturingPhoto = true;
    const flashMode = flashModes[flashIdx];
    const shouldFlash = flashMode === "on" || (flashMode === "auto" && facingMode === "user");

    try {
      if (shouldFlash) {
        if (facingMode === "environment" && hasHardwareTorch()) {
          applyTorchIfNeeded(true);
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

      let photoBlob = null;
      const videoTrack = cameraStream.getVideoTracks()[0];

      // Attempt ImageCapture.takePhoto() where supported
      if (videoTrack && typeof ImageCapture !== "undefined") {
        try {
          const ic = new ImageCapture(videoTrack);
          const rawBlob = await ic.takePhoto();
          const bitmap = await createImageBitmap(rawBlob);
          photoBlob = await processImageSourceToBlob(bitmap, bitmap.width, bitmap.height);
          bitmap.close();
        } catch {
          photoBlob = null;
        }
      }

      // Fallback / iOS Safari path: capture directly from live camera video stream at native resolution
      if (!photoBlob && videoEl.videoWidth > 0) {
        photoBlob = await processImageSourceToBlob(videoEl, videoEl.videoWidth, videoEl.videoHeight);
      }

      if (photoBlob) {
        const url = URL.createObjectURL(photoBlob);
        setLatestMedia({ type: "photo", url, blob: photoBlob, ext: "jpg", mime: "image/jpeg" }, url);
        saveMediaToDevice(latestMedia, true);
      }
    } finally {
      if (shouldFlash) {
        setTimeout(() => {
          screenFlash.classList.remove("active");
          applyTorchIfNeeded(false);
        }, 80);
      }
      isCapturingPhoto = false;
    }
  }

  // Real Video Recording directly from actual camera MediaStream (+ separate optional mic)
  function toggleRecording() {
    if (!isRecording) {
      startRecording();
    } else {
      stopRecording();
    }
  }

  async function startRecording() {
    if (!cameraStream) {
      await initCamera();
      if (!cameraStream) return;
    }

    haptic(15);
    recordedChunks = [];

    const tracks = [...cameraStream.getVideoTracks()];

    // Request microphone audio separately ONLY if user explicitly enabled mic in VIDEO mode
    if (micEnabled) {
      try {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        micStream.getAudioTracks().forEach((t) => tracks.push(t));
      } catch {
        micStream = null;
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

    try {
      mediaRecorder = mimeType ? new MediaRecorder(recordStream, { mimeType }) : new MediaRecorder(recordStream);
    } catch {
      stopStreamTracks(micStream);
      micStream = null;
      showCameraNotice("Video recording is not supported in this browser.");
      return;
    }

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) recordedChunks.push(e.data);
    };

    mediaRecorder.onstop = () => {
      stopStreamTracks(micStream);
      micStream = null;

      const blobType = mediaRecorder.mimeType || (mimeType || "video/mp4");
      const ext = blobType.includes("webm") ? "webm" : "mp4";
      const blob = new Blob(recordedChunks, { type: blobType });
      const url = URL.createObjectURL(blob);

      let thumbUrl = "";
      if (videoEl.videoWidth > 0) {
        captureCanvas.width = 160;
        captureCanvas.height = 160;
        const ctx = captureCanvas.getContext("2d");
        const side = Math.min(videoEl.videoWidth, videoEl.videoHeight);
        const sx = (videoEl.videoWidth - side) / 2;
        const sy = (videoEl.videoHeight - side) / 2;
        ctx.drawImage(videoEl, sx, sy, side, side, 0, 0, 160, 160);
        thumbUrl = captureCanvas.toDataURL("image/jpeg", 0.85);
      }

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
    haptic(15);
    applyTorchIfNeeded(false);
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.stop();
    } else {
      stopStreamTracks(micStream);
      micStream = null;
    }
    isRecording = false;
    stage.classList.remove("is-recording");
    shutterBtn.classList.remove("recording");
    clearInterval(timerInterval);
    timerInterval = null;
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
    if (isRecording || currentMode !== "video") return;
    haptic(6);
    micEnabled = !micEnabled;
    micBtn.classList.toggle("is-on", micEnabled);
    micBtn.classList.toggle("is-off", !micEnabled);
    micSlash.setAttribute("opacity", micEnabled ? "0" : "1");
  });

  switchBtn.addEventListener("click", () => {
    if (isRecording) return;
    haptic(6);
    facingMode = facingMode === "environment" ? "user" : "environment";
    initCamera();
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
    if (cameraStatus.contains(e.target)) return;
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
    haptic(6);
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

  // Camera Lifecycle: background/foreground & exit cleanup
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stopCamera();
    } else {
      initCamera();
    }
  });

  window.addEventListener("pagehide", stopCamera);
  window.addEventListener("beforeunload", stopCamera);

  window.addEventListener("resize", () => {
    centerActiveMode();
    updateSquareMasks();
  });

  // Instant Launch
  initViewfinderShader();
  centerActiveMode();
  initCamera();
})();
