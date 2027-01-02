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

/// Calibration parameters for recreating the natural, restrained photographic rendering
/// of the 2015 iPhone 6s camera on modern iPhone 15 hardware.
/// All parameters are exposed internally so they can be calibrated against real iPhone 6s references.
struct IPhone6sProfile: Equatable {
    // Base white balance (Temperature delta from 6500K neutral + Tint offset)
    var daylightWarmthKelvin: CGFloat = 180
    var indoorWarmthKelvin: CGFloat = 45
    var lowLightWarmthKelvin: CGFloat = 30
    var tintOffset: CGFloat = 0.0
    var indoorTintOffset: CGFloat = -1.0
    var warmSceneDamping: CGFloat = 0.65

    // Global exposure & contrast trim (kept restrained; user EV runs on AVCaptureDevice hardware!)
    var exposureOffsetEV: Float = 0.0
    var maxBrightScenePullEV: Float = -0.14
    var daylightContrast: CGFloat = 1.02
    var indoorContrast: CGFloat = 1.00
    var lowLightContrast: CGFloat = 0.99

    // Saturation & hue science (3D color cube)
    var globalSaturation: CGFloat = 0.91
    var skinSaturation: CGFloat = 0.98
    var redSaturation: CGFloat = 1.04
    var greenSaturation: CGFloat = 0.84
    var blueSkySaturation: CGFloat = 0.94
    var redLuminanceShift: CGFloat = -0.018
    var greenHueShiftDegrees: CGFloat = 2.5

    // Global CIToneCurve shaping (moderate contrast, natural blacks, soft highlight roll-off, zero HDR halos)
    var blackPointLift: CGFloat = 0.00
    var shadowKneeOut: CGFloat = 0.195      // at input 0.22
    var midtoneOut: CGFloat = 0.505         // at input 0.50
    var highlightKneeOut: CGFloat = 0.770   // at input 0.76
    var highlightCeiling: CGFloat = 0.975   // at input 1.00

    // Gentle Auto-HDR curve offsets (only used when HDR mode is .auto)
    var hdrShadowKneeOut: CGFloat = 0.214
    var hdrHighlightCeiling: CGFloat = 0.955
    var hdrHighlightCompression: Float = 0.86

    // Restrained sharpening & adaptive minimal noise reduction (zero beauty smoothing)
    var baseSharpness: Float = 0.14
    var sharpnessRadius: Float = 1.2
    var lowLightNoiseReduction: Float = 0.004
    var indoorNoiseReduction: Float = 0.0015

    // Subtle luminance-neutral warmth bias in midtones/highlights (0 = neutral)
    var midHighlightWarmBias: CGFloat = 0.013

    static let authentic6s = IPhone6sProfile()
}

/// Fast scene statistics used to adapt processing gently across daylight, indoor, and low-light scenes.
struct SceneMetrics {
    var averageLuma: Float = 0.45
    var averageWarmth: Float = 0.0  // (R - B) normalized
    var isLowLight: Float = 0.0     // 0 = bright, 1 = dim indoor/night

    var condition: SceneCondition {
        if isLowLight >= 0.40 { return .lowLight }
        if averageLuma < 0.52 || averageWarmth >= 0.12 { return .indoor }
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

/// Thread-safe, Metal-backed Core Image rendering engine shared by BOTH
/// the live MTKView preview and AVCapturePhotoOutput still capture (single pass, exact parity).
final class IPhone6sImageProcessor {
    static let shared = IPhone6sImageProcessor()

    let mtlDevice: MTLDevice?
    let ciContext: CIContext
    let outputColorSpace: CGColorSpace

    var profile: IPhone6sProfile {
        didSet {
            guard profile != oldValue else { return }
            cubeLock.lock()
            cachedCubeData = Self.buildColorCubeData(dimension: Self.cubeDimension, profile: profile)
            cubeLock.unlock()
        }
    }

    private static let cubeDimension = 32
    private let cubeLock = NSLock()
    private var cachedCubeData: Data
    private let srgbSpace = CGColorSpace(name: CGColorSpace.sRGB)!
    private let meterContext: CIContext

    private init(profile: IPhone6sProfile = .authentic6s) {
        self.profile = profile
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

        // Tiny CPU-light meter context for sampling 1x1 scene statistics
        self.meterContext = CIContext(options: [
            .workingColorSpace: srgbSpace,
            .cacheIntermediates: false
        ])
        self.cachedCubeData = Self.buildColorCubeData(dimension: Self.cubeDimension, profile: profile)
    }

    /// Computes scene average luminance & warmth using CIAreaAverage (fast ~1x1 read).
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
        let lowLight = max(0.0, min(1.0, (0.36 - luma) / 0.26))
        return SceneMetrics(averageLuma: luma, averageWarmth: warmth, isLowLight: lowLight)
    }

    /// Single-pass iPhone 6s photographic pipeline.
    /// NOTE: Hardware user EV (`exposureTargetBias`) is applied physically on AVCaptureDevice,
    /// so we NEVER apply user EV a second time here (prevents double-processing).
    func process(_ input: CIImage, metrics: SceneMetrics, hdrMode: HDRMode, isStillCapture: Bool) -> CIImage {
        let originalExtent = input.extent
        var img = input

        // 1. Subtle calibration exposure trim + adaptive highlight guard
        //    (never artificially brightens dark/low-light scenes!).
        var trimEV = profile.exposureOffsetEV
        if metrics.averageLuma > 0.62 {
            let t = min(1.0, (metrics.averageLuma - 0.62) / 0.28)
            trimEV += profile.maxBrightScenePullEV * t
        }
        if abs(trimEV) > 0.004 {
            if let exp = CIFilter(name: "CIExposureAdjust") {
                exp.setValue(img, forKey: kCIInputImageKey)
                exp.setValue(trimEV, forKey: kCIInputEVKey)
                if let out = exp.outputImage { img = out }
            }
        }

        // 2. Scene-aware white balance (daylight / indoor / low-light; damped in already-warm rooms)
        let condition = metrics.condition
        let baseWarmth: CGFloat
        let baseTint: CGFloat
        let targetContrast: CGFloat
        switch condition {
        case .daylight:
            baseWarmth = profile.daylightWarmthKelvin
            baseTint = profile.tintOffset
            targetContrast = profile.daylightContrast
        case .indoor:
            baseWarmth = profile.indoorWarmthKelvin
            baseTint = profile.tintOffset + profile.indoorTintOffset
            targetContrast = profile.indoorContrast
        case .lowLight:
            baseWarmth = profile.lowLightWarmthKelvin
            baseTint = profile.tintOffset
            targetContrast = profile.lowLightContrast
        }

        let warmthFactor = max(0.15, 1.0 - max(0.0, CGFloat(metrics.averageWarmth)) * 2.8 * profile.warmSceneDamping)
        let targetTemp = 6500.0 - baseWarmth * warmthFactor
        if let wb = CIFilter(name: "CITemperatureAndTint") {
            wb.setValue(img, forKey: kCIInputImageKey)
            wb.setValue(CIVector(x: 6500, y: 0), forKey: "inputNeutral")
            wb.setValue(CIVector(x: targetTemp, y: baseTint * warmthFactor), forKey: "inputTargetNeutral")
            if let out = wb.outputImage { img = out }
        }

        // 3. Mild adaptive highlight compression (ONLY on Auto-HDR to prevent aggressive HDR / halos)
        if hdrMode == .auto && metrics.averageLuma > 0.26 {
            if let hs = CIFilter(name: "CIHighlightShadowAdjust") {
                hs.setValue(img, forKey: kCIInputImageKey)
                hs.setValue(profile.hdrHighlightCompression, forKey: "inputHighlightAmount")
                hs.setValue(0.04, forKey: "inputShadowAmount")
                hs.setValue(0.0, forKey: "inputRadius")
                if let out = hs.outputImage { img = out }
            }
        }

        // 4. Global iPhone 6s tone curve (moderate contrast, slightly deeper blacks, soft highlight roll-off)
        let shadowOut = (hdrMode == .auto) ? profile.hdrShadowKneeOut : profile.shadowKneeOut
        let ceiling = (hdrMode == .auto) ? profile.hdrHighlightCeiling : profile.highlightCeiling
        if let curve = CIFilter(name: "CIToneCurve") {
            curve.setValue(img, forKey: kCIInputImageKey)
            curve.setValue(CIVector(x: 0.00, y: profile.blackPointLift), forKey: "inputPoint0")
            curve.setValue(CIVector(x: 0.22, y: shadowOut), forKey: "inputPoint1")
            curve.setValue(CIVector(x: 0.50, y: profile.midtoneOut), forKey: "inputPoint2")
            curve.setValue(CIVector(x: 0.76, y: profile.highlightKneeOut), forKey: "inputPoint3")
            curve.setValue(CIVector(x: 1.00, y: ceiling), forKey: "inputPoint4")
            if let out = curve.outputImage { img = out }
        }

        // 4b. Moderate scene-aware contrast trim (skipped when ~1.0 to save GPU pass)
        if abs(targetContrast - 1.0) > 0.005 {
            if let cc = CIFilter(name: "CIColorControls") {
                cc.setValue(img, forKey: kCIInputImageKey)
                cc.setValue(targetContrast, forKey: kCIInputContrastKey)
                cc.setValue(1.0, forKey: kCIInputSaturationKey)
                cc.setValue(0.0, forKey: kCIInputBrightnessKey)
                if let out = cc.outputImage { img = out }
            }
        }

        // 5. Scene-calibrated 3D Color Cube (restrained saturation, skin preservation, rich controlled reds,
        //    muted realistic greens, natural blue skies, zero teal/orange grading)
        cubeLock.lock()
        let cubeData = cachedCubeData
        cubeLock.unlock()

        if let cube = CIFilter(name: "CIColorCubeWithColorSpace") {
            cube.setValue(img, forKey: kCIInputImageKey)
            cube.setValue(Self.cubeDimension, forKey: "inputCubeDimension")
            cube.setValue(cubeData, forKey: "inputCubeData")
            cube.setValue(srgbSpace, forKey: "inputColorSpace")
            if let out = cube.outputImage { img = out }
        }

        // 6. Adaptive minimal noise reduction (still capture in indoor/low-light ONLY — keeps natural texture!)
        if isStillCapture && condition != .daylight {
            let nrLevel: Float = (condition == .lowLight)
                ? profile.lowLightNoiseReduction * max(0.4, metrics.isLowLight)
                : profile.indoorNoiseReduction
            if nrLevel > 0.0005, let nr = CIFilter(name: "CINoiseReduction") {
                nr.setValue(img, forKey: kCIInputImageKey)
                nr.setValue(nrLevel, forKey: "inputNoiseLevel")
                nr.setValue(0.18, forKey: "inputSharpness")
                if let out = nr.outputImage { img = out }
            }
        }

        // 7. Restrained luminance sharpening (natural skin/fabric/hair texture, zero over-sharpened halos)
        let sharp = profile.baseSharpness * (1.0 - metrics.isLowLight * 0.45)
        if sharp > 0.01 {
            if let sh = CIFilter(name: "CISharpenLuminance") {
                sh.setValue(img, forKey: kCIInputImageKey)
                sh.setValue(sharp, forKey: kCIInputSharpnessKey)
                sh.setValue(profile.sharpnessRadius, forKey: kCIInputRadiusKey)
                if let out = sh.outputImage { img = out }
            }
        }

        return img.cropped(to: originalExtent)
    }

    /// Encodes a processed CIImage as high-quality JPEG preserving color space & EXIF metadata
    /// without double-compression or unwanted borders/watermarks/timestamps.
    func encodeJPEG(from image: CIImage, metadata: [String: Any]?, quality: CGFloat = 0.94) -> Data? {
        guard let cgImage = ciContext.createCGImage(image, from: image.extent, format: .RGBA8, colorSpace: outputColorSpace) else {
            return nil
        }

        var props: [CFString: Any] = [
            kCGImageDestinationLossyCompressionQuality: quality
        ]
        if var meta = metadata {
            // Pixels are already rotated upright, so force orientation = 1 to avoid double rotation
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

    // MARK: - 3D LUT Color Cube Generation (iPhone 6s Color Science)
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

                    // Smooth hue weights (no harsh banding or artificial teal/orange split!)
                    let wRed = circularWeight(deg: deg, center: 0.0, width: 22.0)
                    let wSkin = circularWeight(deg: deg, center: 28.0, width: 24.0)
                    let wGreen = circularWeight(deg: deg, center: 118.0, width: 42.0)
                    let wBlue = circularWeight(deg: deg, center: 214.0, width: 32.0)

                    // Base restrained saturation blended smoothly with region weights
                    var satMult = Float(profile.globalSaturation)
                    satMult = lerp(satMult, Float(profile.skinSaturation), wSkin * 0.78)
                    satMult = lerp(satMult, Float(profile.redSaturation), wRed * 0.70)
                    satMult = lerp(satMult, Float(profile.greenSaturation), wGreen * 0.85)
                    satMult = lerp(satMult, Float(profile.blueSkySaturation), wBlue * 0.65)

                    // Keep deep shadows clean (avoid muddy chroma cast below 0.09 luma)
                    let luma = 0.2126 * rIn + 0.7152 * gIn + 0.0722 * bIn
                    let shadowClean = smoothstep(0.02, 0.14, luma)
                    satMult *= lerp(0.84, 1.0, shadowClean)

                    // Slight natural olive-green shift for authentic 2015 foliage
                    if wGreen > 0.01 && s > 0.08 {
                        let shiftDeg = Float(profile.greenHueShiftDegrees) * wGreen * smoothstep(0.08, 0.35, s)
                        h = (h - shiftDeg / 360.0).truncatingRemainder(dividingBy: 1.0)
                        if h < 0 { h += 1.0 }
                    }

                    // Subtle luminance richness on reds without clipping
                    if wRed > 0.01 && s > 0.18 {
                        v = max(0.0, v + Float(profile.redLuminanceShift) * wRed * smoothstep(0.18, 0.65, s))
                    }

                    s = max(0.0, min(1.0, s * satMult))
                    var (r, g, b) = hsvToRGB(h: h, s: s, v: v)

                    // Very gentle luminance-neutral warmth bias in midtones & highlights only
                    let midHighMask = smoothstep(0.12, 0.55, luma) * (1.0 - smoothstep(0.88, 1.0, luma) * 0.5)
                    let bias = Float(profile.midHighlightWarmBias) * midHighMask
                    r = min(1.0, max(0.0, r + bias))
                    g = min(1.0, max(0.0, g + bias * 0.28))
                    b = min(1.0, max(0.0, b - bias * 1.15))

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
        return a + (b - a) * t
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
