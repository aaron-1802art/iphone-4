/* CAMERA 01 — GPU-Accelerated WebGL2 Color & Optical Engine
 * Single-context multi-pass separable Gaussian bloom + halation + CA + split-tone grading.
 * Designed for 2004 nostalgic blue-hour digital-camera aesthetics with zero per-frame allocations.
 */
(() => {
  "use strict";

  const PRESETS = [
    {
      id: "blue-hour",
      name: "BLUE HOUR",
      short: "BLUE HOUR",
      params: {
        bloom: 0.52,
        grain: 0.16,
        softFocus: 0.18,
        chromaticAberration: 0.24,
        exposure: 0.06,
        temperature: -0.24,
        contrast: 0.08,
        saturation: 0.96,
        vignette: 0.30,
        highlights: 0.65
      },
      grade: {
        tint: 0.26, // lavender-purple dusk push (magenta vs green)
        halation: 0.22,
        trail: 0.0,
        blackLift: 0.032,
        bloomThreshold: 0.58,
        shadowTint: [0.76, 0.79, 1.20],     // lavender-blue shadows
        midTint: [0.99, 0.92, 1.10],        // muted purple dusk mids
        highlightTint: [1.14, 0.99, 0.87],  // warm glowing amber highlights
        halationColor: [1.0, 0.56, 0.30],
        bloomTint: [0.96, 0.90, 1.06]
      }
    },
    {
      id: "sodium-dream",
      name: "SODIUM DREAM",
      short: "SODIUM",
      params: {
        bloom: 0.58,
        grain: 0.19,
        softFocus: 0.20,
        chromaticAberration: 0.22,
        exposure: 0.08,
        temperature: 0.14,
        contrast: 0.14,
        saturation: 1.04,
        vignette: 0.36,
        highlights: 0.74
      },
      grade: {
        tint: 0.08,
        halation: 0.38,
        trail: 0.0,
        blackLift: 0.024,
        bloomThreshold: 0.52,
        shadowTint: [0.66, 0.76, 1.24],     // deep blue environmental shadows
        midTint: [0.98, 0.95, 1.04],
        highlightTint: [1.24, 0.96, 0.72],  // rich amber streetlights
        halationColor: [1.0, 0.48, 0.16],
        bloomTint: [1.06, 0.90, 0.72]
      }
    },
    {
      id: "purple-haze",
      name: "PURPLE HAZE",
      short: "PURPLE",
      params: {
        bloom: 0.62,
        grain: 0.15,
        softFocus: 0.28,
        chromaticAberration: 0.28,
        exposure: 0.10,
        temperature: -0.20,
        contrast: 0.02,
        saturation: 0.98,
        vignette: 0.28,
        highlights: 0.68
      },
      grade: {
        tint: 0.44, // strong violet/lavender response
        halation: 0.26,
        trail: 0.0,
        blackLift: 0.044,
        bloomThreshold: 0.54,
        shadowTint: [0.76, 0.74, 1.22],     // cool blue-violet shadows
        midTint: [1.07, 0.87, 1.18],        // violet/lavender midtones
        highlightTint: [1.14, 0.92, 1.04],  // subtle pink highlights
        halationColor: [1.0, 0.52, 0.72],
        bloomTint: [1.02, 0.86, 1.12]
      }
    },
    {
      id: "ccd-memories",
      name: "CCD MEMORIES",
      short: "CCD",
      params: {
        bloom: 0.34,
        grain: 0.26,
        softFocus: 0.10,
        chromaticAberration: 0.30,
        exposure: 0.02,
        temperature: -0.06,
        contrast: 0.18,
        saturation: 0.94,
        vignette: 0.34,
        highlights: 0.54
      },
      grade: {
        tint: 0.04,
        halation: 0.14,
        trail: 0.0,
        blackLift: 0.018,
        bloomThreshold: 0.64,
        shadowTint: [0.86, 0.94, 1.10],     // early CCD cool-cyan shadows
        midTint: [1.01, 0.98, 1.02],
        highlightTint: [1.08, 1.01, 0.92],  // slightly warm imperfect highlights
        halationColor: [0.98, 0.62, 0.36],
        bloomTint: [0.96, 0.97, 1.02]
      }
    },
    {
      id: "rainy-city",
      name: "RAINY CITY",
      short: "RAINY",
      params: {
        bloom: 0.64,
        grain: 0.18,
        softFocus: 0.22,
        chromaticAberration: 0.26,
        exposure: 0.04,
        temperature: -0.30,
        contrast: 0.14,
        saturation: 1.06,
        vignette: 0.42,
        highlights: 0.76
      },
      grade: {
        tint: 0.02,
        halation: 0.32,
        trail: 0.28, // gentle moving-light motion trails
        blackLift: 0.020,
        bloomThreshold: 0.50,
        shadowTint: [0.64, 0.94, 1.18],     // cyan-blue wet streets
        midTint: [0.86, 0.98, 1.10],
        highlightTint: [1.22, 0.94, 0.74],  // orange reflections
        halationColor: [1.0, 0.50, 0.22],
        bloomTint: [0.88, 0.98, 1.10]
      }
    },
    {
      id: "flash-2004",
      name: "2004 FLASH",
      short: "04 FLASH",
      params: {
        bloom: 0.30,
        grain: 0.22,
        softFocus: 0.08,
        chromaticAberration: 0.20,
        exposure: 0.24,
        temperature: 0.08,
        contrast: 0.26,
        saturation: 1.02,
        vignette: 0.50,
        highlights: 0.80
      },
      grade: {
        tint: 0.06,
        halation: 0.18,
        trail: 0.0,
        blackLift: 0.012,
        bloomThreshold: 0.68,
        shadowTint: [0.76, 0.82, 0.98],     // deep cool environmental shadows
        midTint: [1.02, 0.99, 0.97],
        highlightTint: [1.10, 1.01, 0.92],  // warm direct-flash skin tones
        halationColor: [1.0, 0.62, 0.38],
        bloomTint: [1.04, 0.98, 0.92]
      }
    }
  ];

  // Shared fullscreen quad vertex shader
  const VERT_SRC = `#version 300 es
    in vec2 a_pos;
    out vec2 v_uv;
    void main() {
      v_uv = a_pos * 0.5 + 0.5;
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `;

  // Pass 1: Cover-crop + threshold bright-pass extraction for silky bloom & halation
  const BRIGHT_FRAG = `#version 300 es
    precision mediump float;
    in vec2 v_uv;
    uniform sampler2D u_tex;
    uniform vec2 u_texSize;
    uniform vec2 u_outSize;
    uniform float u_mirror;
    uniform float u_zoom;
    uniform float u_threshold;
    uniform float u_highlights;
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
      // 4-tap box downsample prevents sparkle aliasing in bloom
      vec3 c = (
        texture(u_tex, clamp(uv + px * vec2(-0.5, -0.5), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + px * vec2( 0.5, -0.5), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + px * vec2(-0.5,  0.5), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + px * vec2( 0.5,  0.5), 0.0, 1.0)).rgb
      ) * 0.25;

      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float knee = 0.24;
      float soft = clamp((lum - u_threshold + knee) / (2.0 * knee), 0.0, 1.0);
      soft = soft * soft * knee;
      float contrib = max(soft, lum - u_threshold) / max(lum, 0.0001);
      // Slight gentle boost for highlights control
      vec3 bright = c * contrib * (0.65 + u_highlights * 0.95);
      // Keep raw downsampled RGB in alpha? No, store bright RGB + luma mask
      outColor = vec4(min(bright, vec3(2.2)), 1.0);
    }
  `;

  // Pass 2 & 3: Separable 9-tap Gaussian blur (runs at quarter-res for ultra-smooth 60fps glow)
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

  // Pass 4: Final Color Science & Optical Composite
  const COMPOSITE_FRAG = `#version 300 es
    precision mediump float;
    in vec2 v_uv;

    uniform sampler2D u_tex;
    uniform sampler2D u_bloomTex;
    uniform sampler2D u_wideBloomTex;
    uniform sampler2D u_prevTex;

    uniform vec2 u_texSize;
    uniform vec2 u_outSize;
    uniform float u_time;
    uniform float u_mirror;
    uniform float u_zoom;
    uniform float u_flipY;
    uniform float u_hasPrev;

    // 10 user-adjustable controls
    uniform float u_bloom;
    uniform float u_grain;
    uniform float u_softFocus;
    uniform float u_ca;
    uniform float u_exposure;
    uniform float u_temperature;
    uniform float u_contrast;
    uniform float u_saturation;
    uniform float u_vignette;
    uniform float u_highlights;

    // Preset color-science parameters
    uniform float u_tint;
    uniform float u_halation;
    uniform float u_trail;
    uniform float u_blackLift;
    uniform vec3 u_shadowTint;
    uniform vec3 u_midTint;
    uniform vec3 u_highlightTint;
    uniform vec3 u_halationColor;
    uniform vec3 u_bloomTint;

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

    // Smooth filmic shoulder roll-off that preserves hue instead of clipping yellow
    vec3 filmicCurve(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    void main() {
      vec2 uv = mapUV(v_uv);
      vec2 centerVec = v_uv - 0.5;
      float dist2 = dot(centerVec, centerVec);

      // 1. Radial Chromatic Aberration (subtle glass-lens RGB separation near edges)
      vec2 caOff = centerVec * (0.0022 + 0.0068 * u_ca) * u_ca * (0.35 + dist2 * 2.2);
      vec3 base;
      base.r = texture(u_tex, clamp(uv + caOff, 0.0, 1.0)).r;
      base.g = texture(u_tex, uv).g;
      base.b = texture(u_tex, clamp(uv - caOff, 0.0, 1.0)).b;

      // 2. Optical Soft Focus (preserves crisp detail, adds silky vintage diffusion)
      vec2 px = 1.15 / max(u_texSize, vec2(1.0));
      vec3 softBlur = (
        texture(u_tex, clamp(uv + vec2( px.x,  px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(-px.x,  px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2( px.x, -px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(-px.x, -px.y), 0.0, 1.0)).rgb
      ) * 0.25;
      vec3 col = mix(base, softBlur, u_softFocus * 0.45);

      // 3. Motion trails (used in RAINY CITY for gentle moving streetlight streaks)
      if (u_trail > 0.001 && u_hasPrev > 0.5) {
        vec3 prev = texture(u_prevTex, v_uv).rgb;
        float prevLum = dot(prev, vec3(0.2126, 0.7152, 0.0722));
        float trailWeight = u_trail * smoothstep(0.25, 0.85, prevLum);
        col = max(col, prev * (0.72 + u_trail * 0.42) * trailWeight + col * (1.0 - trailWeight * 0.3));
      }

      // 4. Exposure adjustment (EV stops)
      col *= exp2(u_exposure);

      // 5. Proper Temperature & Lavender/Magenta Tint balance (eliminates muddy yellow/green casts)
      float temp = u_temperature;
      col.r *= 1.0 + temp * 0.16;
      col.g *= 1.0 - u_tint * 0.09; // negative green removes yellow-green muddiness -> lavender/purple dusk
      col.b *= 1.0 - temp * 0.19 + u_tint * 0.06;

      // 6. Highlight Bloom & Halation from quarter-res separable Gaussian blur buffers
      vec3 tightBloom = texture(u_bloomTex, v_uv).rgb;
      vec3 wideBloom = texture(u_wideBloomTex, v_uv).rgb;
      vec3 bloomMix = (tightBloom * 0.58 + wideBloom * 0.42) * u_bloomTint;
      float bloomGain = u_bloom * (0.45 + u_highlights * 0.75);
      col += bloomMix * bloomGain;

      // Warm halation hugging only the brightest specular sources (streetlights/lamps)
      float bLum = dot(tightBloom, vec3(0.2126, 0.7152, 0.0722));
      col += u_halationColor * smoothstep(0.22, 0.95, bLum) * tightBloom * u_halation * 0.85;

      // Soft atmospheric veil from wide bloom (preserves detail while softening dusk highlights)
      col = mix(col, max(col, wideBloom * 0.52), u_softFocus * 0.25);

      // 7. Gentle highlight intensity scaling + soft filmic shoulder roll-off
      float preLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col *= mix(1.0, 0.88 + u_highlights * 0.28, smoothstep(0.45, 1.0, preLum));
      col = mix(col, filmicCurve(col * 1.15), 0.72);

      // 8. 3-Way Split-Tone Color Science (Blue-Violet shadows, Lavender mids, Warm Amber highs)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float wShadow = 1.0 - smoothstep(0.04, 0.48, luma);
      float wHigh = smoothstep(0.46, 0.94, luma);
      float wMid = clamp(1.0 - wShadow - wHigh, 0.0, 1.0);
      vec3 toneGrade = u_shadowTint * wShadow + u_midTint * wMid + u_highlightTint * wHigh;
      col *= mix(vec3(1.0), toneGrade, 0.58);

      // 9. Gentle S-curve contrast (never crushes blacks)
      float cPow = mix(0.84, 1.24, clamp((u_contrast + 0.5), 0.0, 1.0));
      vec3 sCurve = col * col * (3.0 - 2.0 * col);
      col = mix(col, mix(pow(max(col, vec3(0.0)), vec3(cPow)), sCurve, 0.35), 0.55);

      // 10. Natural Saturation + Skin-Safe Vibrance
      float gLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float maxC = max(col.r, max(col.g, col.b));
      float minC = min(col.r, min(col.g, col.b));
      float satBoost = 1.0 + (u_saturation - 1.0) * (1.0 - 0.32 * (maxC - minC));
      col = mix(vec3(gLum), col, max(0.0, satBoost));

      // 11. Slightly lifted atmospheric blacks (blue-violet shadow floor, never pitch-black crush)
      vec3 blackFloor = vec3(u_blackLift * 0.92, u_blackLift * 0.88, u_blackLift * 1.18);
      col = blackFloor + col * (1.0 - blackFloor);

      // 12. Fine organic film/CCD luminance grain (weighted to mid-shadows, zero chunky blotches)
      if (u_grain > 0.001) {
        vec2 gUV = floor(v_uv * u_outSize * 0.95);
        float n = hash(gUV + fract(u_time * 19.37) * 173.1) - 0.5;
        float n2 = hash(gUV * 1.37 + fract(u_time * 7.13) * 91.7 + 17.3) - 0.5;
        float fineNoise = (n * 0.65 + n2 * 0.35);
        float gMask = mix(0.95, 0.22, smoothstep(0.08, 0.78, gLum));
        col += vec3(fineNoise * u_grain * 0.14 * gMask);
      }

      // 13. Smooth radial optical vignette
      float vig = 1.0 - smoothstep(0.18, 0.92, dist2 * 1.75) * u_vignette * 0.62;
      col *= clamp(vig, 0.42, 1.0);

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

  class CameraVisualEngine {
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
      this.hasPrev = false;
      this.outW = 0;
      this.outH = 0;
      this.fbos = null;
      this.resources = [];

      if (this.supported) {
        this._init();
      }
    }

    _init() {
      const gl = this.gl;
      const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
      const brightFs = compileShader(gl, gl.FRAGMENT_SHADER, BRIGHT_FRAG);
      const blurFs = compileShader(gl, gl.FRAGMENT_SHADER, BLUR_FRAG);
      const compFs = compileShader(gl, gl.FRAGMENT_SHADER, COMPOSITE_FRAG);

      if (!vs || !brightFs || !blurFs || !compFs) {
        this.supported = false;
        return;
      }

      this.brightProg = linkProgram(gl, vs, brightFs);
      this.blurProg = linkProgram(gl, vs, blurFs);
      this.compProg = linkProgram(gl, vs, compFs);
      gl.deleteShader(vs);
      gl.deleteShader(brightFs);
      gl.deleteShader(blurFs);
      gl.deleteShader(compFs);

      if (!this.brightProg || !this.blurProg || !this.compProg) {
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

      // Cache uniform locations once (zero per-frame string lookups)
      this.uBright = this._cacheUniforms(this.brightProg, [
        "u_tex", "u_texSize", "u_outSize", "u_mirror", "u_zoom", "u_threshold", "u_highlights", "u_flipY"
      ]);
      this.uBlur = this._cacheUniforms(this.blurProg, ["u_tex", "u_dir"]);
      this.uComp = this._cacheUniforms(this.compProg, [
        "u_tex", "u_bloomTex", "u_wideBloomTex", "u_prevTex",
        "u_texSize", "u_outSize", "u_time", "u_mirror", "u_zoom", "u_flipY", "u_hasPrev",
        "u_bloom", "u_grain", "u_softFocus", "u_ca", "u_exposure",
        "u_temperature", "u_contrast", "u_saturation", "u_vignette", "u_highlights",
        "u_tint", "u_halation", "u_trail", "u_blackLift",
        "u_shadowTint", "u_midTint", "u_highlightTint", "u_halationColor", "u_bloomTint"
      ]);

      this.posBright = gl.getAttribLocation(this.brightProg, "a_pos");
      this.posBlur = gl.getAttribLocation(this.blurProg, "a_pos");
      this.posComp = gl.getAttribLocation(this.compProg, "a_pos");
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
        prev: createFBO(gl, width, height),
        curr: createFBO(gl, width, height)
      };
      this.hasPrev = false;
    }

    _destroyFBOs() {
      if (!this.fbos) return;
      const gl = this.gl;
      Object.values(this.fbos).forEach((f) => {
        gl.deleteTexture(f.tex);
        gl.deleteFramebuffer(f.fb);
      });
      this.fbos = null;
      this.hasPrev = false;
    }

    resetTrails() {
      this.hasPrev = false;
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

      const {
        params,
        grade,
        time = 0,
        mirror = false,
        zoom = 1.0,
        enableTrails = false
      } = opts;

      // Upload source frame once into reusable texture
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.sourceTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

      // Pass 1: Bright extraction -> tightA (quarter-res)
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
      gl.uniform1f(this.uBright.u_threshold, grade.bloomThreshold);
      gl.uniform1f(this.uBright.u_highlights, params.highlights);
      gl.uniform1f(this.uBright.u_flipY, 1.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 2: Tight bloom separable Gaussian H -> tightB, V -> tightA
      gl.useProgram(this.blurProg);
      this._bindQuad(this.posBlur);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.tightB.fb);
      gl.viewport(0, 0, f.tightB.width, f.tightB.height);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, f.tightA.tex);
      gl.uniform1i(this.uBlur.u_tex, 0);
      gl.uniform2f(this.uBlur.u_dir, 1.35 / f.tightA.width, 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.tightA.fb);
      gl.bindTexture(gl.TEXTURE_2D, f.tightB.tex);
      gl.uniform2f(this.uBlur.u_dir, 0.0, 1.35 / f.tightB.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 3: Wide atmospheric bloom separable Gaussian (1/8-res) -> wideA
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.wideB.fb);
      gl.viewport(0, 0, f.wideB.width, f.wideB.height);
      gl.bindTexture(gl.TEXTURE_2D, f.tightA.tex);
      gl.uniform2f(this.uBlur.u_dir, 2.1 / f.wideA.width, 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.wideA.fb);
      gl.bindTexture(gl.TEXTURE_2D, f.wideB.tex);
      gl.uniform2f(this.uBlur.u_dir, 0.0, 2.1 / f.wideB.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 4: Composite to screen (or curr FBO first if trails are enabled)
      const useTrailPingPong = enableTrails && grade.trail > 0.001;
      gl.bindFramebuffer(gl.FRAMEBUFFER, useTrailPingPong ? f.curr.fb : null);
      gl.viewport(0, 0, outW, outH);
      gl.useProgram(this.compProg);
      this._bindQuad(this.posComp);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.sourceTex);
      gl.uniform1i(this.uComp.u_tex, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, f.tightA.tex);
      gl.uniform1i(this.uComp.u_bloomTex, 1);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, f.wideA.tex);
      gl.uniform1i(this.uComp.u_wideBloomTex, 2);

      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, f.prev.tex);
      gl.uniform1i(this.uComp.u_prevTex, 3);

      gl.uniform2f(this.uComp.u_texSize, srcW, srcH);
      gl.uniform2f(this.uComp.u_outSize, outW, outH);
      gl.uniform1f(this.uComp.u_time, time);
      gl.uniform1f(this.uComp.u_mirror, mirror ? 1.0 : 0.0);
      gl.uniform1f(this.uComp.u_zoom, zoom);
      gl.uniform1f(this.uComp.u_flipY, 1.0);
      gl.uniform1f(this.uComp.u_hasPrev, (useTrailPingPong && this.hasPrev) ? 1.0 : 0.0);

      // 10 controls
      gl.uniform1f(this.uComp.u_bloom, params.bloom);
      gl.uniform1f(this.uComp.u_grain, params.grain);
      gl.uniform1f(this.uComp.u_softFocus, params.softFocus);
      gl.uniform1f(this.uComp.u_ca, params.chromaticAberration);
      gl.uniform1f(this.uComp.u_exposure, params.exposure);
      gl.uniform1f(this.uComp.u_temperature, params.temperature);
      gl.uniform1f(this.uComp.u_contrast, params.contrast);
      gl.uniform1f(this.uComp.u_saturation, params.saturation);
      gl.uniform1f(this.uComp.u_vignette, params.vignette);
      gl.uniform1f(this.uComp.u_highlights, params.highlights);

      // Preset color science
      gl.uniform1f(this.uComp.u_tint, grade.tint);
      gl.uniform1f(this.uComp.u_halation, grade.halation);
      gl.uniform1f(this.uComp.u_trail, useTrailPingPong ? grade.trail : 0.0);
      gl.uniform1f(this.uComp.u_blackLift, grade.blackLift);
      gl.uniform3fv(this.uComp.u_shadowTint, grade.shadowTint);
      gl.uniform3fv(this.uComp.u_midTint, grade.midTint);
      gl.uniform3fv(this.uComp.u_highlightTint, grade.highlightTint);
      gl.uniform3fv(this.uComp.u_halationColor, grade.halationColor);
      gl.uniform3fv(this.uComp.u_bloomTint, grade.bloomTint);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      if (useTrailPingPong) {
        // Copy curr -> screen and swap prev <-> curr
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, f.curr.fb);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
        gl.blitFramebuffer(0, 0, outW, outH, 0, 0, outW, outH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);

        const tmp = f.prev;
        f.prev = f.curr;
        f.curr = tmp;
        this.hasPrev = true;
      }

      return true;
    }

    dispose() {
      if (!this.supported) return;
      const gl = this.gl;
      this._destroyFBOs();
      if (this.sourceTex) gl.deleteTexture(this.sourceTex);
      if (this.quadBuf) gl.deleteBuffer(this.quadBuf);
      if (this.brightProg) gl.deleteProgram(this.brightProg);
      if (this.blurProg) gl.deleteProgram(this.blurProg);
      if (this.compProg) gl.deleteProgram(this.compProg);
      this.supported = false;
    }
  }

  window.Camera01Engine = {
    PRESETS,
    CameraVisualEngine
  };
})();
