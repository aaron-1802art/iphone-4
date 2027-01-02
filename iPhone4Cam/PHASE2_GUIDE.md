# iPhone 6s Camera Recreation — Phase 2 Guide & Testing Checklist

## 1. Architecture (Independent Native Modules)

| Module | File | Responsibility |
| --- | --- | --- |
| SwiftUI Entry | `iPhone4Cam/UI/CameraRootView.swift` + `SceneDelegate.swift` | Full-screen SwiftUI root hosting `CameraViewController` |
| Camera Engine | `iPhone4Cam/Camera/CameraController.swift` | Physical `.builtInWideAngleCamera` (`1x`), `AVCaptureSession` (video-only), `AVCapturePhotoOutput` (`12MP` default + optional `MAX` 48MP on iOS 16+), `AVCaptureVideoDataOutput`, hardware focus/exposure/zoom/flash, interruption & lifecycle recovery |
| Rendering Engine | `iPhone4Cam/Camera/IPhone6sImageProcessor.swift` | Single-pass Metal-backed Core Image pipeline with adjustable `IPhone6sProfile` + scene-aware `daylight` / `indoor` / `lowLight` adaptation and `32³` `CIColorCubeWithColorSpace` LUT |
| Live Preview | `iPhone4Cam/UI/ProcessedPreviewView.swift` | `MTKView` + `CIRenderDestination` rendering the exact same Core Image pipeline in real time with aspect-fill coordinate conversion |
| Photo Saving | `iPhone4Cam/Camera/PhotoLibraryService.swift` | PhotoKit read/write, direct Photos saving, latest thumbnail fetch, and fail-safe `Documents/PendingCaptures/` backup with automatic retry |
| iOS 9 UI | `CameraViewController.swift`, `FocusReticleView.swift`, `ClassicIcons.swift`, `ShutterButton.swift`, `MediaPreviewViewController.swift` | Minimal black UI, 4:3 viewfinder, Flash (`Auto/On/Off`), HDR (`Auto/Off`), EV reset pill, `1x / 2x` zoom pill, conditional `12MP / MAX` button, `48×48` thumbnail, `68pt` white-ring shutter, camera flip, full-screen photo viewer |

*(The web app in the repo root remains untouched; native iOS work lives cleanly inside `iPhone4Cam.xcodeproj`.)*

## 2. Calibration Parameters (`IPhone6sProfile.authentic6s`)

| Parameter | Default | Role |
| --- | --- | --- |
| `daylightWarmthKelvin` / `indoorWarmthKelvin` / `lowLightWarmthKelvin` | `180` / `45` / `30` | Subtle warm-neutral white balance (damped automatically in warm rooms) |
| `tintOffset` / `indoorTintOffset` | `0.0` / `-1.0` | Fine green/magenta balance |
| `exposureOffsetEV` / `maxBrightScenePullEV` | `0.0` / `-0.14` | Calibration trim + highlight guard on bright outdoor scenes (user EV runs on hardware!) |
| `daylightContrast` / `indoorContrast` / `lowLightContrast` | `1.02` / `1.00` / `0.99` | Scene-aware moderate contrast via `CIColorControls` |
| `globalSaturation` | `0.91` | Restrained saturation removing modern neon punch |
| `skinSaturation` / `redSaturation` / `greenSaturation` / `blueSkySaturation` | `0.98` / `1.04` / `0.84` / `0.94` | Selective smooth hue preservation |
| `redLuminanceShift` / `greenHueShiftDegrees` | `-0.018` / `2.5°` | Rich controlled reds & realistic muted foliage |
| `blackPointLift` / `shadowKneeOut` / `midtoneOut` / `highlightKneeOut` / `highlightCeiling` | `0.00` / `0.195` / `0.505` / `0.770` / `0.975` | Global `CIToneCurve` (zero local HDR halos) |
| `hdrShadowKneeOut` / `hdrHighlightCeiling` / `hdrHighlightCompression` | `0.214` / `0.955` / `0.86` | Gentle Auto-HDR mode offsets |
| `baseSharpness` / `sharpnessRadius` | `0.14` / `1.2` | Restrained texture-preserving sharpening |
| `lowLightNoiseReduction` / `indoorNoiseReduction` | `0.004` / `0.0015` | Minimal adaptive NR (still capture only) |
| `midHighlightWarmBias` | `0.013` | Luminance-neutral warmth in mids/highlights |

## 3. Build & Install on iPhone 15

1. Connect your **iPhone 15** via USB (or trusted Wi-Fi debugging).
2. Open `iPhone4Cam.xcodeproj` in **Xcode 27.3**.
3. Select the **`iPhone4Cam`** target → **Signing & Capabilities** → choose your Apple Developer Team.
4. Select **Aaron Singh's iPhone (`iPhone15,4`)** as the run destination and click **Run (⌘R)**.
5. On first launch, allow **Camera** and **Photos** permissions.

## 4. Physical-Device Testing Checklist (Run on iPhone 15)

- [ ] First launch prompts Camera & Photos permissions cleanly (no Microphone prompt; background Spotify/Apple Music continues playing).
- [ ] Camera starts fast on the rear **1×** main camera (4:3 preview, no black borders or stretching).
- [ ] `12MP` default capture outputs ~4032×3024 JPEG; toggling `MAX` outputs full ~48MP JPEG when supported.
- [ ] Tap-to-focus displays yellow square and focuses physical lens accurately on near & far subjects.
- [ ] Vertical swipe adjusts physical `exposureTargetBias` (`-2.0` to `+2.0 EV`), updates live preview AND captured photo identically, and shows yellow EV pill.
- [ ] Double-tap (or tapping yellow EV pill) resets exposure to `0.0 EV` and restores continuous AF/AE.
- [ ] Long-press shows yellow `AE/AF LOCK` banner and holds focus/exposure until reset/tapped.
- [ ] Flash (`Auto / On / Off`) fires hardware flash accurately and preserves natural skin tones.
- [ ] HDR (`Auto / Off`) subtly opens shadows & softens highlight roll-off without HDR halos.
- [ ] Photos save directly to iOS Photos with upright orientation, Display P3 profile, EXIF intact, and no watermarks/borders/timestamps.
- [ ] Gallery thumbnail updates immediately and opens full-screen viewer (pinch-zoom, Share, Delete with confirmation).
- [ ] Returning from Photos viewer, backgrounding, or an incoming call resumes the camera session without freezing.
- [ ] Low-light scenes retain natural ambient lighting and subtle sensor texture (not artificially brightened or waxy).
- [ ] Live preview matches the saved photo in color, contrast, warmth, and framing.

## 5. Remaining Limitations

- Physical iPhone 15 (`Aaron Singh's iPhone`, `iPhone15,4`) was offline/disconnected during build verification, so hardware execution and side-by-side calibration against real iPhone 6s photos still need to be completed on device.
- Apple's built-in ISP applies baseline fusion before `AVCapturePhotoOutput` emits JPEG bytes; disabling `.quality` when `HDR Off` minimizes it, and a future Phase 3 could add optional Bayer `ProRAW` / RAW demosaic processing if even finer sensor control is desired.
