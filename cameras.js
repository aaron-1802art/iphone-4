/* AM Cam — Camera Registry (Single Source of Truth)
 * Each camera profile drives WebGL2 DSP uniforms, default aspect ratio,
 * focal length readout, film/video flag, WB defaults, and icon asset.
 */
(() => {
  "use strict";

  const RATIOS = {
    "1:1":  { label: "1:1",  aspect: 1.0 },
    "5:4":  { label: "5:4",  aspect: 5 / 4 },
    "4:3":  { label: "4:3",  aspect: 4 / 3 },
    "7:5":  { label: "7:5",  aspect: 7 / 5 },
    "3:4":  { label: "3:4",  aspect: 3 / 4 },
    "4:5":  { label: "4:5",  aspect: 4 / 5 },
    "35mm": { label: "35mm", aspect: 3 / 2 },
    "16:9": { label: "16:9", aspect: 16 / 9 }
  };

  // Exact camera row order matching the reference 2-row dock drawer
  const CAMERAS = [
    // Row 1 (video & special stocks)
    {
      id: "v-funs",
      camIdx: 5,
      row: 1,
      name: "V FunS",
      shortName: "V FunS",
      icon: "icons/cams/v-funs.png",
      mode: "video",
      defaultRatio: "4:3",
      defaultFocal: 28,
      defaultEV: 0,
      defaultWB: { temp: 5600, tint: 0 },
      supportsFXN: false,
      description: "Warm playful 8mm/super-compact video stock with soft glow and organic grain."
    },
    {
      id: "slide-p",
      camIdx: 4,
      row: 1,
      name: "Slide P",
      shortName: "Slide P",
      icon: "icons/cams/slide-p.png",
      mode: "photo",
      defaultRatio: "1:1",
      defaultFocal: 50,
      defaultEV: 0,
      defaultWB: { temp: 5400, tint: 0 },
      supportsFXN: false,
      defaultFrameBorder: true,
      description: "Reversal slide film with saturated primaries, clean whites, dense blacks, and border option."
    },
    {
      id: "v-classic",
      camIdx: 6,
      row: 1,
      name: "V Classic",
      shortName: "V Classic",
      icon: "icons/cams/v-classic.png",
      mode: "video",
      defaultRatio: "4:3",
      defaultFocal: 35,
      defaultEV: 0,
      defaultWB: { temp: 5200, tint: -1 },
      supportsFXN: false,
      description: "Classic camcorder video look with creamy highlights and gentle tape warmth."
    },
    {
      id: "vhs",
      camIdx: 7,
      row: 1,
      name: "VHS",
      shortName: "VHS",
      icon: "icons/cams/vhs.png",
      mode: "video",
      defaultRatio: "4:3",
      defaultFocal: 35,
      defaultEV: 0,
      defaultWB: { temp: 5800, tint: 1 },
      supportsFXN: false,
      description: "Authentic magnetic tape look with subtle scanlines, chroma bleed, and soft tracking noise."
    },
    {
      id: "original-v",
      camIdx: 9,
      row: 1,
      name: "Original V",
      shortName: "Original V",
      icon: "icons/cams/original-v.png",
      mode: "video",
      defaultRatio: "16:9",
      defaultFocal: 24,
      defaultEV: 0,
      defaultWB: { temp: 5500, tint: 0 },
      supportsFXN: false,
      description: "Clean modern video feed with true color and live WB/EV control."
    },

    // Row 2 (snapshot, original & flagship rangefinder/SLR)
    {
      id: "dqs",
      camIdx: 3,
      row: 2,
      name: "DQS",
      shortName: "DQS",
      icon: "icons/cams/dqs.png",
      mode: "photo",
      defaultRatio: "4:3",
      defaultFocal: 28,
      defaultEV: 0,
      defaultWB: { temp: 5600, tint: -2 },
      supportsFXN: false,
      description: "Disposable snapshot with green/amber cast, heavier grain, soft vignette, and mild lens curvature."
    },
    {
      id: "original",
      camIdx: 8,
      row: 2,
      name: "Original",
      shortName: "Original",
      icon: "icons/cams/original.png",
      mode: "photo",
      defaultRatio: "4:3",
      defaultFocal: 24,
      defaultEV: 0,
      defaultWB: { temp: 5500, tint: 0 },
      supportsFXN: false,
      description: "Unprocessed true sensor photo with live WB, EV, and ratio framing."
    },
    {
      id: "ofm-r",
      camIdx: 0,
      row: 2,
      name: "OFM R",
      shortName: "OFM R",
      badge: "β",
      icon: "icons/cams/ofm-r.png",
      mode: "photo",
      defaultRatio: "7:5",
      defaultFocal: 35,
      defaultEV: -4,
      defaultWB: { temp: 5600, tint: 0 },
      supportsFXN: true,
      description: "Classic SLR film look with medium-high S-curve, subtle halation, warm-neutral mids, and FXN / FXN 2 sub-profiles."
    },
    {
      id: "grd-r",
      camIdx: 2,
      row: 2,
      name: "GRD R",
      shortName: "GRD R",
      icon: "icons/cams/grd-r.png",
      mode: "photo",
      defaultRatio: "4:3",
      defaultFocal: 28,
      defaultEV: -2,
      defaultWB: { temp: 5100, tint: 0 },
      supportsFXN: false,
      description: "Street compact digital with punchy local contrast, tight shadows, crisp sharpening, and cool-slate cast."
    },
    {
      id: "fxn-r",
      camIdx: 1,
      row: 2,
      name: "FXN R",
      shortName: "FXN R",
      icon: "icons/cams/fxn-r.png",
      mode: "photo",
      defaultRatio: "3:4",
      defaultFocal: 35,
      defaultEV: -4,
      defaultWB: { temp: 7500, tint: -4 },
      supportsFXN: true,
      description: "Rangefinder color profile with crisp micro-contrast, full Kelvin/tint XY pad, and FXN / FXN 2 sub-profiles."
    }
  ];

  // 5 Glowing WB / film-tone orb presets matching the expanded reference strip
  const WB_ORBS = [
    { id: "auto",   label: "Auto",         temp: 5500, tint: 0,  css: "radial-gradient(circle at 50% 50%, #ffffff 34%, #e7f4ff 56%, #ffcf96 86%, transparent 100%)" },
    { id: "warm",   label: "Soft Warm",    temp: 6400, tint: -1, css: "radial-gradient(circle at 50% 56%, #fffdf8 26%, #b6e0ff 54%, #ff9345 84%, transparent 100%)" },
    { id: "sunset", label: "Golden Split", temp: 7100, tint: -3, css: "radial-gradient(circle at 50% 62%, #ffffff 18%, #6cc6ff 48%, #ff7a18 82%, transparent 100%)" },
    { id: "amber",  label: "Amber Dusk",   temp: 7800, tint: -4, css: "radial-gradient(circle at 50% 66%, #fff6eb 14%, #3ba4ff 48%, #ff4d00 84%, transparent 100%)" },
    { id: "vivid",  label: "Vivid Split",  temp: 8600, tint: -5, css: "radial-gradient(circle at 50% 68%, #ffffff 10%, #1d8bff 46%, #ff2e00 82%, transparent 100%)" }
  ];

  // 4 Optical Lens / Filter Orbs in the Camera Dock Drawer
  const LENS_ORBS = [
    { id: 0, name: "Off" },
    { id: 1, name: "Red Warm",    css: "radial-gradient(circle at 42% 38%, #ff5124 0%, #7d1106 58%, #1a0301 100%)" },
    { id: 2, name: "ND Vignette", css: "radial-gradient(circle at 38% 34%, #76787a 0%, #1e1f22 52%, #050506 100%)" },
    { id: 3, name: "Star Glow",   css: "radial-gradient(circle at 44% 38%, #ff7aff 0%, #9024b0 48%, #22042e 100%)" },
    { id: 4, name: "Prism CA",    css: "radial-gradient(circle at 36% 36%, #596066 0%, #14171a 60%, #050506 100%)" }
  ];

  const FOCAL_STEPS = [24, 28, 35, 50];

  function getCameraById(id) {
    return CAMERAS.find((c) => c.id === id) || CAMERAS.find((c) => c.id === "fxn-r");
  }

  window.AMCamRegistry = {
    CAMERAS,
    RATIOS,
    WB_ORBS,
    LENS_ORBS,
    FOCAL_STEPS,
    getCameraById
  };
})();
