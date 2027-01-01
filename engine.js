/* AM Cam — Multi-Camera WebGL2 DSP Engine
 * 5 dedicated real-time camera pipelines with exact preview/still/video parity:
 *   0 = W170      (2008 Sony Cyber-shot DSC-W170 1/2.5" CCD: point-gated vertical smear, cyan-white halo, ghost flares, cool-teal shadows, dynamic night noise)
 *   1 = FXN R     (Earthy olive-khaki café rangefinder, FXN / FXN 2 sub-profiles)
 *   2 = GRD R     (5500K -8 moody street & night compact, butter-gold bulbs, ruby reds, crisp GR bite)
 *   3 = OFM R     (Classic SLR film, medium-high S-curve, subtle halation, warm-neutral mids, FXN / FXN 2)
 *   4 = iPhone 5c (2013 early-2010s 8MP iSight: milky lifted slate blacks ~0.045-0.068, gentle compressed-highlight S-curve,
 *                  warm-neutral WB with cream/amber highlight roll-off, zero CCD smear, soft wide low-opacity bloom, subtle low-chroma grain, zero sharpening)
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

  // Pass 1: Bright extraction for soft bloom / halation & ghost flares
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
    uniform float u_bloomThresh;
    uniform float u_bloomKnee;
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
      float threshold = u_bloomThresh;
      float knee = max(u_bloomKnee, 0.01);
      float soft = clamp((lum - threshold + knee) / (2.0 * knee), 0.0, 1.0);
      soft = soft * soft * knee;
      float contrib = max(soft, lum - threshold) / max(lum, 0.0001);
      outColor = vec4(min(c * contrib * 1.45, vec3(2.8)), lum);
    }
  `;

  // Pass 2: Compact Specular Point-Source Mask (1/4 res, W170 ONLY — cleared to 0 for all other cameras)
  const POINT_FRAG = `#version 300 es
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

    float lumaAt(vec2 suv) {
      vec3 c = texture(u_tex, mapUV(clamp(suv, 0.0, 1.0))).rgb * exp2(u_exposureEV * 0.85);
      return dot(c, vec3(0.2126, 0.7152, 0.0722));
    }

    void main() {
      vec2 sp = 1.25 / max(u_outSize, vec2(1.0));
      float center = (
        lumaAt(v_uv + vec2(-sp.x, -sp.y)) +
        lumaAt(v_uv + vec2( sp.x, -sp.y)) +
        lumaAt(v_uv + vec2(-sp.x,  sp.y)) +
        lumaAt(v_uv + vec2( sp.x,  sp.y))
      ) * 0.25;

      float isClipped = smoothstep(0.94, 0.99, center);
      if (isClipped < 0.005) {
        outColor = vec4(0.0);
        return;
      }

      float left1  = lumaAt(v_uv - vec2(0.045, 0.0));
      float right1 = lumaAt(v_uv + vec2(0.045, 0.0));
      float left2  = lumaAt(v_uv - vec2(0.085, 0.0));
      float right2 = lumaAt(v_uv + vec2(0.085, 0.0));
      float horizSurround = max((left1 + right1) * 0.5, (left2 + right2) * 0.5);
      float compactH = 1.0 - smoothstep(0.32, 0.62, horizSurround);

      float up = lumaAt(v_uv + vec2(0.0, 0.09));
      float dn = lumaAt(v_uv - vec2(0.0, 0.09));
      float compactV = 1.0 - smoothstep(0.45, 0.78, (up + dn) * 0.5);

      float peak = isClipped * compactH * compactV;
      outColor = vec4(vec3(peak), peak);
    }
  `;

  // Pass 3: Separable 5-tap Gaussian blur (1/4 & 1/8 res)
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

  // Pass 4: 1x1 GPU scene meter (tracks ambient brightness dynamically)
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

  // Pass 5: Final Composite — W170 + FXN R + GRD R + OFM R + iPhone 5c
  const COMPOSITE_FRAG = `#version 300 es
    precision mediump float;
    in vec2 v_uv;

    uniform sampler2D u_tex;
    uniform sampler2D u_bloomTex;
    uniform sampler2D u_wideBloomTex;
    uniform sampler2D u_pointTex;
    uniform sampler2D u_sceneTex;
    uniform sampler2D u_doubleTex;

    uniform vec2 u_texSize;
    uniform vec2 u_outSize;
    uniform float u_time;
    uniform float u_mirror;
    uniform float u_zoom;
    uniform float u_flipY;
    uniform float u_exposureEV;
    uniform float u_camIdx;        // 0=W170, 1=FXN R, 2=GRD R, 3=OFM R, 4=iPhone 5c
    uniform float u_smearAmount;   // 0.0..1.0 W170-only smear intensity (forced 0.0 otherwise)
    uniform float u_fxnProfile;    // 0 = FXN, 1 = FXN 2
    uniform float u_wbTemp;        // 2500..9500K
    uniform float u_wbTint;        // -10..+10
    uniform float u_lensOrb;       // 0..4
    uniform float u_frameBorder;   // 0/1
    uniform float u_rgbSplit;      // 0/1
    uniform float u_hasDouble;     // 0/1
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

    vec3 filmicCurve(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      vec3 mapped = (x * (a * x + b)) / (x * (c * x + d) + e);
      return clamp(mapped / 0.9055, 0.0, 1.0);
    }

    // Gentle early-2010s mobile sensor curve: compressed highlights + low-contrast S-curve (no HDR punch)
    vec3 iPhone5cCurve(vec3 x) {
      vec3 v = clamp(x, 0.0, 1.8);
      vec3 sh = max(v - 0.54, vec3(0.0));
      vec3 comp = min(v, vec3(0.54)) + (sh / (vec3(1.0) + sh * 0.95)) * 0.92;
      vec3 c = clamp(comp, 0.0, 0.96);
      vec3 s = c * c * (3.0 - 2.0 * c);
      return mix(c, s, 0.20);
    }

    vec3 applyWhiteBalance(vec3 c, float tempK, float tint) {
      float k = clamp((tempK - 5500.0) / 3500.0, -1.0, 1.2);
      float t = clamp(tint / 10.0, -1.0, 1.0);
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

    // Attenuated, tight (~1–3px wide) vertical CCD streak sampled from the compact point-source mask
    float sampleAttenuatedSmear(vec2 uv, float pxX) {
      float acc = 0.0;
      float wSum = 0.0;
      const int STEPS = 18;
      for (int i = -STEPS; i <= STEPS; i++) {
        float dy = float(i) * 0.024;
        float sy = uv.y + dy;
        if (sy < 0.0 || sy > 1.0) continue;
        float pC = texture(u_pointTex, vec2(uv.x, sy)).a;
        float pL = texture(u_pointTex, vec2(clamp(uv.x - pxX * 1.1, 0.0, 1.0), sy)).a;
        float pR = texture(u_pointTex, vec2(clamp(uv.x + pxX * 1.1, 0.0, 1.0), sy)).a;
        float pVal = pC * 0.62 + (pL + pR) * 0.19;
        float ady = abs(dy);
        float falloff = exp(-ady * 6.8) * (1.0 - smoothstep(0.18, 0.44, ady));
        acc += pVal * falloff;
        wSum += falloff;
      }
      return clamp(acc / max(wSum * 0.28, 0.001), 0.0, 1.0);
    }

    void main() {
      vec2 centerVec = v_uv - 0.5;
      float dist2 = dot(centerVec, centerVec);
      float edgeDist = length(centerVec);
      vec2 radialDir = (edgeDist > 0.0001) ? (centerVec / edgeDist) : vec2(0.0);

      float borderMask = 0.0;
      if (u_frameBorder > 0.5) {
        float bx = smoothstep(0.0, 0.002, min(v_uv.x, 1.0 - v_uv.x));
        float by = smoothstep(0.0, 0.002, min(v_uv.y, 1.0 - v_uv.y));
        float rim = (v_uv.x < 0.032 || v_uv.x > 0.968 || v_uv.y < 0.032 || v_uv.y > 0.968) ? 1.0 : 0.0;
        borderMask = rim * bx * by;
      }

      vec2 uv = mapUV(v_uv);
      float sceneLuma = texture(u_sceneTex, vec2(0.5)).a;
      float nightFactor = 1.0 - smoothstep(0.16, 0.52, sceneLuma);

      // Subtle lateral CA near outer edges (extra delicate for iPhone 5c)
      float caBase = (u_camIdx < 0.5) ? 1.05 : ((u_camIdx > 3.5) ? 0.28 : 0.48);
      if (u_lensOrb > 3.5) caBase = 2.6;
      if (u_rgbSplit > 0.5) caBase = max(caBase, 3.8);
      float caWeight = (u_rgbSplit > 0.5 || u_lensOrb > 3.5)
        ? (0.45 + edgeDist * 0.85)
        : smoothstep(0.20, 0.70, edgeDist);
      vec2 chOff = radialDir * (caBase * caWeight / max(u_zoom, 1.0)) / max(u_outSize, vec2(1.0));

      vec3 base;
      base.r = texture(u_tex, clamp(uv + chOff, 0.0, 1.0)).r;
      base.g = texture(u_tex, uv).g;
      base.b = texture(u_tex, clamp(uv - chOff, 0.0, 1.0)).b;

      vec2 px = 0.95 / max(u_texSize, vec2(1.0));
      vec3 soft = (
        texture(u_tex, clamp(uv + vec2( px.x,  px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(-px.x,  px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2( px.x, -px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(-px.x, -px.y), 0.0, 1.0)).rgb
      ) * 0.25;

      vec2 fDelta = v_uv - u_focusPoint;
      fDelta.x *= (u_outSize.x / max(u_outSize.y, 1.0));
      float inFocus = 1.0 - smoothstep(0.15, 0.62, length(fDelta));
      float outOfFocus = (1.0 - inFocus) * u_focusStrength;

      vec2 dpx = 2.0 / max(u_texSize, vec2(1.0));
      vec3 wideSoft = (
        texture(u_tex, clamp(uv + vec2( dpx.x, 0.0), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(-dpx.x, 0.0), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(0.0,  dpx.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(0.0, -dpx.y), 0.0, 1.0)).rgb
      ) * 0.25;

      float outerSoft = smoothstep(0.32, 0.72, edgeDist);
      vec3 col = mix(base, soft, outerSoft * 0.30);
      col = mix(col, wideSoft, outOfFocus * 0.34);

      if (u_hasDouble > 0.5) {
        vec3 prevShot = texture(u_doubleTex, vec2(v_uv.x, 1.0 - v_uv.y)).rgb;
        col = 1.0 - (1.0 - clamp(col * 0.86, 0.0, 1.0)) * (1.0 - clamp(prevShot * 0.72, 0.0, 1.0));
      }

      col *= exp2(u_exposureEV);
      col = applyWhiteBalance(col, u_wbTemp, u_wbTint);

      vec3 tightBloom = texture(u_bloomTex, v_uv).rgb;
      vec3 wideBloom = texture(u_wideBloomTex, v_uv).rgb;
      float grainScale = 0.020;
      float vigStrength = 0.24;

      if (u_camIdx < 0.5) {
        // ============================================================
        // 0: SONY CYBER-SHOT DSC-W170 (Restrained Point-Source Smear)
        // ============================================================
        float wSharp = 0.14 + smoothstep(1.15, 2.2, u_zoom) * 0.16;
        col += (base - soft) * wSharp * (1.0 - outerSoft * 0.75);

        vec3 cyanHalo = vec3(0.76, 0.94, 1.22);
        vec3 whiteCore = vec3(1.08, 1.05, 1.00);
        col += tightBloom * whiteCore * mix(0.28, 0.66, nightFactor);
        col += wideBloom * cyanHalo * mix(0.20, 0.56, nightFactor);

        vec2 ghostPos1 = mix(vec2(0.5), 1.0 - v_uv, 0.95);
        vec2 ghostPos2 = mix(vec2(0.5), 1.0 - v_uv, 0.52);
        float g1 = texture(u_pointTex, clamp(ghostPos1, 0.0, 1.0)).a;
        float g2 = texture(u_pointTex, clamp(ghostPos2, 0.0, 1.0)).a;
        float edgeGate = smoothstep(0.14, 0.44, edgeDist);
        vec3 flareCol = vec3(0.28, 0.60, 0.96) * g1 * edgeGate * 0.36
                      + vec3(0.42, 0.76, 0.90) * g2 * edgeGate * 0.26;
        col += flareCol * mix(0.12, 0.48, nightFactor);

        if (u_smearAmount > 0.01) {
          float pxX = 1.0 / max(u_outSize.x, 1.0);
          float streak = sampleAttenuatedSmear(v_uv, pxX);
          vec3 smearTint = vec3(0.95, 0.80, 0.98);
          float opacity = mix(0.08, 0.18, nightFactor) * u_smearAmount;
          col = mix(col, min(col + smearTint * 0.95, vec3(1.0)), streak * opacity);
        }

        float wl = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float skinMask = clamp((col.r - col.b) * 2.2, 0.0, 1.0)
          * smoothstep(0.16, 0.74, col.r)
          * (1.0 - smoothstep(0.32, 0.82, col.r - col.g));

        col = clamp((col - 0.022) * 1.15 + 0.014, 0.0, 1.0);
        col = mix(col, vec3(1.0), smoothstep(0.80, 0.97, wl) * 0.38);

        float wSw = 1.0 - smoothstep(0.04, 0.46, wl);
        float wHw = smoothstep(0.60, 0.94, wl);
        float wMw = clamp(1.0 - wSw - wHw, 0.0, 1.0);
        vec3 wShad = lumMatch(vec3(0.85, 1.01, 1.07));
        vec3 wMid = lumMatch(vec3(0.96, 1.00, 1.02));
        vec3 wHigh = lumMatch(vec3(1.02, 1.01, 0.99));
        col *= mix(vec3(1.0), wShad * wSw + wMid * wMw + wHigh * wHw, 0.60 * (1.0 - skinMask * 0.76));
        col *= mix(vec3(1.0), lumMatch(vec3(1.06, 1.00, 0.93)), skinMask * 0.40);

        float wRed = clamp((col.r - max(col.g, col.b)) * 2.8, 0.0, 1.0) * smoothstep(0.22, 0.80, col.r);
        float wSatL = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(vec3(wSatL), col, mix(0.84, 1.16, max(wRed, skinMask * 0.55)));

        vec3 wFloor = vec3(0.016, 0.021, 0.022);
        col = wFloor + col * (1.0 - wFloor);

        vec2 nUV = floor(v_uv * u_outSize * 0.78);
        float r1 = hash(nUV + fract(u_time * 21.37) * 183.1) - 0.5;
        float r2 = hash(nUV + vec2(41.7, 19.3) + fract(u_time * 13.71) * 127.9) - 0.5;
        float r3 = hash(nUV + vec2(87.2, 53.9) + fract(u_time * 9.13) * 97.3) - 0.5;
        float darkBoost = mix(1.0, 0.16, smoothstep(0.06, 0.72, wSatL));
        float lowLightGain = mix(0.020, 0.056, nightFactor);
        col += mix(vec3(r1), vec3(r1, r2, r3), 0.28) * lowLightGain * darkBoost;

        vigStrength = 0.26;
        grainScale = 0.0;

      } else if (u_camIdx < 1.5) {
        // 1: FXN R — Earthy olive-khaki café rangefinder
        float fxn2 = u_fxnProfile;
        col += (base - soft) * mix(0.22, 0.12, fxn2);
        col += tightBloom * vec3(1.06, 1.02, 0.90) * mix(0.18, 0.24, fxn2);
        col = mix(col, filmicCurve(col * mix(1.16, 1.06, fxn2)), mix(0.76, 0.56, fxn2));
        float fl = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float fSw = 1.0 - smoothstep(0.02, 0.44, fl);
        float fHw = smoothstep(0.56, 0.96, fl);
        vec3 fS = lumMatch(vec3(0.95, 1.05, 0.86));
        vec3 fM = lumMatch(vec3(1.04, 1.03, 0.88));
        vec3 fH = lumMatch(vec3(1.04, 1.01, 0.92));
        col *= mix(vec3(1.0), fS * fSw + fM * (1.0 - fSw - fHw) + fH * fHw, mix(0.68, 0.52, fxn2));
        float fGreen = clamp((col.g - max(col.r, col.b)) * 2.4, 0.0, 1.0);
        col = mix(col, col * vec3(0.84, 0.96, 0.92), fGreen * 0.58);
        col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, mix(0.84, 0.76, fxn2));
        vec3 fFloor = mix(vec3(0.018, 0.020, 0.014), vec3(0.032, 0.033, 0.026), fxn2);
        col = fFloor + col * (1.0 - fFloor);
        grainScale = mix(0.020, 0.016, fxn2);
        vigStrength = 0.24;

      } else if (u_camIdx < 2.5) {
        // 2: GRD R — 5500K -8 moody warm night/street compact
        col += (base - soft) * 0.34;
        col += tightBloom * vec3(1.22, 1.04, 0.66) * 0.46;
        col += wideBloom * vec3(1.18, 0.96, 0.54) * 0.32;
        float gRedDom = clamp((col.r - max(col.g, col.b)) * 2.5, 0.0, 1.0);
        float gRedMask = smoothstep(0.08, 0.68, col.r) * gRedDom;
        col = mix(col, filmicCurve(col * 1.18), 0.80);
        float gl = dot(col, vec3(0.2126, 0.7152, 0.0722));
        vec3 gS = lumMatch(vec3(1.02, 1.02, 0.82));
        vec3 gH = lumMatch(vec3(1.14, 1.04, 0.78));
        col *= mix(vec3(1.0), mix(gS, gH, smoothstep(0.08, 0.85, gl)), 0.64 * (1.0 - gRedMask * 0.55));
        col.r = clamp(col.r + gRedMask * 0.22, 0.0, 1.0);
        col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, mix(1.04, 1.24, gRedMask));
        vec3 gFloor = vec3(0.008, 0.008, 0.005);
        col = gFloor + col * (1.0 - gFloor);
        grainScale = 0.020;
        vigStrength = 0.28;

      } else if (u_camIdx < 3.5) {
        // 3: OFM R — Classic SLR film
        float fxn2 = u_fxnProfile;
        col += (base - soft) * mix(0.18, 0.08, fxn2);
        col += tightBloom * vec3(1.12, 0.96, 0.82) * mix(0.24, 0.20, fxn2);
        col += wideBloom * vec3(1.16, 0.86, 0.68) * mix(0.16, 0.12, fxn2);
        col = mix(col, filmicCurve(col * mix(1.12, 1.04, fxn2)), mix(0.76, 0.58, fxn2));
        float ol = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float oSw = 1.0 - smoothstep(0.03, 0.44, ol);
        float oHw = smoothstep(0.56, 0.96, ol);
        vec3 oS = lumMatch(vec3(0.92, 0.98, 1.08));
        vec3 oM = lumMatch(vec3(1.04, 1.01, 0.94));
        vec3 oH = lumMatch(vec3(1.04, 1.02, 0.96));
        col *= mix(vec3(1.0), oS * oSw + oM * (1.0 - oSw - oHw) + oH * oHw, mix(0.52, 0.42, fxn2));
        col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, mix(1.06, 0.96, fxn2));
        vec3 oFloor = mix(vec3(0.015, 0.016, 0.019), vec3(0.026, 0.025, 0.028), fxn2);
        col = oFloor + col * (1.0 - oFloor);
        grainScale = mix(0.020, 0.016, fxn2);
        vigStrength = 0.22;

      } else {
        // ============================================================
        // 4: iPHONE 5c (2013 8MP iSight — Zero Smear, Zero Sharpening)
        // Matched to reference frames: milky slate blacks (~0.044-0.068),
        // gentle compressed-highlight S-curve, warm cream/amber roll-off,
        // wide low-opacity halation, subtle low-chroma sensor grain.
        // ============================================================
        // Very light global optical softness + gentle outer-edge softening (ZERO edge-halo sharpening)
        vec2 cpx = (1.35 / max(u_zoom, 1.0)) / max(u_texSize, vec2(1.0));
        vec3 cEdgeSoft = (
          texture(u_tex, clamp(uv + vec2( cpx.x,  0.0), 0.0, 1.0)).rgb +
          texture(u_tex, clamp(uv + vec2(-cpx.x,  0.0), 0.0, 1.0)).rgb +
          texture(u_tex, clamp(uv + vec2( 0.0,  cpx.y), 0.0, 1.0)).rgb +
          texture(u_tex, clamp(uv + vec2( 0.0, -cpx.y), 0.0, 1.0)).rgb
        ) * 0.25;
        cEdgeSoft *= exp2(u_exposureEV);
        cEdgeSoft = applyWhiteBalance(cEdgeSoft, u_wbTemp, u_wbTint);
        float cSoftMix = clamp(0.18 + smoothstep(0.26, 0.72, edgeDist) * 0.40, 0.0, 0.58);
        col = mix(col, cEdgeSoft, cSoftMix);

        // Soft, wide low-opacity bloom / halation around TV screens, white countertops & LEDs
        col += tightBloom * vec3(1.04, 1.01, 0.94) * mix(0.13, 0.21, nightFactor);
        col += wideBloom  * vec3(1.06, 1.00, 0.90) * mix(0.15, 0.26, nightFactor);

        // Gentle early-2010s S-curve with smooth compressed highlights (no HDR punch, no clarity)
        col = mix(col, iPhone5cCurve(col * 1.03), 0.90);

        // Warm-neutral WB with subtle cream/amber highlight roll-off & faint cool-slate deep shadows
        float cL = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float cSw = 1.0 - smoothstep(0.04, 0.36, cL);
        float cHw = smoothstep(0.55, 0.92, cL);
        float cMw = clamp(1.0 - cSw - cHw, 0.0, 1.0);
        vec3 cShad = lumMatch(vec3(0.95, 0.99, 1.07));  // faint cool-slate tint in deep shadows
        vec3 cMid  = lumMatch(vec3(1.025, 1.005, 0.965)); // warm-neutral natural midtones
        vec3 cHigh = lumMatch(vec3(1.055, 1.015, 0.915)); // soft cream/amber highlight roll-off
        col *= mix(vec3(1.0), cShad * cSw + cMid * cMw + cHigh * cHw, mix(0.58, 0.72, nightFactor));

        // Natural restrained early-2010s saturation (soft roll-off avoids neon LED clipping)
        float cSatL = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float cSat = mix(1.02, 0.90, smoothstep(0.76, 0.96, cSatL));
        col = mix(vec3(cSatL), col, cSat);

        // Milky lifted black point (~0.044–0.068 in shadows) so dark wood, cables & indoor corners stay soft
        vec3 cFloor = vec3(0.044, 0.047, 0.056);
        col = cFloor + max(col, vec3(0.0)) * (1.0 - cFloor * 0.92);

        // Fine, low-chroma sensor grain (normalized pitch for live/2K still parity; barely visible in bright scenes)
        float refScale = 720.0 / max(u_outSize.y, 1.0);
        vec2 cGuv = floor(v_uv * u_outSize * refScale * 0.95);
        float cn1 = hash(cGuv + fract(u_time * 19.13) * 173.7) - 0.5;
        float cn2 = hash(cGuv + vec2(31.7, 57.1) + fract(u_time * 11.41) * 131.3) - 0.5;
        float cn3 = hash(cGuv + vec2(73.3, 19.9) + fract(u_time * 7.83) * 97.1) - 0.5;
        float cDarkMask = mix(0.94, 0.14, smoothstep(0.06, 0.72, cSatL));
        float cGain = mix(0.004, 0.024, nightFactor);
        col += mix(vec3(cn1), vec3(cn1, cn2, cn3), 0.14) * cGain * cDarkMask;

        vigStrength = 0.14;
        grainScale = 0.0;
      }

      if (u_lensOrb > 0.5 && u_lensOrb < 1.5) {
        col *= vec3(1.22, 0.84, 0.72);
        col += tightBloom * vec3(0.36, 0.08, 0.04);
      } else if (u_lensOrb >= 1.5 && u_lensOrb < 2.5) {
        col *= 0.84;
        vigStrength = max(vigStrength, 0.44);
      } else if (u_lensOrb >= 2.5 && u_lensOrb < 3.5) {
        vec3 starA = texture(u_bloomTex, clamp(v_uv + vec2(0.035, 0.035), 0.0, 1.0)).rgb;
        vec3 starB = texture(u_bloomTex, clamp(v_uv - vec2(0.035, 0.035), 0.0, 1.0)).rgb;
        vec3 starC = texture(u_bloomTex, clamp(v_uv + vec2(0.035, -0.035), 0.0, 1.0)).rgb;
        vec3 starD = texture(u_bloomTex, clamp(v_uv + vec2(-0.035, 0.035), 0.0, 1.0)).rgb;
        col += (starA + starB + starC + starD) * vec3(0.28, 0.16, 0.34);
      }

      if (grainScale > 0.001) {
        vec2 gUV = floor(v_uv * u_outSize * 0.9);
        float gn = hash(gUV + fract(u_time * 17.31) * 157.3) - 0.5;
        float gLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col += vec3(gn * grainScale * mix(0.88, 0.20, smoothstep(0.08, 0.82, gLum)));
      }

      float vig = 1.0 - smoothstep(0.24, 0.96, dist2 * 1.75) * vigStrength;
      col *= clamp(vig, 0.54, 1.0);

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
      const pointFs = compileShader(gl, gl.FRAGMENT_SHADER, POINT_FRAG);
      const blurFs = compileShader(gl, gl.FRAGMENT_SHADER, BLUR_FRAG);
      const meterFs = compileShader(gl, gl.FRAGMENT_SHADER, METER_FRAG);
      const compFs = compileShader(gl, gl.FRAGMENT_SHADER, COMPOSITE_FRAG);
      if (!vs || !brightFs || !pointFs || !blurFs || !meterFs || !compFs) {
        this.supported = false;
        return;
      }

      this.brightProg = linkProgram(gl, vs, brightFs);
      this.pointProg = linkProgram(gl, vs, pointFs);
      this.blurProg = linkProgram(gl, vs, blurFs);
      this.meterProg = linkProgram(gl, vs, meterFs);
      this.compProg = linkProgram(gl, vs, compFs);
      gl.deleteShader(vs);
      gl.deleteShader(brightFs);
      gl.deleteShader(pointFs);
      gl.deleteShader(blurFs);
      gl.deleteShader(meterFs);
      gl.deleteShader(compFs);
      if (!this.brightProg || !this.pointProg || !this.blurProg || !this.meterProg || !this.compProg) {
        this.supported = false;
        return;
      }

      this.quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

      this.sourceTex = this._makeTex();
      this.doubleTex = this._makeTex();
      gl.bindTexture(gl.TEXTURE_2D, this.doubleTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
      this.sceneFBO = createFBO(gl, 1, 1);

      this.uBright = this._cache(this.brightProg, [
        "u_tex", "u_texSize", "u_outSize", "u_mirror", "u_zoom", "u_flipY",
        "u_exposureEV", "u_bloomThresh", "u_bloomKnee", "u_stabOffset"
      ]);
      this.uPoint = this._cache(this.pointProg, [
        "u_tex", "u_texSize", "u_outSize", "u_mirror", "u_zoom", "u_flipY",
        "u_exposureEV", "u_stabOffset"
      ]);
      this.uBlur = this._cache(this.blurProg, ["u_tex", "u_dir"]);
      this.uMeter = this._cache(this.meterProg, ["u_tex"]);
      this.uComp = this._cache(this.compProg, [
        "u_tex", "u_bloomTex", "u_wideBloomTex", "u_pointTex", "u_sceneTex", "u_doubleTex",
        "u_texSize", "u_outSize", "u_time", "u_mirror", "u_zoom", "u_flipY",
        "u_exposureEV", "u_camIdx", "u_smearAmount", "u_fxnProfile", "u_wbTemp", "u_wbTint",
        "u_lensOrb", "u_frameBorder", "u_rgbSplit", "u_hasDouble",
        "u_stabOffset", "u_focusPoint", "u_focusStrength"
      ]);

      this.posBright = gl.getAttribLocation(this.brightProg, "a_pos");
      this.posPoint = gl.getAttribLocation(this.pointProg, "a_pos");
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
        wideB: createFBO(gl, ww, wh),
        point: createFBO(gl, bw, bh)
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
      if (!source) { this.hasDouble = false; return; }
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
        camIdx = 0,
        smearAmount = 0.65,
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

      // Hard-zero CCD smear for every camera except W170 (camIdx === 0)
      const isW170 = camIdx < 0.5;
      const is5c = camIdx > 3.5;
      const effectiveSmear = isW170 ? smearAmount : 0.0;
      const bloomThresh = is5c ? 0.64 : 0.70;
      const bloomKnee = is5c ? 0.26 : 0.18;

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
      // Pass 2: Bright extraction (softer threshold/knee for iPhone 5c wide halation)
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
      gl.uniform1f(this.uBright.u_bloomThresh, bloomThresh);
      gl.uniform1f(this.uBright.u_bloomKnee, bloomKnee);
      gl.uniform2f(this.uBright.u_stabOffset, stabX, stabY);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 3: W170 point-source mask — ALWAYS cleared to zero on non-W170 cameras (zero leftover artifacts)
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.point.fb);
      gl.viewport(0, 0, f.point.width, f.point.height);
      if (isW170 && effectiveSmear > 0.01) {
        gl.useProgram(this.pointProg);
        this._bindQuad(this.posPoint);
        gl.uniform1i(this.uPoint.u_tex, 0);
        gl.uniform2f(this.uPoint.u_texSize, srcW, srcH);
        gl.uniform2f(this.uPoint.u_outSize, outW, outH);
        gl.uniform1f(this.uPoint.u_mirror, mirror ? 1.0 : 0.0);
        gl.uniform1f(this.uPoint.u_zoom, zoom);
        gl.uniform1f(this.uPoint.u_flipY, 1.0);
        gl.uniform1f(this.uPoint.u_exposureEV, exposureEV);
        gl.uniform2f(this.uPoint.u_stabOffset, stabX, stabY);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      } else {
        gl.clearColor(0.0, 0.0, 0.0, 0.0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }

      // Pass 4: Separable bloom blurs (wider radius for iPhone 5c soft atmospheric halation)
      gl.useProgram(this.blurProg);
      this._bindQuad(this.posBlur);
      const wideStep = is5c ? 3.8 : 2.8;
      const tightStep = is5c ? 2.1 : 1.6;

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.tightB.fb);
      gl.viewport(0, 0, f.tightB.width, f.tightB.height);
      gl.bindTexture(gl.TEXTURE_2D, f.tightA.tex);
      gl.uniform1i(this.uBlur.u_tex, 0);
      gl.uniform2f(this.uBlur.u_dir, tightStep / f.tightA.width, 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.tightA.fb);
      gl.bindTexture(gl.TEXTURE_2D, f.tightB.tex);
      gl.uniform2f(this.uBlur.u_dir, 0.0, tightStep / f.tightB.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.wideB.fb);
      gl.viewport(0, 0, f.wideB.width, f.wideB.height);
      gl.bindTexture(gl.TEXTURE_2D, f.tightA.tex);
      gl.uniform2f(this.uBlur.u_dir, wideStep / f.wideA.width, 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.wideA.fb);
      gl.bindTexture(gl.TEXTURE_2D, f.wideB.tex);
      gl.uniform2f(this.uBlur.u_dir, 0.0, wideStep / f.wideB.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 5: Final composite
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
      gl.bindTexture(gl.TEXTURE_2D, f.point.tex);
      gl.uniform1i(this.uComp.u_pointTex, 3);

      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, this.sceneFBO.tex);
      gl.uniform1i(this.uComp.u_sceneTex, 4);

      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, this.doubleTex);
      gl.uniform1i(this.uComp.u_doubleTex, 5);

      gl.uniform2f(this.uComp.u_texSize, srcW, srcH);
      gl.uniform2f(this.uComp.u_outSize, outW, outH);
      gl.uniform1f(this.uComp.u_time, time);
      gl.uniform1f(this.uComp.u_mirror, mirror ? 1.0 : 0.0);
      gl.uniform1f(this.uComp.u_zoom, zoom);
      gl.uniform1f(this.uComp.u_flipY, 1.0);
      gl.uniform1f(this.uComp.u_exposureEV, exposureEV);
      gl.uniform1f(this.uComp.u_camIdx, camIdx);
      gl.uniform1f(this.uComp.u_smearAmount, effectiveSmear);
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
      if (this.sceneFBO) {
        gl.deleteTexture(this.sceneFBO.tex);
        gl.deleteFramebuffer(this.sceneFBO.fb);
        this.sceneFBO = null;
      }
      if (this.sourceTex) gl.deleteTexture(this.sourceTex);
      if (this.doubleTex) gl.deleteTexture(this.doubleTex);
      if (this.quadBuf) gl.deleteBuffer(this.quadBuf);
      if (this.brightProg) gl.deleteProgram(this.brightProg);
      if (this.pointProg) gl.deleteProgram(this.pointProg);
      if (this.blurProg) gl.deleteProgram(this.blurProg);
      if (this.meterProg) gl.deleteProgram(this.meterProg);
      if (this.compProg) gl.deleteProgram(this.compProg);
      this.supported = false;
    }
  }

  window.Camera01Engine = { SignatureCameraEngine };
})();
