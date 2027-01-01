/* AM Cam — Camera Registry (5 Distinct Cameras: W170, GRD R, FXN R, OFM R, iPhone 5c)
 * Each camera profile drives WebGL2 DSP uniforms, default aspect ratio,
 * focal/zoom behavior, film sub-profiles, WB defaults, and icon asset.
 */
(() => {
  "use strict";

  const RATIOS = {
    "1:1":  { label: "1:1",  aspect: 1.0 },
    "5:4":  { label: "5:4",  aspect: 5 / 4 },
    "4:3":  { label: "4:3",  aspect: 4 / 3 },
    "7:5":  { label: "7:5",  aspect: 7 / 5 },
    "3:4":  { label: "3:4",  aspect: 3 / 4 },
    "35mm": { label: "35mm", aspect: 3 / 2 },
    "16:9": { label: "16:9", aspect: 16 / 9 }
  };

  // 5 distinct camera profiles — every profile has its own dedicated icon asset
  const CAMERAS = [
    {
      id: "w170",
      camIdx: 0,
      name: "DSC-W170",
      shortName: "W170",
      icon: "icons/cams/w170.png",
      mode: "photo",
      defaultRatio: "4:3",
      defaultFocal: 28,
      defaultEV: 0,
      defaultWB: { temp: 5500, tint: 0 },
      supportsFXN: false,
      supportsSmear: true,
      description: "2008 Sony Cyber-shot DSC-W170 1/2.5\" CCD — restrained point-gated magenta-white smear, cyan-white halo, ghost flares, cool-teal shadows & dynamic night noise."
    },
    {
      id: "grd-r",
      camIdx: 2,
      name: "GRD R",
      shortName: "GRD R",
      icon: "icons/cams/grd-r.png",
      mode: "photo",
      defaultRatio: "3:4",
      defaultFocal: 28,
      defaultEV: -2,
      defaultWB: { temp: 5500, tint: -8 },
      supportsFXN: false,
      supportsSmear: false,
      description: "Moody street & night compact with deep darks, butter-gold bulb glow, rich ruby reds, crisp GR bite, and 5500K -8 warmth."
    },
    {
      id: "fxn-r",
      camIdx: 1,
      name: "FXN R",
      shortName: "FXN R",
      icon: "icons/cams/fxn-r.png",
      mode: "photo",
      defaultRatio: "3:4",
      defaultFocal: 35,
      defaultEV: -2,
      defaultWB: { temp: 5600, tint: -4 },
      supportsFXN: true,
      supportsSmear: false,
      description: "Earthy olive-khaki café rangefinder with muted forest greens, creamy bone whites, toasted woods, and FXN / FXN 2 sub-profiles."
    },
    {
      id: "ofm-r",
      camIdx: 3,
      name: "OFM R",
      shortName: "OFM R",
      icon: "icons/cams/ofm-r.png",
      mode: "photo",
      defaultRatio: "7:5",
      defaultFocal: 35,
      defaultEV: -2,
      defaultWB: { temp: 5600, tint: -2 },
      supportsFXN: true,
      supportsSmear: false,
      description: "Classic SLR film look with medium-high S-curve, subtle highlight halation, warm-neutral mids, and FXN / FXN 2 sub-profiles."
    },
    {
      id: "iphone-5c",
      camIdx: 4,
      name: "iPhone 5c",
      shortName: "iPhone 5c",
      icon: "icons/cams/iphone-5c.png",
      mode: "photo",
      defaultRatio: "3:4",
      defaultFocal: 26,
      defaultEV: 0,
      defaultWB: { temp: 5800, tint: 0 },
      supportsFXN: false,
      supportsSmear: false,
      description: "2013 iPhone 5c 8MP iSight — milky lifted slate shadows, gentle compressed-highlight S-curve, warm cream roll-off, soft wide halation, zero CCD smear & subtle low-chroma grain."
    }
  ];

  // 5 Glowing WB / film-tone orb presets matching the expanded reference strip
  const WB_ORBS = [
    { id: "auto",   label: "Auto",         temp: 5500, tint: -4, css: "radial-gradient(circle at 50% 50%, #ffffff 34%, #e7f4ff 56%, #ffcf96 86%, transparent 100%)" },
    { id: "warm",   label: "Soft Warm",    temp: 6200, tint: -5, css: "radial-gradient(circle at 50% 56%, #fffdf8 26%, #b6e0ff 54%, #ff9345 84%, transparent 100%)" },
    { id: "sunset", label: "Golden Split", temp: 6900, tint: -6, css: "radial-gradient(circle at 50% 62%, #ffffff 18%, #6cc6ff 48%, #ff7a18 82%, transparent 100%)" },
    { id: "amber",  label: "Amber Dusk",   temp: 7500, tint: -8, css: "radial-gradient(circle at 50% 66%, #fff6eb 14%, #3ba4ff 48%, #ff4d00 84%, transparent 100%)" },
    { id: "vivid",  label: "Vivid Split",  temp: 8400, tint: -9, css: "radial-gradient(circle at 50% 68%, #ffffff 10%, #1d8bff 46%, #ff2e00 82%, transparent 100%)" }
  ];

  // 4 Optical Lens / Filter Orbs in the Camera Dock Drawer
  const LENS_ORBS = [
    { id: 0, name: "Off" },
    { id: 1, name: "Red Warm",    css: "radial-gradient(circle at 42% 38%, #ff5124 0%, #7d1106 58%, #1a0301 100%)" },
    { id: 2, name: "ND Vignette", css: "radial-gradient(circle at 38% 34%, #76787a 0%, #1e1f22 52%, #050506 100%)" },
    { id: 3, name: "Star Glow",   css: "radial-gradient(circle at 44% 38%, #ff7aff 0%, #9024b0 48%, #22042e 100%)" },
    { id: 4, name: "Prism CA",    css: "radial-gradient(circle at 36% 36%, #596066 0%, #14171a 60%, #050506 100%)" }
  ];

  // Focal steps (24mm = 1.0x, 28mm, 35mm, 50mm) and quick viewfinder zoom steps (.5 / 1x / 2x)
  const FOCAL_STEPS = [24, 28, 35, 50];
  const ZOOM_STEPS = [
    { label: ".5", value: 0.5 },
    { label: "1x", value: 1.0 },
    { label: "2",  value: 2.0 }
  ];

  function getCameraById(id) {
    return CAMERAS.find((c) => c.id === id) || CAMERAS[0];
  }

  window.AMCamRegistry = {
    CAMERAS,
    RATIOS,
    WB_ORBS,
    LENS_ORBS,
    FOCAL_STEPS,
    ZOOM_STEPS,
    getCameraById
  };
})();
