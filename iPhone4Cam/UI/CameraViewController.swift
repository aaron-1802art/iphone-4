import AVFoundation
import Photos
import UIKit

final class CameraViewController: UIViewController {
    // MARK: - Core Services
    private let cameraController = CameraController()
    private let soundEngine = VintageSoundEngine.shared

    // MARK: - 3:2 iPhone 4 Stage
    private let stageView = UIView()
    private var stageWidthConstraint: NSLayoutConstraint!
    private var stageHeightConstraint: NSLayoutConstraint!

    // MARK: - Top Bar
    private let topBar = UIView()
    private var topBarHeightConstraint: NSLayoutConstraint!
    private let flashButton = UIButton(type: .custom)
    private let flashIcon = FlashIconView()
    private let flashModeBadge = UILabel()
    private let switchButton = UIButton(type: .custom)
    private let switchIcon = CameraSwitchIconView()
    private let timerLabel = UILabel()
    private let recordingDot = UIView()

    // MARK: - Viewfinder
    private let viewfinderContainer = UIView()
    private var previewLayer: AVCaptureVideoPreviewLayer?
    private let shutterBlinkView = UIView()
    private let topSquareMask = UIView()
    private let bottomSquareMask = UIView()
    private var topMaskHeightConstraint: NSLayoutConstraint!
    private var bottomMaskHeightConstraint: NSLayoutConstraint!
    private let focusReticle = FocusReticleView(frame: CGRect(x: 0, y: 0, width: 64, height: 64))
    private let zoomBadgeLabel = UILabel()
    private var zoomHideWorkItem: DispatchWorkItem?

    // MARK: - Bottom Bar
    private let bottomBar = UIView()
    private var bottomBarHeightConstraint: NSLayoutConstraint!
    private let modeSelector = ModeSelectorView()
    private let shutterButton = ShutterButton()
    private let thumbnailButton = UIButton(type: .custom)
    private var shutterSizeConstraint: NSLayoutConstraint!

    // MARK: - State
    private var currentMode: CaptureMode = .video
    private var recordingTimer: Timer?
    private var recordingStartDate: Date?
    private var latestAsset: PHAsset?
    private var latestImage: UIImage?
    private var initialPinchZoom: CGFloat = 1.0

    private let coolCyanWhite = UIColor(red: 0.91, green: 0.96, blue: 1.0, alpha: 1.0)
    private let cyanAccent = UIColor(red: 0.39, green: 0.82, blue: 1.0, alpha: 1.0)
    private let deepNavyBlack = UIColor(red: 0.02, green: 0.035, blue: 0.075, alpha: 1.0)

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .portrait }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        cameraController.delegate = self

        buildHierarchy()
        setupGestures()
        updateUIForMode(.video, animated: false)

        cameraController.startSessionIfAuthorized { [weak self] running in
            guard let self else { return }
            if running {
                self.attachPreviewLayer()
            }
        }

        PhotoLibraryService.shared.requestAuthorization { [weak self] granted in
            if granted {
                self?.refreshThumbnail()
            }
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        layoutStageFor3By2()
        previewLayer?.frame = viewfinderContainer.bounds
    }

    // MARK: - Layout & Construction
    private func buildHierarchy() {
        stageView.backgroundColor = .black
        stageView.clipsToBounds = true
        stageView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stageView)

        stageWidthConstraint = stageView.widthAnchor.constraint(equalToConstant: 320)
        stageHeightConstraint = stageView.heightAnchor.constraint(equalToConstant: 480)
        NSLayoutConstraint.activate([
            stageView.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            stageView.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            stageWidthConstraint,
            stageHeightConstraint
        ])

        buildTopBar()
        buildViewfinder()
        buildBottomBar()
    }

    private func buildTopBar() {
        topBar.backgroundColor = .black
        topBar.translatesAutoresizingMaskIntoConstraints = false
        stageView.addSubview(topBar)

        topBarHeightConstraint = topBar.heightAnchor.constraint(equalToConstant: 44)
        NSLayoutConstraint.activate([
            topBar.topAnchor.constraint(equalTo: stageView.topAnchor),
            topBar.leadingAnchor.constraint(equalTo: stageView.leadingAnchor),
            topBar.trailingAnchor.constraint(equalTo: stageView.trailingAnchor),
            topBarHeightConstraint
        ])

        // Flash button (top-left)
        flashButton.translatesAutoresizingMaskIntoConstraints = false
        flashButton.addTarget(self, action: #selector(handleFlashTap), for: .touchUpInside)
        topBar.addSubview(flashButton)

        flashIcon.translatesAutoresizingMaskIntoConstraints = false
        flashButton.addSubview(flashIcon)

        flashModeBadge.font = UIFont.systemFont(ofSize: 8.5, weight: .medium)
        flashModeBadge.textColor = cyanAccent
        flashModeBadge.alpha = 0
        flashModeBadge.translatesAutoresizingMaskIntoConstraints = false
        flashButton.addSubview(flashModeBadge)

        // Digital timer (center)
        timerLabel.text = "00:00:00"
        timerLabel.font = UIFont.monospacedDigitSystemFont(ofSize: 16.5, weight: .light)
        timerLabel.textColor = coolCyanWhite
        timerLabel.textAlignment = .center
        timerLabel.translatesAutoresizingMaskIntoConstraints = false
        topBar.addSubview(timerLabel)

        // Recording red dot immediately left of timer
        recordingDot.backgroundColor = UIColor(red: 1.0, green: 0.176, blue: 0.333, alpha: 1.0)
        recordingDot.layer.cornerRadius = 3
        recordingDot.alpha = 0
        recordingDot.translatesAutoresizingMaskIntoConstraints = false
        topBar.addSubview(recordingDot)

        // Camera switch button (top-right)
        switchButton.translatesAutoresizingMaskIntoConstraints = false
        switchButton.addTarget(self, action: #selector(handleSwitchCameraTap), for: .touchUpInside)
        topBar.addSubview(switchButton)

        switchIcon.translatesAutoresizingMaskIntoConstraints = false
        switchButton.addSubview(switchIcon)

        NSLayoutConstraint.activate([
            flashButton.leadingAnchor.constraint(equalTo: topBar.leadingAnchor, constant: 8),
            flashButton.centerYAnchor.constraint(equalTo: topBar.centerYAnchor),
            flashButton.widthAnchor.constraint(equalToConstant: 44),
            flashButton.heightAnchor.constraint(equalToConstant: 36),

            flashIcon.leadingAnchor.constraint(equalTo: flashButton.leadingAnchor, constant: 6),
            flashIcon.centerYAnchor.constraint(equalTo: flashButton.centerYAnchor),
            flashIcon.widthAnchor.constraint(equalToConstant: 16),
            flashIcon.heightAnchor.constraint(equalToConstant: 20),

            flashModeBadge.leadingAnchor.constraint(equalTo: flashIcon.trailingAnchor, constant: 2),
            flashModeBadge.centerYAnchor.constraint(equalTo: flashButton.centerYAnchor),

            timerLabel.centerXAnchor.constraint(equalTo: topBar.centerXAnchor),
            timerLabel.centerYAnchor.constraint(equalTo: topBar.centerYAnchor),

            recordingDot.trailingAnchor.constraint(equalTo: timerLabel.leadingAnchor, constant: -6),
            recordingDot.centerYAnchor.constraint(equalTo: timerLabel.centerYAnchor),
            recordingDot.widthAnchor.constraint(equalToConstant: 6),
            recordingDot.heightAnchor.constraint(equalToConstant: 6),

            switchButton.trailingAnchor.constraint(equalTo: topBar.trailingAnchor, constant: -8),
            switchButton.centerYAnchor.constraint(equalTo: topBar.centerYAnchor),
            switchButton.widthAnchor.constraint(equalToConstant: 44),
            switchButton.heightAnchor.constraint(equalToConstant: 36),

            switchIcon.centerXAnchor.constraint(equalTo: switchButton.centerXAnchor),
            switchIcon.centerYAnchor.constraint(equalTo: switchButton.centerYAnchor),
            switchIcon.widthAnchor.constraint(equalToConstant: 24),
            switchIcon.heightAnchor.constraint(equalToConstant: 18)
        ])
    }

    private func buildViewfinder() {
        viewfinderContainer.backgroundColor = deepNavyBlack
        viewfinderContainer.clipsToBounds = true
        viewfinderContainer.translatesAutoresizingMaskIntoConstraints = false
        stageView.addSubview(viewfinderContainer)

        topSquareMask.backgroundColor = .black
        topSquareMask.translatesAutoresizingMaskIntoConstraints = false
        viewfinderContainer.addSubview(topSquareMask)

        bottomSquareMask.backgroundColor = .black
        bottomSquareMask.translatesAutoresizingMaskIntoConstraints = false
        viewfinderContainer.addSubview(bottomSquareMask)

        topMaskHeightConstraint = topSquareMask.heightAnchor.constraint(equalToConstant: 0)
        bottomMaskHeightConstraint = bottomSquareMask.heightAnchor.constraint(equalToConstant: 0)

        shutterBlinkView.backgroundColor = .black
        shutterBlinkView.alpha = 0
        shutterBlinkView.isUserInteractionEnabled = false
        shutterBlinkView.translatesAutoresizingMaskIntoConstraints = false
        viewfinderContainer.addSubview(shutterBlinkView)

        viewfinderContainer.addSubview(focusReticle)

        zoomBadgeLabel.font = UIFont.monospacedDigitSystemFont(ofSize: 10.5, weight: .medium)
        zoomBadgeLabel.textColor = cyanAccent
        zoomBadgeLabel.backgroundColor = UIColor.black.withAlphaComponent(0.55)
        zoomBadgeLabel.textAlignment = .center
        zoomBadgeLabel.layer.cornerRadius = 8
        zoomBadgeLabel.clipsToBounds = true
        zoomBadgeLabel.alpha = 0
        zoomBadgeLabel.translatesAutoresizingMaskIntoConstraints = false
        viewfinderContainer.addSubview(zoomBadgeLabel)

        NSLayoutConstraint.activate([
            viewfinderContainer.topAnchor.constraint(equalTo: topBar.bottomAnchor),
            viewfinderContainer.leadingAnchor.constraint(equalTo: stageView.leadingAnchor),
            viewfinderContainer.trailingAnchor.constraint(equalTo: stageView.trailingAnchor),

            topSquareMask.topAnchor.constraint(equalTo: viewfinderContainer.topAnchor),
            topSquareMask.leadingAnchor.constraint(equalTo: viewfinderContainer.leadingAnchor),
            topSquareMask.trailingAnchor.constraint(equalTo: viewfinderContainer.trailingAnchor),
            topMaskHeightConstraint,

            bottomSquareMask.bottomAnchor.constraint(equalTo: viewfinderContainer.bottomAnchor),
            bottomSquareMask.leadingAnchor.constraint(equalTo: viewfinderContainer.leadingAnchor),
            bottomSquareMask.trailingAnchor.constraint(equalTo: viewfinderContainer.trailingAnchor),
            bottomMaskHeightConstraint,

            shutterBlinkView.topAnchor.constraint(equalTo: viewfinderContainer.topAnchor),
            shutterBlinkView.leadingAnchor.constraint(equalTo: viewfinderContainer.leadingAnchor),
            shutterBlinkView.trailingAnchor.constraint(equalTo: viewfinderContainer.trailingAnchor),
            shutterBlinkView.bottomAnchor.constraint(equalTo: viewfinderContainer.bottomAnchor),

            zoomBadgeLabel.bottomAnchor.constraint(equalTo: viewfinderContainer.bottomAnchor, constant: -10),
            zoomBadgeLabel.centerXAnchor.constraint(equalTo: viewfinderContainer.centerXAnchor),
            zoomBadgeLabel.widthAnchor.constraint(equalToConstant: 44),
            zoomBadgeLabel.heightAnchor.constraint(equalToConstant: 18)
        ])
    }

    private func buildBottomBar() {
        bottomBar.backgroundColor = .black
        bottomBar.translatesAutoresizingMaskIntoConstraints = false
        stageView.addSubview(bottomBar)

        bottomBarHeightConstraint = bottomBar.heightAnchor.constraint(equalToConstant: 96)
        NSLayoutConstraint.activate([
            bottomBar.topAnchor.constraint(equalTo: viewfinderContainer.bottomAnchor),
            bottomBar.leadingAnchor.constraint(equalTo: stageView.leadingAnchor),
            bottomBar.trailingAnchor.constraint(equalTo: stageView.trailingAnchor),
            bottomBar.bottomAnchor.constraint(equalTo: stageView.bottomAnchor),
            bottomBarHeightConstraint
        ])

        modeSelector.translatesAutoresizingMaskIntoConstraints = false
        modeSelector.onModeSelected = { [weak self] mode in
            self?.switchToMode(mode, playSound: true)
        }
        bottomBar.addSubview(modeSelector)

        shutterButton.translatesAutoresizingMaskIntoConstraints = false
        shutterButton.addTarget(self, action: #selector(handleShutterTap), for: .touchUpInside)
        bottomBar.addSubview(shutterButton)

        thumbnailButton.backgroundColor = UIColor(white: 0.12, alpha: 1.0)
        thumbnailButton.layer.cornerRadius = 2.5
        thumbnailButton.layer.borderWidth = 0.8
        thumbnailButton.layer.borderColor = UIColor(white: 1.0, alpha: 0.25).cgColor
        thumbnailButton.clipsToBounds = true
        thumbnailButton.imageView?.contentMode = .scaleAspectFill
        thumbnailButton.translatesAutoresizingMaskIntoConstraints = false
        thumbnailButton.addTarget(self, action: #selector(handleThumbnailTap), for: .touchUpInside)
        bottomBar.addSubview(thumbnailButton)

        shutterSizeConstraint = shutterButton.widthAnchor.constraint(equalToConstant: 58)
        NSLayoutConstraint.activate([
            modeSelector.topAnchor.constraint(equalTo: bottomBar.topAnchor, constant: 4),
            modeSelector.leadingAnchor.constraint(equalTo: bottomBar.leadingAnchor),
            modeSelector.trailingAnchor.constraint(equalTo: bottomBar.trailingAnchor),
            modeSelector.heightAnchor.constraint(equalToConstant: 20),

            shutterButton.centerXAnchor.constraint(equalTo: bottomBar.centerXAnchor),
            shutterButton.topAnchor.constraint(equalTo: modeSelector.bottomAnchor, constant: 6),
            shutterSizeConstraint,
            shutterButton.heightAnchor.constraint(equalTo: shutterButton.widthAnchor),

            thumbnailButton.leadingAnchor.constraint(equalTo: bottomBar.leadingAnchor, constant: 14),
            thumbnailButton.centerYAnchor.constraint(equalTo: shutterButton.centerYAnchor),
            thumbnailButton.widthAnchor.constraint(equalToConstant: 38),
            thumbnailButton.heightAnchor.constraint(equalToConstant: 38)
        ])
    }

    private func layoutStageFor3By2() {
        let bounds = view.bounds
        guard bounds.width > 0, bounds.height > 0 else { return }

        let targetW = min(bounds.width, bounds.height / 1.5)
        let targetH = targetW * 1.5

        if stageWidthConstraint.constant != targetW {
            stageWidthConstraint.constant = targetW
            stageHeightConstraint.constant = targetH
            topBarHeightConstraint.constant = round(targetH * 0.092)
            bottomBarHeightConstraint.constant = round(targetH * 0.198)
            shutterSizeConstraint.constant = round(targetW * 0.175)
            updateSquareMasks(animated: false)
        }
    }

    private func attachPreviewLayer() {
        guard previewLayer == nil else { return }
        let layer = AVCaptureVideoPreviewLayer(session: cameraController.session)
        layer.videoGravity = .resizeAspectFill
        layer.frame = viewfinderContainer.bounds
        viewfinderContainer.layer.insertSublayer(layer, at: 0)
        previewLayer = layer
    }

    // MARK: - Gestures
    private func setupGestures() {
        let tapFocus = UITapGestureRecognizer(target: self, action: #selector(handleViewfinderTap(_:)))
        viewfinderContainer.addGestureRecognizer(tapFocus)

        let pinchZoom = UIPinchGestureRecognizer(target: self, action: #selector(handlePinch(_:)))
        viewfinderContainer.addGestureRecognizer(pinchZoom)

        let swipeLeft = UISwipeGestureRecognizer(target: self, action: #selector(handleModeSwipe(_:)))
        swipeLeft.direction = .left
        viewfinderContainer.addGestureRecognizer(swipeLeft)

        let swipeRight = UISwipeGestureRecognizer(target: self, action: #selector(handleModeSwipe(_:)))
        swipeRight.direction = .right
        viewfinderContainer.addGestureRecognizer(swipeRight)
    }

    // MARK: - Actions
    @objc private func handleFlashTap() {
        guard !cameraController.isRecording else { return }
        soundEngine.playTapTick()
        flashIcon.mode = flashIcon.mode.next
        cameraController.flashMode = flashIcon.mode

        flashModeBadge.text = flashIcon.mode.labelText
        flashModeBadge.alpha = 1.0
        UIView.animate(withDuration: 0.3, delay: 1.0, options: []) {
            self.flashModeBadge.alpha = 0.0
        }
    }

    @objc private func handleSwitchCameraTap() {
        guard !cameraController.isRecording else { return }
        soundEngine.playTapTick()

        UIView.transition(
            with: viewfinderContainer,
            duration: 0.35,
            options: [.transitionFlipFromLeft, .allowAnimatedContent],
            animations: nil
        )
        cameraController.switchCamera()
    }

    @objc private func handleShutterTap() {
        let orientation = currentVideoOrientation()
        switch currentMode {
        case .video:
            if cameraController.isRecording {
                soundEngine.playRecordStop()
            } else {
                soundEngine.playRecordStart()
            }
            cameraController.toggleVideoRecording(videoOrientation: orientation)
        case .photo, .square:
            soundEngine.playShutter()
            triggerShutterBlink()
            cameraController.capturePhoto(videoOrientation: orientation)
        }
    }

    @objc private func handleThumbnailTap() {
        guard !cameraController.isRecording else { return }
        soundEngine.playLightHaptic()
        let previewVC = MediaPreviewViewController(asset: latestAsset, fallbackImage: latestImage)
        previewVC.modalPresentationStyle = .fullScreen
        present(previewVC, animated: true)
    }

    @objc private func handleViewfinderTap(_ gesture: UITapGestureRecognizer) {
        let location = gesture.location(in: viewfinderContainer)
        focusReticle.show(at: location, in: viewfinderContainer.bounds)
        soundEngine.playLightHaptic()

        if let previewLayer {
            let devicePoint = previewLayer.captureDevicePointConverted(fromLayerPoint: location)
            cameraController.focus(at: devicePoint)
        }
    }

    @objc private func handlePinch(_ gesture: UIPinchGestureRecognizer) {
        switch gesture.state {
        case .began:
            initialPinchZoom = cameraController.currentZoomFactor
        case .changed:
            let applied = cameraController.setZoom(factor: initialPinchZoom * gesture.scale)
            showZoomBadge(applied)
        default:
            break
        }
    }

    @objc private func handleModeSwipe(_ gesture: UISwipeGestureRecognizer) {
        guard !cameraController.isRecording else { return }
        let all = CaptureMode.allCases
        guard let idx = all.firstIndex(of: currentMode) else { return }

        let nextIdx = (gesture.direction == .left) ? idx + 1 : idx - 1
        guard all.indices.contains(nextIdx) else { return }
        let nextMode = all[nextIdx]
        modeSelector.setMode(nextMode, animated: true)
        switchToMode(nextMode, playSound: true)
    }

    // MARK: - Mode & Recording State Updates
    private func switchToMode(_ mode: CaptureMode, playSound: Bool) {
        guard mode != currentMode else { return }
        if playSound {
            soundEngine.playTapTick()
        }
        currentMode = mode
        cameraController.configureForMode(mode)
        updateUIForMode(mode, animated: true)
    }

    private func updateUIForMode(_ mode: CaptureMode, animated: Bool) {
        shutterButton.mode = (mode == .video) ? .video : .photo
        let showTimer = (mode == .video)

        let apply = {
            self.timerLabel.alpha = showTimer ? 1.0 : 0.0
            self.updateSquareMasks(animated: false)
        }

        if animated {
            UIView.animate(withDuration: 0.22, animations: apply)
        } else {
            apply()
        }
    }

    private func updateSquareMasks(animated: Bool) {
        let vfHeight = stageHeightConstraint.constant - topBarHeightConstraint.constant - bottomBarHeightConstraint.constant
        let vfWidth = stageWidthConstraint.constant
        let maskHeight: CGFloat = (currentMode == .square && vfHeight > vfWidth) ? (vfHeight - vfWidth) * 0.5 : 0

        topMaskHeightConstraint.constant = maskHeight
        bottomMaskHeightConstraint.constant = maskHeight
        if animated {
            UIView.animate(withDuration: 0.22) {
                self.viewfinderContainer.layoutIfNeeded()
            }
        }
    }

    private func setRecordingUI(_ recording: Bool) {
        shutterButton.isRecording = recording
        UIView.animate(withDuration: 0.22) {
            let controlsAlpha: CGFloat = recording ? 0.0 : 1.0
            self.flashButton.alpha = controlsAlpha
            self.switchButton.alpha = controlsAlpha
            self.modeSelector.alpha = controlsAlpha
            self.thumbnailButton.alpha = controlsAlpha
            self.recordingDot.alpha = recording ? 1.0 : 0.0
        }

        if recording {
            recordingStartDate = Date()
            timerLabel.text = "00:00:00"
            recordingTimer?.invalidate()
            recordingTimer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
                self?.updateRecordingTimerLabel()
            }
        } else {
            recordingTimer?.invalidate()
            recordingTimer = nil
            recordingStartDate = nil
            timerLabel.text = "00:00:00"
        }
    }

    private func updateRecordingTimerLabel() {
        guard let start = recordingStartDate else { return }
        let elapsed = max(0, Int(Date().timeIntervalSince(start)))
        let hrs = elapsed / 3600
        let mins = (elapsed % 3600) / 60
        let secs = elapsed % 60
        timerLabel.text = String(format: "%02d:%02d:%02d", hrs, mins, secs)
    }

    private func triggerShutterBlink() {
        shutterBlinkView.layer.removeAllAnimations()
        shutterBlinkView.alpha = 0.85
        UIView.animate(withDuration: 0.16, delay: 0.03, options: [.curveEaseOut]) {
            self.shutterBlinkView.alpha = 0.0
        }
    }

    private func showZoomBadge(_ zoom: CGFloat) {
        zoomHideWorkItem?.cancel()
        zoomBadgeLabel.text = String(format: "%.1fx", zoom)
        if zoomBadgeLabel.alpha < 1.0 {
            UIView.animate(withDuration: 0.12) { self.zoomBadgeLabel.alpha = 1.0 }
        }
        let work = DispatchWorkItem { [weak self] in
            UIView.animate(withDuration: 0.3) { self?.zoomBadgeLabel.alpha = 0.0 }
        }
        zoomHideWorkItem = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2, execute: work)
    }

    private func refreshThumbnail() {
        PhotoLibraryService.shared.fetchLatestThumbnail(targetSize: CGSize(width: 44, height: 44)) { [weak self] image, asset in
            guard let self else { return }
            self.latestAsset = asset
            if let image {
                self.latestImage = image
                self.thumbnailButton.setImage(image, for: .normal)
            }
        }
    }

    private func currentVideoOrientation() -> AVCaptureVideoOrientation {
        switch UIDevice.current.orientation {
        case .landscapeLeft: return .landscapeRight
        case .landscapeRight: return .landscapeLeft
        case .portraitUpsideDown: return .portraitUpsideDown
        default: return .portrait
        }
    }
}

// MARK: - CameraControllerDelegate
extension CameraViewController: CameraControllerDelegate {
    func cameraController(_ controller: CameraController, didCapturePhotoData data: Data, previewImage: UIImage?) {
        if let previewImage {
            latestImage = previewImage
            thumbnailButton.setImage(previewImage, for: .normal)
        }
        PhotoLibraryService.shared.savePhotoData(data) { [weak self] success in
            if success {
                self?.refreshThumbnail()
            }
        }
    }

    func cameraController(_ controller: CameraController, didStartRecordingTo url: URL) {
        setRecordingUI(true)
    }

    func cameraController(_ controller: CameraController, didFinishRecordingTo url: URL, thumbnail: UIImage?, error: Error?) {
        setRecordingUI(false)
        if let thumbnail {
            latestImage = thumbnail
            thumbnailButton.setImage(thumbnail, for: .normal)
        }
        if error == nil {
            PhotoLibraryService.shared.saveVideo(at: url) { [weak self] success in
                if success {
                    self?.refreshThumbnail()
                }
            }
        }
    }

    func cameraController(_ controller: CameraController, didFailWithError error: Error) {
        // Keep UI responsive on hardware errors
    }
}
