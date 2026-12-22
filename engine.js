/* CAMERA 01 — Single Signature GPU Camera Engine
 * Rich filmic exposure, deep indigo-violet shadows, vibrant protected color,
 * silky separable Gaussian bloom + rose-magenta CCD halation + subtle diagonal lens light streak.
 * Adapts automatically across daylight, indoor, dusk, and night scenes.
 */
(() => {
  "use strict";

  const VERT_SRC = `#version 300 es
    in vec2 a_pos;
    out vec2 v_uv;
    void main() {
      v_uv = a_pos * 0.5 + 0.5;
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `;

  // Pass 1: Cover-crop + bright-pass extraction for specular glow & light streak
  const BRIGHT_FRAG = `#version 300 es
    precision mediump float;
    in vec2 v_uv;
    uniform sampler2D u_tex;
    uniform vec2 u_texSize;
    uniform vec2 u_outSize;
    uniform float u_mirror;
    uniform float u_zoom;
    uniform float u_flipY;
    out vec4 outColor;

    vec2 mapUV(vec2 uv) {
      float texA = u_texSize.x / max(u_texSize.y, 1.0);
      float outA = u_outSize.x / max(u_outSize.y, 1.0);
      vec2 r = (uv - 0.5) / max(u_zoom, 1.0) + 0.5;
      if (texA > outA) {
        r.x = (r.x - 0.5) * (outA / texA) + 0.5;
      } else {
        r.y = (r.y - 0.5) * (texA / outA) + 0.5;
      }
      if (u_flipY > 0.5) r.y = 1.0 - r.y;
      if (u_mirror > 0.5) r.x = 1.0 - r.x;
      return clamp(r, 0.0, 1.0);
    }

    void main() {
      vec2 uv = mapUV(v_uv);
      vec2 px = 1.0 / max(u_texSize, vec2(1.0));
      vec3 c = (
        texture(u_tex, clamp(uv + px * vec2(-0.5, -0.5), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + px * vec2( 0.5, -0.5), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + px * vec2(-0.5,  0.5), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + px * vec2( 0.5,  0.5), 0.0, 1.0)).rgb
      ) * 0.25;

      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // Target genuine bright speculars so midtones stay rich and never wash out
      float threshold = 0.62;
      float knee = 0.20;
      float soft = clamp((lum - threshold + knee) / (2.0 * knee), 0.0, 1.0);
      soft = soft * soft * knee;
      float contrib = max(soft, lum - threshold) / max(lum, 0.0001);
      outColor = vec4(min(c * contrib * 1.45, vec3(2.4)), lum);
    }
  `;

  // Pass 2 & 3: Separable 9-tap Gaussian blur (1/4 and 1/8 res)
  const BLUR_FRAG = `#version 300 es
    precision mediump float;
    in vec2 v_uv;
    uniform sampler2D u_tex;
    uniform vec2 u_dir;
    out vec4 outColor;

    void main() {
      vec3 sum = texture(u_tex, v_uv).rgb * 0.204164;
      sum += texture(u_tex, clamp(v_uv + u_dir * 1.407333, 0.0, 1.0)).rgb * 0.304005;
      sum += texture(u_tex, clamp(v_uv - u_dir * 1.407333, 0.0, 1.0)).rgb * 0.304005;
      sum += texture(u_tex, clamp(v_uv + u_dir * 3.294215, 0.0, 1.0)).rgb * 0.093913;
      sum += texture(u_tex, clamp(v_uv - u_dir * 3.294215, 0.0, 1.0)).rgb * 0.093913;
      outColor = vec4(sum, 1.0);
    }
  `;

  // Pass 4: Directional optical light streak (gentle smudged-lens flare from real bright sources)
  const STREAK_FRAG = `#version 300 es
    precision mediump float;
    in vec2 v_uv;
    uniform sampler2D u_tex;
    uniform vec2 u_dir;
    out vec4 outColor;

    void main() {
      // Exponentially decaying 13-tap bidirectional streak
      vec3 sum = texture(u_tex, v_uv).rgb * 0.20;
      float weights[6] = float[6](0.16, 0.13, 0.10, 0.075, 0.055, 0.038);
      float offsets[6] = float[6](1.4, 3.2, 5.6, 8.6, 12.2, 16.6);
      for (int i = 0; i < 6; i++) {
        vec2 o = u_dir * offsets[i];
        sum += texture(u_tex, clamp(v_uv + o, 0.0, 1.0)).rgb * weights[i];
        sum += texture(u_tex, clamp(v_uv - o, 0.0, 1.0)).rgb * weights[i];
      }
      outColor = vec4(sum, 1.0);
    }
  `;

  // Pass 5: GPU-only 16-tap scene meter (1x1 output, zero CPU readback stall)
  const METER_FRAG = `#version 300 es
    precision mediump float;
    uniform sampler2D u_tex;
    out vec4 outColor;

    void main() {
      vec3 avg = vec3(0.0);
      for (int y = 0; y < 4; y++) {
        for (int x = 0; x < 4; x++) {
          vec2 uv = (vec2(float(x), float(y)) + 0.5) / 4.0;
          avg += texture(u_tex, uv).rgb;
        }
      }
      avg /= 16.0;
      float lum = dot(avg, vec3(0.2126, 0.7152, 0.0722));
      outColor = vec4(avg, lum);
    }
  `;

  // Pass 6: Final rich filmic CAMERA 01 colour science & optical composite
  const SIGNATURE_FRAG = `#version 300 es
    precision mediump float;
    in vec2 v_uv;

    uniform sampler2D u_tex;
    uniform sampler2D u_bloomTex;
    uniform sampler2D u_wideBloomTex;
    uniform sampler2D u_streakTex;
    uniform sampler2D u_sceneTex;

    uniform vec2 u_texSize;
    uniform vec2 u_outSize;
    uniform float u_time;
    uniform float u_mirror;
    uniform float u_zoom;
    uniform float u_flipY;
    uniform float u_exposureEV;

    out vec4 outColor;

    float hash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    vec2 mapUV(vec2 uv) {
      float texA = u_texSize.x / max(u_texSize.y, 1.0);
      float outA = u_outSize.x / max(u_outSize.y, 1.0);
      vec2 r = (uv - 0.5) / max(u_zoom, 1.0) + 0.5;
      if (texA > outA) {
        r.x = (r.x - 0.5) * (outA / texA) + 0.5;
      } else {
        r.y = (r.y - 0.5) * (texA / outA) + 0.5;
      }
      if (u_flipY > 0.5) r.y = 1.0 - r.y;
      if (u_mirror > 0.5) r.x = 1.0 - r.x;
      return clamp(r, 0.0, 1.0);
    }

    // ACES-inspired filmic curve: deep rich blacks + silky glowing highlights (never flat/cheap)
    vec3 filmicCurve(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    float computeSkinMask(vec3 rgb) {
      float maxC = max(rgb.r, max(rgb.g, rgb.b));
      float minC = min(rgb.r, min(rgb.g, rgb.b));
      float sat = (maxC - minC) / max(maxC, 0.001);
      float rOverG = rgb.r - rgb.g;
      float gOverB = rgb.g - rgb.b;
      float hueOk = smoothstep(0.02, 0.14, rOverG) * smoothstep(-0.02, 0.12, gOverB);
      float satOk = smoothstep(0.10, 0.24, sat) * (1.0 - smoothstep(0.62, 0.85, sat));
      float lumOk = smoothstep(0.12, 0.30, maxC) * (1.0 - smoothstep(0.88, 0.99, maxC));
      return clamp(hueOk * satOk * lumOk, 0.0, 1.0);
    }

    void main() {
      vec2 uv = mapUV(v_uv);
      vec2 centerVec = v_uv - 0.5;
      float dist2 = dot(centerVec, centerVec);

      // GPU-metered scene exposure & illuminant (zero CPU stall)
      vec4 scene = texture(u_sceneTex, vec2(0.5));
      float sceneLuma = scene.a;
      float dayFactor = smoothstep(0.18, 0.54, sceneLuma);
      float warmCast = clamp((scene.r - scene.b) * 1.6, -0.22, 0.35);
      float greenCast = clamp((scene.g - 0.5 * (scene.r + scene.b)) * 2.6, 0.0, 0.28);

      // 1. Subtle radial optical chromatic aberration (pink/cyan edge character, sharp center)
      vec2 caOff = centerVec * 0.0024 * (0.28 + dist2 * 2.6);
      vec3 base;
      base.r = texture(u_tex, clamp(uv + caOff, 0.0, 1.0)).r;
      base.g = texture(u_tex, uv).g;
      base.b = texture(u_tex, clamp(uv - caOff, 0.0, 1.0)).b;

      // 2. Delicate optical micro-diffusion (keeps crisp detail!)
      vec2 px = 0.85 / max(u_texSize, vec2(1.0));
      vec3 soft = (
        texture(u_tex, clamp(uv + vec2( px.x,  px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(-px.x,  px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2( px.x, -px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(-px.x, -px.y), 0.0, 1.0)).rgb
      ) * 0.25;
      vec3 col = mix(base, soft, 0.14);

      float skinMask = computeSkinMask(base);

      // 3. Clean filmic exposure + user EV slider (-2 to +2 EV)
      float evShift = mix(0.06, -0.02, dayFactor) + u_exposureEV * 0.78;
      col *= exp2(evShift);

      // 4. Clean white balance: removes yellow/green mud while preserving rich warmth & cool blues
      float wbAmt = 1.0 - skinMask * 0.50;
      col.r *= 1.0 - warmCast * 0.12 * wbAmt;
      col.g *= 1.0 - greenCast * 0.20 - 0.028 * wbAmt;
      col.b *= 1.0 + warmCast * 0.08 + 0.045 * wbAmt;

      // 5. Rich filmic base curve BEFORE bloom so shadows stay deep & velvety (no cheap milky wash!)
      col = mix(col, filmicCurve(col * 1.18), 0.78);

      // 6. Specular highlight bloom + subtle rose-magenta halation + diagonal light streak
      vec3 tightBloom = texture(u_bloomTex, v_uv).rgb;
      vec3 wideBloom = texture(u_wideBloomTex, v_uv).rgb;
      vec3 streak = texture(u_streakTex, v_uv).rgb;

      float tightLum = dot(tightBloom, vec3(0.2126, 0.7152, 0.0722));
      float wideLum = dot(wideBloom, vec3(0.2126, 0.7152, 0.0722));

      // Silky lavender-cyan-white glow around bright sources
      vec3 bloomTint = vec3(1.02, 0.94, 1.10);
      col += (tightBloom * 0.62 + wideBloom * 0.38) * bloomTint * mix(0.46, 0.36, dayFactor);

      // Warm rose-magenta halation hugging bright lamps/sky edges (like the reference photo!)
      vec3 halColor = vec3(1.22, 0.64, 0.96);
      float halMask = smoothstep(0.14, 0.78, wideLum);
      col += halColor * wideBloom * halMask * mix(0.28, 0.36, dayFactor);

      // Directional smudged-lens light streak (subtle cool lavender-cyan + warm pink center)
      float streakLum = dot(streak, vec3(0.2126, 0.7152, 0.0722));
      vec3 streakColor = mix(vec3(0.82, 0.92, 1.25), vec3(1.22, 0.80, 1.06), smoothstep(0.12, 0.62, streakLum));
      col += streak * streakColor * mix(0.42, 0.34, dayFactor);

      // Re-roll peaks gently so added glow never clips harshly
      col = mix(col, filmicCurve(col * 1.05), 0.25);

      // 7. Rich 3-way colour split:
      //    - Deep indigo-violet shadows (rich, never flat grey!)
      //    - Subtle lavender-neutral mids
      //    - Warm glowing highlights
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float wShadow = 1.0 - smoothstep(0.03, 0.42, luma);
      float wHigh = smoothstep(0.55, 0.96, luma);
      float wMid = clamp(1.0 - wShadow - wHigh, 0.0, 1.0);

      vec3 shadowTint = vec3(0.84, 0.88, 1.16);
      vec3 midTint = vec3(1.02, 0.98, 1.04);
      vec3 highTint = vec3(1.06, 0.99, 0.95);
      vec3 grade = shadowTint * wShadow + midTint * wMid + highTint * wHigh;
      col *= mix(vec3(1.0), grade, 0.56 * (1.0 - skinMask * 0.55));

      // 8. Rich S-curve contrast (punchy, expensive, deep shadows + clean whites)
      vec3 sCurve = col * col * (3.0 - 2.0 * col);
      col = mix(col, sCurve, 0.34);

      // 9. Rich, vibrant saturation with skin-safe vibrance (fixes dull washed-out look!)
      float gLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float maxC = max(col.r, max(col.g, col.b));
      float minC = min(col.r, min(col.g, col.b));
      float satBoost = 1.0 + 0.24 * (1.0 - 0.32 * (maxC - minC));
      col = mix(vec3(gLum), col, mix(satBoost, 1.08, skinMask));

      // 10. Subtle deep indigo-violet black floor (ONLY 2–3%, rich instead of milky grey!)
      float lift = mix(0.018, 0.028, dayFactor) * clamp(1.0 + u_exposureEV * 0.25, 0.4, 1.2);
      vec3 blackFloor = vec3(lift * 0.82, lift * 0.84, lift * 1.25);
      col = blackFloor + col * (1.0 - blackFloor);

      // 11. Fine organic luminance grain (subtle texture, never noisy)
      vec2 gUV = floor(v_uv * u_outSize * 0.95);
      float n1 = hash(gUV + fract(u_time * 17.31) * 141.7) - 0.5;
      float n2 = hash(gUV * 1.37 + fract(u_time * 9.13) * 87.3 + 11.9) - 0.5;
      float grainMask = mix(0.82, 0.16, smoothstep(0.08, 0.75, gLum));
      float grainAmt = mix(0.026, 0.015, dayFactor);
      col += vec3((n1 * 0.65 + n2 * 0.35) * grainAmt * grainMask);

      // 12. Subtle optical edge vignette
      float vig = 1.0 - smoothstep(0.24, 0.96, dist2 * 1.72) * 0.22;
      col *= clamp(vig, 0.70, 1.0);

      outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `;

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.warn("Shader compile failed:", gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  function linkProgram(gl, vs, fs) {
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn("Program link failed:", gl.getProgramInfoLog(prog));
      gl.deleteProgram(prog);
      return null;
    }
    return prog;
  }

  function createFBO(gl, width, height) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fb, tex, width, height };
  }

  class SignatureCameraEngine {
    constructor(canvas) {
      this.canvas = canvas;
      this.gl = canvas.getContext("webgl2", {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: "high-performance",
        preserveDrawingBuffer: true
      });
      this.supported = Boolean(this.gl);
      this.outW = 0;
      this.outH = 0;
      this.fbos = null;

      if (this.supported) {
        this._init();
      }
    }

    _init() {
      const gl = this.gl;
      const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
      const brightFs = compileShader(gl, gl.FRAGMENT_SHADER, BRIGHT_FRAG);
      const blurFs = compileShader(gl, gl.FRAGMENT_SHADER, BLUR_FRAG);
      const streakFs = compileShader(gl, gl.FRAGMENT_SHADER, STREAK_FRAG);
      const meterFs = compileShader(gl, gl.FRAGMENT_SHADER, METER_FRAG);
      const sigFs = compileShader(gl, gl.FRAGMENT_SHADER, SIGNATURE_FRAG);

      if (!vs || !brightFs || !blurFs || !streakFs || !meterFs || !sigFs) {
        this.supported = false;
        return;
      }

      this.brightProg = linkProgram(gl, vs, brightFs);
      this.blurProg = linkProgram(gl, vs, blurFs);
      this.streakProg = linkProgram(gl, vs, streakFs);
      this.meterProg = linkProgram(gl, vs, meterFs);
      this.sigProg = linkProgram(gl, vs, sigFs);
      gl.deleteShader(vs);
      gl.deleteShader(brightFs);
      gl.deleteShader(blurFs);
      gl.deleteShader(streakFs);
      gl.deleteShader(meterFs);
      gl.deleteShader(sigFs);

      if (!this.brightProg || !this.blurProg || !this.streakProg || !this.meterProg || !this.sigProg) {
        this.supported = false;
        return;
      }

      this.quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

      this.sourceTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.sourceTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

      this.sceneFBO = createFBO(gl, 1, 1);

      this.uBright = this._cacheUniforms(this.brightProg, [
        "u_tex", "u_texSize", "u_outSize", "u_mirror", "u_zoom", "u_flipY"
      ]);
      this.uBlur = this._cacheUniforms(this.blurProg, ["u_tex", "u_dir"]);
      this.uStreak = this._cacheUniforms(this.streakProg, ["u_tex", "u_dir"]);
      this.uMeter = this._cacheUniforms(this.meterProg, ["u_tex"]);
      this.uSig = this._cacheUniforms(this.sigProg, [
        "u_tex", "u_bloomTex", "u_wideBloomTex", "u_streakTex", "u_sceneTex",
        "u_texSize", "u_outSize", "u_time", "u_mirror", "u_zoom", "u_flipY", "u_exposureEV"
      ]);

      this.posBright = gl.getAttribLocation(this.brightProg, "a_pos");
      this.posBlur = gl.getAttribLocation(this.blurProg, "a_pos");
      this.posStreak = gl.getAttribLocation(this.streakProg, "a_pos");
      this.posMeter = gl.getAttribLocation(this.meterProg, "a_pos");
      this.posSig = gl.getAttribLocation(this.sigProg, "a_pos");
    }

    _cacheUniforms(prog, names) {
      const map = {};
      names.forEach((n) => { map[n] = this.gl.getUniformLocation(prog, n); });
      return map;
    }

    _bindQuad(loc) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    }

    _ensureFBOs(width, height) {
      if (this.fbos && this.outW === width && this.outH === height) return;
      this._destroyFBOs();
      const gl = this.gl;
      this.outW = width;
      this.outH = height;

      const bw = Math.max(64, Math.round(width / 4));
      const bh = Math.max(64, Math.round(height / 4));
      const ww = Math.max(32, Math.round(width / 8));
      const wh = Math.max(32, Math.round(height / 8));

      this.fbos = {
        tightA: createFBO(gl, bw, bh),
        tightB: createFBO(gl, bw, bh),
        wideA: createFBO(gl, ww, wh),
        wideB: createFBO(gl, ww, wh),
        streak: createFBO(gl, bw, bh)
      };
    }

    _destroyFBOs() {
      if (!this.fbos) return;
      const gl = this.gl;
      Object.values(this.fbos).forEach((f) => {
        gl.deleteTexture(f.tex);
        gl.deleteFramebuffer(f.fb);
      });
      this.fbos = null;
    }

    render(source, srcW, srcH, outW, outH, opts) {
      if (!this.supported || !source || srcW <= 0 || srcH <= 0 || outW <= 0 || outH <= 0) {
        return false;
      }

      const gl = this.gl;
      if (this.canvas.width !== outW || this.canvas.height !== outH) {
        this.canvas.width = outW;
        this.canvas.height = outH;
      }
      this._ensureFBOs(outW, outH);

      const { time = 0, mirror = false, zoom = 1.0, exposureEV = 0.0 } = opts;

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.sourceTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

      // Pass 1: GPU 1x1 scene meter
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFBO.fb);
      gl.viewport(0, 0, 1, 1);
      gl.useProgram(this.meterProg);
      this._bindQuad(this.posMeter);
      gl.uniform1i(this.uMeter.u_tex, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 2: Bright extraction -> tightA (1/4 res)
      const f = this.fbos;
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.tightA.fb);
      gl.viewport(0, 0, f.tightA.width, f.tightA.height);
      gl.useProgram(this.brightProg);
      this._bindQuad(this.posBright);
      gl.uniform1i(this.uBright.u_tex, 0);
      gl.uniform2f(this.uBright.u_texSize, srcW, srcH);
      gl.uniform2f(this.uBright.u_outSize, outW, outH);
      gl.uniform1f(this.uBright.u_mirror, mirror ? 1.0 : 0.0);
      gl.uniform1f(this.uBright.u_zoom, zoom);
      gl.uniform1f(this.uBright.u_flipY, 1.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 3: Directional light streak (subtle ~12° smudged-lens tilt) from bright sources
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.streak.fb);
      gl.viewport(0, 0, f.streak.width, f.streak.height);
      gl.useProgram(this.streakProg);
      this._bindQuad(this.posStreak);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, f.tightA.tex);
      gl.uniform1i(this.uStreak.u_tex, 0);
      gl.uniform2f(this.uStreak.u_dir, 0.978 / f.streak.width * 1.85, 0.208 / f.streak.height * 1.85);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 4: Tight bloom separable Gaussian (1/4 res)
      gl.useProgram(this.blurProg);
      this._bindQuad(this.posBlur);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.tightB.fb);
      gl.viewport(0, 0, f.tightB.width, f.tightB.height);
      gl.bindTexture(gl.TEXTURE_2D, f.tightA.tex);
      gl.uniform1i(this.uBlur.u_tex, 0);
      gl.uniform2f(this.uBlur.u_dir, 1.5 / f.tightA.width, 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.tightA.fb);
      gl.bindTexture(gl.TEXTURE_2D, f.tightB.tex);
      gl.uniform2f(this.uBlur.u_dir, 0.0, 1.5 / f.tightB.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 5: Wide magenta halation bloom (1/8 res)
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.wideB.fb);
      gl.viewport(0, 0, f.wideB.width, f.wideB.height);
      gl.bindTexture(gl.TEXTURE_2D, f.tightA.tex);
      gl.uniform2f(this.uBlur.u_dir, 2.5 / f.wideA.width, 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.wideA.fb);
      gl.bindTexture(gl.TEXTURE_2D, f.wideB.tex);
      gl.uniform2f(this.uBlur.u_dir, 0.0, 2.5 / f.wideB.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 6: Final rich filmic composite
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, outW, outH);
      gl.useProgram(this.sigProg);
      this._bindQuad(this.posSig);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.sourceTex);
      gl.uniform1i(this.uSig.u_tex, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, f.tightA.tex);
      gl.uniform1i(this.uSig.u_bloomTex, 1);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, f.wideA.tex);
      gl.uniform1i(this.uSig.u_wideBloomTex, 2);

      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, f.streak.tex);
      gl.uniform1i(this.uSig.u_streakTex, 3);

      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, this.sceneFBO.tex);
      gl.uniform1i(this.uSig.u_sceneTex, 4);

      gl.uniform2f(this.uSig.u_texSize, srcW, srcH);
      gl.uniform2f(this.uSig.u_outSize, outW, outH);
      gl.uniform1f(this.uSig.u_time, time);
      gl.uniform1f(this.uSig.u_mirror, mirror ? 1.0 : 0.0);
      gl.uniform1f(this.uSig.u_zoom, zoom);
      gl.uniform1f(this.uSig.u_flipY, 1.0);
      gl.uniform1f(this.uSig.u_exposureEV, exposureEV);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return true;
    }

    dispose() {
      if (!this.supported) return;
      const gl = this.gl;
      this._destroyFBOs();
      if (this.sceneFBO) {
        gl.deleteTexture(this.sceneFBO.tex);
        gl.deleteFramebuffer(this.sceneFBO.fb);
        this.sceneFBO = null;
      }
      if (this.sourceTex) gl.deleteTexture(this.sourceTex);
      if (this.quadBuf) gl.deleteBuffer(this.quadBuf);
      if (this.brightProg) gl.deleteProgram(this.brightProg);
      if (this.blurProg) gl.deleteProgram(this.blurProg);
      if (this.streakProg) gl.deleteProgram(this.streakProg);
      if (this.meterProg) gl.deleteProgram(this.meterProg);
      if (this.sigProg) gl.deleteProgram(this.sigProg);
      this.supported = false;
    }
  }

  window.Camera01Engine = { SignatureCameraEngine };
})();
