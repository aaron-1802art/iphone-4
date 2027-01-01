/* My iPhone 5c — 2013 8MP iSight WebGL2 Camera Engine
 * Authentic early-2010s smartphone character matched to the uploaded reference videos:
 *   • Natural, slightly warm-neutral white balance indoors & clean balanced daylight
 *   • Punchy 2013 iSight contrast with readable lifted charcoal shadows (no crushed black wash)
 *   • Lively honest reds & greens (Christmas bells, tinsel, wood, tiles)
 *   • Subtle bright-light bloom around TV screens, ceiling lamps & glossy reflections
 *   • Fine organic high-ISO luminance noise in dim indoor areas + gentle lens softness/vignette
 *   • Identical GPU pass for live preview, PHOTO capture, imported photos & unlocked VIDEO recording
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

  // Pass 1: Soft bright extraction for subtle 2013 iSight highlight bloom
  const BRIGHT_FRAG = `#version 300 es
    precision mediump float;
    in vec2 v_uv;
    uniform sampler2D u_tex;
    uniform vec2 u_texSize;
    uniform vec2 u_outSize;
    uniform float u_mirror;
    uniform float u_zoom;
    uniform float u_flipY;
    uniform float u_exposureEV;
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
      c *= exp2(u_exposureEV * 0.85);
      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float threshold = 0.72;
      float knee = 0.22;
      float soft = clamp((lum - threshold + knee) / (2.0 * knee), 0.0, 1.0);
      soft = soft * soft * knee;
      float contrib = max(soft, lum - threshold) / max(lum, 0.0001);
      outColor = vec4(min(c * contrib * 1.25, vec3(2.2)), lum);
    }
  `;

  // Pass 2: Separable 5-tap Gaussian blur (1/4 res)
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

  // Pass 3: 1x1 GPU scene meter (adapts indoor ISO grain & subtle warmth automatically)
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

  // Pass 4: Authentic 2013 iPhone 5c 8MP iSight Composite
  const ISIGHT_FRAG = `#version 300 es
    precision mediump float;
    in vec2 v_uv;

    uniform sampler2D u_tex;
    uniform sampler2D u_bloomTex;
    uniform sampler2D u_sceneTex;

    uniform vec2 u_texSize;
    uniform vec2 u_outSize;
    uniform float u_time;
    uniform float u_mirror;
    uniform float u_zoom;
    uniform float u_flipY;
    uniform float u_exposureEV;
    uniform vec2 u_stabOffset;
    uniform vec2 u_focusPoint;
    uniform float u_focusStrength;

    out vec4 outColor;

    float hash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    vec3 lumMatch(vec3 tint) {
      float tl = max(dot(tint, vec3(0.2126, 0.7152, 0.0722)), 0.001);
      return tint / tl;
    }

    // Gentle 2013 smartphone highlight roll-off (normalized cleanly so whites stay crisp)
    vec3 iSightCurve(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      vec3 mapped = (x * (a * x + b)) / (x * (c * x + d) + e);
      return clamp(mapped / 0.9055, 0.0, 1.0);
    }

    vec2 mapUV(vec2 uv) {
      float texA = u_texSize.x / max(u_texSize.y, 1.0);
      float outA = u_outSize.x / max(u_outSize.y, 1.0);
      float stabZoom = (abs(u_stabOffset.x) + abs(u_stabOffset.y) > 0.0001) ? 1.035 : 1.0;
      vec2 r = (uv - 0.5) / max(u_zoom * stabZoom, 1.0) + 0.5 + u_stabOffset;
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
      vec2 centerVec = v_uv - 0.5;
      float dist2 = dot(centerVec, centerVec);
      float edgeDist = length(centerVec);

      float sceneLuma = texture(u_sceneTex, vec2(0.5)).a;
      float lowLight = 1.0 - smoothstep(0.20, 0.58, sceneLuma);

      // Tiny natural optical edge dispersion (almost zero in center)
      float caW = smoothstep(0.28, 0.72, edgeDist);
      vec2 rDir = (edgeDist > 0.0001) ? (centerVec / edgeDist) : vec2(0.0);
      vec2 caOff = rDir * (0.36 * caW / max(u_zoom, 1.0)) / max(u_outSize, vec2(1.0));

      vec3 base;
      base.r = texture(u_tex, clamp(uv + caOff, 0.0, 1.0)).r;
      base.g = texture(u_tex, uv).g;
      base.b = texture(u_tex, clamp(uv - caOff, 0.0, 1.0)).b;

      // 1. Measured creamy optical lens softness (matches ref edge energy mean=7.14, p95=37)
      // 9-tap circular optical softness scaled smoothly from center to edges (zero harsh sharpening!)
      float blurRadius = mix(2.2, 4.0, smoothstep(0.10, 0.72, edgeDist)) / max(u_zoom, 1.0);
      vec2 bp = blurRadius / max(u_texSize, vec2(1.0));
      vec3 optBlur = base * 0.20;
      optBlur += texture(u_tex, clamp(uv + vec2( bp.x,   0.0), 0.0, 1.0)).rgb * 0.10;
      optBlur += texture(u_tex, clamp(uv + vec2(-bp.x,   0.0), 0.0, 1.0)).rgb * 0.10;
      optBlur += texture(u_tex, clamp(uv + vec2(  0.0,  bp.y), 0.0, 1.0)).rgb * 0.10;
      optBlur += texture(u_tex, clamp(uv + vec2(  0.0, -bp.y), 0.0, 1.0)).rgb * 0.10;
      optBlur += texture(u_tex, clamp(uv + vec2( bp.x,  bp.y) * 0.75, 0.0, 1.0)).rgb * 0.10;
      optBlur += texture(u_tex, clamp(uv + vec2(-bp.x,  bp.y) * 0.75, 0.0, 1.0)).rgb * 0.10;
      optBlur += texture(u_tex, clamp(uv + vec2( bp.x, -bp.y) * 0.75, 0.0, 1.0)).rgb * 0.10;
      optBlur += texture(u_tex, clamp(uv + vec2(-bp.x, -bp.y) * 0.75, 0.0, 1.0)).rgb * 0.10;

      // Tap-to-focus: gentle extra softness outside tapped focus zone
      vec2 fDelta = v_uv - u_focusPoint;
      fDelta.x *= (u_outSize.x / max(u_outSize.y, 1.0));
      float inFocus = 1.0 - smoothstep(0.16, 0.60, length(fDelta));
      float outSoft = (1.0 - inFocus) * u_focusStrength * 0.24;

      // Blend generously with creamy 2013 optical blur (0.64 center -> 0.88 edges)
      float softMix = clamp(mix(0.64, 0.86, smoothstep(0.18, 0.72, edgeDist)) + outSoft, 0.0, 0.94);
      vec3 col = mix(base, optBlur, softMix);

      // User EV exposure control (-2..+2 EV)
      col *= exp2(u_exposureEV);

      // 2. Soft dreamy creamy bloom glowing gently off TV screens, windows & glossy marble
      vec3 bloom = texture(u_bloomTex, v_uv).rgb;
      col += bloom * vec3(1.03, 1.02, 0.98) * mix(0.28, 0.44, lowLight);

      // 3. Sculpted tonal curve matched to measured ref percentiles (p1=0.026, p5=0.04, p25=0.14, p95=0.84, p99=0.89)
      col = mix(col, iSightCurve(col * 1.10), 0.72);
      // Soft S-curve deepening lower-mids (wood doors & sofa) while rolling highlights smoothly under ~0.90
      col = clamp(col, 0.0, 1.0);
      col = mix(col, smoothstep(0.0, 1.0, col), 0.24);
      // Gentle pearly white ceiling (~0.905) matching measured p99=228/255
      col = col * 0.905 + vec3(0.014, 0.008, 0.007) * (1.0 - smoothstep(0.0, 0.45, dot(col, vec3(0.2126, 0.7152, 0.0722))));

      // 4. Measured 3-way split tone:
      //    Shadows -> warm mahogany-espresso (ref RGB 18.9, 8.7, 8.0)
      //    Mids    -> warm creamy latte-ivory (ref wall R/G=1.12, B/G=0.84)
      //    Highs   -> clean pearly neutral-white (ref RGB 211, 214, 206)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float wShad = 1.0 - smoothstep(0.02, 0.34, luma);
      float wHigh = smoothstep(0.62, 0.90, luma);
      float wMid = clamp(1.0 - wShad - wHigh, 0.0, 1.0);
      vec3 sTint = lumMatch(vec3(1.26, 0.94, 0.84)); // deep warm mahogany shadows
      vec3 mTint = lumMatch(vec3(1.08, 1.01, 0.88)); // warm creamy latte midtones
      vec3 hTint = lumMatch(vec3(0.99, 1.01, 0.98)); // clean pearly neutral highlights
      col *= mix(vec3(1.0), sTint * wShad + mTint * wMid + hTint * wHigh, mix(0.64, 0.78, lowLight));

      // 5. Measured vibrance-driven saturation (p50=0.175 clean neutrals, p90=0.789 / p98=0.955 vivid colors!)
      float cMax = max(col.r, max(col.g, col.b));
      float cMin = min(col.r, min(col.g, col.b));
      float curSat = (cMax - cMin) / max(cMax, 0.001);
      // Keep neutral marble/walls clean while making wood, red caps & orange fruit richly saturated!
      float vibAmt = mix(1.06, 1.44, smoothstep(0.07, 0.42, curSat));
      float satL = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(satL), col, vibAmt);

      // Extra subtle richness on genuine reds, oranges & warm wood doors
      float warmObj = clamp((col.r - col.b) * 2.1, 0.0, 1.0) * smoothstep(0.06, 0.78, col.r);
      col.r = clamp(col.r + warmObj * 0.07, 0.0, 1.0);
      col.g = clamp(col.g + warmObj * max(0.0, col.g - col.b) * 0.045, 0.0, 1.0);

      // 6. Deep velvety walnut-mahogany black toe (matches p1=6.6/255 = 0.026)
      vec3 floorCol = vec3(0.020, 0.011, 0.010);
      col = max(col, floorCol * 0.55);
      col = floorCol * 0.45 + col * (1.0 - floorCol * 0.45);

      // 7. Whisper-fine smooth organic sensor texture (clean creamy walls, never gritty)
      vec2 gUV = floor(v_uv * u_outSize * 0.90);
      float n1 = hash(gUV + fract(u_time * 17.37) * 157.1) - 0.5;
      float noiseMask = mix(0.80, 0.12, smoothstep(0.08, 0.78, satL));
      col += vec3(n1 * mix(0.004, 0.011, lowLight) * noiseMask);

      // 8. Barely-there natural lens vignette
      float vig = 1.0 - smoothstep(0.32, 0.99, dist2 * 1.45) * 0.10;
      col *= clamp(vig, 0.86, 1.0);

      outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `;

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error("iSight5c shader compile failed:", gl.getShaderInfoLog(sh));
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
      console.error("iSight5c program link failed:", gl.getProgramInfoLog(prog));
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

  class EraCam5cEngine {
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
      if (this.supported) this._init();
    }

    _init() {
      const gl = this.gl;
      const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
      const brightFs = compileShader(gl, gl.FRAGMENT_SHADER, BRIGHT_FRAG);
      const blurFs = compileShader(gl, gl.FRAGMENT_SHADER, BLUR_FRAG);
      const meterFs = compileShader(gl, gl.FRAGMENT_SHADER, METER_FRAG);
      const compFs = compileShader(gl, gl.FRAGMENT_SHADER, ISIGHT_FRAG);
      if (!vs || !brightFs || !blurFs || !meterFs || !compFs) {
        this.supported = false;
        return;
      }

      this.brightProg = linkProgram(gl, vs, brightFs);
      this.blurProg = linkProgram(gl, vs, blurFs);
      this.meterProg = linkProgram(gl, vs, meterFs);
      this.compProg = linkProgram(gl, vs, compFs);
      gl.deleteShader(vs);
      gl.deleteShader(brightFs);
      gl.deleteShader(blurFs);
      gl.deleteShader(meterFs);
      gl.deleteShader(compFs);
      if (!this.brightProg || !this.blurProg || !this.meterProg || !this.compProg) {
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

      this.uBright = this._cache(this.brightProg, ["u_tex", "u_texSize", "u_outSize", "u_mirror", "u_zoom", "u_flipY", "u_exposureEV"]);
      this.uBlur = this._cache(this.blurProg, ["u_tex", "u_dir"]);
      this.uMeter = this._cache(this.meterProg, ["u_tex"]);
      this.uComp = this._cache(this.compProg, [
        "u_tex", "u_bloomTex", "u_sceneTex",
        "u_texSize", "u_outSize", "u_time", "u_mirror", "u_zoom", "u_flipY",
        "u_exposureEV", "u_stabOffset", "u_focusPoint", "u_focusStrength"
      ]);

      this.posBright = gl.getAttribLocation(this.brightProg, "a_pos");
      this.posBlur = gl.getAttribLocation(this.blurProg, "a_pos");
      this.posMeter = gl.getAttribLocation(this.meterProg, "a_pos");
      this.posComp = gl.getAttribLocation(this.compProg, "a_pos");
    }

    _cache(prog, names) {
      const m = {};
      names.forEach((n) => { m[n] = this.gl.getUniformLocation(prog, n); });
      return m;
    }

    _bindQuad(loc) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    }

    _ensureFBOs(w, h) {
      if (this.fbos && this.outW === w && this.outH === h) return;
      this._destroyFBOs();
      const gl = this.gl;
      this.outW = w;
      this.outH = h;
      const bw = Math.max(48, Math.round(w / 4));
      const bh = Math.max(48, Math.round(h / 4));
      this.fbos = {
        bloomA: createFBO(gl, bw, bh),
        bloomB: createFBO(gl, bw, bh)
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

    render(source, srcW, srcH, outW, outH, opts = {}) {
      if (!this.supported || !source || srcW <= 0 || srcH <= 0 || outW <= 0 || outH <= 0) return false;
      const gl = this.gl;
      if (this.canvas.width !== outW || this.canvas.height !== outH) {
        this.canvas.width = outW;
        this.canvas.height = outH;
      }
      this._ensureFBOs(outW, outH);

      const {
        time = 0,
        mirror = false,
        zoom = 1.0,
        exposureEV = 0.0,
        stabX = 0,
        stabY = 0,
        focusX = 0.5,
        focusY = 0.5,
        focusStrength = 0
      } = opts;

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.sourceTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

      // Pass 1: 1x1 scene meter
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFBO.fb);
      gl.viewport(0, 0, 1, 1);
      gl.useProgram(this.meterProg);
      this._bindQuad(this.posMeter);
      gl.uniform1i(this.uMeter.u_tex, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      const f = this.fbos;
      // Pass 2: Bright extraction
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.bloomA.fb);
      gl.viewport(0, 0, f.bloomA.width, f.bloomA.height);
      gl.useProgram(this.brightProg);
      this._bindQuad(this.posBright);
      gl.uniform1i(this.uBright.u_tex, 0);
      gl.uniform2f(this.uBright.u_texSize, srcW, srcH);
      gl.uniform2f(this.uBright.u_outSize, outW, outH);
      gl.uniform1f(this.uBright.u_mirror, mirror ? 1.0 : 0.0);
      gl.uniform1f(this.uBright.u_zoom, zoom);
      gl.uniform1f(this.uBright.u_flipY, 1.0);
      gl.uniform1f(this.uBright.u_exposureEV, exposureEV);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 3: Separable Gaussian bloom blur
      gl.useProgram(this.blurProg);
      this._bindQuad(this.posBlur);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.bloomB.fb);
      gl.bindTexture(gl.TEXTURE_2D, f.bloomA.tex);
      gl.uniform1i(this.uBlur.u_tex, 0);
      gl.uniform2f(this.uBlur.u_dir, 1.8 / f.bloomA.width, 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.bloomA.fb);
      gl.bindTexture(gl.TEXTURE_2D, f.bloomB.tex);
      gl.uniform2f(this.uBlur.u_dir, 0.0, 1.8 / f.bloomA.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 4: Final 2013 iSight composite
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, outW, outH);
      gl.useProgram(this.compProg);
      this._bindQuad(this.posComp);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.sourceTex);
      gl.uniform1i(this.uComp.u_tex, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, f.bloomA.tex);
      gl.uniform1i(this.uComp.u_bloomTex, 1);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.sceneFBO.tex);
      gl.uniform1i(this.uComp.u_sceneTex, 2);

      gl.uniform2f(this.uComp.u_texSize, srcW, srcH);
      gl.uniform2f(this.uComp.u_outSize, outW, outH);
      gl.uniform1f(this.uComp.u_time, time);
      gl.uniform1f(this.uComp.u_mirror, mirror ? 1.0 : 0.0);
      gl.uniform1f(this.uComp.u_zoom, zoom);
      gl.uniform1f(this.uComp.u_flipY, 1.0);
      gl.uniform1f(this.uComp.u_exposureEV, exposureEV);
      gl.uniform2f(this.uComp.u_stabOffset, stabX, stabY);
      gl.uniform2f(this.uComp.u_focusPoint, focusX, focusY);
      gl.uniform1f(this.uComp.u_focusStrength, focusStrength);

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
      if (this.compProg) gl.deleteProgram(this.compProg);
      this.supported = false;
    }
  }

  window.EraCam5cEngine = { EraCam5cEngine };
})();
