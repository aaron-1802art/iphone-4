import CoreGraphics
import CoreImage
import Foundation
import ImageIO
import Metal
import UIKit

/// Four independent front-camera calibration variants for controlled A/B evaluation
/// against genuine public iPhone 6s FaceTime HD (5MP, f/2.2) reference characteristics.
///
/// NOTE: Kept strictly separate from production `IPhone6sProfile.front6s` and `rear6s`.
/// Does NOT alter rear camera, camera UI, or focus controls.
enum FrontCalibrationVariant: String, CaseIterable {
    case nativeBaseline = "A_NativeBaseline"
    case natural6s      = "B_Natural6s"
    case texture6s      = "C_Texture6s"
    case indoor6s       = "D_Indoor6s"

    var displayTitle: String {
        switch self {
        case .nativeBaseline: return "A: Native Baseline"
        case .natural6s:      return "B: Natural 6S"
        case .texture6s:      return "C: 6S Texture"
        case .indoor6s:       return "D: 6S Indoor"
        }
    }
}

struct FrontVariantParameters: Codable {
    let variant: String
    let useCustomLUT: Bool
    let wbNeutralCoolDeltaK: Double   // 0 = neutral; positive = cooler (cancels yellow indoor bulb cast)
    let wbTint: Double
    let exposurePullEV: Double        // highlight guard only (<= 0; never artificially brightens)
    let shadowKneeOutAt022: Double    // 0.22 = untouched (no shadow lifting!)
    let highlightKneeOutAt076: Double
    let highlightCeilingAt100: Double
    let saturation: Double
    let contrast: Double
    let noiseReduction: Double
    let sharpening: Double
    let sharpeningRadius: Double
}

struct CalibrationExportReport: Codable {
    let timestamp: String
    let captureAPI: String
    let photoQualityPrioritization: String
    let faceMeteringEnabled: Bool
    let originalWidth: Int
    let originalHeight: Int
    let exportColorSpace: String
    let jpegQuality: Double
    let sceneAverageLuma: Float
    let sceneAverageWarmth: Float
    let sceneCondition: String
    let variants: [FrontVariantParameters]
}

/// Experimental calibration lab that generates all 4 identical-crop, identical-orientation,
/// consistent-sRGB comparison variants + a labeled 2x2 contact sheet from one unmodified
/// AVCapturePhotoOutput JPEG capture.
final class Front6sCalibrationLab {
    static let shared = Front6sCalibrationLab()

    private let srgbSpace = CGColorSpace(name: CGColorSpace.sRGB)!
    private let ciContext: CIContext

    private init() {
        let workingSpace = CGColorSpace(name: CGColorSpace.extendedLinearSRGB) ?? CGColorSpace(name: CGColorSpace.sRGB)!
        if let device = MTLCreateSystemDefaultDevice() {
            self.ciContext = CIContext(mtlDevice: device, options: [
                .workingColorSpace: workingSpace,
                .outputColorSpace: CGColorSpace(name: CGColorSpace.sRGB)!,
                .cacheIntermediates: false
            ])
        } else {
            self.ciContext = CIContext(options: [
                .workingColorSpace: workingSpace,
                .outputColorSpace: CGColorSpace(name: CGColorSpace.sRGB)!,
                .cacheIntermediates: false
            ])
        }
    }

    /// Computes exact scene-dependent parameters for each of the 4 variants.
    /// Zero fixed +75K daylight warmth, zero 32³ LUT, zero beauty smoothing, zero fake grain.
    func parameters(for variant: FrontCalibrationVariant, metrics: SceneMetrics) -> FrontVariantParameters {
        switch variant {
        case .nativeBaseline:
            return FrontVariantParameters(
                variant: variant.displayTitle,
                useCustomLUT: false,
                wbNeutralCoolDeltaK: 0.0,
                wbTint: 0.0,
                exposurePullEV: 0.0,
                shadowKneeOutAt022: 0.220,
                highlightKneeOutAt076: 0.760,
                highlightCeilingAt100: 1.000,
                saturation: 1.00,
                contrast: 1.00,
                noiseReduction: 0.0,
                sharpening: 0.0,
                sharpeningRadius: 0.0
            )

        case .natural6s:
            // Conservative highlight guard ONLY in bright scenes (no blind underexposure, no shadow lift)
            let brightPull: Double = metrics.averageLuma > 0.62
                ? Double(-0.10 * min(1.0, (metrics.averageLuma - 0.62) / 0.28))
                : 0.0
            return FrontVariantParameters(
                variant: variant.displayTitle,
                useCustomLUT: false,
                wbNeutralCoolDeltaK: 0.0,
                wbTint: 0.0,
                exposurePullEV: brightPull,
                shadowKneeOutAt022: 0.220,     // untouched natural shadows (zero lifting!)
                highlightKneeOutAt076: 0.755,
                highlightCeilingAt100: 0.985,  // conservative soft shoulder
                saturation: 0.94,              // subtle restrained color, natural skin
                contrast: 1.00,
                noiseReduction: 0.0,
                sharpening: 0.0,
                sharpeningRadius: 0.0
            )

        case .texture6s:
            // Starts from B (natural6s), adds ONLY ultra-restrained edge definition (0.025, radius 0.8)
            // with 0.0 NR so pores, eyelashes, eyebrows, facial hair & real luminance noise stay intact.
            let base = parameters(for: .natural6s, metrics: metrics)
            return FrontVariantParameters(
                variant: variant.displayTitle,
                useCustomLUT: false,
                wbNeutralCoolDeltaK: base.wbNeutralCoolDeltaK,
                wbTint: base.wbTint,
                exposurePullEV: base.exposurePullEV,
                shadowKneeOutAt022: base.shadowKneeOutAt022,
                highlightKneeOutAt076: base.highlightKneeOutAt076,
                highlightCeilingAt100: base.highlightCeilingAt100,
                saturation: base.saturation,
                contrast: base.contrast,
                noiseReduction: 0.0,
                sharpening: 0.025,
                sharpeningRadius: 0.8
            )

        case .indoor6s:
            // Starts from B (natural6s), adds scene-dependent neutral indoor WB correction ONLY when
            // warm bulb cast is actually measured (averageWarmth > 0.05) + gentle facial highlight guard.
            let base = parameters(for: .natural6s, metrics: metrics)
            let excessWarmth = max(0.0, Double(metrics.averageWarmth) - 0.05)
            let coolCancelK = min(420.0, excessWarmth * 1800.0)
            let indoorFaceGuard: Double = (metrics.averageLuma > 0.48 && metrics.averageWarmth > 0.04)
                ? Double(-0.08 * min(1.0, (metrics.averageLuma - 0.48) / 0.20))
                : 0.0
            return FrontVariantParameters(
                variant: variant.displayTitle,
                useCustomLUT: false,
                wbNeutralCoolDeltaK: coolCancelK,
                wbTint: 0.0,
                exposurePullEV: min(base.exposurePullEV, indoorFaceGuard),
                shadowKneeOutAt022: base.shadowKneeOutAt022,
                highlightKneeOutAt076: base.highlightKneeOutAt076,
                highlightCeilingAt100: base.highlightCeilingAt100,
                saturation: base.saturation,
                contrast: base.contrast,
                noiseReduction: 0.0,
                sharpening: 0.0,
                sharpeningRadius: 0.0
            )
        }
    }

    func renderVariant(_ input: CIImage, params: FrontVariantParameters) -> CIImage {
        let extent = input.extent
        var img = input

        // 1. White balance (neutral or cool-shift ONLY when warm indoor cast is detected)
        if abs(params.wbNeutralCoolDeltaK) > 4.0 || abs(params.wbTint) > 0.1 {
            if let wb = CIFilter(name: "CITemperatureAndTint") {
                wb.setValue(img, forKey: kCIInputImageKey)
                wb.setValue(CIVector(x: 6500, y: 0), forKey: "inputNeutral")
                // Higher Kelvin in inputTargetNeutral shifts warm/yellow images toward neutral
                wb.setValue(CIVector(x: 6500.0 + params.wbNeutralCoolDeltaK, y: params.wbTint), forKey: "inputTargetNeutral")
                if let out = wb.outputImage { img = out }
            }
        }

        // 2. Exposure guard (never boosts dark scenes)
        if abs(params.exposurePullEV) > 0.005 {
            if let exp = CIFilter(name: "CIExposureAdjust") {
                exp.setValue(img, forKey: kCIInputImageKey)
                exp.setValue(params.exposurePullEV, forKey: kCIInputEVKey)
                if let out = exp.outputImage { img = out }
            }
        }

        // 3. Conservative tone curve (skipped entirely for nativeBaseline)
        let curveChanged = abs(params.shadowKneeOutAt022 - 0.22) > 0.001
            || abs(params.highlightKneeOutAt076 - 0.76) > 0.001
            || abs(params.highlightCeilingAt100 - 1.0) > 0.001
        if curveChanged, let curve = CIFilter(name: "CIToneCurve") {
            curve.setValue(img, forKey: kCIInputImageKey)
            curve.setValue(CIVector(x: 0.00, y: 0.00), forKey: "inputPoint0")
            curve.setValue(CIVector(x: 0.22, y: params.shadowKneeOutAt022), forKey: "inputPoint1")
            curve.setValue(CIVector(x: 0.50, y: 0.50), forKey: "inputPoint2")
            curve.setValue(CIVector(x: 0.76, y: params.highlightKneeOutAt076), forKey: "inputPoint3")
            curve.setValue(CIVector(x: 1.00, y: params.highlightCeilingAt100), forKey: "inputPoint4")
            if let out = curve.outputImage { img = out }
        }

        // 4. Saturation / contrast restraint (no LUT, no warmth injection)
        if abs(params.saturation - 1.0) > 0.004 || abs(params.contrast - 1.0) > 0.004 {
            if let cc = CIFilter(name: "CIColorControls") {
                cc.setValue(img, forKey: kCIInputImageKey)
                cc.setValue(params.saturation, forKey: kCIInputSaturationKey)
                cc.setValue(params.contrast, forKey: kCIInputContrastKey)
                cc.setValue(0.0, forKey: kCIInputBrightnessKey)
                if let out = cc.outputImage { img = out }
            }
        }

        // 5. Restrained edge rendering (C_Texture6s only; 0.0 on A, B, D)
        if params.sharpening > 0.005 {
            if let sh = CIFilter(name: "CISharpenLuminance") {
                sh.setValue(img, forKey: kCIInputImageKey)
                sh.setValue(params.sharpening, forKey: kCIInputSharpnessKey)
                sh.setValue(params.sharpeningRadius, forKey: kCIInputRadiusKey)
                if let out = sh.outputImage { img = out }
            }
        }

        return img.cropped(to: extent)
    }

    /// Exports untouched original + all 4 sRGB-tagged variants + 2x2 labeled comparison sheet + metadata.json
    /// into `Documents/CalibrationLab/<timestamp>_face<on|off>/`.
    @discardableResult
    func exportComparisonSet(
        rawJPEGData: Data,
        metadata: [String: Any]?,
        metrics: SceneMetrics,
        faceMeteringEnabled: Bool,
        qualityPrioritization: String
    ) -> URL? {
        guard let upright = CIImage(data: rawJPEGData, options: [.applyOrientationProperty: true]) else {
            return nil
        }

        let stamp = String(Int(Date().timeIntervalSince1970 * 1000))
        let folderName = "\(stamp)_face\(faceMeteringEnabled ? "ON" : "OFF")"
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let outDir = docs
            .appendingPathComponent("CalibrationLab", isDirectory: true)
            .appendingPathComponent(folderName, isDirectory: true)

        do {
            try FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
            try rawJPEGData.write(to: outDir.appendingPathComponent("0_Original_Untouched.jpg"), options: .atomic)
        } catch {
            return nil
        }

        var renderedCGs: [(FrontCalibrationVariant, CGImage)] = []
        var paramList: [FrontVariantParameters] = []
        let jpegQuality: CGFloat = 0.96

        for variant in FrontCalibrationVariant.allCases {
            let p = parameters(for: variant, metrics: metrics)
            paramList.append(p)
            let ciOut = renderVariant(upright, params: p)
            guard let cg = ciContext.createCGImage(ciOut, from: ciOut.extent, format: .RGBA8, colorSpace: srgbSpace) else {
                continue
            }
            renderedCGs.append((variant, cg))
            if let jpeg = encodeCleanSRGBJPEG(cg, metadata: metadata, quality: jpegQuality) {
                try? jpeg.write(to: outDir.appendingPathComponent("\(variant.rawValue).jpg"), options: .atomic)
            }
        }

        if renderedCGs.count == 4, let sheetCG = renderComparisonSheet(items: renderedCGs, metrics: metrics, faceMeteringEnabled: faceMeteringEnabled),
           let sheetJPEG = encodeCleanSRGBJPEG(sheetCG, metadata: nil, quality: 0.94) {
            try? sheetJPEG.write(to: outDir.appendingPathComponent("Comparison_2x2.jpg"), options: .atomic)
        }

        let report = CalibrationExportReport(
            timestamp: stamp,
            captureAPI: "AVCapturePhotoOutput (native JPEG still — not Bayer RAW)",
            photoQualityPrioritization: qualityPrioritization,
            faceMeteringEnabled: faceMeteringEnabled,
            originalWidth: Int(upright.extent.width),
            originalHeight: Int(upright.extent.height),
            exportColorSpace: "sRGB IEC61966-2.1",
            jpegQuality: Double(jpegQuality),
            sceneAverageLuma: metrics.averageLuma,
            sceneAverageWarmth: metrics.averageWarmth,
            sceneCondition: metrics.condition.rawValue,
            variants: paramList
        )
        if let json = try? JSONEncoder().encode(report) {
            try? json.write(to: outDir.appendingPathComponent("metadata.json"), options: .atomic)
        }

        return outDir
    }

    /// Clean sRGB JPEG encoder stripping conflicting profile/color-space metadata tags
    /// so Apple Photos and macOS ColorSync evaluate all 4 variants identically.
    private func encodeCleanSRGBJPEG(_ cgImage: CGImage, metadata: [String: Any]?, quality: CGFloat) -> Data? {
        var props: [CFString: Any] = [
            kCGImageDestinationLossyCompressionQuality: quality
        ]
        if var meta = metadata {
            meta[kCGImagePropertyOrientation as String] = 1
            meta.removeValue(forKey: kCGImagePropertyProfileName as String)
            if var tiff = meta[kCGImagePropertyTIFFDictionary as String] as? [String: Any] {
                tiff[kCGImagePropertyTIFFOrientation as String] = 1
                meta[kCGImagePropertyTIFFDictionary as String] = tiff
            }
            if var exif = meta[kCGImagePropertyExifDictionary as String] as? [String: Any] {
                exif[kCGImagePropertyExifColorSpace as String] = 1 // sRGB
                meta[kCGImagePropertyExifDictionary as String] = exif
            }
            for (k, v) in meta {
                props[k as CFString] = v
            }
        }
        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(data, "public.jpeg" as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dest, cgImage, props as CFDictionary)
        return CGImageDestinationFinalize(dest) ? (data as Data) : nil
    }

    private func renderComparisonSheet(
        items: [(FrontCalibrationVariant, CGImage)],
        metrics: SceneMetrics,
        faceMeteringEnabled: Bool
    ) -> CGImage? {
        guard let first = items.first?.1 else { return nil }
        let tileW = min(900, first.width)
        let tileH = Int(round(CGFloat(tileW) * CGFloat(first.height) / max(CGFloat(first.width), 1)))
        let pad = 16
        let footerH = 54
        let sheetW = tileW * 2 + pad * 3
        let sheetH = tileH * 2 + pad * 3 + footerH

        let format = UIGraphicsImageRendererFormat()
        format.scale = 1.0
        format.opaque = true
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: sheetW, height: sheetH), format: format)

        let img = renderer.image { ctx in
            UIColor.black.setFill()
            ctx.fill(CGRect(x: 0, y: 0, width: sheetW, height: sheetH))

            for (idx, pair) in items.prefix(4).enumerated() {
                let col = idx % 2
                let row = idx / 2
                let x = pad + col * (tileW + pad)
                let y = pad + row * (tileH + pad)
                let rect = CGRect(x: x, y: y, width: tileW, height: tileH)
                UIImage(cgImage: pair.1).draw(in: rect)

                let labelRect = CGRect(x: x + 10, y: y + 10, width: 220, height: 28)
                UIColor.black.withAlphaComponent(0.68).setFill()
                UIBezierPath(roundedRect: labelRect, cornerRadius: 6).fill()
                let attrs: [NSAttributedString.Key: Any] = [
                    .font: UIFont.systemFont(ofSize: 15, weight: .semibold),
                    .foregroundColor: UIColor.white
                ]
                (pair.0.displayTitle as NSString).draw(at: CGPoint(x: x + 20, y: y + 15), withAttributes: attrs)
            }

            let info = String(
                format: "sRGB • %dx%d • luma %.3f • warmth %+.3f • %@ • faceMeter %@",
                first.width, first.height, metrics.averageLuma, metrics.averageWarmth,
                metrics.condition.rawValue, faceMeteringEnabled ? "ON" : "OFF"
            )
            let fAttrs: [NSAttributedString.Key: Any] = [
                .font: UIFont.monospacedSystemFont(ofSize: 15, weight: .regular),
                .foregroundColor: UIColor(white: 0.85, alpha: 1.0)
            ]
            (info as NSString).draw(at: CGPoint(x: pad, y: sheetH - footerH + 16), withAttributes: fAttrs)
        }
        return img.cgImage
    }
}
