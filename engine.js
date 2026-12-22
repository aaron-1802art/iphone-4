/* CAMERA 01 — Reference-Calibrated Single Signature GPU Engine
 * Measured directly from reference photograph (640x480 early-2000s CCD daylight flare):
 *   P2 black floor:   RGB(48, 47, 52)   -> milky lifted slate-violet blacks
 *   Shadows (bot 20%): RGB(49, 59, 60)  -> dusty cool slate-teal-indigo
 *   Midtones:          RGB(116,113,115) -> neutral-dusty mauve-grey
 *   Highlights:        RGB(208,215,222) -> cool cyan-white glow
 *   Top-right flare:   RGB(227,212,249) -> lavender-pink-white bloom
 *   Veiling glare:     RGB(186,130,165) -> rose-magenta CCD lens flare halo
 *   Mean saturation:   0.217            -> dreamy pastel desaturation
 *
 * Adapts smoothly across daylight, backlit, indoor, dusk, and night scenes.
 * Zero presets, zero CPU readbacks, zero per-frame allocations.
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

  // Pass 1: Cover-crop + bright-pass extraction tuned for glowing sky/light bloom & magenta veiling flare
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
      // Lower soft threshold captures backlit foliage sky gaps & bright lamps smoothly
      float threshold = 0.50;
      float knee = 0.28;
      float soft = clamp((lum - threshold + knee) / (2.0 * knee), 0.0, 1.0);
      soft = soft * soft * knee;
      float contrib = max(soft, lum - threshold) / max(lum, 0.0001);
      outColor = vec4(min(c * contrib * 1.32, vec3(2.4)), lum);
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

  // Pass 4: GPU-only 16-tap scene meter (1x1 output, zero CPU readback stall)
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

  // Pass 5: Reference-calibrated CAMERA 01 colour science & CCD optical pipeline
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

    // Soft pastel highlight shoulder (matches measured P95 RGB(223,232,247) & P98 cyan-white roll-off)
    vec3 softHighlightRolloff(vec3 c) {
      vec3 mapped = c / (c + vec3(0.62)) * 1.56;
      return clamp(mix(c, mapped, 0.52), 0.0, 1.0);
    }

    // Skin-tone protection mask so faces remain natural inside cool-slate/magenta atmosphere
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
      // 1.0 in daylight/backlit scenes, 0.0 in dark night scenes
      float dayFactor = smoothstep(0.14, 0.48, sceneLuma);
      // Warm tungsten indoor cast detector (prevents muddy yellow indoors)
      float warmCast = clamp((scene.r - scene.b) * 1.8, -0.25, 0.40);
      float greenCast = clamp((scene.g - 0.5 * (scene.r + scene.b)) * 2.8, 0.0, 0.30);

      // 1. Subtle radial CCD chromatic aberration (pink/cyan fringing on bright backlit edges)
      vec2 caOff = centerVec * 0.0032 * (0.30 + dist2 * 2.4);
      vec3 base;
      base.r = texture(u_tex, clamp(uv + caOff, 0.0, 1.0)).r;
      base.g = texture(u_tex, uv).g;
      base.b = texture(u_tex, clamp(uv - caOff, 0.0, 1.0)).b;

      // 2. Soft vintage optical micro-diffusion (preserves crisp recognizable shapes)
      vec2 px = 1.25 / max(u_texSize, vec2(1.0));
      vec3 soft = (
        texture(u_tex, clamp(uv + vec2( px.x,  px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(-px.x,  px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2( px.x, -px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(-px.x, -px.y), 0.0, 1.0)).rgb
      ) * 0.25;
      vec3 col = mix(base, soft, 0.26);

      // Skin protection computed on ungraded camera pixels
      float skinMask = computeSkinMask(base);

      // 3. Adaptive exposure + user EV slider (-2 to +2 EV)
      float evShift = mix(0.14, 0.08, dayFactor) + u_exposureEV * 0.78;
      col *= exp2(evShift);

      // 4. Reference white balance: cool cyan-blue shaded whites (matches car RGB 147,171,190)
      //    while neutralizing muddy yellow/green casts indoors.
      float coolStrength = 1.0 - skinMask * 0.55;
      vec3 wb = vec3(
        1.0 - warmCast * 0.16 - 0.04 * coolStrength,
        1.0 - greenCast * 0.18 + 0.01 * coolStrength,
        1.0 + warmCast * 0.08 + 0.075 * coolStrength
      );
      col *= wb;

      // 5. Signature luminous bloom + rose-magenta CCD veiling flare around bright sky/lights
      vec3 tightBloom = texture(u_bloomTex, v_uv).rgb;
      vec3 wideBloom = texture(u_wideBloomTex, v_uv).rgb;

      float tightLum = dot(tightBloom, vec3(0.2126, 0.7152, 0.0722));
      float wideLum = dot(wideBloom, vec3(0.2126, 0.7152, 0.0722));

      // Tight lavender-cyan-white bloom (matches top-right flare RGB 227,212,249)
      vec3 tightTint = vec3(1.01, 0.94, 1.12);
      col += tightBloom * tightTint * mix(0.54, 0.68, dayFactor);

      // Wide rose-magenta CCD veiling glare (matches right-side flare RGB 186,130,165)
      // Generated strictly from real bright light/sky pixels — never a fake corner overlay!
      vec3 magentaFlareColor = vec3(1.18, 0.68, 0.98);
      float flareMask = smoothstep(0.06, 0.68, wideLum);
      col += magentaFlareColor * wideBloom * flareMask * mix(0.30, 0.56, dayFactor);

      // Delicate cyan-white atmospheric veil over bright sunlit edges
      col = mix(col, max(col, vec3(0.84, 0.92, 0.98) * wideLum * 0.72), mix(0.06, 0.14, dayFactor));

      // Subtle magenta chromatic fringe around sharp bright-source borders
      float edgeFlare = smoothstep(0.16, 0.85, tightLum) * (1.0 - smoothstep(0.85, 1.4, tightLum));
      col += vec3(0.14, 0.02, 0.12) * edgeFlare * mix(0.35, 0.65, dayFactor);

      // 6. Soft highlight roll-off (preserves airy glowing whites instead of harsh clipping)
      col = softHighlightRolloff(col);

      // 7. Reference tonal split:
      //    - Shadows: cool dusty slate-teal-indigo (RGB 49,59,60)
      //    - Midtones: neutral-dusty mauve-grey (RGB 116,113,115)
      //    - Highlights: cool cyan-blue-white (RGB 208,215,222)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float wShadow = 1.0 - smoothstep(0.06, 0.45, luma);
      float wHigh = smoothstep(0.50, 0.96, luma);
      float wMid = clamp(1.0 - wShadow - wHigh, 0.0, 1.0);

      vec3 shadowTint = vec3(0.88, 0.98, 1.06);
      vec3 midTint = vec3(1.02, 0.97, 1.03);
      vec3 highTint = vec3(0.95, 1.00, 1.06);
      vec3 grade = shadowTint * wShadow + midTint * wMid + highTint * wHigh;
      col *= mix(vec3(1.0), grade, 0.68 * (1.0 - skinMask * 0.55));

      // 8. Soft pastel desaturation (matches measured mean saturation 0.217)
      //    Preserves sunlit foliage green and skin warmth without neon punch
      float gLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float targetSat = mix(0.82, 0.78, dayFactor);
      float satFinal = mix(targetSat, 0.94, skinMask);
      col = mix(vec3(gLum), col, satFinal);

      // 9. Signature milky lifted slate-violet black floor (matches P2 RGB(48,47,52) in daylight)
      //    Adapts gracefully down in dark night scenes so blacks remain atmospheric, not foggy grey.
      float lift = mix(0.055, 0.145, dayFactor);
      // Slight exposure-aware floor so user dragging EV down (-2 EV) can darken shadows naturally
      lift *= clamp(1.0 + u_exposureEV * 0.30, 0.35, 1.28);
      vec3 blackFloor = vec3(lift * 0.96, lift * 0.95, lift * 1.12);
      col = blackFloor + col * (1.0 - blackFloor * 0.88);

      // 10. Gentle airy low-contrast curve (matches reference std luma 0.220)
      vec3 softS = col * col * (3.0 - 2.0 * col);
      col = mix(col, softS, 0.14);

      // 11. Subtle early-2000s CCD texture (fine luminance grain + whisper of horizontal readout)
      vec2 gUV = floor(v_uv * u_outSize * 0.82);
      float n1 = hash(gUV + fract(u_time * 17.31) * 141.7) - 0.5;
      float n2 = hash(gUV * 1.37 + fract(u_time * 9.13) * 87.3 + 11.9) - 0.5;
      float grainMask = mix(0.95, 0.24, smoothstep(0.14, 0.82, gLum));
      float grainAmt = mix(0.036, 0.022, dayFactor);
      col += vec3((n1 * 0.65 + n2 * 0.35) * grainAmt * grainMask);

      // Whisper of subtle horizontal CCD readout line texture in deep shadow/flare regions
      float rowLine = sin(v_uv.y * u_outSize.y * 1.15) * 0.5;
      col += vec3(rowLine * 0.008 * (1.0 - smoothstep(0.2, 0.7, gLum)));

      // 12. Subtle optical edge falloff
      float vig = 1.0 - smoothstep(0.26, 0.98, dist2 * 1.65) * 0.14;
      col *= clamp(vig, 0.80, 1.0);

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

      // Pass 3: Tight bloom separable Gaussian (1/4 res)
      gl.useProgram(this.blurProg);
      this._bindQuad(this.posBlur);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.tightB.fb);
      gl.viewport(0, 0, f.tightB.width, f.tightB.height);
      gl.bindTexture(gl.TEXTURE_2D, f.tightA.tex);
      gl.uniform1i(this.uBlur.u_tex, 0);
      gl.uniform2f(this.uBlur.u_dir, 1.6 / f.tightA.width, 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.tightA.fb);
      gl.bindTexture(gl.TEXTURE_2D, f.tightB.tex);
      gl.uniform2f(this.uBlur.u_dir, 0.0, 1.6 / f.tightB.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 4: Wide magenta veiling glare separable Gaussian (1/8 res — extra-wide silky glow)
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.wideB.fb);
      gl.viewport(0, 0, f.wideB.width, f.wideB.height);
      gl.bindTexture(gl.TEXTURE_2D, f.tightA.tex);
      gl.uniform2f(this.uBlur.u_dir, 2.8 / f.wideA.width, 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.wideA.fb);
      gl.bindTexture(gl.TEXTURE_2D, f.wideB.tex);
      gl.uniform2f(this.uBlur.u_dir, 0.0, 2.8 / f.wideB.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 5: Final reference-calibrated composite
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
