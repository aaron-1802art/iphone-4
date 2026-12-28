/* AM Cam — Unified WebGL2 Multi-Camera DSP Engine
 * 10 real-time camera pipelines:
 *   0 = OFM R      (Classic SLR film, halation, warm-neutral mids, cool shadow separation, FXN / FXN 2)
 *   1 = FXN R      (Rangefinder color profile, crisp micro-contrast, full Kelvin/tint WB, FXN / FXN 2)
 *   2 = GRD R      (Street compact digital, punchy local contrast, tight shadows, crisp sharpening, cool-slate cast)
 *   3 = DQS        (Disposable snapshot, mild barrel distortion, green/amber cast, heavier grain, soft vignette)
 *   4 = Slide P    (Reversal slide film, saturated primaries, lifted clean whites, dense blacks, border option)
 *   5 = V FunS     (Playful warm compact video stock, soft bloom, lively contrast, organic grain)
 *   6 = V Classic  (Vintage camcorder, creamy highlight roll-off, warm tape palette, soft edge falloff)
 *   7 = VHS        (Magnetic tape video, subtle scanlines, horizontal chroma bleed, tracking noise)
 *   8 = Original   (Clean sensor photo with real WB/EV/ratio control)
 *   9 = Original V (Clean sensor video with real WB/EV/ratio control)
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

  // Pass 1: Bright extraction for optical halation & bloom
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
      c *= exp2(u_exposureEV * 0.75);
      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float threshold = 0.60;
      float knee = 0.24;
      float soft = clamp((lum - threshold + knee) / (2.0 * knee), 0.0, 1.0);
      soft = soft * soft * knee;
      float contrib = max(soft, lum - threshold) / max(lum, 0.0001);
      outColor = vec4(min(c * contrib * 1.4, vec3(2.5)), lum);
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

  // Pass 3: Main Multi-Camera DSP Composite
  const COMPOSITE_FRAG = `#version 300 es
    precision mediump float;
    in vec2 v_uv;

    uniform sampler2D u_tex;
    uniform sampler2D u_bloomTex;
    uniform sampler2D u_wideBloomTex;
    uniform sampler2D u_doubleTex;

    uniform vec2 u_texSize;
    uniform vec2 u_outSize;
    uniform float u_time;
    uniform float u_mirror;
    uniform float u_zoom;
    uniform float u_flipY;
    uniform float u_exposureEV;    // total EV offset (spot EV + EV pill)
    uniform float u_camIdx;        // 0..9
    uniform float u_fxnProfile;    // 0 = FXN, 1 = FXN 2 (smoother, lower contrast)
    uniform float u_wbTemp;        // 2500..9500 K (5500 = neutral)
    uniform float u_wbTint;        // -10..+10 (0 = neutral)
    uniform float u_lensOrb;       // 0=off, 1=red warm, 2=ND vig, 3=star glow, 4=prism CA
    uniform float u_frameBorder;   // 0=off, 1=subtle slide/film border
    uniform float u_rgbSplit;      // 0=off, 1=RGB quick prism shift
    uniform float u_hasDouble;     // 0=off, 1=blend double-exposure shot 1
    uniform vec2 u_stabOffset;
    uniform vec2 u_focusPoint;
    uniform float u_focusStrength;

    out vec4 outColor;

    float hash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    vec3 filmicCurve(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      vec3 mapped = (x * (a * x + b)) / (x * (c * x + d) + e);
      return clamp(mapped / 0.9055, 0.0, 1.0);
    }

    vec3 lumMatch(vec3 tint) {
      float tl = max(dot(tint, vec3(0.2126, 0.7152, 0.0722)), 0.001);
      return tint / tl;
    }

    // Physical-feeling Kelvin & Tint balance (5500K / 0 tint = identity; negative tint shifts warm-olive/green)
    vec3 applyWhiteBalance(vec3 c, float tempK, float tint) {
      float k = clamp((tempK - 5500.0) / 3500.0, -1.0, 1.2);
      float t = clamp(tint / 10.0, -1.0, 1.0);
      // Negative tint (-8 on GRD R reference) pushes toward lush warm olive-green; positive pushes magenta
      vec3 gains = vec3(
        1.0 + k * 0.24 + max(0.0, t) * 0.08 - max(0.0, -t) * 0.03,
        1.0 - t * 0.14,
        1.0 - k * 0.24 + t * 0.10
      );
      return max(c * lumMatch(clamp(gains, 0.62, 1.48)), vec3(0.0));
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

    void main() {
      vec2 centerVec = v_uv - 0.5;
      float dist2 = dot(centerVec, centerVec);
      float edgeDist = length(centerVec);

      // Mild barrel lens distortion for DQS disposable snapshot
      vec2 sampleScreenUV = v_uv;
      if (u_camIdx > 2.5 && u_camIdx < 3.5) {
        float k1 = 0.095;
        sampleScreenUV = 0.5 + centerVec * (1.0 + k1 * dist2);
      }

      // Frame border mask (optional crisp white reversal / 35mm frame)
      float borderMask = 0.0;
      if (u_frameBorder > 0.5) {
        float bx = smoothstep(0.0, 0.002, min(v_uv.x, 1.0 - v_uv.x));
        float by = smoothstep(0.0, 0.002, min(v_uv.y, 1.0 - v_uv.y));
        float rim = (v_uv.x < 0.032 || v_uv.x > 0.968 || v_uv.y < 0.032 || v_uv.y > 0.968) ? 1.0 : 0.0;
        borderMask = rim * bx * by;
      }

      vec2 uv = mapUV(clamp(sampleScreenUV, 0.0, 1.0));
      vec2 radialDir = (edgeDist > 0.0001) ? (centerVec / edgeDist) : vec2(0.0);

      // Subtle radial CA + optional Prism/RGB orb boost
      float caBase = (u_camIdx > 7.5) ? 0.12 : 0.48;
      if (u_lensOrb > 3.5) caBase = 2.6;
      if (u_rgbSplit > 0.5) caBase = max(caBase, 3.8);
      float caWeight = (u_rgbSplit > 0.5 || u_lensOrb > 3.5) ? (0.45 + edgeDist * 0.85) : smoothstep(0.10, 0.72, edgeDist);
      vec2 chOff = radialDir * (caBase * caWeight / max(u_zoom, 1.0)) / max(u_outSize, vec2(1.0));

      // VHS horizontal chroma bleed override
      vec2 vhsChroma = vec2(0.0);
      if (u_camIdx > 6.5 && u_camIdx < 7.5) {
        float trackWobble = sin(v_uv.y * 42.0 + u_time * 9.0) * 0.0014;
        uv.x = clamp(uv.x + trackWobble, 0.0, 1.0);
        vhsChroma = vec2(3.2 / max(u_outSize.x, 1.0), 0.0);
      }

      vec3 base;
      base.r = texture(u_tex, clamp(uv + chOff + vhsChroma, 0.0, 1.0)).r;
      base.g = texture(u_tex, uv).g;
      base.b = texture(u_tex, clamp(uv - chOff - vhsChroma, 0.0, 1.0)).b;

      // Optical soft sample for sharpening / focus rack
      vec2 px = 0.85 / max(u_texSize, vec2(1.0));
      vec3 soft = (
        texture(u_tex, clamp(uv + vec2( px.x,  px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(-px.x,  px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2( px.x, -px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(-px.x, -px.y), 0.0, 1.0)).rgb
      ) * 0.25;

      // Selective focus falloff
      vec2 fDelta = v_uv - u_focusPoint;
      fDelta.x *= (u_outSize.x / max(u_outSize.y, 1.0));
      float inFocus = 1.0 - smoothstep(0.15, 0.62, length(fDelta));
      float outOfFocus = (1.0 - inFocus) * u_focusStrength;

      vec2 dpx = 2.1 / max(u_texSize, vec2(1.0));
      vec3 wideSoft = (
        texture(u_tex, clamp(uv + vec2( dpx.x, 0.0), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(-dpx.x, 0.0), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(0.0,  dpx.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(0.0, -dpx.y), 0.0, 1.0)).rgb
      ) * 0.25;

      vec3 col = mix(base, wideSoft, outOfFocus * 0.34);

      // Blend Double Exposure shot 1 if active
      if (u_hasDouble > 0.5) {
        vec3 prevShot = texture(u_doubleTex, vec2(v_uv.x, 1.0 - v_uv.y)).rgb;
        col = 1.0 - (1.0 - clamp(col * 0.85, 0.0, 1.0)) * (1.0 - clamp(prevShot * 0.72, 0.0, 1.0));
      }

      // Apply live EV + Kelvin/Tint White Balance
      col *= exp2(u_exposureEV);
      col = applyWhiteBalance(col, u_wbTemp, u_wbTint);

      vec3 tightBloom = texture(u_bloomTex, v_uv).rgb;
      vec3 wideBloom = texture(u_wideBloomTex, v_uv).rgb;
      float grainScale = 0.014;
      float vigStrength = 0.16;
      float sharpAmt = smoothstep(1.15, 2.2, u_zoom) * 0.22 + inFocus * u_focusStrength * 0.18;

      // -------------------------------------------------------------
      // Per-Camera DSP Profiles (0..9)
      // -------------------------------------------------------------
      if (u_camIdx < 0.5) {
        // 0: OFM R — Classic SLR film (medium-high S-curve, subtle halation, warm-neutral mids, cool shadow separation)
        float fxn2 = u_fxnProfile;
        sharpAmt += mix(0.18, 0.08, fxn2);
        col += (base - soft) * sharpAmt;
        // Subtle film halation on highlights
        col += tightBloom * vec3(1.12, 0.96, 0.82) * mix(0.24, 0.20, fxn2);
        col += wideBloom * vec3(1.16, 0.86, 0.68) * mix(0.16, 0.12, fxn2);
        float cAmt = mix(0.76, 0.58, fxn2);
        float push = mix(1.12, 1.04, fxn2);
        col = mix(col, filmicCurve(col * push), cAmt);
        float ol = dot(col, vec3(0.2126, 0.7152, 0.0722));
        vec3 oS = lumMatch(vec3(0.92, 0.98, 1.08));
        vec3 oM = lumMatch(vec3(1.04, 1.01, 0.94));
        vec3 oH = lumMatch(vec3(1.04, 1.02, 0.96));
        float sw = 1.0 - smoothstep(0.03, 0.44, ol);
        float hw = smoothstep(0.56, 0.96, ol);
        col *= mix(vec3(1.0), oS * sw + oM * (1.0 - sw - hw) + oH * hw, mix(0.52, 0.42, fxn2));
        float oSat = mix(1.06, 0.96, fxn2);
        col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, oSat);
        vec3 oFloor = mix(vec3(0.015, 0.016, 0.019), vec3(0.026, 0.025, 0.028), fxn2);
        col = oFloor + col * (1.0 - oFloor);
        grainScale = mix(0.020, 0.016, fxn2);
        vigStrength = 0.22;

      } else if (u_camIdx < 1.5) {
        // 1: FXN R — Exact @jayel.mnop earthy olive-khaki café rangefinder collage
        // Mossy-olive dark walls, muted forest-sage greens, warm oatmeal/bone-white highlights, toasted cedar woods
        float fxn2 = u_fxnProfile;
        sharpAmt += mix(0.22, 0.12, fxn2);
        col += (base - soft) * sharpAmt;
        // Soft creamy halation around café bulbs & iced-milk whites
        col += tightBloom * vec3(1.06, 1.02, 0.90) * mix(0.18, 0.24, fxn2);
        col += wideBloom * vec3(1.04, 0.98, 0.84) * 0.12;

        // Filmic curve (FXN = punchier café depth; FXN 2 = smoother softer roll-off)
        col = mix(col, filmicCurve(col * mix(1.16, 1.06, fxn2)), mix(0.76, 0.56, fxn2));

        // 3-way olive-khaki shadows / earthy oatmeal mids / creamy bone-white highlights
        float fl = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float fSw = 1.0 - smoothstep(0.02, 0.44, fl);
        float fHw = smoothstep(0.56, 0.96, fl);
        float fMw = clamp(1.0 - fSw - fHw, 0.0, 1.0);
        vec3 fS = lumMatch(vec3(0.95, 1.05, 0.86)); // deep mossy-olive charcoal walls
        vec3 fM = lumMatch(vec3(1.04, 1.03, 0.88)); // warm earthy oatmeal/khaki mids
        vec3 fH = lumMatch(vec3(1.04, 1.01, 0.92)); // creamy bone-white highlights
        col *= mix(vec3(1.0), fS * fSw + fM * fMw + fH * fHw, mix(0.68, 0.52, fxn2));

        // Mute neon greens into rich café forest-sage cups/plants; enrich toasted woods
        float fGreen = clamp((col.g - max(col.r, col.b)) * 2.4, 0.0, 1.0);
        col = mix(col, col * vec3(0.84, 0.96, 0.92), fGreen * 0.58);
        float fWarm = clamp((col.r - col.b) * 2.2, 0.0, 1.0) * smoothstep(0.08, 0.58, col.r);
        col *= mix(vec3(1.0), vec3(1.08, 0.98, 0.88), fWarm * 0.42);

        // Restrained editorial saturation (classic Dazz FXN R look — ~0.82)
        float fSatL = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(vec3(fSatL), col, mix(0.84, 0.76, fxn2));

        // Velvety dark-olive matte toe
        vec3 fFloor = mix(vec3(0.018, 0.020, 0.014), vec3(0.032, 0.033, 0.026), fxn2);
        col = fFloor + col * (1.0 - fFloor);
        col = clamp(col, 0.0, 1.0);
        col = mix(col, smoothstep(0.0, 1.0, col), mix(0.16, 0.08, fxn2));
        grainScale = mix(0.020, 0.016, fxn2);
        vigStrength = 0.24;

      } else if (u_camIdx < 2.5) {
        // 2: GRD R — Exact 5500K -8 reference collage (cabin lights, glowing windows, ruby-red bar)
        // Deep espresso-olive night blacks, butter-gold bulb bloom, rich velvety ruby reds, crisp GR sharpness
        sharpAmt += 0.34;
        col += (base - soft) * sharpAmt;

        // Luminous warm champagne-gold halation around glowing bulbs, fairy lights & windows
        col += tightBloom * vec3(1.22, 1.04, 0.66) * 0.48;
        col += wideBloom * vec3(1.18, 0.96, 0.54) * 0.34;

        // Deep rich red velvet protection (Santa, red bar interior, wreath, doors)
        float gRedDom = clamp((col.r - max(col.g, col.b)) * 2.5, 0.0, 1.0);
        float gRedMask = smoothstep(0.08, 0.68, col.r) * gRedDom;

        // High-density moody S-curve (sparkles pop cleanly against pitch-dark shadows)
        col = mix(col, filmicCurve(col * 1.18), 0.80);
        col = clamp(col, 0.0, 1.0);
        col = mix(col, smoothstep(0.0, 1.0, col), 0.22);

        float gl = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float gSw = 1.0 - smoothstep(0.02, 0.40, gl);
        float gHw = smoothstep(0.50, 0.94, gl);
        float gMw = clamp(1.0 - gSw - gHw, 0.0, 1.0);
        vec3 gS = lumMatch(vec3(1.02, 1.02, 0.82)); // deep warm espresso-olive shadows
        vec3 gM = lumMatch(vec3(1.08, 1.01, 0.80)); // warm wood/brass midtones
        vec3 gH = lumMatch(vec3(1.14, 1.04, 0.78)); // glowing butter-gold window highlights
        col *= mix(vec3(1.0), gS * gSw + gM * gMw + gH * gHw, 0.66 * (1.0 - gRedMask * 0.55));

        // Velvety ruby-crimson pop on reds (never neon orange)
        col.r = clamp(col.r + gRedMask * 0.22, 0.0, 1.0);
        col.g = max(0.0, col.g - gRedMask * 0.05);
        col.b = max(0.0, col.b - gRedMask * 0.04);

        float gSatL = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(vec3(gSatL), col, mix(1.04, 1.24, gRedMask));
        vec3 gFloor = vec3(0.008, 0.008, 0.005); // pitch-rich velvety night floor
        col = gFloor + col * (1.0 - gFloor);
        grainScale = 0.020;
        vigStrength = 0.28;

      } else if (u_camIdx < 3.5) {
        // 3: DQS — Disposable/toy snapshot (green/amber cast, soft corner falloff, heavier grain, mild barrel)
        col = mix(col, soft, 0.22);
        col += tightBloom * vec3(1.06, 1.08, 0.82) * 0.28;
        col = mix(col, filmicCurve(col * 1.08), 0.65);
        float dl = dot(col, vec3(0.2126, 0.7152, 0.0722));
        vec3 dS = lumMatch(vec3(0.90, 1.08, 0.88)); // classic disposable green shadows
        vec3 dH = lumMatch(vec3(1.10, 1.04, 0.84)); // warm amber highlights
        col *= mix(dS, dH, smoothstep(0.10, 0.82, dl));
        col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 1.04);
        vec3 dFloor = vec3(0.024, 0.032, 0.020);
        col = dFloor + col * (1.0 - dFloor);
        grainScale = 0.042;
        vigStrength = 0.36;

      } else if (u_camIdx < 4.5) {
        // 4: Slide P — Reversal slide film (saturated primaries, clean lifted whites, dense blacks)
        col += (base - soft) * (sharpAmt + 0.14);
        col += tightBloom * vec3(1.08, 1.04, 0.98) * 0.16;
        col = mix(col, filmicCurve(col * 1.22), 0.82);
        float sl = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(vec3(sl), col, 1.32);
        col = clamp(col, 0.0, 1.0);
        col = mix(col, smoothstep(0.0, 1.0, col), 0.24);
        col *= mix(vec3(0.96, 0.97, 1.04), vec3(1.04, 1.02, 0.98), smoothstep(0.15, 0.85, sl));
        grainScale = 0.014;
        vigStrength = 0.18;

      } else if (u_camIdx < 5.5) {
        // 5: V FunS — Warm playful compact video stock
        col += tightBloom * vec3(1.16, 1.02, 0.74) * 0.30;
        col = mix(col, filmicCurve(col * 1.14), 0.70);
        float vl = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col *= mix(lumMatch(vec3(1.04, 0.98, 0.88)), lumMatch(vec3(1.10, 1.04, 0.84)), smoothstep(0.1, 0.8, vl));
        col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 1.16);
        vec3 vfFloor = vec3(0.020, 0.016, 0.012);
        col = vfFloor + col * (1.0 - vfFloor);
        grainScale = 0.026;
        vigStrength = 0.22;

      } else if (u_camIdx < 6.5) {
        // 6: V Classic — Vintage camcorder video
        col = mix(col, soft, 0.14);
        col += tightBloom * vec3(1.14, 1.02, 0.82) * 0.32;
        col += wideBloom * vec3(1.12, 0.98, 0.74) * 0.20;
        col = mix(col, filmicCurve(col * 1.10), 0.70);
        float cl = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col *= mix(lumMatch(vec3(1.04, 0.96, 0.86)), lumMatch(vec3(1.08, 1.02, 0.90)), smoothstep(0.08, 0.82, cl));
        col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 1.08);
        vec3 vcFloor = vec3(0.022, 0.018, 0.015);
        col = vcFloor + col * (1.0 - vcFloor);
        grainScale = 0.024;
        vigStrength = 0.24;

      } else if (u_camIdx < 7.5) {
        // 7: VHS — Magnetic tape scanlines, chroma bleed, soft tracking noise
        col = mix(col, soft, 0.26);
        col += tightBloom * vec3(1.12, 0.98, 1.04) * 0.24;
        col = mix(col, filmicCurve(col * 1.08), 0.58);
        float scan = 0.93 + 0.07 * sin(v_uv.y * min(u_outSize.y, 480.0) * 3.14159);
        col *= scan;
        vec3 vhsFloor = vec3(0.040, 0.036, 0.048);
        col = vhsFloor + col * (1.0 - vhsFloor);
        float vl2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(vec3(vl2), col, 0.86);
        grainScale = 0.048;
        vigStrength = 0.26;

      } else {
        // 8 & 9: Original / Original V — Clean true sensor photo/video
        col += (base - soft) * sharpAmt;
        grainScale = 0.004;
        vigStrength = 0.04;
      }

      // -------------------------------------------------------------
      // Optical Lens / Filter Orbs (from Camera Dock Drawer)
      // -------------------------------------------------------------
      if (u_lensOrb > 0.5 && u_lensOrb < 1.5) {
        // 1: Red Warm cinema filter
        col *= vec3(1.22, 0.84, 0.72);
        col += tightBloom * vec3(0.36, 0.08, 0.04);
      } else if (u_lensOrb >= 1.5 && u_lensOrb < 2.5) {
        // 2: ND / Dark moody vignette
        col *= 0.84;
        vigStrength = max(vigStrength, 0.44);
      } else if (u_lensOrb >= 2.5 && u_lensOrb < 3.5) {
        // 3: Starburst / Dream Glow
        vec3 starA = texture(u_bloomTex, clamp(v_uv + vec2(0.035, 0.035), 0.0, 1.0)).rgb;
        vec3 starB = texture(u_bloomTex, clamp(v_uv - vec2(0.035, 0.035), 0.0, 1.0)).rgb;
        vec3 starC = texture(u_bloomTex, clamp(v_uv + vec2(0.035, -0.035), 0.0, 1.0)).rgb;
        vec3 starD = texture(u_bloomTex, clamp(v_uv + vec2(-0.035, 0.035), 0.0, 1.0)).rgb;
        col += (starA + starB + starC + starD) * vec3(0.28, 0.16, 0.34);
        col += wideBloom * vec3(0.34, 0.18, 0.38);
      }

      // Organic luminance grain
      vec2 gUV = floor(v_uv * u_outSize * 0.9);
      float n1 = hash(gUV + fract(u_time * 17.31) * 157.3) - 0.5;
      float n2 = hash(gUV * 1.37 + fract(u_time * 6.91) * 89.7 + 11.3) - 0.5;
      float gLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float gMask = mix(0.88, 0.20, smoothstep(0.08, 0.82, gLum));
      col += vec3((n1 * 0.65 + n2 * 0.35) * grainScale * gMask);

      // Optical corner vignette
      float vig = 1.0 - smoothstep(0.24, 0.96, dist2 * 1.75) * vigStrength;
      col *= clamp(vig, 0.52, 1.0);

      // Optional crisp off-white film/slide frame border
      if (borderMask > 0.01) {
        col = mix(col, vec3(0.95, 0.94, 0.91), borderMask);
      }

      outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `;

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error("AMCam shader compile failed:", gl.getShaderInfoLog(sh));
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
      console.error("AMCam program link failed:", gl.getProgramInfoLog(prog));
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
      this.hasDouble = false;
      if (this.supported) this._init();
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

      this.sourceTex = this._makeTex();
      this.doubleTex = this._makeTex();
      // Initialize doubleTex with 1x1 black so sampler is always valid
      gl.bindTexture(gl.TEXTURE_2D, this.doubleTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));

      this.uBright = this._cache(this.brightProg, ["u_tex", "u_texSize", "u_outSize", "u_mirror", "u_zoom", "u_flipY", "u_exposureEV"]);
      this.uBlur = this._cache(this.blurProg, ["u_tex", "u_dir"]);
      this.uComp = this._cache(this.compProg, [
        "u_tex", "u_bloomTex", "u_wideBloomTex", "u_doubleTex",
        "u_texSize", "u_outSize", "u_time", "u_mirror", "u_zoom", "u_flipY",
        "u_exposureEV", "u_camIdx", "u_fxnProfile", "u_wbTemp", "u_wbTint",
        "u_lensOrb", "u_frameBorder", "u_rgbSplit", "u_hasDouble",
        "u_stabOffset", "u_focusPoint", "u_focusStrength"
      ]);

      this.posBright = gl.getAttribLocation(this.brightProg, "a_pos");
      this.posBlur = gl.getAttribLocation(this.blurProg, "a_pos");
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

    setDoubleExposureSource(source) {
      if (!this.supported) return;
      const gl = this.gl;
      if (!source) {
        this.hasDouble = false;
        return;
      }
      gl.bindTexture(gl.TEXTURE_2D, this.doubleTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      this.hasDouble = true;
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
        camIdx = 1,
        fxnProfile = 1,
        wbTemp = 5500,
        wbTint = 0,
        lensOrb = 0,
        frameBorder = false,
        rgbSplit = false,
        stabX = 0,
        stabY = 0,
        focusX = 0.5,
        focusY = 0.5,
        focusStrength = 0
      } = opts;

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.sourceTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

      const f = this.fbos;
      // Bright extract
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
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Tight bloom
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

      // Wide bloom
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.wideB.fb);
      gl.viewport(0, 0, f.wideB.width, f.wideB.height);
      gl.bindTexture(gl.TEXTURE_2D, f.tightA.tex);
      gl.uniform2f(this.uBlur.u_dir, 2.4 / f.wideA.width, 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.wideA.fb);
      gl.bindTexture(gl.TEXTURE_2D, f.wideB.tex);
      gl.uniform2f(this.uBlur.u_dir, 0.0, 2.4 / f.wideB.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Final DSP composite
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
      gl.bindTexture(gl.TEXTURE_2D, this.doubleTex);
      gl.uniform1i(this.uComp.u_doubleTex, 3);

      gl.uniform2f(this.uComp.u_texSize, srcW, srcH);
      gl.uniform2f(this.uComp.u_outSize, outW, outH);
      gl.uniform1f(this.uComp.u_time, time);
      gl.uniform1f(this.uComp.u_mirror, mirror ? 1.0 : 0.0);
      gl.uniform1f(this.uComp.u_zoom, zoom);
      gl.uniform1f(this.uComp.u_flipY, 1.0);
      gl.uniform1f(this.uComp.u_exposureEV, exposureEV);
      gl.uniform1f(this.uComp.u_camIdx, camIdx);
      gl.uniform1f(this.uComp.u_fxnProfile, fxnProfile);
      gl.uniform1f(this.uComp.u_wbTemp, wbTemp);
      gl.uniform1f(this.uComp.u_wbTint, wbTint);
      gl.uniform1f(this.uComp.u_lensOrb, lensOrb);
      gl.uniform1f(this.uComp.u_frameBorder, frameBorder ? 1.0 : 0.0);
      gl.uniform1f(this.uComp.u_rgbSplit, rgbSplit ? 1.0 : 0.0);
      gl.uniform1f(this.uComp.u_hasDouble, this.hasDouble ? 1.0 : 0.0);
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
      if (this.sourceTex) gl.deleteTexture(this.sourceTex);
      if (this.doubleTex) gl.deleteTexture(this.doubleTex);
      if (this.quadBuf) gl.deleteBuffer(this.quadBuf);
      if (this.brightProg) gl.deleteProgram(this.brightProg);
      if (this.blurProg) gl.deleteProgram(this.blurProg);
      if (this.compProg) gl.deleteProgram(this.compProg);
      this.supported = false;
    }
  }

  window.Camera01Engine = { SignatureCameraEngine };
})();
