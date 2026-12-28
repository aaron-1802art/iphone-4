/* CAMERA 01 — Early-2000s CCD Camcorder Engine (@STESHANDER reference look)
 * Signature visual traits:
 *   1. Razor-thin full-height VERTICAL CCD interline-transfer smear beams from bright lights
 *      (pale cream/amber on medium lamps, luminous magenta-violet-pink-white on intense lamps)
 *   2. Deep warm espresso-umber-charcoal shadows (never washed grey or blue-purple)
 *   3. Rich nostalgic golden-amber midtones & glowing cream-white highlights
 *   4. Electric vivid reds (taillights/shop windows) & lush golden-amber halation bloom
 *   5. Authentic camcorder optical softness, fine luminance grain, responsive -2..+2 EV exposure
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

  // Pass 1: Cover-crop + bright extraction (feeds both golden bloom AND vertical CCD smear)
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

      // Apply user EV so turning exposure down also reduces bloom/smear naturally
      c *= exp2(u_exposureEV * 0.85);

      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float threshold = 0.58;
      float knee = 0.22;
      float soft = clamp((lum - threshold + knee) / (2.0 * knee), 0.0, 1.0);
      soft = soft * soft * knee;
      float contrib = max(soft, lum - threshold) / max(lum, 0.0001);
      outColor = vec4(min(c * contrib * 1.45, vec3(2.8)), lum);
    }
  `;

  // Pass 2 & 3: Separable 9-tap Gaussian blur (1/4 and 1/8 res) for lush golden halation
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

  // Pass 4: Interline-transfer CCD vertical smear collector (smearW x 1 strip)
  // Samples each column vertically straight from the real camera texture so razor-thin
  // vertical light beams lock pixel-for-pixel onto streetlamps, headlights & bright bulbs.
  const SMEAR_FRAG = `#version 300 es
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
      float evMult = exp2(u_exposureEV * 0.80);
      float energy = 0.0;
      vec3 tintAcc = vec3(0.0);
      float tintW = 0.0001;

      const int SAMPLES = 36;
      for (int i = 0; i < SAMPLES; i++) {
        float y = (float(i) + 0.5) / float(SAMPLES);
        vec2 uv = mapUV(vec2(v_uv.x, y));
        vec3 s = texture(u_tex, uv).rgb * evMult;
        float lum = dot(s, vec3(0.2126, 0.7152, 0.0722));
        // STRICT threshold: only genuinely clipped specular bulbs (streetlamps/headlights),
        // never screen text, UI icons, or bright room edges.
        float clipped = smoothstep(0.95, 1.08, lum);
        float contrib = clipped * clipped;
        energy += contrib;
        tintAcc += s * contrib;
        tintW += contrib;
      }

      energy /= float(SAMPLES);
      // Smooth non-linear curve suppresses scattered tiny bright pixels & keeps only real lamp columns
      float smearIntensity = clamp(pow(energy * 3.6, 1.45), 0.0, 0.85);
      vec3 avgTint = tintAcc / tintW;
      outColor = vec4(avgTint, smearIntensity);
    }
  `;

  // Pass 5: GPU-only 16-tap scene meter (1x1 output, zero CPU stall)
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

  // Pass 6: Final warm vintage CCD camcorder composite
  const SIGNATURE_FRAG = `#version 300 es
    precision mediump float;
    in vec2 v_uv;

    uniform sampler2D u_tex;
    uniform sampler2D u_bloomTex;
    uniform sampler2D u_wideBloomTex;
    uniform sampler2D u_smearTex;
    uniform sampler2D u_sceneTex;

    uniform vec2 u_texSize;
    uniform vec2 u_outSize;
    uniform float u_time;
    uniform float u_mirror;
    uniform float u_zoom;
    uniform float u_flipY;
    uniform float u_exposureEV;
    uniform float u_nightBoost;    // 0.0 = off, 0.5 = auto low-light assist, 1.0 = night mode on
    uniform float u_styleIdx;      // 0 = CCD Signature, 1 = Warm Amber, 2 = Clean Natural
    uniform float u_filterIdx;     // 0 = Off, 1 = Mono, 2 = Cool Dusk, 3 = Faded Film, 4 = Vista Teal Cinema
    uniform float u_camIdx;        // 0=D classic, 1=GRD R, 2=S 67, 3=HOGA, 4=NT16, 5=FXN R, 6=FQS R, 7=CCD R, 8=CT2F
    uniform vec2 u_stabOffset;
    uniform vec2 u_focusPoint;     // normalized (0..1) tapped focus point in screen UV
    uniform float u_focusStrength; // 0 = full frame natural, 1 = selective focus on tapped region

    out vec4 outColor;

    float hash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    vec2 mapUV(vec2 uv) {
      float texA = u_texSize.x / max(u_texSize.y, 1.0);
      float outA = u_outSize.x / max(u_outSize.y, 1.0);
      // Slight 1.04x overscan only when micro-stabilization offset is active
      float stabZoom = (abs(u_stabOffset.x) + abs(u_stabOffset.y) > 0.0001) ? 1.045 : 1.0;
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

    // Creamy filmic highlight roll-off (matches glowing yellow-cream tree & streetlamps)
    // Balanced filmic highlight roll-off (normalized so whites stay crisp & creamy instead of dull 0.80 grey)
    vec3 filmicCurve(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
      vec3 mapped = (x * (a * x + b)) / (x * (c * x + d) + e);
      // Normalized against white point 1.85 (0.9055) so bright whites stay crisp & balanced
      return clamp(mapped / 0.9055, 0.0, 1.0);
    }

    // Keep split-tone tinting luminance-neutral so tinting shadows/highlights doesn't crush blacks or dim whites
    vec3 lumMatch(vec3 tint) {
      float tl = max(dot(tint, vec3(0.2126, 0.7152, 0.0722)), 0.001);
      return tint / tl;
    }

    void main() {
      vec2 uv = mapUV(v_uv);
      vec2 centerVec = v_uv - 0.5;
      float dist2 = dot(centerVec, centerVec);

      vec4 scene = texture(u_sceneTex, vec2(0.5));
      float sceneLuma = scene.a;
      float nightFactor = 1.0 - smoothstep(0.16, 0.52, sceneLuma);

      // 1. Subtle early-2000s camcorder RGB chroma offset (very slight horizontal bleed)
      vec2 chOff = vec2(1.15 / max(u_outSize.x, 1.0), 0.0);
      // 1. Subtle radial optical chromatic aberration (near-zero in center, delicate fringe at outer edges)
      float edgeDist = length(centerVec);
      float caWeight = smoothstep(0.08, 0.72, edgeDist);
      vec2 radialDir = (edgeDist > 0.0001) ? (centerVec / edgeDist) : vec2(0.0);
      vec2 chOff = radialDir * (0.58 * caWeight / max(u_zoom, 1.0)) / max(u_outSize, vec2(1.0));
      vec3 base;
      base.r = texture(u_tex, clamp(uv + chOff * 0.9, 0.0, 1.0)).r;
      base.r = texture(u_tex, clamp(uv + chOff, 0.0, 1.0)).r;
      base.g = texture(u_tex, uv).g;
      base.b = texture(u_tex, clamp(uv - chOff * 0.9, 0.0, 1.0)).b;
      base.b = texture(u_tex, clamp(uv - chOff, 0.0, 1.0)).b;

      // 2. Optical focus system: tack-sharp at tapped focus point with gentle natural falloff away from it
      float zoomSharp = smoothstep(1.15, 2.2, u_zoom);
      vec2 px = 0.65 / max(u_texSize, vec2(1.0));
      vec3 soft = (
        texture(u_tex, clamp(uv + vec2( px.x,  px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(-px.x,  px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2( px.x, -px.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(-px.x, -px.y), 0.0, 1.0)).rgb
      ) * 0.25;

      // Distance from tapped focus point (corrected slightly for vertical/horizontal aspect)
      vec2 fDelta = v_uv - u_focusPoint;
      fDelta.x *= (u_outSize.x / max(u_outSize.y, 1.0));
      float fDist = length(fDelta);
      float inFocus = 1.0 - smoothstep(0.14, 0.62, fDist);
      float outOfFocus = (1.0 - inFocus) * u_focusStrength;

      // Subtle wider optical defocus only outside the focus zone (never artificial cutout blur)
      vec2 dpx = 2.0 / max(u_texSize, vec2(1.0));
      vec3 wideSoft = (
        texture(u_tex, clamp(uv + vec2( dpx.x, 0.0), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(-dpx.x, 0.0), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(0.0,  dpx.y), 0.0, 1.0)).rgb +
        texture(u_tex, clamp(uv + vec2(0.0, -dpx.y), 0.0, 1.0)).rgb
      ) * 0.25;

      vec3 col = mix(base, soft, mix(0.12, 0.20, nightFactor) * (1.0 - zoomSharp * 0.65));
      col = mix(col, wideSoft, outOfFocus * 0.36);
      // Crisp micro-clarity boost directly on the focused subject (and when digitally zoomed)
      float clarify = zoomSharp * 0.28 + inFocus * u_focusStrength * 0.22;
      col += (base - soft) * clarify;

      // 3. Direct, clearly visible user exposure EV (-2.0 to +2.0 EV) + Night Mode low-light boost
      float evMult = exp2(u_exposureEV * 1.15);
      float nightGain = 1.0 + u_nightBoost * mix(0.08, 0.58, nightFactor);
      col *= evMult * nightGain;

      vec3 tightBloom = texture(u_bloomTex, v_uv).rgb;
      vec3 wideBloom = texture(u_wideBloomTex, v_uv).rgb;

      // Helper: apply optional quick post-filter (MONO / COOL / FADE) on any camera
      // Camera branches (u_camIdx 1..4) run cleanly with zero contamination from D classic defaults.

      // CAM 1 — GRD R (9031K -5 moody warm tungsten night cinema: media_1798432892209_c51aaa09.jpg)
      // Rich dark density, velvety red velvet couch pop, warm golden-amber food/bulbs/sparklers, crisp GR sharpness
      if (u_camIdx > 0.5 && u_camIdx < 1.5) {
        vec3 gc = col + (base - soft) * 0.24;
        // Moody dense exposure bias like GRD R -3.2 feel (bright lights & food still glow cleanly)
        gc *= 0.80;
        // 9031K warm golden-tungsten balance with subtle -5 tint
        gc *= vec3(1.18, 0.99, 0.72);
        // Glowing sparklers & warm café bulbs
        gc += tightBloom * vec3(1.22, 0.98, 0.60) * mix(0.28, 0.58, nightFactor);
        gc += wideBloom * vec3(1.16, 0.88, 0.44) * mix(0.18, 0.40, nightFactor);

        // Rich velvety crimson red pop (central perk sofa, terracotta, warm wood)
        float gRedDom = clamp((gc.r - max(gc.g, gc.b)) * 2.4, 0.0, 1.0);
        float gRedMask = smoothstep(0.08, 0.65, gc.r) * gRedDom;
        gc.r = clamp(gc.r + gRedMask * 0.22, 0.0, 1.2);
        gc.g = max(0.0, gc.g - gRedMask * 0.045);
        gc.b = max(0.0, gc.b - gRedMask * 0.05);

        // Silky high-density filmic curve
        gc = mix(gc, filmicCurve(gc * 1.18), 0.78);
        float gl = dot(gc, vec3(0.2126, 0.7152, 0.0722));
        vec3 gShad = lumMatch(vec3(1.08, 0.95, 0.76));
        vec3 gHigh = lumMatch(vec3(1.12, 1.01, 0.80));
        gc *= mix(gShad, gHigh, smoothstep(0.08, 0.78, gl));

        float gSatL = dot(gc, vec3(0.2126, 0.7152, 0.0722));
        gc = mix(vec3(gSatL), gc, mix(1.12, 1.28, gRedMask));
        vec3 gFloor = vec3(0.012, 0.008, 0.005);
        gc = gFloor + gc * (1.0 - gFloor);
        gc = mix(clamp(gc, 0.0, 1.0), smoothstep(0.0, 1.0, clamp(gc, 0.0, 1.0)), 0.14);

        vec2 ggUV = floor(v_uv * u_outSize);
        float gn = hash(ggUV + fract(u_time * 19.1) * 171.7) - 0.5;
        gc += vec3(gn * mix(0.012, 0.022, nightFactor) * mix(0.85, 0.18, smoothstep(0.1, 0.8, gSatL)));
        gc *= clamp(1.0 - smoothstep(0.26, 0.98, dist2 * 1.75) * 0.24, 0.72, 1.0);

        outColor = vec4(clamp(gc, 0.0, 1.0), 1.0);
        return;
      }

      // CAM 2 — S 67 (Classic retro medium-format daily life/food/still life: media_1798432874280_8a1a0b32.jpg top)
      // Clean airy creamy window highlights, warm espresso-brown/olive matte shadows, clear crisp texture
      if (u_camIdx >= 1.5 && u_camIdx < 2.5) {
        vec3 sc = col + (base - soft) * 0.16;
        sc += tightBloom * vec3(1.04, 1.02, 0.96) * 0.18;
        sc = mix(sc, filmicCurve(sc * 1.08), 0.68);

        float sl = dot(sc, vec3(0.2126, 0.7152, 0.0722));
        float sShad = 1.0 - smoothstep(0.04, 0.44, sl);
        float sHigh = smoothstep(0.56, 0.96, sl);
        float sMid = clamp(1.0 - sShad - sHigh, 0.0, 1.0);
        vec3 sTintS = lumMatch(vec3(1.04, 0.99, 0.90)); // neutral warm charcoal-brown
        vec3 sTintM = lumMatch(vec3(1.02, 1.01, 0.95)); // clean classic film mids
        vec3 sTintH = lumMatch(vec3(1.03, 1.02, 0.98)); // soft airy cream whites
        sc *= mix(vec3(1.0), sTintS * sShad + sTintM * sMid + sTintH * sHigh, 0.48);

        float sSatL = dot(sc, vec3(0.2126, 0.7152, 0.0722));
        sc = mix(vec3(sSatL), sc, 0.90);
        vec3 sFloor = vec3(0.022, 0.020, 0.017); // refined matte film toe
        sc = sFloor + sc * (1.0 - sFloor);
        sc = mix(clamp(sc, 0.0, 1.0), smoothstep(0.0, 1.0, clamp(sc, 0.0, 1.0)), 0.10);

        vec2 sgUV = floor(v_uv * u_outSize);
        float sn = hash(sgUV + fract(u_time * 15.7) * 141.3) - 0.5;
        sc += vec3(sn * 0.016 * mix(0.8, 0.22, smoothstep(0.1, 0.85, sSatL)));
        sc *= clamp(1.0 - smoothstep(0.28, 1.0, dist2 * 1.55) * 0.18, 0.78, 1.0);

        outColor = vec4(clamp(sc, 0.0, 1.0), 1.0);
        return;
      }

      // CAM 3 — HOGA (Holga evening/night/sunset/concert: media_1798432874280_8a1a0b32.jpg middle)
      // Deep moody espresso-olive darks, glowing warm filament bulb halation, classic soft toy vignette
      if (u_camIdx >= 2.5 && u_camIdx < 3.5) {
        vec2 hpx = 1.15 / max(u_texSize, vec2(1.0));
        vec3 hSoft = (
          texture(u_tex, clamp(uv + vec2( hpx.x,  hpx.y), 0.0, 1.0)).rgb +
          texture(u_tex, clamp(uv + vec2(-hpx.x,  hpx.y), 0.0, 1.0)).rgb +
          texture(u_tex, clamp(uv + vec2( hpx.x, -hpx.y), 0.0, 1.0)).rgb +
          texture(u_tex, clamp(uv + vec2(-hpx.x, -hpx.y), 0.0, 1.0)).rgb
        ) * 0.25;
        vec3 hc = mix(col, hSoft, mix(0.18, 0.34, clamp(dist2 * 2.2, 0.0, 1.0)));

        // Warm filament lamp glow & amber halation
        hc += tightBloom * vec3(1.20, 0.98, 0.62) * mix(0.32, 0.64, nightFactor);
        hc += wideBloom * vec3(1.16, 0.90, 0.48) * mix(0.22, 0.48, nightFactor);
        hc = mix(hc, filmicCurve(hc * 1.06), 0.74);

        float hl = dot(hc, vec3(0.2126, 0.7152, 0.0722));
        vec3 hShad = lumMatch(vec3(1.04, 1.00, 0.86));
        vec3 hHigh = lumMatch(vec3(1.12, 1.02, 0.80));
        hc *= mix(hShad, hHigh, smoothstep(0.08, 0.82, hl));

        float hSatL = dot(hc, vec3(0.2126, 0.7152, 0.0722));
        hc = mix(vec3(hSatL), hc, 0.84);
        vec3 hFloor = vec3(0.024, 0.021, 0.016);
        hc = hFloor + hc * (1.0 - hFloor);

        vec2 hgUV = floor(v_uv * u_outSize);
        float hn = hash(hgUV + fract(u_time * 13.3) * 129.1) - 0.5;
        hc += vec3(hn * mix(0.018, 0.030, nightFactor) * mix(0.9, 0.2, smoothstep(0.1, 0.85, hSatL)));
        // Signature gentle Holga toy-camera edge falloff
        hc *= clamp(1.0 - smoothstep(0.18, 0.92, dist2 * 1.95) * 0.42, 0.54, 1.0);

        outColor = vec4(clamp(hc, 0.0, 1.0), 1.0);
        return;
      }

      // CAM 4 — NT16 (Blue Hour: media_1798432874280_8a1a0b32.jpg bottom)
      // Strong light/shadow contrast, deep cool blue-green shadows, glowing warm peach/apricot florals & sunset highlights
      if (u_camIdx >= 3.5 && u_camIdx < 4.5) {
        vec3 nc = col;
        float nWarm = clamp((nc.r - nc.b * 0.9) * 2.5, 0.0, 1.0) * smoothstep(0.08, 0.35, nc.r);
        nc += tightBloom * vec3(1.14, 0.96, 0.72) * mix(0.22, 0.42, nightFactor);
        nc = mix(nc, filmicCurve(nc * 1.18), 0.78);

        float nl = dot(nc, vec3(0.2126, 0.7152, 0.0722));
        float nShad = 1.0 - smoothstep(0.04, 0.42, nl);
        float nHigh = smoothstep(0.50, 0.94, nl);
        float nMid = clamp(1.0 - nShad - nHigh, 0.0, 1.0);
        vec3 bShad = lumMatch(vec3(0.76, 0.96, 1.14)); // deep cool blue-green shadow
        vec3 bMid = lumMatch(vec3(0.92, 1.00, 1.04));
        vec3 bHigh = lumMatch(vec3(1.14, 1.01, 0.80)); // warm golden-peach sunlit florals
        nc *= mix(vec3(1.0), bShad * nShad + bMid * nMid + bHigh * nHigh, mix(0.68, 0.82, 1.0 - nWarm * 0.55));
        nc *= mix(vec3(1.0), lumMatch(vec3(1.16, 1.00, 0.76)), nWarm * 0.52);

        float nSatL = dot(nc, vec3(0.2126, 0.7152, 0.0722));
        nc = mix(vec3(nSatL), nc, mix(1.06, 1.24, nWarm));
        vec3 bFloor = vec3(0.008, 0.015, 0.018);
        nc = bFloor + nc * (1.0 - bFloor);
        nc = mix(clamp(nc, 0.0, 1.0), smoothstep(0.0, 1.0, clamp(nc, 0.0, 1.0)), 0.16);

        vec2 ngUV = floor(v_uv * u_outSize);
        float nn = hash(ngUV + fract(u_time * 17.9) * 161.3) - 0.5;
        nc += vec3(nn * 0.015 * mix(0.85, 0.2, smoothstep(0.1, 0.85, nSatL)));
        nc *= clamp(1.0 - smoothstep(0.24, 0.96, dist2 * 1.75) * 0.24, 0.72, 1.0);

        outColor = vec4(clamp(nc, 0.0, 1.0), 1.0);
        return;
      }

      // CAM 5 — FXN R (Universal Filter: media_1798432880314_23cb2bca.jpg top)
      // Cool crisp steel-blue / cyan-slate train tones, lifted matte charcoal blacks, clean natural skin
      if (u_camIdx >= 4.5 && u_camIdx < 5.5) {
        vec3 fc = col + (base - soft) * 0.20;
        float fSkin = clamp((fc.r - fc.b) * 2.2, 0.0, 1.0) * smoothstep(0.18, 0.70, fc.r) * (1.0 - smoothstep(0.35, 0.85, fc.r - fc.g));
        fc = mix(fc, filmicCurve(fc * 1.12), 0.72);

        float fl = dot(fc, vec3(0.2126, 0.7152, 0.0722));
        float fShad = 1.0 - smoothstep(0.04, 0.48, fl);
        float fHigh = smoothstep(0.56, 0.96, fl);
        float fMid = clamp(1.0 - fShad - fHigh, 0.0, 1.0);
        vec3 uShad = lumMatch(vec3(0.86, 0.95, 1.12)); // steel-blue slate shadows
        vec3 uMid = lumMatch(vec3(0.91, 0.99, 1.08));  // cool editorial mids
        vec3 uHigh = lumMatch(vec3(1.02, 1.02, 0.98)); // crisp neutral whites
        fc *= mix(vec3(1.0), uShad * fShad + uMid * fMid + uHigh * fHigh, 0.62 * (1.0 - fSkin * 0.72));

        float fSatL = dot(fc, vec3(0.2126, 0.7152, 0.0722));
        fc = mix(vec3(fSatL), fc, mix(0.84, 1.02, fSkin));
        vec3 uFloor = vec3(0.024, 0.026, 0.032); // clean matte charcoal black
        fc = uFloor + fc * (1.0 - uFloor);
        fc = mix(clamp(fc, 0.0, 1.0), smoothstep(0.0, 1.0, clamp(fc, 0.0, 1.0)), 0.14);

        vec2 fgUV = floor(v_uv * u_outSize);
        float fn = hash(fgUV + fract(u_time * 16.5) * 149.3) - 0.5;
        fc += vec3(fn * 0.014 * mix(0.8, 0.2, smoothstep(0.1, 0.85, fSatL)));
        fc *= clamp(1.0 - smoothstep(0.28, 1.0, dist2 * 1.55) * 0.16, 0.80, 1.0);

        outColor = vec4(clamp(fc, 0.0, 1.0), 1.0);
        return;
      }

      // CAM 6 — FQS R (Sunny Days 35mm disposable film: media_1798432880314_23cb2bca.jpg middle)
      // Signature Fuji sage-mint green midtones, creamy warm backlit sunlight, olive-brown film toe & grain
      if (u_camIdx >= 5.5 && u_camIdx < 6.5) {
        vec3 qc = col;
        qc += tightBloom * vec3(1.10, 1.06, 0.92) * 0.24;
        qc += wideBloom * vec3(1.06, 1.04, 0.86) * 0.16;
        qc = mix(qc, filmicCurve(qc * 1.10), 0.72);

        float ql = dot(qc, vec3(0.2126, 0.7152, 0.0722));
        float qShad = 1.0 - smoothstep(0.04, 0.44, ql);
        float qHigh = smoothstep(0.56, 0.96, ql);
        float qMid = clamp(1.0 - qShad - qHigh, 0.0, 1.0);
        vec3 qTintS = lumMatch(vec3(0.96, 1.02, 0.88)); // classic Fuji olive-brown shadows
        vec3 qTintM = lumMatch(vec3(0.90, 1.08, 0.96)); // unmistakable sage-mint midtones
        vec3 qTintH = lumMatch(vec3(1.08, 1.03, 0.90)); // warm creamy sunlit highlights
        qc *= mix(vec3(1.0), qTintS * qShad + qTintM * qMid + qTintH * qHigh, 0.58);

        float qSatL = dot(qc, vec3(0.2126, 0.7152, 0.0722));
        qc = mix(vec3(qSatL), qc, 0.94);
        vec3 qFloor = vec3(0.022, 0.024, 0.018);
        qc = qFloor + qc * (1.0 - qFloor);

        // Authentic 35mm disposable grain
        vec2 qgUV = floor(v_uv * u_outSize * 0.85);
        float qn = hash(qgUV + fract(u_time * 18.7) * 167.9) - 0.5;
        qc += vec3(qn * 0.026 * mix(0.88, 0.24, smoothstep(0.1, 0.85, qSatL)));
        qc *= clamp(1.0 - smoothstep(0.26, 0.98, dist2 * 1.65) * 0.20, 0.76, 1.0);

        outColor = vec4(clamp(qc, 0.0, 1.0), 1.0);
        return;
      }

      // CAM 7 — CCD R (Very CCD Vibes: media_1798432880314_23cb2bca.jpg bottom)
      // Built-in gentle skin smoothing, luminous cool milky-white skin effect, airy meadow greens & pale cyan sky
      if (u_camIdx >= 6.5 && u_camIdx < 7.5) {
        // Gentle edge-preserving skin smoothing inside mid-bright warm skin zones
        vec2 spx = 1.6 / max(u_texSize, vec2(1.0));
        vec3 sSmooth = (
          texture(u_tex, clamp(uv + vec2( spx.x,  0.0), 0.0, 1.0)).rgb +
          texture(u_tex, clamp(uv + vec2(-spx.x,  0.0), 0.0, 1.0)).rgb +
          texture(u_tex, clamp(uv + vec2( 0.0,  spx.y), 0.0, 1.0)).rgb +
          texture(u_tex, clamp(uv + vec2( 0.0, -spx.y), 0.0, 1.0)).rgb
        ) * 0.25;
        float diffL = abs(dot(col - sSmooth, vec3(0.333)));
        float edgeSafe = 1.0 - smoothstep(0.03, 0.14, diffL);
        float skinMask = clamp((col.r - col.b) * 2.0, 0.0, 1.0) * smoothstep(0.22, 0.82, col.r);
        vec3 cc = mix(col, sSmooth, edgeSafe * (0.35 + skinMask * 0.45));

        // Luminous cool milky-white skin & highlight lift
        cc += tightBloom * vec3(0.96, 1.02, 1.10) * 0.26;
        cc = mix(cc, filmicCurve(cc * 1.16), 0.62);
        cc *= mix(vec3(1.0), lumMatch(vec3(0.98, 1.02, 1.08)), skinMask * 0.48);

        float cl = dot(cc, vec3(0.2126, 0.7152, 0.0722));
        float cShad = 1.0 - smoothstep(0.04, 0.46, cl);
        float cHigh = smoothstep(0.54, 0.96, cl);
        float cMid = clamp(1.0 - cShad - cHigh, 0.0, 1.0);
        vec3 cTintS = lumMatch(vec3(0.86, 0.98, 1.06));
        vec3 cTintM = lumMatch(vec3(0.92, 1.04, 1.02));
        vec3 cTintH = lumMatch(vec3(0.99, 1.01, 1.06)); // airy cool white glow
        cc *= mix(vec3(1.0), cTintS * cShad + cTintM * cMid + cTintH * cHigh, 0.56);

        float cSatL = dot(cc, vec3(0.2126, 0.7152, 0.0722));
        cc = mix(vec3(cSatL), cc, 0.88);
        vec3 cFloor = vec3(0.022, 0.030, 0.034);
        cc = cFloor + cc * (1.0 - cFloor);

        vec2 cgUV = floor(v_uv * u_outSize);
        float cn = hash(cgUV + fract(u_time * 18.23) * 163.7) - 0.5;
        cc += vec3(cn * 0.015 * mix(0.75, 0.2, smoothstep(0.1, 0.8, cSatL)));

        outColor = vec4(clamp(cc, 0.0, 1.0), 1.0);
        return;
      }

      // CAM 8 — CT2F / Dedicated @ianovista Rainy Teal & Amber Cinema branch (camIdx == 8.0 OR filterIdx == 4.0)
      // Bypasses warm tungsten CCD balance, espresso tint, and vertical smear completely.
      if (u_camIdx >= 7.5 || u_filterIdx >= 3.5) {
        // Use focus-aware frame with crisp wet pavement/reflection detail
        vec3 vc = col;

        // Subtle warm honey-amber halation around practical lights & streetlamps
        vec3 lampTint = vec3(1.16, 0.96, 0.64);
        vc += tightBloom * lampTint * mix(0.18, 0.36, nightFactor);
        vc += wideBloom * lampTint * mix(0.12, 0.24, nightFactor);
        vec3 lampTint = vec3(1.14, 0.96, 0.68);
        vc += tightBloom * lampTint * mix(0.14, 0.30, nightFactor);
        vc += wideBloom * lampTint * mix(0.10, 0.20, nightFactor);

        // Identify genuinely warm hues (streetlamps, lit facades, autumn leaves, skin, brick)
        float warmHue = clamp((vc.r - vc.b * 0.92) * 2.6, 0.0, 1.0) * smoothstep(0.03, 0.22, vc.r);
        float redHue = clamp((vc.r - max(vc.g, vc.b)) * 2.4, 0.0, 1.0);
        // Protect warm signage/stops/brick/leaves/lamps while pushing ambient surfaces petrol-teal
        float amberProtect = clamp(warmHue * 0.85 + redHue * 0.45, 0.0, 1.0);

        // Silky matte filmic S-curve (soft overcast highlights, rich midtone density)
        vc = mix(vc, filmicCurve(vc * 1.10), 0.78);
        // Gentle highlight compression so skies stay muted sage-cream instead of stark white
        vc = vc / (1.0 + vc * 0.14) * 1.08;
        // Balanced filmic S-curve: clean lifted whites, rich shadow detail (no dull 0.79 highlight cap)
        vc = mix(vc, filmicCurve(vc * 1.12), 0.72);
        // Gentle shadow toe lift + crisp highlight ceiling
        vc = pow(max(vc, vec3(0.0)), vec3(0.97));

        // 3-way Teal & Amber cinema split tone
        // 3-way luminance-neutral Teal & Amber split tone (keeps blacks & whites evenly weighted)
        float vl = dot(vc, vec3(0.2126, 0.7152, 0.0722));
        float sw = 1.0 - smoothstep(0.02, 0.48, vl);
        float hw = smoothstep(0.56, 0.96, vl);
        float sw = 1.0 - smoothstep(0.02, 0.44, vl);
        float hw = smoothstep(0.58, 0.94, vl);
        float mw = clamp(1.0 - sw - hw, 0.0, 1.0);

        // Deep petrol-teal shadows, sage-slate teal mids, muted warm olive-cream highlights
        vec3 vShadow = vec3(0.54, 0.96, 1.12);
        vec3 vMid = vec3(0.78, 1.02, 1.01);
        vec3 vHigh = vec3(1.07, 1.03, 0.84);
        vec3 vShadow = lumMatch(vec3(0.68, 0.98, 1.08));
        vec3 vMid = lumMatch(vec3(0.86, 1.02, 1.01));
        vec3 vHigh = lumMatch(vec3(1.05, 1.02, 0.90));
        vec3 vGrade = vShadow * sw + vMid * mw + vHigh * hw;

        // Strong petrol-teal mood on cool/neutral areas; preserve rich golden-amber on warm subjects
        float gradeStrength = mix(0.74, 0.86, nightFactor) * (1.0 - amberProtect * 0.68);
        float gradeStrength = mix(0.62, 0.74, nightFactor) * (1.0 - amberProtect * 0.65);
        vc *= mix(vec3(1.0), vGrade, gradeStrength);

        // Rich golden-amber / terracotta warmth on leaves, brick, stop signs & streetlamps
        vec3 amberPush = mix(vec3(1.0), vec3(1.16, 0.98, 0.72), amberProtect * mix(0.45, 0.78, smoothstep(0.10, 0.65, vl)));
        vec3 amberPush = mix(vec3(1.0), lumMatch(vec3(1.16, 0.99, 0.76)), amberProtect * mix(0.42, 0.72, smoothstep(0.10, 0.65, vl)));
        vc *= amberPush;

        // Deep emerald-cyan shift for wet reflections & ambient foliage (tames neon yellow-green)
        float greenDom = clamp((vc.g - max(vc.r, vc.b)) * 2.2, 0.0, 1.0);
        vc.b = mix(vc.b, vc.b + greenDom * 0.06, 0.75);
        vc.r = max(0.0, vc.r - greenDom * 0.035);
        vc.b = mix(vc.b, vc.b + greenDom * 0.05, 0.70);
        vc.r = max(0.0, vc.r - greenDom * 0.025);

        // Balanced cinema saturation (rich teal + amber separation without looking artificial)
        float vSatLum = dot(vc, vec3(0.2126, 0.7152, 0.0722));
        float targetSat = mix(1.08, 1.18, amberProtect);
        float targetSat = mix(1.06, 1.16, amberProtect);
        vc = mix(vec3(vSatLum), vc, targetSat);

        // Signature slightly lifted deep petrol-teal black toe (zero muddy brown/grey)
        vec3 petrolFloor = vec3(0.011, 0.034, 0.043) * clamp(evMult, 0.45, 1.2);
        // Subtle, clean petrol-black toe (deep velvety darks, decoupled from EV)
        vec3 petrolFloor = vec3(0.008, 0.017, 0.022);
        vc = petrolFloor + vc * (1.0 - petrolFloor);

        // Subtle shadow teal fill for moody wet-street depth
        vc += vec3(-0.008, 0.010, 0.016) * sw * (1.0 - amberProtect);
        // Gentle balanced shadow-to-highlight polish (smooth clean contrast curve)
        vc = clamp(vc, 0.0, 1.0);
        vc = mix(vc, smoothstep(0.0, 1.0, vc), 0.14);

        // Fine refined cinema grain
        vec2 vgUV = floor(v_uv * u_outSize);
        float vn1 = hash(vgUV + fract(u_time * 17.13) * 151.7) - 0.5;
        float vn2 = hash(vgUV * 1.41 + fract(u_time * 6.37) * 89.3 + 9.2) - 0.5;
        float vGrainMask = mix(0.75, 0.20, smoothstep(0.08, 0.80, vSatLum));
        float vNightGrain = 1.0 - u_nightBoost * 0.22 * nightFactor;
        vc += vec3((vn1 * 0.65 + vn2 * 0.35) * mix(0.011, 0.020, nightFactor) * vGrainMask * vNightGrain);

        // Gentle moody cinema vignette
        float vVig = 1.0 - smoothstep(0.24, 0.96, dist2 * 1.75) * 0.24;
        vc *= clamp(vVig, 0.70, 1.0);

        outColor = vec4(clamp(vc, 0.0, 1.0), 1.0);
        return;
      }

      // 4. Warm nostalgic early-2000s tungsten/amber camcorder balance (matches @STESHANDER)
      vec3 wbTarget = mix(vec3(1.05, 1.00, 0.90), vec3(1.12, 1.00, 0.80), nightFactor);
      if (u_styleIdx > 0.5 && u_styleIdx < 1.5) {
        // Style 1: Richer Golden Amber
        wbTarget *= vec3(1.08, 1.01, 0.86);
      } else if (u_styleIdx >= 1.5) {
        // Style 2: Clean Natural (softer warmth, truer neutrals)
        wbTarget = mix(vec3(1.0), wbTarget, 0.35);
      }
      col *= wbTarget;

      // 5. Lush creamy golden-amber bloom & halation around bright lamps & tree lights
      vec3 warmBloomTint = vec3(1.18, 0.98, 0.68);
      vec3 creamCoreTint = vec3(1.10, 1.02, 0.86);
      col += tightBloom * creamCoreTint * mix(0.45, 0.72, nightFactor);
      col += wideBloom * warmBloomTint * mix(0.32, 0.64, nightFactor);
      // 5. Balanced creamy golden-amber bloom & halation around bright lamps & tree lights
      vec3 warmBloomTint = vec3(1.14, 0.98, 0.74);
      vec3 creamCoreTint = vec3(1.06, 1.01, 0.90);
      col += tightBloom * creamCoreTint * mix(0.28, 0.50, nightFactor);
      col += wideBloom * warmBloomTint * mix(0.18, 0.40, nightFactor);

      // 6. Signature filmic roll-off -> deep dark contrast + creamy warm-white peaks
      col = mix(col, filmicCurve(col * 1.16), 0.74);
      // 6. Balanced filmic roll-off -> deep clean darks + crisp creamy highlights
      col = mix(col, filmicCurve(col * 1.08), 0.70);

      // 7. Delicate, natural vertical CCD smear (ONLY on genuinely clipped night lamps/headlights)
      vec2 sx = vec2(1.0 / max(u_outSize.x * 0.5, 1.0), 0.0);
      vec4 smC = texture(u_smearTex, vec2(v_uv.x, 0.5));
      vec4 smL = texture(u_smearTex, vec2(clamp(v_uv.x - sx.x, 0.0, 1.0), 0.5));
      vec4 smR = texture(u_smearTex, vec2(clamp(v_uv.x + sx.x, 0.0, 1.0), 0.5));
      vec4 smL2 = texture(u_smearTex, vec2(clamp(v_uv.x - sx.x * 2.0, 0.0, 1.0), 0.5));
      vec4 smR2 = texture(u_smearTex, vec2(clamp(v_uv.x + sx.x * 2.0, 0.0, 1.0), 0.5));

      float coreSmear = smC.a;
      float haloSmear = (smL.a + smR.a) * 0.28 + (smL2.a + smR2.a) * 0.12;
      float streakAmt = coreSmear * 0.55 + haloSmear * 0.45;

      // Subtle, smooth continuous translucent glow (no artificial dashes or barcode stripes!)
      float hotBeam = smoothstep(0.35, 0.85, coreSmear);
      vec3 beamAmber = vec3(1.00, 0.93, 0.80);
      vec3 beamMagenta = vec3(1.04, 0.72, 0.96);
      vec3 beamColor = mix(beamAmber, beamMagenta, hotBeam * 0.55);

      // Gentle visibility: absent in bright rooms/screens, delicate whisper in dark night scenes
      float darkOnly = smoothstep(0.45, 0.92, nightFactor);
      float smearVis = darkOnly * 0.30;
      col += beamColor * streakAmt * smearVis * (1.0 - smoothstep(0.75, 1.05, dot(col, vec3(0.333))) * 0.65);

      // 8. Rich espresso-umber-charcoal shadows + golden-amber mids + cream highlights
      // 8. Luminance-neutral espresso shadows + golden-amber mids + crisp cream highlights
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float wShadow = 1.0 - smoothstep(0.02, 0.42, luma);
      float wHigh = smoothstep(0.55, 0.96, luma);
      float wShadow = 1.0 - smoothstep(0.02, 0.40, luma);
      float wHigh = smoothstep(0.58, 0.95, luma);
      float wMid = clamp(1.0 - wShadow - wHigh, 0.0, 1.0);
      vec3 shadowTint = vec3(1.04, 0.90, 0.74);  // warm espresso-brown darks
      vec3 midTint = vec3(1.08, 0.98, 0.80);     // rich golden-amber midtones
      vec3 highTint = vec3(1.06, 1.02, 0.90);    // creamy warm highlights
      col *= mix(vec3(1.0), shadowTint * wShadow + midTint * wMid + highTint * wHigh, mix(0.32, 0.62, nightFactor));
      vec3 shadowTint = lumMatch(vec3(1.06, 0.94, 0.80));  // warm espresso darks without dimming
      vec3 midTint = lumMatch(vec3(1.07, 0.99, 0.84));     // rich golden-amber midtones
      vec3 highTint = lumMatch(vec3(1.04, 1.01, 0.93));    // clean creamy highlights
      col *= mix(vec3(1.0), shadowTint * wShadow + midTint * wMid + highTint * wHigh, mix(0.28, 0.52, nightFactor));

      // 9. Preserve vivid cherry-reds (cinematic film crimson boost & gentle red halation)
      float gLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(gLum), col, 1.18);

      // Selective cinematic red pop (protects skin warmth while making traffic/brake/neon reds glow)
      float redDominance = clamp((col.r - max(col.g, col.b)) * 2.5, 0.0, 1.0);
      float redHighlight = smoothstep(0.14, 0.75, col.r) * redDominance;
      col.r = clamp(col.r + redHighlight * 0.16, 0.0, 1.0);
      col.g = max(0.0, col.g - redHighlight * 0.045);
      col.b = max(0.0, col.b - redHighlight * 0.04);

      // Subtle CineStill-style crimson halation radiating from bright red bloom pixels
      float redBloom = clamp((tightBloom.r - max(tightBloom.g, tightBloom.b)) * 2.8, 0.0, 1.0);
      col += vec3(0.32, 0.03, 0.03) * redBloom * smoothstep(0.15, 0.85, tightBloom.r);

      // 10. Deep warm dark floor (espresso-charcoal, NOT blue-grey wash)
      vec3 blackFloor = vec3(0.024, 0.017, 0.012) * clamp(evMult, 0.35, 1.25);
      // 10. Velvety deep warm black floor (clean darks, decoupled from EV so blacks stay anchored)
      vec3 blackFloor = vec3(0.014, 0.011, 0.009);
      col = blackFloor + col * (1.0 - blackFloor);
      // Gentle balanced S-curve polish for crisp whites & rich blacks
      col = clamp(col, 0.0, 1.0);
      col = mix(col, smoothstep(0.0, 1.0, col), 0.12);

      // 11. Subtle fine luminance grain (scaled finer so high-res photos & zooms stay clean)
      vec2 gUV = floor(v_uv * u_outSize);
      float n1 = hash(gUV + fract(u_time * 19.37) * 173.1) - 0.5;
      float n2 = hash(gUV * 1.37 + fract(u_time * 7.13) * 91.7 + 13.7) - 0.5;
      float grainMask = mix(0.90, 0.16, smoothstep(0.08, 0.78, gLum));
      float nightGrain = 1.0 - u_nightBoost * 0.25 * nightFactor;
      col += vec3((n1 * 0.65 + n2 * 0.35) * mix(0.014, 0.026, nightFactor) * grainMask * nightGrain);

      // 11b. Optional subtle optical filter mode (default 0.0 = off, untouched signature look)
      if (u_filterIdx > 0.5 && u_filterIdx < 1.5) {
        // Filter 1: Silver Mono B&W
        float mono = dot(col, vec3(0.299, 0.587, 0.114));
        mono = clamp((mono - 0.5) * 1.14 + 0.5, 0.0, 1.0);
        col = vec3(mono) * vec3(1.01, 1.0, 0.98);
      } else if (u_filterIdx >= 1.5 && u_filterIdx < 2.5) {
        // Filter 2: Cool Dusk (blue-violet shadows, crisp highlights)
        float fl = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(col, col * vec3(0.92, 0.97, 1.14) + vec3(0.01, 0.015, 0.04) * (1.0 - fl), 0.72);
      } else if (u_filterIdx >= 2.5) {
        // Filter 3: Faded Vintage Film (gentle lifted matte shadows + warm tint)
        col = col * 0.88 + vec3(0.055, 0.048, 0.038);
      }

      // 12. Subtle optical camcorder vignette
      float vig = 1.0 - smoothstep(0.26, 0.98, dist2 * 1.65) * 0.22;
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
      const smearFs = compileShader(gl, gl.FRAGMENT_SHADER, SMEAR_FRAG);
      const meterFs = compileShader(gl, gl.FRAGMENT_SHADER, METER_FRAG);
      const sigFs = compileShader(gl, gl.FRAGMENT_SHADER, SIGNATURE_FRAG);

      if (!vs || !brightFs || !blurFs || !smearFs || !meterFs || !sigFs) {
        this.supported = false;
        return;
      }

      this.brightProg = linkProgram(gl, vs, brightFs);
      this.blurProg = linkProgram(gl, vs, blurFs);
      this.smearProg = linkProgram(gl, vs, smearFs);
      this.meterProg = linkProgram(gl, vs, meterFs);
      this.sigProg = linkProgram(gl, vs, sigFs);
      gl.deleteShader(vs);
      gl.deleteShader(brightFs);
      gl.deleteShader(blurFs);
      gl.deleteShader(smearFs);
      gl.deleteShader(meterFs);
      gl.deleteShader(sigFs);

      if (!this.brightProg || !this.blurProg || !this.smearProg || !this.meterProg || !this.sigProg) {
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
        "u_tex", "u_texSize", "u_outSize", "u_mirror", "u_zoom", "u_flipY", "u_exposureEV"
      ]);
      this.uBlur = this._cacheUniforms(this.blurProg, ["u_tex", "u_dir"]);
      this.uSmear = this._cacheUniforms(this.smearProg, [
        "u_tex", "u_texSize", "u_outSize", "u_mirror", "u_zoom", "u_flipY", "u_exposureEV"
      ]);
      this.uMeter = this._cacheUniforms(this.meterProg, ["u_tex"]);
      this.uSig = this._cacheUniforms(this.sigProg, [
        "u_tex", "u_bloomTex", "u_wideBloomTex", "u_smearTex", "u_sceneTex",
        "u_texSize", "u_outSize", "u_time", "u_mirror", "u_zoom", "u_flipY",
        "u_exposureEV", "u_nightBoost", "u_styleIdx", "u_filterIdx", "u_camIdx",
        "u_stabOffset", "u_focusPoint", "u_focusStrength"
      ]);

      this.posBright = gl.getAttribLocation(this.brightProg, "a_pos");
      this.posBlur = gl.getAttribLocation(this.blurProg, "a_pos");
      this.posSmear = gl.getAttribLocation(this.smearProg, "a_pos");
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
      const sw = Math.max(160, Math.min(640, Math.round(width / 2)));

      this.fbos = {
        tightA: createFBO(gl, bw, bh),
        tightB: createFBO(gl, bw, bh),
        wideA: createFBO(gl, ww, wh),
        wideB: createFBO(gl, ww, wh),
        smear: createFBO(gl, sw, 1) // 1D column buffer for razor-thin vertical CCD smear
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

      const {
        time = 0,
        mirror = false,
        zoom = 1.0,
        exposureEV = 0.0,
        nightBoost = 0.0,
        styleIdx = 0.0,
        filterIdx = 0.0,
        camIdx = 0.0,
        stabX = 0.0,
        stabY = 0.0,
        focusX = 0.5,
        focusY = 0.5,
        focusStrength = 0.0
      } = opts;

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
      gl.uniform1f(this.uBright.u_exposureEV, exposureEV);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 3: Razor-thin full-height vertical CCD smear collector (sw x 1)
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.smear.fb);
      gl.viewport(0, 0, f.smear.width, 1);
      gl.useProgram(this.smearProg);
      this._bindQuad(this.posSmear);
      gl.uniform1i(this.uSmear.u_tex, 0);
      gl.uniform2f(this.uSmear.u_texSize, srcW, srcH);
      gl.uniform2f(this.uSmear.u_outSize, outW, outH);
      gl.uniform1f(this.uSmear.u_mirror, mirror ? 1.0 : 0.0);
      gl.uniform1f(this.uSmear.u_zoom, zoom);
      gl.uniform1f(this.uSmear.u_flipY, 1.0);
      gl.uniform1f(this.uSmear.u_exposureEV, exposureEV);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 4: Tight golden bloom separable Gaussian (1/4 res)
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

      // Pass 5: Wide warm halation bloom (1/8 res)
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.wideB.fb);
      gl.viewport(0, 0, f.wideB.width, f.wideB.height);
      gl.bindTexture(gl.TEXTURE_2D, f.tightA.tex);
      gl.uniform2f(this.uBlur.u_dir, 2.4 / f.wideA.width, 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, f.wideA.fb);
      gl.bindTexture(gl.TEXTURE_2D, f.wideB.tex);
      gl.uniform2f(this.uBlur.u_dir, 0.0, 2.4 / f.wideB.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 6: Final vintage CCD composite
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
      gl.bindTexture(gl.TEXTURE_2D, f.smear.tex);
      gl.uniform1i(this.uSig.u_smearTex, 3);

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
      gl.uniform1f(this.uSig.u_nightBoost, nightBoost);
      gl.uniform1f(this.uSig.u_styleIdx, styleIdx);
      gl.uniform1f(this.uSig.u_filterIdx, filterIdx);
      gl.uniform1f(this.uSig.u_camIdx, camIdx);
      gl.uniform2f(this.uSig.u_stabOffset, stabX, stabY);
      gl.uniform2f(this.uSig.u_focusPoint, focusX, focusY);
      gl.uniform1f(this.uSig.u_focusStrength, focusStrength);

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
      if (this.smearProg) gl.deleteProgram(this.smearProg);
      if (this.meterProg) gl.deleteProgram(this.meterProg);
      if (this.sigProg) gl.deleteProgram(this.sigProg);
      this.supported = false;
    }
  }

  window.Camera01Engine = { SignatureCameraEngine };
})();
