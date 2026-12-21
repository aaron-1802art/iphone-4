import AVFoundation
import UIKit

protocol CameraControllerDelegate: AnyObject {
    func cameraController(_ controller: CameraController, didCapturePhotoData data: Data, previewImage: UIImage?)
    func cameraController(_ controller: CameraController, didStartRecordingTo url: URL)
    func cameraController(_ controller: CameraController, didFinishRecordingTo url: URL, thumbnail: UIImage?, error: Error?)
    func cameraController(_ controller: CameraController, didFailWithError error: Error)
}

/// Manages AVCaptureSession for photo + video capture on modern iPhone hardware.
final class CameraController: NSObject {
    weak var delegate: CameraControllerDelegate?

    let session = AVCaptureSession()
    private let sessionQueue = DispatchQueue(label: "com.iphone4cam.sessionQueue")

    private var videoDeviceInput: AVCaptureDeviceInput?
    private var audioDeviceInput: AVCaptureDeviceInput?
    private let photoOutput = AVCapturePhotoOutput()
    private let movieOutput = AVCaptureMovieFileOutput()

    private(set) var currentPosition: AVCaptureDevice.Position = .back
    private(set) var isConfigured = false
    private(set) var currentZoomFactor: CGFloat = 1.0
    var flashMode: FlashIconView.Mode = .auto
    var captureSquareCrop: Bool = false

    var isRecording: Bool {
        movieOutput.isRecording
    }

    var hasFlashOrTorch: Bool {
        guard let device = videoDeviceInput?.device else { return false }
        return device.hasFlash || device.hasTorch
    }

    func startSessionIfAuthorized(completion: @escaping (Bool) -> Void) {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            configureAndStart(completion: completion)
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
                if granted {
                    AVCaptureDevice.requestAccess(for: .audio) { _ in
                        self?.configureAndStart(completion: completion)
                    }
                } else {
                    DispatchQueue.main.async { completion(false) }
                }
            }
        default:
            DispatchQueue.main.async { completion(false) }
        }
    }

    func stopSession() {
        sessionQueue.async { [weak self] in
            guard let self, self.session.isRunning else { return }
            self.session.stopRunning()
        }
    }

    func configureForMode(_ mode: CaptureMode) {
        captureSquareCrop = (mode == .square)
        sessionQueue.async { [weak self] in
            guard let self, self.isConfigured else { return }
            self.session.beginConfiguration()
            let targetPreset: AVCaptureSession.Preset = (mode == .video) ? .high : .photo
            if self.session.canSetSessionPreset(targetPreset) {
                self.session.sessionPreset = targetPreset
            }
            self.session.commitConfiguration()
        }
    }

    func switchCamera(completion: ((Bool) -> Void)? = nil) {
        sessionQueue.async { [weak self] in
            guard let self, self.isConfigured else {
                DispatchQueue.main.async { completion?(false) }
                return
            }

            let newPosition: AVCaptureDevice.Position = (self.currentPosition == .back) ? .front : .back
            guard let newDevice = self.bestDevice(for: newPosition) else {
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
                } else if let currentInput = self.videoDeviceInput, self.session.canAddInput(currentInput) {
                    self.session.addInput(currentInput)
                }
                self.session.commitConfiguration()
                DispatchQueue.main.async { completion?(true) }
            } catch {
                DispatchQueue.main.async { completion?(false) }
            }
        }
    }

    func capturePhoto(videoOrientation: AVCaptureVideoOrientation) {
        sessionQueue.async { [weak self] in
            guard let self, self.isConfigured else { return }
            if let connection = self.photoOutput.connection(with: .video), connection.isVideoOrientationSupported {
                connection.videoOrientation = videoOrientation
                if connection.isVideoMirroringSupported {
                    connection.isVideoMirrored = (self.currentPosition == .front)
                }
            }

            let settings = AVCapturePhotoSettings()
            if let device = self.videoDeviceInput?.device, device.hasFlash {
                switch self.flashMode {
                case .auto: settings.flashMode = .auto
                case .on: settings.flashMode = .on
                case .off: settings.flashMode = .off
                }
            }

            self.photoOutput.capturePhoto(with: settings, delegate: self)
        }
    }

    func toggleVideoRecording(videoOrientation: AVCaptureVideoOrientation) {
        sessionQueue.async { [weak self] in
            guard let self, self.isConfigured else { return }

            if self.movieOutput.isRecording {
                self.setTorch(enabled: false)
                self.movieOutput.stopRecording()
                return
            }

            if let connection = self.movieOutput.connection(with: .video) {
                if connection.isVideoOrientationSupported {
                    connection.videoOrientation = videoOrientation
                }
                if connection.isVideoStabilizationSupported {
                    connection.preferredVideoStabilizationMode = .auto
                }
                if connection.isVideoMirroringSupported {
                    connection.isVideoMirrored = (self.currentPosition == .front)
                }
            }

            if self.flashMode == .on {
                self.setTorch(enabled: true)
            }

            let tempURL = FileManager.default.temporaryDirectory
                .appendingPathComponent("iPhone4Cam_\(UUID().uuidString)")
                .appendingPathExtension("mov")
            self.movieOutput.startRecording(to: tempURL, recordingDelegate: self)
        }
    }

    func focus(at devicePoint: CGPoint) {
        sessionQueue.async { [weak self] in
            guard let device = self?.videoDeviceInput?.device else { return }
            do {
                try device.lockForConfiguration()
                if device.isFocusPointOfInterestSupported {
                    device.focusPointOfInterest = devicePoint
                    device.focusMode = .autoFocus
                }
                if device.isExposurePointOfInterestSupported {
                    device.exposurePointOfInterest = devicePoint
                    device.exposureMode = .autoExpose
                }
                device.isSubjectAreaChangeMonitoringEnabled = true
                device.unlockForConfiguration()
            } catch {
                // Ignore focus lock errors
            }
        }
    }

    func setZoom(factor: CGFloat) -> CGFloat {
        guard let device = videoDeviceInput?.device else { return 1.0 }
        let maxZoom = min(device.activeFormat.videoMaxZoomFactor, 6.0)
        let clamped = max(1.0, min(factor, maxZoom))
        currentZoomFactor = clamped

        sessionQueue.async {
            do {
                try device.lockForConfiguration()
                device.videoZoomFactor = clamped
                device.unlockForConfiguration()
            } catch {
                // Ignore zoom lock errors
            }
        }
        return clamped
    }

    private func configureAndStart(completion: @escaping (Bool) -> Void) {
        sessionQueue.async { [weak self] in
            guard let self else { return }
            if !self.isConfigured {
                self.configureSession()
            }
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
        guard let videoDevice = bestDevice(for: currentPosition) else {
            return
        }

        session.beginConfiguration()
        session.sessionPreset = .high

        do {
            let videoInput = try AVCaptureDeviceInput(device: videoDevice)
            if session.canAddInput(videoInput) {
                session.addInput(videoInput)
                videoDeviceInput = videoInput
            }
        } catch {
            session.commitConfiguration()
            return
        }

        if let audioDevice = AVCaptureDevice.default(for: .audio),
           let audioInput = try? AVCaptureDeviceInput(device: audioDevice),
           session.canAddInput(audioInput) {
            session.addInput(audioInput)
            audioDeviceInput = audioInput
        }

        if session.canAddOutput(photoOutput) {
            session.addOutput(photoOutput)
        }

        if session.canAddOutput(movieOutput) {
            session.addOutput(movieOutput)
        }

        session.commitConfiguration()
        isConfigured = true
    }

    private func bestDevice(for position: AVCaptureDevice.Position) -> AVCaptureDevice? {
        let discovery = AVCaptureDevice.DiscoverySession(
            deviceTypes: [.builtInWideAngleCamera, .builtInDualCamera, .builtInTripleCamera],
            mediaType: .video,
            position: position
        )
        return discovery.devices.first ?? AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: position)
    }

    private func setTorch(enabled: Bool) {
        guard let device = videoDeviceInput?.device, device.hasTorch, device.isTorchAvailable else { return }
        do {
            try device.lockForConfiguration()
            device.torchMode = enabled ? .on : .off
            device.unlockForConfiguration()
        } catch {
            // Ignore torch errors
        }
    }
}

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

        var finalData = rawData
        var previewImage = UIImage(data: rawData)

        if captureSquareCrop, let image = previewImage, let cropped = cropToSquare(image: image),
           let jpegData = cropped.jpegData(compressionQuality: 0.94) {
            finalData = jpegData
            previewImage = cropped
        }

        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.delegate?.cameraController(self, didCapturePhotoData: finalData, previewImage: previewImage)
        }
    }

    private func cropToSquare(image: UIImage) -> UIImage? {
        let size = min(image.size.width, image.size.height)
        let origin = CGPoint(
            x: (image.size.width - size) * 0.5,
            y: (image.size.height - size) * 0.5
        )
        let format = UIGraphicsImageRendererFormat()
        format.scale = image.scale
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: size, height: size), format: format)
        return renderer.image { _ in
            image.draw(at: CGPoint(x: -origin.x, y: -origin.y))
        }
    }
}

extension CameraController: AVCaptureFileOutputRecordingDelegate {
    func fileOutput(_ output: AVCaptureFileOutput, didStartRecordingTo fileURL: URL, from connections: [AVCaptureConnection]) {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.delegate?.cameraController(self, didStartRecordingTo: fileURL)
        }
    }

    func fileOutput(
        _ output: AVCaptureFileOutput,
        didFinishRecordingTo outputFileURL: URL,
        from connections: [AVCaptureConnection],
        error: Error?
    ) {
        sessionQueue.async { [weak self] in
            self?.setTorch(enabled: false)
        }

        let thumb = generateVideoThumbnail(url: outputFileURL)
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.delegate?.cameraController(self, didFinishRecordingTo: outputFileURL, thumbnail: thumb, error: error)
        }
    }

    private func generateVideoThumbnail(url: URL) -> UIImage? {
        let asset = AVAsset(url: url)
        let generator = AVAssetImageGenerator(asset: asset)
        generator.appliesPreferredTrackTransform = true
        if let cgImage = try? generator.copyCGImage(at: .zero, actualTime: nil) {
            return UIImage(cgImage: cgImage)
        }
        return nil
    }
}
