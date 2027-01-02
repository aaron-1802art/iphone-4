import CoreImage
import CoreVideo
import Foundation
import Metal
import UIKit

/// Scene classification used by the adaptive iPhone 6s rendering pipeline.
enum SceneCondition: String {
    case daylight
    case indoor
    case lowLight
}

/// Which physical sensor is active (rear 1x vs front FaceTime HD calibrated separately!).
enum CameraSensorRole: String {
    case rear
    case front
}

/// Separated, adjustable calibration parameters for recreating the natural, restrained
/// photographic rendering of the original iPhone 6s camera on iPhone 15 hardware.
/// Single warmth stage ONLY (never double-warms in both WB and LUT!).
struct IPhone6sProfile: Equatable {
    // 1. White Balance Correction (subtle neutral-warm ONLY; zero yellow cast!)
    var daylightTempDeltaK: CGFloat = 65      // gentle +65K warmth in crisp daylight (NOT 180K!)
    var indoorTempDeltaK: CGFloat = 0         // neutral indoor (avoid yellow room bulbs!)
    var lowLightTempDeltaK: CGFloat = 0       // neutral low-light (preserve real ambient color!)
    var daylightTint: CGFloat = 0.0
    var indoorTint: CGFloat = 0.0
    var warmSceneDamping: CGFloat = 0.85

    // 2. Exposure Rendering (restrained highlight protection; NO excessive facial/auto brightening!)
    var exposureOffsetEV: Float = 0.0
    var maxBrightScenePullEV: Float = -0.10
    var skinHighlightGuardEV: Float = -0.06   // prevents bright blown faces under indoor light

    // 3. Tone Curve (natural blacks, preserved shadow detail, soft highlight roll-off, NO washed haze!)
    var blackPoint: CGFloat = 0.00
    var shadowKneeOut: CGFloat = 0.210        // at input 0.22 (natural depth, NOT crushed or milky)
    var midtoneOut: CGFloat = 0.500           // true natural midtones (NOT boosted/brightened!)
    var highlightKneeOut: CGFloat = 0.755     // at input 0.76 (preserves skin & highlight separation)
    var highlightCeiling: CGFloat = 0.980     // at input 1.00 (soft natural roll-off)

    // Gentle Auto-HDR mode offsets (only when HDR == .auto; avoids modern aggressive HDR halos)
    var hdrShadowKneeOut: CGFloat = 0.222
    var hdrHighlightCeiling: CGFloat = 0.960
    var hdrHighlightCompression: Float = 0.90

    // Moderate global contrast trim
    var daylightContrast: CGFloat = 1.015
    var indoorContrast: CGFloat = 1.00
    var lowLightContrast: CGFloat = 0.99

    // 4. Color Rendering (3D LUT — zero double-warming, natural skin tones, restrained saturation)
    var globalSaturation: CGFloat = 0.93
    var skinSaturation: CGFloat = 0.97
    var redSaturation: CGFloat = 1.03
    var greenSaturation: CGFloat = 0.88
    var blueSkySaturation: CGFloat = 0.95
    var redLuminanceShift: CGFloat = -0.012
    var greenHueShiftDegrees: CGFloat = 1.5

    // 5. Noise Reduction (minimal still-only; preserves natural texture & pores — NO plastic smoothing!)
    var indoorNoiseReduction: Float = 0.001
    var lowLightNoiseReduction: Float = 0.003

    // 6. Sharpening (extremely restrained; zero crisp halo artifacts!)
    var baseSharpness: Float = 0.08
    var sharpnessRadius: Float = 1.1

    /// Calibrated for original iPhone 6s rear 12MP iSight camera (neutral, natural, restrained).
    static let rear6s = IPhone6sProfile()

    /// Calibrated separately for original iPhone 6s front 5MP FaceTime HD camera:
    /// natural slightly warm skin tones, restrained saturation, soft forehead/cheek highlight roll-off,
    /// preserved under-eye shadows, eyebrows, eyelashes, facial hair & hair texture.
    /// Zero beauty smoothing, zero excessive sharpening, zero fake grain, zero orange/sepia cast.
    static let front6s = IPhone6sProfile(
        daylightTempDeltaK: 75,
        indoorTempDeltaK: 15,
        lowLightTempDeltaK: 10,
        daylightTint: 0.0,
        indoorTint: 0.3,
        warmSceneDamping: 0.90,
        exposureOffsetEV: -0.04,
        maxBrightScenePullEV: -0.14,
        skinHighlightGuardEV: -0.10,
        blackPoint: 0.00,
        shadowKneeOut: 0.214,
        midtoneOut: 0.495,
        highlightKneeOut: 0.745,
        highlightCeiling: 0.972,
        hdrShadowKneeOut: 0.224,
        hdrHighlightCeiling: 0.958,
        hdrHighlightCompression: 0.91,
        daylightContrast: 1.00,
        indoorContrast: 0.99,
        lowLightContrast: 0.985,
        globalSaturation: 0.92,
        skinSaturation: 0.98,
        redSaturation: 1.01,
        greenSaturation: 0.89,
        blueSkySaturation: 0.94,
        redLuminanceShift: -0.008,
        greenHueShiftDegrees: 0.5,
        indoorNoiseReduction: 0.0,
        lowLightNoiseReduction: 0.002,
        baseSharpness: 0.045,
        sharpnessRadius: 1.0
    )
}

/// Fast scene statistics driving scene-aware daylight / indoor / low-light adaptation.
struct SceneMetrics {
    var averageLuma: Float = 0.45
    var averageWarmth: Float = 0.0  // normalized (R - B)
    var isLowLight: Float = 0.0     // 0 = bright, 1 = dim indoor/night

    var condition: SceneCondition {
        if isLowLight >= 0.42 { return .lowLight }
        if averageLuma < 0.54 || averageWarmth >= 0.10 { return .indoor }
        return .daylight
    }

    static let neutral = SceneMetrics()
}

enum HDRMode: Int, CaseIterable {
    case auto = 0
    case off = 1

    var label: String {
        switch self {
        case .auto: return "Auto"
        case .off: return "Off"
        }
    }
}

/// Thread-safe, Metal-backed Core Image rendering pipeline with clearly separated stages:
///   1. Native image capture (handled by AVCapturePhotoOutput / AVCaptureVideoDataOutput)
///   2. White balance correction (single stage — zero double-warming!)
///   3. Exposure rendering (highlight guard only — hardware EV stays on AVCaptureDevice)
///   4. Tone curve (global CIToneCurve, zero HDR halos)
///   5. Color rendering (32³ CIColorCubeWithColorSpace calibrated per rear/front sensor)
///   6. Noise reduction (minimal adaptive still-only, never waxy/plastic)
///   7. Sharpening (extremely restrained, preserves real skin/fabric texture)
///   8. Final export (JPEG 0.96, upright orientation = 1, Display P3 + EXIF preserved)
final class IPhone6sImageProcessor {
    static let shared = IPhone6sImageProcessor()

    let mtlDevice: MTLDevice?
    let ciContext: CIContext
    let outputColorSpace: CGColorSpace

    var rearProfile: IPhone6sProfile {
        didSet {
            guard rearProfile != oldValue else { return }
            rebuildCube(for: .rear)
        }
    }

    var frontProfile: IPhone6sProfile {
        didSet {
            guard frontProfile != oldValue else { return }
            rebuildCube(for: .front)
        }
    }

    private static let cubeDimension = 32
    private let cubeLock = NSLock()
    private var rearCubeData: Data
    private var frontCubeData: Data
    private let srgbSpace = CGColorSpace(name: CGColorSpace.sRGB)!
    private let meterContext: CIContext

    private init(rearProfile: IPhone6sProfile = .rear6s, frontProfile: IPhone6sProfile = .front6s) {
        self.rearProfile = rearProfile
        self.frontProfile = frontProfile
        self.mtlDevice = MTLCreateSystemDefaultDevice()
        self.outputColorSpace = CGColorSpace(name: CGColorSpace.displayP3) ?? CGColorSpace(name: CGColorSpace.sRGB)!

        let workingSpace = CGColorSpace(name: CGColorSpace.extendedLinearSRGB) ?? CGColorSpace(name: CGColorSpace.sRGB)!
        if let device = mtlDevice {
            self.ciContext = CIContext(mtlDevice: device, options: [
                .workingColorSpace: workingSpace,
                .outputColorSpace: outputColorSpace,
                .cacheIntermediates: false,
                .priorityRequestLow: false
            ])
        } else {
            self.ciContext = CIContext(options: [
                .workingColorSpace: workingSpace,
                .outputColorSpace: outputColorSpace,
                .cacheIntermediates: false
            ])
        }

        self.meterContext = CIContext(options: [
            .workingColorSpace: srgbSpace,
            .cacheIntermediates: false
        ])
        self.rearCubeData = Self.buildColorCubeData(dimension: Self.cubeDimension, profile: rearProfile)
        self.frontCubeData = Self.buildColorCubeData(dimension: Self.cubeDimension, profile: frontProfile)
    }

    func activeProfile(for role: CameraSensorRole) -> IPhone6sProfile {
        (role == .front) ? frontProfile : rearProfile
    }

    private func rebuildCube(for role: CameraSensorRole) {
        let profile = activeProfile(for: role)
        let data = Self.buildColorCubeData(dimension: Self.cubeDimension, profile: profile)
        cubeLock.lock()
        if role == .front { frontCubeData = data } else { rearCubeData = data }
        cubeLock.unlock()
    }

    func measureScene(of image: CIImage) -> SceneMetrics {
        let extent = image.extent
        guard !extent.isEmpty, extent.width > 0, extent.height > 0 else { return .neutral }

        let filter = CIFilter(name: "CIAreaAverage", parameters: [
            kCIInputImageKey: image,
            kCIInputExtentKey: CIVector(cgRect: extent)
        ])
        guard let output = filter?.outputImage else { return .neutral }

        var pixel = [UInt8](repeating: 0, count: 4)
        meterContext.render(
            output,
            toBitmap: &pixel,
            rowBytes: 4,
            bounds: CGRect(x: 0, y: 0, width: 1, height: 1),
            format: .RGBA8,
            colorSpace: srgbSpace
        )

        let r = Float(pixel[0]) / 255.0
        let g = Float(pixel[1]) / 255.0
        let b = Float(pixel[2]) / 255.0
        let luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
        let warmth = max(-0.5, min(0.5, r - b))
        let lowLight = max(0.0, min(1.0, (0.34 - luma) / 0.24))
        return SceneMetrics(averageLuma: luma, averageWarmth: warmth, isLowLight: lowLight)
    }

    /// Single-pass separated rendering pipeline shared by BOTH live preview and still capture.
    /// When `emulate5MP` is true (front-camera optional mode), downsamples AFTER texture rendering
    /// using high-quality Lanczos resampling to ~5.0 MP (2592x1944 at 4:3) with ZERO post-resize sharpening.
    func process(
        _ input: CIImage,
        metrics: SceneMetrics,
        sensorRole: CameraSensorRole,
        hdrMode: HDRMode,
        isStillCapture: Bool,
        emulate5MP: Bool = false
    ) -> CIImage {
        let originalExtent = input.extent
        let profile = activeProfile(for: sensorRole)
        let condition = metrics.condition
        var img = input

        // Stage 2: White Balance Correction (single stage — zero yellow cast, zero double-warming!)
        img = applyWhiteBalance(img, profile: profile, metrics: metrics, condition: condition)

        // Stage 3: Exposure Rendering (prevents bright blown faces & clipped daylight; never lifts dark scenes)
        img = applyExposureRendering(img, profile: profile, metrics: metrics)

        // Stage 4: Tone Mapping (+ mild global contrast + optional subtle Auto-HDR roll-off)
        img = applyToneCurve(img, profile: profile, condition: condition, hdrMode: hdrMode, metrics: metrics)

        // Stage 5: Color Rendering (3D LUT — zero extra warmth added here!)
        img = applyColorRendering(img, sensorRole: sensorRole)

        // Stage 6: Noise Reduction (minimal adaptive still-only; preserves pores & texture)
        if isStillCapture {
            img = applyNoiseReduction(img, profile: profile, condition: condition, metrics: metrics)
        }

        // Stage 7: Texture Rendering / Restrained Sharpening (zero halos, zero post-resize sharpen!)
        img = applySharpening(img, profile: profile, metrics: metrics)
        img = img.cropped(to: originalExtent)

        // Stage 8: Optional High-Quality 5MP Emulation Resample (iPhone 6s FaceTime HD 5.04 MP)
        if isStillCapture && emulate5MP && sensorRole == .front {
            img = downsampleTo5MP(img)
        }

        return img
    }

    /// High-quality Lanczos resample to ~5.04 MP (2592x1944 for 4:3) preserving aspect ratio.
    /// Never upscales smaller captures and applies zero sharpening after resizing.
    private func downsampleTo5MP(_ input: CIImage) -> CIImage {
        let targetPixels: CGFloat = 5_038_848.0 // 2592 * 1944
        let currentPixels = input.extent.width * input.extent.height
        guard currentPixels > targetPixels * 1.05,
              let lanczos = CIFilter(name: "CILanczosScaleTransform") else {
            return input
        }
        let scale = sqrt(targetPixels / currentPixels)
        lanczos.setValue(input, forKey: kCIInputImageKey)
        lanczos.setValue(scale, forKey: kCIInputScaleKey)
        lanczos.setValue(1.0, forKey: kCIInputAspectRatioKey)
        return lanczos.outputImage ?? input
    }

    // MARK: - Stage 2: White Balance Correction
    private func applyWhiteBalance(_ input: CIImage, profile: IPhone6sProfile, metrics: SceneMetrics, condition: SceneCondition) -> CIImage {
        let tempDelta: CGFloat
        let tint: CGFloat
        switch condition {
        case .daylight:
            tempDelta = profile.daylightTempDeltaK
            tint = profile.daylightTint
        case .indoor:
            tempDelta = profile.indoorTempDeltaK
            tint = profile.indoorTint
        case .lowLight:
            tempDelta = profile.lowLightTempDeltaK
            tint = profile.indoorTint * 0.5
        }

        // Damp warmth aggressively when image is already warm (prevents yellow indoor skin!)
        let warmDamp = max(0.0, 1.0 - max(0.0, CGFloat(metrics.averageWarmth)) * 3.5 * profile.warmSceneDamping)
        let effectiveDelta = tempDelta > 0 ? tempDelta * warmDamp : tempDelta
        guard abs(effectiveDelta) > 4.0 || abs(tint) > 0.1 else { return input }

        guard let wb = CIFilter(name: "CITemperatureAndTint") else { return input }
        wb.setValue(input, forKey: kCIInputImageKey)
        wb.setValue(CIVector(x: 6500, y: 0), forKey: "inputNeutral")
        wb.setValue(CIVector(x: 6500.0 - effectiveDelta, y: tint), forKey: "inputTargetNeutral")
        return wb.outputImage ?? input
    }

    // MARK: - Stage 3: Exposure Rendering
    private func applyExposureRendering(_ input: CIImage, profile: IPhone6sProfile, metrics: SceneMetrics) -> CIImage {
        var ev = profile.exposureOffsetEV
        if metrics.averageLuma > 0.58 {
            let t = min(1.0, (metrics.averageLuma - 0.58) / 0.28)
            ev += profile.maxBrightScenePullEV * t
        } else if metrics.averageLuma > 0.44 && metrics.averageWarmth > 0.04 {
            // Gentle guard against excessively bright indoor faces without darkening mid-shadows
            ev += profile.skinHighlightGuardEV * min(1.0, (metrics.averageLuma - 0.44) / 0.16)
        }
        guard abs(ev) > 0.005, let exp = CIFilter(name: "CIExposureAdjust") else { return input }
        exp.setValue(input, forKey: kCIInputImageKey)
        exp.setValue(ev, forKey: kCIInputEVKey)
        return exp.outputImage ?? input
    }

    // MARK: - Stage 4: Tone Curve
    private func applyToneCurve(_ input: CIImage, profile: IPhone6sProfile, condition: SceneCondition, hdrMode: HDRMode, metrics: SceneMetrics) -> CIImage {
        var img = input

        if hdrMode == .auto && metrics.averageLuma > 0.26 {
            if let hs = CIFilter(name: "CIHighlightShadowAdjust") {
                hs.setValue(img, forKey: kCIInputImageKey)
                hs.setValue(profile.hdrHighlightCompression, forKey: "inputHighlightAmount")
                hs.setValue(0.02, forKey: "inputShadowAmount")
                hs.setValue(0.0, forKey: "inputRadius")
                if let out = hs.outputImage { img = out }
            }
        }

        let shadowOut = (hdrMode == .auto) ? profile.hdrShadowKneeOut : profile.shadowKneeOut
        let ceiling = (hdrMode == .auto) ? profile.hdrHighlightCeiling : profile.highlightCeiling
        if let curve = CIFilter(name: "CIToneCurve") {
            curve.setValue(img, forKey: kCIInputImageKey)
            curve.setValue(CIVector(x: 0.00, y: profile.blackPoint), forKey: "inputPoint0")
            curve.setValue(CIVector(x: 0.22, y: shadowOut), forKey: "inputPoint1")
            curve.setValue(CIVector(x: 0.50, y: profile.midtoneOut), forKey: "inputPoint2")
            curve.setValue(CIVector(x: 0.76, y: profile.highlightKneeOut), forKey: "inputPoint3")
            curve.setValue(CIVector(x: 1.00, y: ceiling), forKey: "inputPoint4")
            if let out = curve.outputImage { img = out }
        }

        let targetContrast: CGFloat
        switch condition {
        case .daylight: targetContrast = profile.daylightContrast
        case .indoor: targetContrast = profile.indoorContrast
        case .lowLight: targetContrast = profile.lowLightContrast
        }
        if abs(targetContrast - 1.0) > 0.004, let cc = CIFilter(name: "CIColorControls") {
            cc.setValue(img, forKey: kCIInputImageKey)
            cc.setValue(targetContrast, forKey: kCIInputContrastKey)
            cc.setValue(1.0, forKey: kCIInputSaturationKey)
            cc.setValue(0.0, forKey: kCIInputBrightnessKey)
            if let out = cc.outputImage { img = out }
        }
        return img
    }

    // MARK: - Stage 5: Color Rendering (3D LUT, zero double-warming!)
    private func applyColorRendering(_ input: CIImage, sensorRole: CameraSensorRole) -> CIImage {
        cubeLock.lock()
        let cubeData = (sensorRole == .front) ? frontCubeData : rearCubeData
        cubeLock.unlock()

        guard let cube = CIFilter(name: "CIColorCubeWithColorSpace") else { return input }
        cube.setValue(input, forKey: kCIInputImageKey)
        cube.setValue(Self.cubeDimension, forKey: "inputCubeDimension")
        cube.setValue(cubeData, forKey: "inputCubeData")
        cube.setValue(srgbSpace, forKey: "inputColorSpace")
        return cube.outputImage ?? input
    }

    // MARK: - Stage 6: Minimal Adaptive Noise Reduction
    private func applyNoiseReduction(_ input: CIImage, profile: IPhone6sProfile, condition: SceneCondition, metrics: SceneMetrics) -> CIImage {
        guard condition != .daylight else { return input }
        let nrLevel: Float = (condition == .lowLight)
            ? profile.lowLightNoiseReduction * max(0.35, metrics.isLowLight)
            : profile.indoorNoiseReduction
        guard nrLevel > 0.0005, let nr = CIFilter(name: "CINoiseReduction") else { return input }
        nr.setValue(input, forKey: kCIInputImageKey)
        nr.setValue(nrLevel, forKey: "inputNoiseLevel")
        nr.setValue(0.14, forKey: "inputSharpness")
        return nr.outputImage ?? input
    }

    // MARK: - Stage 7: Restrained Sharpening
    private func applySharpening(_ input: CIImage, profile: IPhone6sProfile, metrics: SceneMetrics) -> CIImage {
        let sharp = profile.baseSharpness * (1.0 - metrics.isLowLight * 0.5)
        guard sharp > 0.01, let sh = CIFilter(name: "CISharpenLuminance") else { return input }
        sh.setValue(input, forKey: kCIInputImageKey)
        sh.setValue(sharp, forKey: kCIInputSharpnessKey)
        sh.setValue(profile.sharpnessRadius, forKey: kCIInputRadiusKey)
        return sh.outputImage ?? input
    }

    // MARK: - Stage 8: Final High-Quality Export
    func encodeJPEG(from image: CIImage, metadata: [String: Any]?, quality: CGFloat = 0.96) -> Data? {
        guard let cgImage = ciContext.createCGImage(image, from: image.extent, format: .RGBA8, colorSpace: outputColorSpace) else {
            return nil
        }

        var props: [CFString: Any] = [
            kCGImageDestinationLossyCompressionQuality: quality
        ]
        if var meta = metadata {
            meta[kCGImagePropertyOrientation as String] = 1
            if var tiff = meta[kCGImagePropertyTIFFDictionary as String] as? [String: Any] {
                tiff[kCGImagePropertyTIFFOrientation as String] = 1
                meta[kCGImagePropertyTIFFDictionary as String] = tiff
            }
            for (k, v) in meta {
                props[k as CFString] = v
            }
        }

        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(data, "public.jpeg" as CFString, 1, nil) else {
            return nil
        }
        CGImageDestinationAddImage(dest, cgImage, props as CFDictionary)
        guard CGImageDestinationFinalize(dest) else { return nil }
        return data as Data
    }

    // MARK: - 3D LUT Color Cube Generation (Pure Saturation/Hue Balance — ZERO Extra Yellow Bias!)
    private static func buildColorCubeData(dimension n: Int, profile: IPhone6sProfile) -> Data {
        let count = n * n * n * 4
        var buffer = [Float](repeating: 0, count: count)
        var offset = 0

        for bIdx in 0..<n {
            let bIn = Float(bIdx) / Float(n - 1)
            for gIdx in 0..<n {
                let gIn = Float(gIdx) / Float(n - 1)
                for rIdx in 0..<n {
                    let rIn = Float(rIdx) / Float(n - 1)

                    var (h, s, v) = rgbToHSV(r: rIn, g: gIn, b: bIn)
                    let deg = h * 360.0

                    let wRed = circularWeight(deg: deg, center: 0.0, width: 22.0)
                    let wSkin = circularWeight(deg: deg, center: 28.0, width: 24.0)
                    let wGreen = circularWeight(deg: deg, center: 118.0, width: 42.0)
                    let wBlue = circularWeight(deg: deg, center: 214.0, width: 32.0)

                    var satMult = Float(profile.globalSaturation)
                    satMult = lerp(satMult, Float(profile.skinSaturation), wSkin * 0.78)
                    satMult = lerp(satMult, Float(profile.redSaturation), wRed * 0.70)
                    satMult = lerp(satMult, Float(profile.greenSaturation), wGreen * 0.85)
                    satMult = lerp(satMult, Float(profile.blueSkySaturation), wBlue * 0.65)

                    // Keep deep shadows neutral & crisp (no muddy cast)
                    let luma = 0.2126 * rIn + 0.7152 * gIn + 0.0722 * bIn
                    satMult *= lerp(0.88, 1.0, smoothstep(0.02, 0.14, luma))

                    // Subtle natural foliage hue restraint
                    if wGreen > 0.01 && s > 0.08 && abs(profile.greenHueShiftDegrees) > 0.05 {
                        let shiftDeg = Float(profile.greenHueShiftDegrees) * wGreen * smoothstep(0.08, 0.35, s)
                        h = (h - shiftDeg / 360.0).truncatingRemainder(dividingBy: 1.0)
                        if h < 0 { h += 1.0 }
                    }

                    // Subtle richness on genuine reds
                    if wRed > 0.01 && s > 0.18 && abs(profile.redLuminanceShift) > 0.001 {
                        v = max(0.0, v + Float(profile.redLuminanceShift) * wRed * smoothstep(0.18, 0.65, s))
                    }

                    s = max(0.0, min(1.0, s * satMult))
                    let (r, g, b) = hsvToRGB(h: h, s: s, v: v)

                    buffer[offset] = r
                    buffer[offset + 1] = g
                    buffer[offset + 2] = b
                    buffer[offset + 3] = 1.0
                    offset += 4
                }
            }
        }

        return buffer.withUnsafeBufferPointer { Data(buffer: $0) }
    }

    private static func circularWeight(deg: Float, center: Float, width: Float) -> Float {
        var diff = abs(deg - center)
        if diff > 180.0 { diff = 360.0 - diff }
        if diff >= width { return 0.0 }
        let t = 1.0 - diff / width
        return t * t * (3.0 - 2.0 * t)
    }

    private static func smoothstep(_ edge0: Float, _ edge1: Float, _ x: Float) -> Float {
        let t = max(0.0, min(1.0, (x - edge0) / max(edge1 - edge0, 0.0001)))
        return t * t * (3.0 - 2.0 * t)
    }

    private static func lerp(_ a: Float, _ b: Float, _ t: Float) -> Float {
        a + (b - a) * t
    }

    private static func rgbToHSV(r: Float, g: Float, b: Float) -> (Float, Float, Float) {
        let maxC = max(r, max(g, b))
        let minC = min(r, min(g, b))
        let delta = maxC - minC
        var h: Float = 0.0
        if delta > 0.00001 {
            if maxC == r {
                h = ((g - b) / delta).truncatingRemainder(dividingBy: 6.0)
            } else if maxC == g {
                h = ((b - r) / delta) + 2.0
            } else {
                h = ((r - g) / delta) + 4.0
            }
            h /= 6.0
            if h < 0.0 { h += 1.0 }
        }
        let s = maxC > 0.00001 ? delta / maxC : 0.0
        return (h, s, maxC)
    }

    private static func hsvToRGB(h: Float, s: Float, v: Float) -> (Float, Float, Float) {
        let h6 = h * 6.0
        let i = Int(floor(h6)) % 6
        let f = h6 - floor(h6)
        let p = v * (1.0 - s)
        let q = v * (1.0 - f * s)
        let t = v * (1.0 - (1.0 - f) * s)
        switch i {
        case 0: return (v, t, p)
        case 1: return (q, v, p)
        case 2: return (p, v, t)
        case 3: return (p, q, v)
        case 4: return (t, p, v)
        default: return (v, p, q)
        }
    }
}
