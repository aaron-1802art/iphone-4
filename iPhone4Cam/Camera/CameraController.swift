import AVFoundation
import CoreImage
import UIKit

enum PhotoResolutionMode {
    case standard12MP
    case maxResolution
}

protocol CameraControllerDelegate: AnyObject {
    func cameraController(_ controller: CameraController, didUpdatePreviewImage image: CIImage)
    func cameraController(_ controller: CameraController, didCapturePhotoData data: Data, previewImage: UIImage?, usedRawFallback: Bool)
    func cameraController(_ controller: CameraController, didChangeExposureBias bias: Float)
    func cameraController(_ controller: CameraController, didChangeInterruption interrupted: Bool)
    func cameraController(_ controller: CameraController, didFailWithError error: Error)
}

/// Native AVFoundation camera controller targeting the physical iPhone 15 1x main rear sensor.
/// Video-only session (zero mic capture / zero AudioSession interruption so background music continues).
/// Feeds the single shared Core Image IPhone6sImageProcessor for exact preview & still capture parity.
final class CameraController: NSObject {
    weak var delegate: CameraControllerDelegate?

    let session = AVCaptureSession()
    private let sessionQueue = DispatchQueue(label: "com.iphone6s.camera.session", qos: .userInitiated)
    private let videoOutputQueue = DispatchQueue(label: "com.iphone6s.camera.videoOutput", qos: .userInteractive)

    private let processor = IPhone6sImageProcessor.shared
    private var videoDeviceInput: AVCaptureDeviceInput?
    private let photoOutput = AVCapturePhotoOutput()
    private let videoDataOutput = AVCaptureVideoDataOutput()
    private let metadataOutput = AVCaptureMetadataOutput()
    private let metadataQueue = DispatchQueue(label: "com.iphone6s.camera.metadata", qos: .utility)

    private(set) var currentPosition: AVCaptureDevice.Position = .back
    private(set) var isConfigured = false
    private(set) var currentZoomFactor: CGFloat = 1.0
    private(set) var maxZoomFactor: CGFloat = 5.0
    private(set) var currentExposureBias: Float = 0.0
    private(set) var isAEAFlocked = false
    private(set) var hasManualExposureBias = false

    var flashMode: FlashIconView.Mode = .auto
    var hdrMode: HDRMode = .off
    var resolutionMode: PhotoResolutionMode = .standard12MP
    var keepOriginalForComparison: Bool = true
    /// Optional iPhone 6s FaceTime HD 5MP Lanczos output mode (full-res original always saved separately).
    var frontEmulate5MP: Bool = false
    /// Adjustable Retina Flash screen illumination warmth (0.0 = neutral white, 1.0 = warm True Tone).
    var retinaFlashWarmth: CGFloat = 0.25
    /// Phase 4 experimental switches (default off/unchanged so production behavior & UI remain untouched).
    var calibrationLabCaptureEnabled: Bool = false
    var experimentDisableFaceMetering: Bool = false
    var experimentFrontQualityPrioritization: AVCapturePhotoOutput.QualityPrioritization? = nil

    var sensorRole: CameraSensorRole {
        (currentPosition == .front) ? .front : .rear
    }

    var shouldUseRetinaFlash: Bool {
        guard currentPosition == .front else { return false }
        switch flashMode {
        case .on: return true
        case .auto: return cachedMetrics.isLowLight >= 0.35
        case .off: return false
        }
    }

    var retinaFlashColor: UIColor {
        let w = max(0.0, min(1.0, retinaFlashWarmth))
        return UIColor(red: 1.0, green: 1.0 - w * 0.055, blue: 1.0 - w * 0.14, alpha: 1.0)
    }

    private(set) var supportsMaxResolution = false
    private var standard12MPDimensions: CMVideoDimensions?
    private var maxPhotoDimensionsAvailable: CMVideoDimensions?

    private var frameCounter = 0
    private var cachedMetrics: SceneMetrics = .neutral
    private var pendingCaptureHDR: HDRMode = .off
    private var pendingCaptureRole: CameraSensorRole = .rear
    private var pendingEmulate5MP: Bool = false
    private var lastFaceExposureUpdate: TimeInterval = 0
    private var hasManualFocusPoint = false
    private var observersRegistered = false

    var isMirrored: Bool {
        currentPosition == .front
    }

    var hasFlash: Bool {
        videoDeviceInput?.device.hasFlash ?? false
    }

    func startSessionIfAuthorized(completion: @escaping (AVAuthorizationStatus, Bool) -> Void) {
        let status = AVCaptureDevice.authorizationStatus(for: .video)
        switch status {
        case .authorized:
            configureAndStart { running in
                completion(.authorized, running)
            }
        case .notDetermined:
            // Request video access ONLY (never requests microphone, never interrupts Spotify/Apple Music)
            AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
                guard granted else {
                    DispatchQueue.main.async { completion(.denied, false) }
                    return
                }
                self?.configureAndStart { running in
                    completion(.authorized, running)
                }
            }
        default:
            DispatchQueue.main.async { completion(status, false) }
        }
    }

    func resumeSession() {
        sessionQueue.async { [weak self] in
            guard let self, self.isConfigured, !self.session.isRunning else { return }
            self.session.startRunning()
        }
    }

    func stopSession() {
        sessionQueue.async { [weak self] in
            guard let self, self.session.isRunning else { return }
            self.session.stopRunning()
        }
    }

    func switchCamera(completion: ((Bool) -> Void)? = nil) {
        sessionQueue.async { [weak self] in
            guard let self, self.isConfigured else {
                DispatchQueue.main.async { completion?(false) }
                return
            }

            let newPosition: AVCaptureDevice.Position = (self.currentPosition == .back) ? .front : .back
            guard let newDevice = self.mainPhysicalCamera(for: newPosition) else {
                DispatchQueue.main.async { completion?(false) }
                return
            }

            do {
                let newInput = try AVCaptureDeviceInput(device: newDevice)
                self.session.beginConfiguration()
                if let currentInput = self.videoDeviceInput {
                    self.session.removeInput(currentInput)
                }
                if self.session.canAddInput(newInput) {
                    self.session.addInput(newInput)
                    self.videoDeviceInput = newInput
                    self.currentPosition = newPosition
                    self.currentZoomFactor = 1.0
                    self.maxZoomFactor = min(newDevice.activeFormat.videoMaxZoomFactor, 5.0)
                    self.configureVideoDataConnection()
                    self.configureDeviceDefaults(newDevice)
                    self.updateSupportedDimensions(for: newDevice)
                    self.hasManualExposureBias = false
                    self.hasManualFocusPoint = false
                    self.isAEAFlocked = false
                    self.currentExposureBias = 0.0
                } else if let currentInput = self.videoDeviceInput, self.session.canAddInput(currentInput) {
                    self.session.addInput(currentInput)
                }
                self.session.commitConfiguration()
                DispatchQueue.main.async {
                    self.delegate?.cameraController(self, didChangeExposureBias: 0.0)
                    completion?(true)
                }
            } catch {
                DispatchQueue.main.async { completion?(false) }
            }
        }
    }

    func capturePhoto(videoOrientation: AVCaptureVideoOrientation) {
        sessionQueue.async { [weak self] in
            guard let self, self.isConfigured else { return }

            if let connection = self.photoOutput.connection(with: .video) {
                if connection.isVideoOrientationSupported {
                    connection.videoOrientation = videoOrientation
                }
                if connection.isVideoMirroringSupported {
                    connection.isVideoMirrored = (self.currentPosition == .front)
                }
            }

            let settings: AVCapturePhotoSettings
            if self.photoOutput.availablePhotoCodecTypes.contains(.jpeg) {
                settings = AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.jpeg])
            } else {
                settings = AVCapturePhotoSettings()
            }

            if #available(iOS 16.0, *) {
                if self.resolutionMode == .maxResolution, let maxDim = self.maxPhotoDimensionsAvailable {
                    settings.maxPhotoDimensions = maxDim
                } else if let stdDim = self.standard12MPDimensions {
                    settings.maxPhotoDimensions = stdDim
                }
            } else {
                settings.isHighResolutionPhotoEnabled = self.photoOutput.isHighResolutionCaptureEnabled
            }

            // Avoid excessive modern multi-frame HDR crunch when HDR is Off;
            // allow experimental front-camera override (.speed / .balanced / .quality) for Phase 4 testing.
            let defaultPrio: AVCapturePhotoOutput.QualityPrioritization = (self.hdrMode == .auto) ? .quality : .balanced
            let targetPrio: AVCapturePhotoOutput.QualityPrioritization = (self.sensorRole == .front)
                ? (self.experimentFrontQualityPrioritization ?? defaultPrio)
                : defaultPrio
            if targetPrio.rawValue <= self.photoOutput.maxPhotoQualityPrioritization.rawValue {
                settings.photoQualityPrioritization = targetPrio
            } else {
                settings.photoQualityPrioritization = self.photoOutput.maxPhotoQualityPrioritization
            }

            if let device = self.videoDeviceInput?.device, device.hasFlash, self.photoOutput.supportedFlashModes.contains(.on) {
                switch self.flashMode {
                case .auto: settings.flashMode = .auto
                case .on: settings.flashMode = .on
                case .off: settings.flashMode = .off
                }
            }

            self.pendingCaptureHDR = self.hdrMode
            self.pendingCaptureRole = self.sensorRole
            self.pendingEmulate5MP = (self.sensorRole == .front && self.frontEmulate5MP)
            self.photoOutput.capturePhoto(with: settings, delegate: self)
        }
    }

    /// Real hardware focus + exposure metering at sensor point.
    /// Keeps existing manual exposure bias intact so exposure never jumps unexpectedly.
    func focus(at devicePoint: CGPoint, lock: Bool) {
        sessionQueue.async { [weak self] in
            guard let self, let device = self.videoDeviceInput?.device else { return }
            do {
                try device.lockForConfiguration()
                if device.isFocusPointOfInterestSupported {
                    device.focusPointOfInterest = devicePoint
                    if lock && device.isFocusModeSupported(.locked) {
                        device.focusMode = .autoFocus
                    } else if device.isFocusModeSupported(.autoFocus) {
                        device.focusMode = .autoFocus
                    }
                }
                if device.isExposurePointOfInterestSupported {
                    device.exposurePointOfInterest = devicePoint
                    if device.isExposureModeSupported(.autoExpose) {
                        device.exposureMode = .autoExpose
                    }
                }
                // Re-apply manual bias explicitly if user had adjusted it so tapping doesn't reset EV
                if self.hasManualExposureBias {
                    let clamped = max(device.minExposureTargetBias, min(device.maxExposureTargetBias, self.currentExposureBias))
                    device.setExposureTargetBias(clamped, completionHandler: nil)
                }
                device.isSubjectAreaChangeMonitoringEnabled = !lock
                self.isAEAFlocked = lock
                self.hasManualFocusPoint = true
                device.unlockForConfiguration()
            } catch {
                // Ignore transient hardware lock failure
            }
        }
    }

    /// Adjusts real physical AVCaptureDevice exposure target bias (-2.0 ... +2.0 EV).
    /// Directly changes the captured photograph AND the live preview identically.
    @discardableResult
    func setExposureBias(_ bias: Float) -> Float {
        let clampedUI = max(-2.0, min(2.0, bias))
        currentExposureBias = clampedUI
        hasManualExposureBias = abs(clampedUI) > 0.01

        sessionQueue.async { [weak self] in
            guard let self, let device = self.videoDeviceInput?.device else { return }
            let hwClamped = max(device.minExposureTargetBias, min(device.maxExposureTargetBias, clampedUI))
            do {
                try device.lockForConfiguration()
                device.setExposureTargetBias(hwClamped, completionHandler: nil)
                device.unlockForConfiguration()
                DispatchQueue.main.async {
                    self.delegate?.cameraController(self, didChangeExposureBias: hwClamped)
                }
            } catch {
                // Ignore transient lock failure
            }
        }
        return clampedUI
    }

    /// Resets exposure compensation and returns hardware to continuous autofocus / autoexposure.
    func resetExposureAndFocus() {
        currentExposureBias = 0.0
        hasManualExposureBias = false
        hasManualFocusPoint = false
        isAEAFlocked = false

        sessionQueue.async { [weak self] in
            guard let device = self?.videoDeviceInput?.device else { return }
            do {
                try device.lockForConfiguration()
                device.setExposureTargetBias(0.0, completionHandler: nil)
                if device.isFocusModeSupported(.continuousAutoFocus) {
                    device.focusMode = .continuousAutoFocus
                }
                if device.isExposureModeSupported(.continuousAutoExposure) {
                    device.exposureMode = .continuousAutoExposure
                }
                device.isSubjectAreaChangeMonitoringEnabled = true
                device.unlockForConfiguration()
                DispatchQueue.main.async { [weak self] in
                    guard let self else { return }
                    self.delegate?.cameraController(self, didChangeExposureBias: 0.0)
                }
            } catch {
                // Ignore transient lock failure
            }
        }
    }

    @discardableResult
    func setZoom(factor: CGFloat) -> CGFloat {
        guard let device = videoDeviceInput?.device else { return 1.0 }
        let limit = min(device.activeFormat.videoMaxZoomFactor, 5.0)
        maxZoomFactor = limit
        let clamped = max(1.0, min(factor, limit))
        currentZoomFactor = clamped

        sessionQueue.async {
            do {
                try device.lockForConfiguration()
                device.videoZoomFactor = clamped
                device.unlockForConfiguration()
            } catch {
                // Ignore transient lock failure
            }
        }
        return clamped
    }

    // MARK: - Private Session Setup
    private func configureAndStart(completion: @escaping (Bool) -> Void) {
        sessionQueue.async { [weak self] in
            guard let self else { return }
            if !self.isConfigured {
                self.configureSession()
            }
            self.registerObserversIfNeeded()
            if self.isConfigured && !self.session.isRunning {
                self.session.startRunning()
            }
            let running = self.session.isRunning
            DispatchQueue.main.async {
                completion(running)
            }
        }
    }

    private func configureSession() {
        guard let videoDevice = mainPhysicalCamera(for: currentPosition) else { return }

        session.beginConfiguration()
        session.sessionPreset = .photo

        do {
            let videoInput = try AVCaptureDeviceInput(device: videoDevice)
            if session.canAddInput(videoInput) {
                session.addInput(videoInput)
                videoDeviceInput = videoInput
                maxZoomFactor = min(videoDevice.activeFormat.videoMaxZoomFactor, 5.0)
                configureDeviceDefaults(videoDevice)
            }
        } catch {
            session.commitConfiguration()
            return
        }

        // Photo output (default 12MP-equivalent on iPhone 15, optional Max-Res 48MP when supported)
        if session.canAddOutput(photoOutput) {
            session.addOutput(photoOutput)
            photoOutput.maxPhotoQualityPrioritization = .quality
            if #available(iOS 16.0, *) {
                if let dev = videoDeviceInput?.device {
                    updateSupportedDimensions(for: dev)
                }
            } else {
                photoOutput.isHighResolutionCaptureEnabled = true
            }
        }

        // Video data output drives the real-time Metal + Core Image preview (exact parity with still capture)
        videoDataOutput.alwaysDiscardsLateVideoFrames = true
        videoDataOutput.videoSettings = [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA
        ]
        videoDataOutput.setSampleBufferDelegate(self, queue: videoOutputQueue)
        if session.canAddOutput(videoDataOutput) {
            session.addOutput(videoDataOutput)
            configureVideoDataConnection()
        }

        // Face detection metadata output (powers subtle front-camera face-aware exposure assistance)
        if session.canAddOutput(metadataOutput) {
            session.addOutput(metadataOutput)
            metadataOutput.setMetadataObjectsDelegate(self, queue: metadataQueue)
            if metadataOutput.availableMetadataObjectTypes.contains(.face) {
                metadataOutput.metadataObjectTypes = [.face]
            }
        }

        session.commitConfiguration()
        isConfigured = true
    }

    private func configureVideoDataConnection() {
        guard let connection = videoDataOutput.connection(with: .video) else { return }
        if connection.isVideoOrientationSupported {
            connection.videoOrientation = .portrait
        }
        if connection.isVideoMirroringSupported {
            connection.isVideoMirrored = (currentPosition == .front)
        }
    }

    private func updateSupportedDimensions(for device: AVCaptureDevice) {
        if #available(iOS 16.0, *) {
            let dims = device.activeFormat.supportedMaxPhotoDimensions
            guard !dims.isEmpty else {
                supportsMaxResolution = false
                standard12MPDimensions = nil
                maxPhotoDimensionsAvailable = nil
                return
            }

            // Pick 4:3 dimension closest to 12MP (~4032x3024) as default standard capture
            let targetPixels = 12_200_000.0
            let best12MP = dims.min { a, b in
                let pa = Double(a.width) * Double(a.height)
                let pb = Double(b.width) * Double(b.height)
                return abs(pa - targetPixels) < abs(pb - targetPixels)
            }
            let maxDim = dims.max { a, b in
                (Double(a.width) * Double(a.height)) < (Double(b.width) * Double(b.height))
            }

            standard12MPDimensions = best12MP
            maxPhotoDimensionsAvailable = maxDim
            if let maxDim {
                photoOutput.maxPhotoDimensions = maxDim
                let maxMP = Double(maxDim.width) * Double(maxDim.height) / 1_000_000.0
                supportsMaxResolution = (maxMP >= 20.0)
            } else {
                supportsMaxResolution = false
            }
            if !supportsMaxResolution {
                resolutionMode = .standard12MP
            }
        } else {
            supportsMaxResolution = false
        }
    }

    private func configureDeviceDefaults(_ device: AVCaptureDevice) {
        do {
            try device.lockForConfiguration()
            device.videoZoomFactor = 1.0
            if device.isFocusModeSupported(.continuousAutoFocus) {
                device.focusMode = .continuousAutoFocus
            }
            if device.isExposureModeSupported(.continuousAutoExposure) {
                device.exposureMode = .continuousAutoExposure
            }
            if device.isWhiteBalanceModeSupported(.continuousAutoWhiteBalance) {
                device.whiteBalanceMode = .continuousAutoWhiteBalance
            }
            device.isSubjectAreaChangeMonitoringEnabled = true
            device.unlockForConfiguration()
        } catch {
            // Ignore hardware config error
        }
    }

    /// Explicitly selects the physical 1x main wide-angle camera (never virtual zoom switch surprises).
    private func mainPhysicalCamera(for position: AVCaptureDevice.Position) -> AVCaptureDevice? {
        if let wide = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: position) {
            return wide
        }
        return AVCaptureDevice.default(for: .video)
    }

    private func registerObserversIfNeeded() {
        guard !observersRegistered else { return }
        observersRegistered = true
        let nc = NotificationCenter.default
        nc.addObserver(
            self,
            selector: #selector(handleSubjectAreaChange),
            name: .AVCaptureDeviceSubjectAreaDidChange,
            object: nil
        )
        nc.addObserver(
            self,
            selector: #selector(handleSessionWasInterrupted),
            name: .AVCaptureSessionWasInterrupted,
            object: session
        )
        nc.addObserver(
            self,
            selector: #selector(handleSessionInterruptionEnded),
            name: .AVCaptureSessionInterruptionEnded,
            object: session
        )
    }

    @objc private func handleSubjectAreaChange() {
        // Return cleanly to continuous autofocus/exposure when scene moves,
        // unless user explicitly locked AE/AF or dialed a manual exposure bias.
        guard !isAEAFlocked, !hasManualExposureBias else { return }
        sessionQueue.async { [weak self] in
            guard let device = self?.videoDeviceInput?.device else { return }
            do {
                try device.lockForConfiguration()
                if device.isFocusModeSupported(.continuousAutoFocus) {
                    device.focusMode = .continuousAutoFocus
                }
                if device.isExposureModeSupported(.continuousAutoExposure) {
                    device.exposureMode = .continuousAutoExposure
                }
                device.unlockForConfiguration()
            } catch {
                // Ignore
            }
        }
    }

    @objc private func handleSessionWasInterrupted() {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.delegate?.cameraController(self, didChangeInterruption: true)
        }
    }

    @objc private func handleSessionInterruptionEnded() {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.delegate?.cameraController(self, didChangeInterruption: false)
        }
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }
}

// MARK: - Live Frame Processing (exact Core Image pipeline!)
extension CameraController: AVCaptureVideoDataOutputSampleBufferDelegate {
    func captureOutput(
        _ output: AVCaptureOutput,
        didOutput sampleBuffer: CMSampleBuffer,
        from connection: AVCaptureConnection
    ) {
        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        let inputImage = CIImage(cvPixelBuffer: pixelBuffer)

        // Update scene statistics at ~4Hz for zero jitter & smooth 60fps performance
        frameCounter &+= 1
        if frameCounter % 15 == 1 {
            cachedMetrics = processor.measureScene(of: inputImage)
        }

        let processed = processor.process(
            inputImage,
            metrics: cachedMetrics,
            sensorRole: sensorRole,
            hdrMode: hdrMode,
            isStillCapture: false,
            emulate5MP: false
        )
        delegate?.cameraController(self, didUpdatePreviewImage: processed)
    }
}

// MARK: - Native Still Photo Capture (single-pass Core Image processing, zero double-processing!)
extension CameraController: AVCapturePhotoCaptureDelegate {
    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        if let error {
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                self.delegate?.cameraController(self, didFailWithError: error)
            }
            return
        }

        guard let rawData = photo.fileDataRepresentation() else { return }

        // Keep unmodified original capture in Documents/DebugOriginals/ for side-by-side calibration
        if keepOriginalForComparison {
            let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            let dbgDir = docs.appendingPathComponent("DebugOriginals", isDirectory: true)
            try? FileManager.default.createDirectory(at: dbgDir, withIntermediateDirectories: true)
            let origURL = dbgDir.appendingPathComponent("orig_\(pendingCaptureRole.rawValue)_\(Int(Date().timeIntervalSince1970 * 1000)).jpg")
            try? rawData.write(to: origURL, options: .atomic)
        }

        // Phase 4 opt-in 4-variant calibration export (identical crop, orientation, sRGB + 2x2 sheet)
        if calibrationLabCaptureEnabled && pendingCaptureRole == .front,
           let dbgUpright = CIImage(data: rawData, options: [.applyOrientationProperty: true]) {
            let dbgMetrics = processor.measureScene(of: dbgUpright)
            let prioLabel: String
            switch experimentFrontQualityPrioritization ?? ((pendingCaptureHDR == .auto) ? .quality : .balanced) {
            case .speed: prioLabel = ".speed"
            case .balanced: prioLabel = ".balanced"
            case .quality: prioLabel = ".quality"
            @unknown default: prioLabel = "unknown"
            }
            Front6sCalibrationLab.shared.exportComparisonSet(
                rawJPEGData: rawData,
                metadata: photo.metadata,
                metrics: dbgMetrics,
                faceMeteringEnabled: !experimentDisableFaceMetering,
                qualityPrioritization: prioLabel
            )
        }

        // Single-pass calibrated processing; if processing or JPEG encode ever fails, keep the raw original!
        var finalData: Data = rawData
        var usedRawFallback = true

        if let uprightImage = CIImage(data: rawData, options: [.applyOrientationProperty: true]) {
            let metrics = processor.measureScene(of: uprightImage)
            let processed = processor.process(
                uprightImage,
                metrics: metrics,
                sensorRole: pendingCaptureRole,
                hdrMode: pendingCaptureHDR,
                isStillCapture: true,
                emulate5MP: pendingEmulate5MP
            )
            if let encodedData = processor.encodeJPEG(from: processed, metadata: photo.metadata, quality: 0.96) {
                finalData = encodedData
                usedRawFallback = false
            }
        }

        let thumb = UIImage(data: finalData)
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.delegate?.cameraController(self, didCapturePhotoData: finalData, previewImage: thumb, usedRawFallback: usedRawFallback)
        }
    }
}

// MARK: - Front-Camera Face-Aware Exposure Assistance
extension CameraController: AVCaptureMetadataOutputObjectsDelegate {
    func metadataOutput(
        _ output: AVCaptureMetadataOutput,
        didOutput metadataObjects: [AVMetadataObject],
        from connection: AVCaptureConnection
    ) {
        // Active on front camera only when enabled and user hasn't manually locked/placed focus point
        guard currentPosition == .front, !experimentDisableFaceMetering, !isAEAFlocked, !hasManualFocusPoint else { return }
        let now = CACurrentMediaTime()
        guard now - lastFaceExposureUpdate > 0.45 else { return }

        guard let face = metadataObjects.compactMap({ $0 as? AVMetadataFaceObject }).max(by: {
            ($0.bounds.width * $0.bounds.height) < ($1.bounds.width * $1.bounds.height)
        }) else {
            return
        }

        lastFaceExposureUpdate = now
        let faceCenter = CGPoint(x: face.bounds.midX, y: face.bounds.midY)

        sessionQueue.async { [weak self] in
            guard let self, let device = self.videoDeviceInput?.device else { return }
            do {
                try device.lockForConfiguration()
                if device.isExposurePointOfInterestSupported {
                    device.exposurePointOfInterest = faceCenter
                    if device.isExposureModeSupported(.continuousAutoExposure) {
                        device.exposureMode = .continuousAutoExposure
                    }
                }
                if device.isFocusPointOfInterestSupported {
                    device.focusPointOfInterest = faceCenter
                    if device.isFocusModeSupported(.continuousAutoFocus) {
                        device.focusMode = .continuousAutoFocus
                    }
                }
                // Preserve user's manual EV bias if adjusted
                if self.hasManualExposureBias {
                    let clamped = max(device.minExposureTargetBias, min(device.maxExposureTargetBias, self.currentExposureBias))
                    device.setExposureTargetBias(clamped, completionHandler: nil)
                }
                device.unlockForConfiguration()
            } catch {
                // Ignore transient hardware lock failure
            }
        }
    }
}
