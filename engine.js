/* CAMERA 01 — Single Signature Adaptive GPU Camera Engine
 * One permanent photographic identity: blue-violet shadows, lavender-cyan twilight mids,
 * glowing amber/orange highlights, natural skin protection, and subtle early-2000s optics.
 *
 * Zero CPU readbacks, zero per-frame allocations, zero preset switching.
 * Adapts automatically on the GPU to daylight, dusk, indoor tungsten, and night scenes.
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

  // Pass 1: Cover-crop + smooth bright extraction for highlight bloom & halation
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
      float threshold = 0.56;
      float knee = 0.24;
      float soft = clamp((lum - threshold + knee) / (2.0 * knee), 0.0, 1.0);
      soft = soft * soft * knee;
      float contrib = max(soft, lum - threshold) / max(lum, 0.0001);
      outColor = vec4(min(c * contrib * 1.15, vec3(2.0)), lum);
    }
  `;

  // Pass 2 & 3: Separable 9-tap Gaussian blur (runs at 1/4 and 1/8 res)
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

  // Pass 4: GPU-only 16-tap scene meter (1x1 output, zero CPU stall)
  // Computes scene avgR, avgG, avgB in RGB and avgLuma in A for adaptive color science.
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

  // Pass 5: Signature Adaptive Color Science & Optical Pipeline
  const SIGNATURE_FRAG = `#version 300 es
    precision mediump float;
    in vec2 v_uv;

    uniform sampler2D u_tex;
    uniform sampler2D u_bloomTex;
    uniform sampler2D u_wideBloomTex;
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

    // Filmic shoulder roll-off that preserves hue in glowing lights
    vec3 filmicCurve(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    // Smooth skin-tone protection mask in opponent RGB/chroma space
    float computeSkinMask(vec3 rgb) {
      float maxC = max(rgb.r, max(rgb.g, rgb.b));
      float minC = min(rgb.r, min(rgb.g, rgb.b));
      float sat = (maxC - minC) / max(maxC, 0.001);
      float rOverG = rgb.r - rgb.g;
      float gOverB = rgb.g - rgb.b;
      float hueOk = smoothstep(0.02, 0.14, rOverG) * smoothstep(-0.02, 0.12, gOverB);
      float satOk = smoothstep(0.10, 0.25, sat) * (1.0 - smoothstep(0.62, 0.85, sat));
      float lumOk = smoothstep(0.12, 0.30, maxC) * (1.0 - smoothstep(0.88, 0.99, maxC));
      return clamp(hueOk * satOk * lumOk, 0.0, 1.0);
    }

    void main() {
      vec2 uv = mapUV(v_uv);
      vec2 centerVec = v_uv - 0.5;
      float dist2 = dot(centerVec, centerVec);

      // Read GPU-metered scene exposure & illuminant (zero CPU stall)
      vec4 scene = texture(u_sceneTex, vec2(0.5));
      float sceneLuma = scene.a;
      // 1.0 at night/dusk, 0.0 in bright daylight
      float nightFactor = 1.0 - smoothstep(0.18, 0.56, sceneLuma);
      // Warm tungsten indoor cast detector (high red vs blue average)
      float warmCast = clamp((scene.r - scene.b) * 2.2, -0.3, 0.45);
      // Subtle green cast detector (fluorescent indoor lighting)
      float greenCast = clamp((scene.g - 0.5 * (scene.r + scene.b)) * 3.0, 0.0, 0.35);

      // 1. Very restrained optical chromatic aberration (center tack sharp, slight edge fringing)
      vec2 caOff = centerVec * 0.0014 * (0.25 + dist2 * 2.8);
      vec3 base;
      base.r = texture(u_tex, clamp(uv + caOff, 0.0, 1.0)).r;
      base.g = texture(u_tex, uv).g;
      base.b = texture(u_tex, clamp(uv - caOff, 0.0, 1.0)).b;

      // 2. Subtle natural optical softness (preserves real detail)
      vec2 px = 0.85 / max(u_texSize, vec2(1.0));
      vec3 soft = (
        texture(u_tex, clamp(uv + vec2( px.x,  px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(-px.x,  px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2( px.x, -px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(-px.x, -px.y), 0.0, 1.0)).rgb
      ) * 0.25;
      vec3 col = mix(base, soft, mix(0.10, 0.18, nightFactor));

      // Compute skin-tone protection on ungraded natural color
      float skinMask = computeSkinMask(base);

      // 3. Adaptive subtle exposure + user EV compensation (-2 to +2 EV)
      //    Applied gently so blue-violet shadows stay rich and amber highlights don't blow flat.
      float evShift = mix(-0.02, 0.12, nightFactor) + u_exposureEV * 0.72;
      col *= exp2(evShift);
      // Protect deep shadows from washing out at positive EV
      float washGuard = max(u_exposureEV, 0.0) * 0.10;
      float preLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, col * mix(0.88, 1.0, smoothstep(0.05, 0.55, preLum)), washGuard);

      // 4. Adaptive white balance: removes muddy yellow/green indoor casts while keeping twilight cool
      col.r *= 1.0 - warmCast * 0.14;
      col.g *= 1.0 - greenCast * 0.22 - mix(0.025, 0.055, nightFactor);
      col.b *= 1.0 + warmCast * 0.10 + mix(0.03, 0.09, nightFactor);

      // 5. Gentle highlight bloom, atmospheric diffusion & warm specular halation
      vec3 tightBloom = texture(u_bloomTex, v_uv).rgb;
      vec3 wideBloom = texture(u_wideBloomTex, v_uv).rgb;
      float bloomStrength = mix(0.24, 0.48, nightFactor);
      vec3 bloomTint = mix(vec3(0.98, 0.96, 1.03), vec3(0.95, 0.89, 1.07), nightFactor);
      col += (tightBloom * 0.60 + wideBloom * 0.40) * bloomTint * bloomStrength;

      // Subtle warm amber/orange halation hugging only bright light sources (streetlights/lamps)
      float bLum = dot(tightBloom, vec3(0.2126, 0.7152, 0.0722));
      float halMask = smoothstep(0.22, 0.92, bLum);
      col += vec3(1.0, 0.56, 0.28) * tightBloom * halMask * mix(0.12, 0.28, nightFactor);

      // Soft atmospheric twilight veil from wide bloom
      col = mix(col, max(col, wideBloom * 0.42), mix(0.03, 0.09, nightFactor));

      // 6. Smooth filmic highlight roll-off (preserves color inside glowing streetlights & skies)
      col = mix(col, filmicCurve(col * 1.14), 0.70);

      // 7. Adaptive 3-way signature color science:
      //    - Shadows: deep blue-violet (stronger at dusk/night, subtle cool poise in daylight)
      //    - Midtones: lavender & soft cyan twilight balance (protected on skin tones!)
      //    - Highlights: warm amber & orange glow
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float wShadow = 1.0 - smoothstep(0.04, 0.48, luma);
      float wHigh = smoothstep(0.48, 0.94, luma);
      float wMid = clamp(1.0 - wShadow - wHigh, 0.0, 1.0);

      vec3 shadowTint = mix(vec3(0.86, 0.90, 1.10), vec3(0.75, 0.78, 1.21), nightFactor);
      // Midtones shift gracefully between lavender-twilight and soft cyan-blue depending on scene hue
      float coolBias = clamp((col.b - col.r) * 1.5, 0.0, 1.0);
      vec3 midLavender = vec3(1.01, 0.92, 1.10);
      vec3 midCyan = vec3(0.89, 0.99, 1.08);
      vec3 midTint = mix(vec3(1.0), mix(midLavender, midCyan, coolBias * 0.45), mix(0.40, 0.85, nightFactor));
      vec3 highTint = mix(vec3(1.07, 1.00, 0.92), vec3(1.15, 0.98, 0.85), nightFactor);

      vec3 grade = shadowTint * wShadow + midTint * wMid + highTint * wHigh;
      float gradeAmt = mix(0.48, 0.62, nightFactor) * (1.0 - skinMask * 0.58);
      col *= mix(vec3(1.0), grade, gradeAmt);

      // 8. Gentle S-curve tonal transition (never crushes blacks, preserves detail)
      vec3 sCurve = col * col * (3.0 - 2.0 * col);
      col = mix(col, sCurve, 0.22);

      // 9. Natural saturation with skin-safe vibrance (no cheap oversaturation)
      float gLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float maxC = max(col.r, max(col.g, col.b));
      float minC = min(col.r, min(col.g, col.b));
      float targetSat = mix(0.98, 1.03, nightFactor);
      float satFactor = 1.0 + (targetSat - 1.0) * (1.0 - 0.35 * (maxC - minC));
      col = mix(vec3(gLum), col, satFactor);

      // 10. Slightly lifted velvety blue-violet blacks (prevents dead crushed shadows)
      float lift = mix(0.014, 0.028, nightFactor);
      vec3 blackFloor = vec3(lift * 0.88, lift * 0.86, lift * 1.18);
      col = blackFloor + col * (1.0 - blackFloor);

      // 11. Fine, subtle luminance grain (authentic early-2000s sensor texture, never noisy)
      vec2 gUV = floor(v_uv * u_outSize);
      float n1 = hash(gUV + fract(u_time * 19.37) * 173.1) - 0.5;
      float n2 = hash(gUV * 1.31 + fract(u_time * 7.13) * 91.7 + 13.7) - 0.5;
      float grainMask = mix(0.85, 0.16, smoothstep(0.06, 0.72, gLum));
      float grainAmt = mix(0.012, 0.024, nightFactor);
      col += vec3((n1 * 0.65 + n2 * 0.35) * grainAmt * grainMask);

      // 12. Very restrained optical vignette
      float vig = 1.0 - smoothstep(0.22, 0.96, dist2 * 1.7) * mix(0.14, 0.22, nightFactor);
      col *= clamp(vig, 0.72, 1.0);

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
      const meterFs = compileShader(gl, gl.FRAGMENT_SHADER, METER_FRAG);
      const sigFs = compileShader(gl, gl.FRAGMENT_SHADER, SIGNATURE_FRAG);

      if (!vs || !brightFs || !blurFs || !meterFs || !sigFs) {
        this.supported = false;
        return;
      }

      this.brightProg = linkProgram(gl, vs, brightFs);
      this.blurProg = linkProgram(gl, vs, blurFs);
      this.meterProg = linkProgram(gl, vs, meterFs);
      this.sigProg = linkProgram(gl, vs, sigFs);
      gl.deleteShader(vs);
      gl.deleteShader(brightFs);
      gl.deleteShader(blurFs);
      gl.deleteShader(meterFs);
      gl.deleteShader(sigFs);

      if (!this.brightProg || !this.blurProg || !this.meterProg || !this.sigProg) {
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

      // Persistent 1x1 scene meter FBO (zero reallocation, zero CPU stall)
      this.sceneFBO = createFBO(gl, 1, 1);

      this.uBright = this._cacheUniforms(this.brightProg, [
        "u_tex", "u_texSize", "u_outSize", "u_mirror", "u_zoom", "u_flipY"
      ]);
      this.uBlur = this._cacheUniforms(this.blurProg, ["u_tex", "u_dir"]);
      this.uMeter = this._cacheUniforms(this.meterProg, ["u_tex"]);
      this.uSig = this._cacheUniforms(this.sigProg, [
        "u_tex", "u_bloomTex", "u_wideBloomTex", "u_sceneTex",
        "u_texSize", "u_outSize", "u_time", "u_mirror", "u_zoom", "u_flipY", "u_exposureEV"
      ]);

      this.posBright = gl.getAttribLocation(this.brightProg, "a_pos");
      this.posBlur = gl.getAttribLocation(this.blurProg, "a_pos");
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
        wideB: createFBO(gl, ww, wh)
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

      // Single upload into reusable GPU texture
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.sourceTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

      // Pass 1: GPU 1x1 scene meter (exposure + illuminant analysis)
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

      // Pass 3: Separable Gaussian tight bloom (1/4 res)
      gl.useProgram(this.blurProg);
      this._bindQuad(this.posBlur);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.tightB.fb);
      gl.viewport(0, 0, f.tightB.width, f.tightB.height);
      gl.bindTexture(gl.TEXTURE_2D, f.tightA.tex);
      gl.uniform1i(this.uBlur.u_tex, 0);
      gl.uniform2f(this.uBlur.u_dir, 1.35 / f.tightA.width, 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.tightA.fb);
      gl.bindTexture(gl.TEXTURE_2D, f.tightB.tex);
      gl.uniform2f(this.uBlur.u_dir, 0.0, 1.35 / f.tightB.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 4: Wide atmospheric bloom (1/8 res)
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.wideB.fb);
      gl.viewport(0, 0, f.wideB.width, f.wideB.height);
      gl.bindTexture(gl.TEXTURE_2D, f.tightA.tex);
      gl.uniform2f(this.uBlur.u_dir, 2.0 / f.wideA.width, 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.wideA.fb);
      gl.bindTexture(gl.TEXTURE_2D, f.wideB.tex);
      gl.uniform2f(this.uBlur.u_dir, 0.0, 2.0 / f.wideB.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 5: Final adaptive signature render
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
      gl.bindTexture(gl.TEXTURE_2D, this.sceneFBO.tex);
      gl.uniform1i(this.uSig.u_sceneTex, 3);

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
      if (this.meterProg) gl.deleteProgram(this.meterProg);
      if (this.sigProg) gl.deleteProgram(this.sigProg);
      this.supported = false;
    }
  }

  window.Camera01Engine = { SignatureCameraEngine };
})();

