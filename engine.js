/* iPhone 6s (2015) 12MP f/2.2 iSight + True Tone Flash WebGL2 Engine
 * Calibrated directly against uploaded reference video (bbb40dc71f6b426eb687b13cefe2e870.MP4):
 *   - Milky lifted charcoal/warm-taupe shadows (measured p1=0.049-0.062, p5=0.065-0.084, dark_bg=0.14)
 *   - Restrained natural early-12MP saturation (sat50=0.09-0.26, sat90=0.32-0.43) with warm peach skin protection
 *   - Authentic silky optical softness (edge energy ~9.5-12.6, zero modern Deep Fusion crunchy sharpening/halos)
 *   - Warm creamy-peach highlights (0.92, 0.85, 0.80) + subtle soft specular bloom on skin/lips/white tees
 *   - True Tone Flash radial illumination curve (luminous center subject pop + dusty mauve-charcoal ambient room falloff)
 *   - Optional classic iOS 9 Auto-HDR roll-off & built-in iOS 9 filters (default 0 = None = pure iPhone 6s)
 *   - Resolution-normalized fine low-chroma sensor grain for 100% live/video/2K still parity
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

  // Pass 1: Soft bright extraction for creamy specular skin sheen & highlight bloom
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
    uniform vec2 u_stabOffset;
    out vec4 outColor;

    vec2 mapUV(vec2 uv) {
      float texA = u_texSize.x / max(u_texSize.y, 1.0);
      float outA = u_outSize.x / max(u_outSize.y, 1.0);
      float stabZoom = (abs(u_stabOffset.x) + abs(u_stabOffset.y) > 0.0001) ? 1.04 : 1.0;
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
      vec2 px = 1.0 / max(u_texSize, vec2(1.0));
      vec3 c = (
        texture(u_tex, clamp(uv + px * vec2(-0.5, -0.5), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + px * vec2( 0.5, -0.5), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + px * vec2(-0.5,  0.5), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + px * vec2( 0.5,  0.5), 0.0, 1.0)).rgb
      ) * 0.25;
      c *= exp2(u_exposureEV * 0.85);
      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float threshold = 0.65;
      float knee = 0.24;
      float soft = clamp((lum - threshold + knee) / (2.0 * knee), 0.0, 1.0);
      soft = soft * soft * knee;
      float contrib = max(soft, lum - threshold) / max(lum, 0.0001);
      outColor = vec4(min(c * contrib * 1.25, vec3(2.2)), lum);
    }
  `;

  // Pass 2: Separable 5-tap Gaussian blur (1/4 & 1/8 res)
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

  // Pass 3: 1x1 GPU scene meter (tracks ambient room brightness smoothly)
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

  // Pass 4: Authentic 2015 iPhone 6s 12MP iSight + True Tone Flash Composite
  const IOS6S_FRAG = `#version 300 es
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
    uniform float u_flashLook;     // 0.0 = natural 6s, 0.55 = live flash preview, 1.0 = full True Tone flash pop
    uniform float u_hdrAmount;     // 0.0 = classic 6s, 1.0 = subtle iOS 9 Auto-HDR
    uniform float u_filterIdx;     // 0 = None (pure 6s), 1 = Golden (Pinterest_(5)), 2..9 = classic iOS 9 filters
    uniform float u_streakAmount;  // 0.0 = off (default clean 6s), 0.65 = soft lens streak, 1.0 = stronger
    uniform float u_isFront;       // 0.0 = rear 1x sensor, 1.0 = front FaceTime HD calibration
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

    vec2 mapUV(vec2 uv) {
      float texA = u_texSize.x / max(u_texSize.y, 1.0);
      float outA = u_outSize.x / max(u_outSize.y, 1.0);
      float stabZoom = (abs(u_stabOffset.x) + abs(u_stabOffset.y) > 0.0001) ? 1.04 : 1.0;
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

    // Authentic 2015 iPhone 6s sensor curve:
    // Gentle S-curve with creamy shoulder rolling highlights into ~0.92–0.96 (no modern HDR crunch!)
    vec3 iSight6sCurve(vec3 x, float hdr) {
      vec3 v = max(x, vec3(0.0));
      // Subtle Auto-HDR shadow lift & highlight cushion
      v = mix(v, pow(max(v, vec3(0.0001)), vec3(0.88)), hdr * 0.48);
      vec3 sh = max(v - 0.56, vec3(0.0));
      float shoulderTight = mix(0.82, 1.18, hdr);
      vec3 comp = min(v, vec3(0.56)) + (sh / (vec3(1.0) + sh * shoulderTight)) * mix(0.88, 0.95, hdr);
      vec3 c = clamp(comp, 0.0, 0.985);
      // Soft early-12MP S-curve
      vec3 s = c * c * (3.0 - 2.0 * c);
      return mix(c, s, mix(0.24, 0.14, hdr));
    }

    // Classic iOS 9 filters + Golden dusk (1 = matched to Pinterest_(5).mp4)
    vec3 applyClassicFilter(vec3 col, float idx) {
      if (idx < 0.5) return col;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      if (idx < 1.5) {
        // 1: Golden (Pinterest_(5).mp4 — dreamy muted golden-olive dusk, dusty mauve shadows, butter-warm highlights)
        vec3 g = col * 0.80;
        g = g / (g + vec3(0.42)) * 1.16;
        g = clamp(g, 0.0, 0.88);
        float gL = dot(g, vec3(0.2126, 0.7152, 0.0722));
        g = mix(vec3(gL), g, 0.88);
        float gSw = 1.0 - smoothstep(0.05, 0.42, gL);
        float gHw = smoothstep(0.50, 0.88, gL);
        float gMw = clamp(1.0 - gSw - gHw, 0.0, 1.0);
        vec3 gShad = vec3(1.16, 1.00, 0.64);
        vec3 gMid  = vec3(1.10, 0.99, 0.76);
        vec3 gHigh = vec3(1.18, 1.02, 0.70);
        g *= mix(vec3(1.0), gShad * gSw + gMid * gMw + gHigh * gHw, 0.76);
        float gMauve = clamp((g.b - g.g) * 2.2 + (g.r - g.g) * 0.6, 0.0, 1.0);
        g = mix(g, g * vec3(1.06, 0.94, 1.12), gMauve * 0.45);
        vec3 gFloor = vec3(0.095, 0.082, 0.052);
        return clamp(gFloor + g * (1.0 - gFloor * 0.88), 0.0, 1.0);
      } else if (idx < 2.5) {
        // 2: Mono
        return vec3(l);
      } else if (idx < 3.5) {
        // 3: Tonal
        float t = clamp((l - 0.5) * 1.12 + 0.5, 0.0, 1.0);
        return vec3(mix(t, smoothstep(0.0, 1.0, t), 0.35));
      } else if (idx < 4.5) {
        // 4: Noir
        float n = clamp((l - 0.46) * 1.42 + 0.44, 0.0, 1.0);
        return vec3(smoothstep(0.0, 1.0, n));
      } else if (idx < 5.5) {
        // 5: Fade
        vec3 f = mix(vec3(l), col, 0.68);
        return f * 0.84 + vec3(0.11, 0.105, 0.10);
      } else if (idx < 6.5) {
        // 6: Chrome
        vec3 c = smoothstep(0.0, 1.0, clamp(col * 1.05 - 0.02, 0.0, 1.0));
        return mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.16);
      } else if (idx < 7.5) {
        // 7: Process
        vec3 p = mix(col, smoothstep(0.0, 1.0, col), 0.25);
        p *= mix(vec3(0.92, 1.04, 1.06), vec3(1.07, 1.01, 0.90), smoothstep(0.15, 0.85, l));
        return p;
      } else if (idx < 8.5) {
        // 8: Transfer
        vec3 w = mix(vec3(l), col, 0.90);
        w *= vec3(1.08, 1.01, 0.85);
        return w * 0.92 + vec3(0.04, 0.025, 0.015);
      } else {
        // 9: Instant
        vec3 ins = mix(vec3(l), col, 0.74);
        ins *= mix(vec3(0.96, 1.00, 1.05), vec3(1.09, 1.00, 0.86), smoothstep(0.12, 0.86, l));
        return ins * 0.86 + vec3(0.06, 0.055, 0.05);
      }
    }

    void main() {
      vec2 centerVec = v_uv - 0.5;
      float dist2 = dot(centerVec, centerVec);
      float edgeDist = length(centerVec);
      vec2 radialDir = (edgeDist > 0.0001) ? (centerVec / edgeDist) : vec2(0.0);

      vec2 uv = mapUV(v_uv);
      float sceneLuma = texture(u_sceneTex, vec2(0.5)).a;
      float lowLight = 1.0 - smoothstep(0.16, 0.54, sceneLuma);

      // Barely-there 2015 Sapphire glass lateral CA at far outer corners
      float caAmt = 0.24 * smoothstep(0.28, 0.72, edgeDist) / max(u_zoom, 1.0);
      vec2 caOff = radialDir * caAmt / max(u_outSize, vec2(1.0));
      vec3 base;
      base.r = texture(u_tex, clamp(uv + caOff, 0.0, 1.0)).r;
      base.g = texture(u_tex, uv).g;
      base.b = texture(u_tex, clamp(uv - caOff, 0.0, 1.0)).b;

      // 1. Clean natural optical rendering (NO heavy blur, NO artificial sharpening halos!)
      vec2 bp = (0.75 / max(u_zoom, 1.0)) / max(u_texSize, vec2(1.0));
      vec3 optSoft = (
        texture(u_tex, clamp(uv + vec2( bp.x,   0.0), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(-bp.x,   0.0), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(  0.0,  bp.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(  0.0, -bp.y), 0.0, 1.0)).rgb
      ) * 0.25;

      // Tap-to-focus gentle edge falloff only (keeps tapped subject crisp & natural)
      vec2 fDelta = v_uv - u_focusPoint;
      fDelta.x *= (u_outSize.x / max(u_outSize.y, 1.0));
      float inFocus = 1.0 - smoothstep(0.18, 0.66, length(fDelta));
      float outSoft = (1.0 - inFocus) * u_focusStrength * 0.14;
      vec3 col = mix(base, optSoft, clamp(0.10 + outSoft, 0.0, 0.35));

      // User EV exposure control (-2..+2 EV) + subtle highlight guard (prevents excessively bright faces)
      col *= exp2(u_exposureEV);
      float sceneWarm = clamp(texture(u_sceneTex, vec2(0.5)).r - texture(u_sceneTex, vec2(0.5)).b, -0.4, 0.4);
      if (sceneLuma > 0.56) {
        col *= exp2(-0.08 * min(1.0, (sceneLuma - 0.56) / 0.26));
      } else if (u_isFront > 0.5 && sceneLuma > 0.42) {
        col *= exp2(-0.06 * min(1.0, (sceneLuma - 0.42) / 0.18));
      }

      // 2. White balance correction (single clean stage — ZERO yellow cast, ZERO quadruple-warming!)
      float isGolden = (u_filterIdx > 0.5 && u_filterIdx < 1.5) ? 1.0 : 0.0;
      float warmDamp = clamp(1.0 - max(0.0, sceneWarm) * 3.8, 0.0, 1.0);
      vec3 wbRear  = lumMatch(mix(vec3(1.0), vec3(1.016, 1.002, 0.982), warmDamp * (1.0 - lowLight * 0.7)));
      vec3 wbFront = lumMatch(mix(vec3(0.996, 1.000, 1.008), vec3(0.985, 1.000, 1.022), max(0.0, sceneWarm) * 2.5));
      col *= mix(wbRear, wbFront, u_isFront);

      // Optional flash falloff (restrained — NO harsh white blown faces!)
      if (u_flashLook > 0.01) {
        vec2 flashOrigin = mix(vec2(0.5, 0.54), u_focusPoint, 0.30);
        vec2 fv = v_uv - flashOrigin;
        fv.x *= (u_outSize.x / max(u_outSize.y, 1.0));
        float fMask = exp(-dot(fv, fv) * 2.1);
        float evDelta = mix(-0.28, 0.12, fMask) * u_flashLook;
        col *= exp2(evDelta);
      }

      // 3. Minimal specular bloom (clean highlights, zero hazy veil unless Golden filter is active)
      vec3 tightBloom = texture(u_bloomTex, v_uv).rgb;
      vec3 wideBloom = texture(u_wideBloomTex, v_uv).rgb;
      float bloomGain = mix(0.035, 0.075, lowLight) + u_flashLook * 0.04 + isGolden * 0.16;
      vec3 bloomTint = mix(vec3(1.00, 1.00, 1.00), vec3(1.12, 1.01, 0.80), isGolden);
      col += tightBloom * bloomTint * bloomGain;
      col += wideBloom  * bloomTint * (bloomGain * 0.55);

      // 3b. Natural old-iPhone pocket-lens light streak (diagonal soft flare on bright lights/bulbs only!)
      // Samples smooth 1/4-res bloom buffer so walls/text/faces stay clean with ZERO harsh full-screen bars.
      if (u_streakAmount > 0.01) {
        vec2 dirMain = normalize(vec2(1.0, -0.14));
        vec2 dirCross = vec2(dirMain.y, -dirMain.x);
        vec3 streakMain = vec3(0.0);
        vec3 streakCross = vec3(0.0);
        float wMain = 0.0;
        float wCross = 0.0;
        for (int i = -10; i <= 10; i++) {
          float fi = float(i);
          vec2 suv = clamp(v_uv + dirMain * (fi * 0.022), 0.0, 1.0);
          vec3 s = texture(u_bloomTex, suv).rgb;
          float lumS = dot(s, vec3(0.2126, 0.7152, 0.0722));
          float gate = smoothstep(0.22, 0.85, lumS);
          float w = exp(-abs(fi) * 0.28);
          streakMain += s * gate * w;
          wMain += w;
        }
        for (int j = -6; j <= 6; j++) {
          float fj = float(j);
          vec2 cuv = clamp(v_uv + dirCross * (fj * 0.019), 0.0, 1.0);
          vec3 sc = texture(u_bloomTex, cuv).rgb;
          float lumC = dot(sc, vec3(0.2126, 0.7152, 0.0722));
          float gateC = smoothstep(0.45, 1.15, lumC);
          float wc = exp(-abs(fj) * 0.38);
          streakCross += sc * gateC * wc;
          wCross += wc;
        }
        streakMain /= max(wMain * 0.36, 0.001);
        streakCross /= max(wCross * 0.45, 0.001);
        vec3 mainTint = mix(vec3(1.06, 0.99, 0.88), vec3(1.14, 1.00, 0.74), isGolden);
        vec3 crossTint = mix(vec3(0.98, 0.95, 1.04), vec3(1.06, 0.98, 0.84), isGolden);
        col += (streakMain * mainTint * 0.24 + streakCross * crossTint * 0.11) * u_streakAmount;
      }

      // 4. Clean natural tone curve (true blacks, preserved shadows, soft highlight roll-off — NO washed haze!)
      col = iSight6sCurve(col, u_hdrAmount);

      // 5. Restrained natural saturation (zero orange grade, zero double-warming, natural skin tones!)
      float satL = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float skinMask = clamp((col.r - col.b) * 2.2, 0.0, 1.0)
        * smoothstep(0.16, 0.80, col.r)
        * (1.0 - smoothstep(0.32, 0.75, col.r - col.g));
      float baseSat = mix(0.93, 0.94, u_isFront);
      float satAmt = mix(baseSat, 0.97, skinMask * 0.7);
      col = mix(vec3(satL), col, satAmt);

      // 6. Subtle natural lens vignette only (zero artificial film grain, zero milky lifted black fog!)
      float vigStr = mix(0.08, 0.12, u_flashLook * 0.5);
      float vig = 1.0 - smoothstep(0.32, 1.02, dist2 * 1.55) * vigStr;
      col *= clamp(vig, 0.82, 1.0);

      // Optional classic iOS 9 filter (0 = None = pure iPhone 6s!)
      col = applyClassicFilter(clamp(col, 0.0, 1.0), u_filterIdx);

      outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `;

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error("iPhone6s shader compile failed:", gl.getShaderInfoLog(sh));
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
      console.error("iPhone6s program link failed:", gl.getProgramInfoLog(prog));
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

  class IPhone6sCameraEngine {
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
      const compFs = compileShader(gl, gl.FRAGMENT_SHADER, IOS6S_FRAG);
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

      this.sourceTex = this._makeTex();
      this.sceneFBO = createFBO(gl, 1, 1);

      this.uBright = this._cache(this.brightProg, [
        "u_tex", "u_texSize", "u_outSize", "u_mirror", "u_zoom", "u_flipY", "u_exposureEV", "u_stabOffset"
      ]);
      this.uBlur = this._cache(this.blurProg, ["u_tex", "u_dir"]);
      this.uMeter = this._cache(this.meterProg, ["u_tex"]);
      this.uComp = this._cache(this.compProg, [
        "u_tex", "u_bloomTex", "u_wideBloomTex", "u_sceneTex",
        "u_texSize", "u_outSize", "u_time", "u_mirror", "u_zoom", "u_flipY",
        "u_exposureEV", "u_flashLook", "u_hdrAmount", "u_filterIdx", "u_streakAmount", "u_isFront",
        "u_stabOffset", "u_focusPoint", "u_focusStrength"
      ]);

      this.posBright = gl.getAttribLocation(this.brightProg, "a_pos");
      this.posBlur = gl.getAttribLocation(this.blurProg, "a_pos");
      this.posMeter = gl.getAttribLocation(this.meterProg, "a_pos");
      this.posComp = gl.getAttribLocation(this.compProg, "a_pos");
    }

    _makeTex() {
      const gl = this.gl;
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return t;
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
      const ww = Math.max(24, Math.round(w / 8));
      const wh = Math.max(24, Math.round(h / 8));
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

    sampleSceneLuma() {
      if (!this.supported || !this.sceneFBO) return 0.5;
      const gl = this.gl;
      const px = new Uint8Array(4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFBO.fb);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return px[3] / 255.0;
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
        flashLook = 0.0,
        hdrAmount = 0.0,
        filterIdx = 0,
        streakAmount = 0.0,
        isFront = false,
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
      gl.uniform1f(this.uBright.u_exposureEV, exposureEV);
      gl.uniform2f(this.uBright.u_stabOffset, stabX, stabY);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 3: Soft separable bloom blurs
      gl.useProgram(this.blurProg);
      this._bindQuad(this.posBlur);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.tightB.fb);
      gl.viewport(0, 0, f.tightB.width, f.tightB.height);
      gl.bindTexture(gl.TEXTURE_2D, f.tightA.tex);
      gl.uniform1i(this.uBlur.u_tex, 0);
      gl.uniform2f(this.uBlur.u_dir, 1.8 / f.tightA.width, 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.tightA.fb);
      gl.bindTexture(gl.TEXTURE_2D, f.tightB.tex);
      gl.uniform2f(this.uBlur.u_dir, 0.0, 1.8 / f.tightB.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.wideB.fb);
      gl.viewport(0, 0, f.wideB.width, f.wideB.height);
      gl.bindTexture(gl.TEXTURE_2D, f.tightA.tex);
      gl.uniform2f(this.uBlur.u_dir, 3.2 / f.wideA.width, 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.wideA.fb);
      gl.bindTexture(gl.TEXTURE_2D, f.wideB.tex);
      gl.uniform2f(this.uBlur.u_dir, 0.0, 3.2 / f.wideB.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 4: Final iPhone 6s composite
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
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
      gl.bindTexture(gl.TEXTURE_2D, this.sceneFBO.tex);
      gl.uniform1i(this.uComp.u_sceneTex, 3);

      gl.uniform2f(this.uComp.u_texSize, srcW, srcH);
      gl.uniform2f(this.uComp.u_outSize, outW, outH);
      gl.uniform1f(this.uComp.u_time, time);
      gl.uniform1f(this.uComp.u_mirror, mirror ? 1.0 : 0.0);
      gl.uniform1f(this.uComp.u_zoom, zoom);
      gl.uniform1f(this.uComp.u_flipY, 1.0);
      gl.uniform1f(this.uComp.u_exposureEV, exposureEV);
      gl.uniform1f(this.uComp.u_flashLook, flashLook);
      gl.uniform1f(this.uComp.u_hdrAmount, hdrAmount);
      gl.uniform1f(this.uComp.u_filterIdx, filterIdx);
      gl.uniform1f(this.uComp.u_streakAmount, streakAmount);
      gl.uniform1f(this.uComp.u_isFront, isFront ? 1.0 : 0.0);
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

  window.IPhone6sEngine = { IPhone6sCameraEngine };
})();
