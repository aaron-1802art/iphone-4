import AVFoundation
import CoreImage
import Photos
import UIKit

/// Minimal, distraction-free iOS 9-style camera interface recreating the 2015 iPhone 6s
/// photography experience on iPhone 15 hardware.
/// Zero filter menus, zero LUT menus, zero beauty controls, zero glass clutter.
final class CameraViewController: UIViewController {
    // MARK: - Core Camera
    private let cameraController = CameraController()
    private let impactLight = UIImpactFeedbackGenerator(style: .light)
    private let impactMedium = UIImpactFeedbackGenerator(style: .medium)

    private let iosYellow = UIColor(red: 1.0, green: 0.84, blue: 0.04, alpha: 1.0)

    // MARK: - Top Black Bar (44pt)
    private let topBar = UIView()
    private let topDefaultRow = UIView()
    private let flashButton = UIButton(type: .custom)
    private let flashIcon = FlashIconView()
    private let hdrButton = UIButton(type: .system)
    private let evResetButton = UIButton(type: .system)

    private let topSubRow = UIView()
    private let topSubIconContainer = UIView()
    private let topSubStack = UIStackView()

    // MARK: - Live Processed Preview (4:3 Photo Frame)
    private let previewRegion = UIView()
    private let viewfinderContainer = UIView()
    private let previewView = ProcessedPreviewView(frame: .zero, device: nil)
    private let shutterBlinkView = UIView()
    private let focusReticle = FocusReticleView()
    private let lockBanner = UILabel()
    private let interruptedBanner = UILabel()

    // Minimal Zoom & Optional 12MP/MAX Control (MAX visible only on >20MP sensors like iPhone 15)
    private let zoomPill = UIView()
    private let zoom1xButton = UIButton(type: .system)
    private let zoom2xButton = UIButton(type: .system)
    private let resolutionButton = UIButton(type: .system)
    private let zoomReadoutLabel = UILabel()
    private let noticeBanner = UILabel()
    private var zoomReadoutHideWork: DispatchWorkItem?
    private var noticeHideWork: DispatchWorkItem?

    // Permission denied notice (never fakes camera activation)
    private let permissionView = UIView()
    private let permissionLabel = UILabel()
    private let settingsButton = UIButton(type: .system)

    // MARK: - Bottom Black Bar
    private let bottomBar = UIView()
    private let photoLabel = UILabel()
    private let thumbnailButton = UIButton(type: .custom)
    private let shutterButton = ShutterButton()
    private let switchButton = UIButton(type: .custom)
    private let switchIcon = CameraSwitchIconView()

    // MARK: - Gesture & Session State
    private var openSubMenu: SubMenu?
    private enum SubMenu { case flash, hdr }

    private var initialPinchZoom: CGFloat = 1.0
    private var panStartEV: Float = 0.0
    private var isAdjustingEV = false
    private var latestAsset: PHAsset?
    private var latestImage: UIImage?
    private var activeCameraPoint: CGPoint?
    private let retinaFlashView = UIView()
    private var previousScreenBrightness: CGFloat?

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .portrait }

    // MARK: - Lifecycle
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        cameraController.delegate = self

        buildLayout()
        setupGestures()
        updateTopBarState()
        updateZoomButtons(for: 1.0)
        registerAppLifecycleObservers()

        impactLight.prepare()
        impactMedium.prepare()

        cameraController.startSessionIfAuthorized { [weak self] status, running in
            guard let self else { return }
            if status == .denied || status == .restricted {
                self.permissionView.isHidden = false
            } else if running {
                self.permissionView.isHidden = true
                self.updateResolutionButton()
            }
        }

        PhotoLibraryService.shared.requestAuthorization { [weak self] granted in
            if granted {
                self?.refreshThumbnail()
            }
        }
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    // MARK: - Layout
    private func buildLayout() {
        topBar.backgroundColor = .black
        topBar.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(topBar)

        previewRegion.backgroundColor = .black
        previewRegion.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(previewRegion)

        bottomBar.backgroundColor = .black
        bottomBar.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(bottomBar)

        // Real Retina Flash screen illumination overlay (used ONLY during front-camera capture;
        // never drawn onto the captured photograph itself!)
        retinaFlashView.isHidden = true
        retinaFlashView.isUserInteractionEnabled = false
        retinaFlashView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(retinaFlashView)

        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            retinaFlashView.topAnchor.constraint(equalTo: view.topAnchor),
            retinaFlashView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            retinaFlashView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            retinaFlashView.bottomAnchor.constraint(equalTo: view.bottomAnchor),

            topBar.topAnchor.constraint(equalTo: safe.topAnchor),
            topBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            topBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            topBar.heightAnchor.constraint(equalToConstant: 44),

            bottomBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bottomBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bottomBar.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
            bottomBar.heightAnchor.constraint(equalToConstant: 128),

            previewRegion.topAnchor.constraint(equalTo: topBar.bottomAnchor),
            previewRegion.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            previewRegion.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            previewRegion.bottomAnchor.constraint(equalTo: bottomBar.topAnchor)
        ])

        buildTopBar()
        buildViewfinder()
        buildBottomBar()
    }

    private func buildTopBar() {
        topDefaultRow.translatesAutoresizingMaskIntoConstraints = false
        topBar.addSubview(topDefaultRow)

        topSubRow.isHidden = true
        topSubRow.translatesAutoresizingMaskIntoConstraints = false
        topBar.addSubview(topSubRow)

        NSLayoutConstraint.activate([
            topDefaultRow.topAnchor.constraint(equalTo: topBar.topAnchor),
            topDefaultRow.leadingAnchor.constraint(equalTo: topBar.leadingAnchor),
            topDefaultRow.trailingAnchor.constraint(equalTo: topBar.trailingAnchor),
            topDefaultRow.bottomAnchor.constraint(equalTo: topBar.bottomAnchor),

            topSubRow.topAnchor.constraint(equalTo: topBar.topAnchor),
            topSubRow.leadingAnchor.constraint(equalTo: topBar.leadingAnchor, constant: 16),
            topSubRow.trailingAnchor.constraint(equalTo: topBar.trailingAnchor, constant: -16),
            topSubRow.bottomAnchor.constraint(equalTo: topBar.bottomAnchor)
        ])

        // Flash control (top-left)
        flashButton.accessibilityLabel = "Flash"
        flashButton.translatesAutoresizingMaskIntoConstraints = false
        flashButton.addTarget(self, action: #selector(handleFlashTap), for: .touchUpInside)
        topDefaultRow.addSubview(flashButton)

        flashIcon.translatesAutoresizingMaskIntoConstraints = false
        flashButton.addSubview(flashIcon)

        // HDR Auto/Off control (top-center)
        hdrButton.setTitle("HDR", for: .normal)
        hdrButton.titleLabel?.font = UIFont.systemFont(ofSize: 13.5, weight: .medium)
        hdrButton.setTitleColor(.white, for: .normal)
        hdrButton.translatesAutoresizingMaskIntoConstraints = false
        hdrButton.addTarget(self, action: #selector(handleHDRTap), for: .touchUpInside)
        topDefaultRow.addSubview(hdrButton)

        // Exposure compensation reset pill (visible only when non-zero)
        var evCfg = UIButton.Configuration.filled()
        evCfg.baseBackgroundColor = iosYellow
        evCfg.baseForegroundColor = .black
        evCfg.contentInsets = NSDirectionalEdgeInsets(top: 3, leading: 7, bottom: 3, trailing: 7)
        evCfg.cornerStyle = .fixed
        evCfg.background.cornerRadius = 3
        evResetButton.configuration = evCfg
        evResetButton.isHidden = true
        evResetButton.accessibilityLabel = "Reset exposure"
        evResetButton.translatesAutoresizingMaskIntoConstraints = false
        evResetButton.addTarget(self, action: #selector(handleEVResetTap), for: .touchUpInside)
        topDefaultRow.addSubview(evResetButton)

        // Inline expanding iOS 9 sub-menu row
        topSubIconContainer.translatesAutoresizingMaskIntoConstraints = false
        topSubRow.addSubview(topSubIconContainer)

        topSubStack.axis = .horizontal
        topSubStack.distribution = .equalCentering
        topSubStack.alignment = .center
        topSubStack.translatesAutoresizingMaskIntoConstraints = false
        topSubRow.addSubview(topSubStack)

        NSLayoutConstraint.activate([
            flashButton.leadingAnchor.constraint(equalTo: topDefaultRow.leadingAnchor, constant: 12),
            flashButton.centerYAnchor.constraint(equalTo: topDefaultRow.centerYAnchor),
            flashButton.widthAnchor.constraint(equalToConstant: 44),
            flashButton.heightAnchor.constraint(equalToConstant: 40),

            flashIcon.centerXAnchor.constraint(equalTo: flashButton.centerXAnchor),
            flashIcon.centerYAnchor.constraint(equalTo: flashButton.centerYAnchor),
            flashIcon.widthAnchor.constraint(equalToConstant: 20),
            flashIcon.heightAnchor.constraint(equalToConstant: 24),

            hdrButton.centerXAnchor.constraint(equalTo: topDefaultRow.centerXAnchor),
            hdrButton.centerYAnchor.constraint(equalTo: topDefaultRow.centerYAnchor),
            hdrButton.heightAnchor.constraint(equalToConstant: 36),

            evResetButton.trailingAnchor.constraint(equalTo: topDefaultRow.trailingAnchor, constant: -14),
            evResetButton.centerYAnchor.constraint(equalTo: topDefaultRow.centerYAnchor),

            topSubIconContainer.leadingAnchor.constraint(equalTo: topSubRow.leadingAnchor),
            topSubIconContainer.centerYAnchor.constraint(equalTo: topSubRow.centerYAnchor),
            topSubIconContainer.widthAnchor.constraint(equalToConstant: 28),
            topSubIconContainer.heightAnchor.constraint(equalToConstant: 28),

            topSubStack.leadingAnchor.constraint(equalTo: topSubIconContainer.trailingAnchor, constant: 24),
            topSubStack.trailingAnchor.constraint(equalTo: topSubRow.trailingAnchor, constant: -20),
            topSubStack.centerYAnchor.constraint(equalTo: topSubRow.centerYAnchor)
        ])
    }

    private func buildViewfinder() {
        viewfinderContainer.backgroundColor = .black
        viewfinderContainer.clipsToBounds = true
        viewfinderContainer.translatesAutoresizingMaskIntoConstraints = false
        previewRegion.addSubview(viewfinderContainer)

        // Authentic 4:3 iPhone 6s live preview frame centered between black bars
        let fourThree = viewfinderContainer.heightAnchor.constraint(equalTo: viewfinderContainer.widthAnchor, multiplier: 4.0 / 3.0)
        fourThree.priority = .defaultHigh
        NSLayoutConstraint.activate([
            viewfinderContainer.centerXAnchor.constraint(equalTo: previewRegion.centerXAnchor),
            viewfinderContainer.centerYAnchor.constraint(equalTo: previewRegion.centerYAnchor),
            viewfinderContainer.widthAnchor.constraint(equalTo: previewRegion.widthAnchor),
            viewfinderContainer.heightAnchor.constraint(lessThanOrEqualTo: previewRegion.heightAnchor),
            fourThree
        ])

        previewView.translatesAutoresizingMaskIntoConstraints = false
        viewfinderContainer.addSubview(previewView)

        shutterBlinkView.backgroundColor = .black
        shutterBlinkView.alpha = 0
        shutterBlinkView.isUserInteractionEnabled = false
        shutterBlinkView.translatesAutoresizingMaskIntoConstraints = false
        viewfinderContainer.addSubview(shutterBlinkView)

        viewfinderContainer.addSubview(focusReticle)

        // Classic yellow AE/AF LOCK banner
        lockBanner.text = "AE/AF LOCK"
        lockBanner.font = UIFont.systemFont(ofSize: 11, weight: .semibold)
        lockBanner.textColor = .black
        lockBanner.backgroundColor = iosYellow
        lockBanner.textAlignment = .center
        lockBanner.layer.cornerRadius = 2.5
        lockBanner.clipsToBounds = true
        lockBanner.isHidden = true
        lockBanner.translatesAutoresizingMaskIntoConstraints = false
        viewfinderContainer.addSubview(lockBanner)

        interruptedBanner.text = "Camera Paused"
        interruptedBanner.font = UIFont.systemFont(ofSize: 12, weight: .medium)
        interruptedBanner.textColor = .white
        interruptedBanner.backgroundColor = UIColor.black.withAlphaComponent(0.68)
        interruptedBanner.textAlignment = .center
        interruptedBanner.layer.cornerRadius = 4
        interruptedBanner.clipsToBounds = true
        interruptedBanner.isHidden = true
        interruptedBanner.translatesAutoresizingMaskIntoConstraints = false
        viewfinderContainer.addSubview(interruptedBanner)

        // Minimal 1x / 2x zoom pill
        zoomPill.backgroundColor = UIColor.black.withAlphaComponent(0.46)
        zoomPill.layer.cornerRadius = 15
        zoomPill.translatesAutoresizingMaskIntoConstraints = false
        viewfinderContainer.addSubview(zoomPill)

        zoom1xButton.setTitle("1x", for: .normal)
        zoom1xButton.titleLabel?.font = UIFont.monospacedDigitSystemFont(ofSize: 11.5, weight: .semibold)
        zoom1xButton.layer.cornerRadius = 12
        zoom1xButton.translatesAutoresizingMaskIntoConstraints = false
        zoom1xButton.addTarget(self, action: #selector(handleZoom1xTap), for: .touchUpInside)
        zoomPill.addSubview(zoom1xButton)

        zoom2xButton.setTitle("2x", for: .normal)
        zoom2xButton.titleLabel?.font = UIFont.monospacedDigitSystemFont(ofSize: 11.5, weight: .semibold)
        zoom2xButton.layer.cornerRadius = 12
        zoom2xButton.translatesAutoresizingMaskIntoConstraints = false
        zoom2xButton.addTarget(self, action: #selector(handleZoom2xTap), for: .touchUpInside)
        zoomPill.addSubview(zoom2xButton)

        var resCfg = UIButton.Configuration.filled()
        resCfg.baseBackgroundColor = UIColor.black.withAlphaComponent(0.46)
        resCfg.baseForegroundColor = .white
        resCfg.contentInsets = NSDirectionalEdgeInsets(top: 0, leading: 9, bottom: 0, trailing: 9)
        resCfg.cornerStyle = .capsule
        resCfg.title = "12MP"
        resCfg.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { incoming in
            var out = incoming
            out.font = UIFont.monospacedDigitSystemFont(ofSize: 10.5, weight: .semibold)
            return out
        }
        resolutionButton.configuration = resCfg
        resolutionButton.isHidden = true
        resolutionButton.accessibilityLabel = "Toggle 12MP or Max resolution"
        resolutionButton.translatesAutoresizingMaskIntoConstraints = false
        resolutionButton.addTarget(self, action: #selector(handleResolutionTap), for: .touchUpInside)
        viewfinderContainer.addSubview(resolutionButton)

        noticeBanner.font = UIFont.systemFont(ofSize: 11.5, weight: .medium)
        noticeBanner.textColor = .white
        noticeBanner.backgroundColor = UIColor.black.withAlphaComponent(0.76)
        noticeBanner.textAlignment = .center
        noticeBanner.layer.cornerRadius = 12
        noticeBanner.clipsToBounds = true
        noticeBanner.alpha = 0
        noticeBanner.translatesAutoresizingMaskIntoConstraints = false
        viewfinderContainer.addSubview(noticeBanner)

        zoomReadoutLabel.font = UIFont.monospacedDigitSystemFont(ofSize: 11.5, weight: .semibold)
        zoomReadoutLabel.textColor = iosYellow
        zoomReadoutLabel.backgroundColor = UIColor.black.withAlphaComponent(0.62)
        zoomReadoutLabel.textAlignment = .center
        zoomReadoutLabel.layer.cornerRadius = 10
        zoomReadoutLabel.clipsToBounds = true
        zoomReadoutLabel.alpha = 0
        zoomReadoutLabel.translatesAutoresizingMaskIntoConstraints = false
        viewfinderContainer.addSubview(zoomReadoutLabel)

        // Minimal permission-denied overlay with Open Settings action
        permissionView.backgroundColor = UIColor.black.withAlphaComponent(0.92)
        permissionView.isHidden = true
        permissionView.translatesAutoresizingMaskIntoConstraints = false
        viewfinderContainer.addSubview(permissionView)

        permissionLabel.text = "Camera access is disabled.\nEnable it in Settings to take photos."
        permissionLabel.font = UIFont.systemFont(ofSize: 14, weight: .regular)
        permissionLabel.textColor = UIColor(white: 0.88, alpha: 1.0)
        permissionLabel.textAlignment = .center
        permissionLabel.numberOfLines = 0
        permissionLabel.translatesAutoresizingMaskIntoConstraints = false
        permissionView.addSubview(permissionLabel)

        settingsButton.setTitle("Open Settings", for: .normal)
        settingsButton.setTitleColor(iosYellow, for: .normal)
        settingsButton.titleLabel?.font = UIFont.systemFont(ofSize: 15, weight: .medium)
        settingsButton.addTarget(self, action: #selector(handleOpenSettings), for: .touchUpInside)
        settingsButton.translatesAutoresizingMaskIntoConstraints = false
        permissionView.addSubview(settingsButton)

        NSLayoutConstraint.activate([
            previewView.topAnchor.constraint(equalTo: viewfinderContainer.topAnchor),
            previewView.leadingAnchor.constraint(equalTo: viewfinderContainer.leadingAnchor),
            previewView.trailingAnchor.constraint(equalTo: viewfinderContainer.trailingAnchor),
            previewView.bottomAnchor.constraint(equalTo: viewfinderContainer.bottomAnchor),

            shutterBlinkView.topAnchor.constraint(equalTo: viewfinderContainer.topAnchor),
            shutterBlinkView.leadingAnchor.constraint(equalTo: viewfinderContainer.leadingAnchor),
            shutterBlinkView.trailingAnchor.constraint(equalTo: viewfinderContainer.trailingAnchor),
            shutterBlinkView.bottomAnchor.constraint(equalTo: viewfinderContainer.bottomAnchor),

            lockBanner.topAnchor.constraint(equalTo: viewfinderContainer.topAnchor, constant: 12),
            lockBanner.centerXAnchor.constraint(equalTo: viewfinderContainer.centerXAnchor),
            lockBanner.widthAnchor.constraint(equalToConstant: 86),
            lockBanner.heightAnchor.constraint(equalToConstant: 20),

            interruptedBanner.centerXAnchor.constraint(equalTo: viewfinderContainer.centerXAnchor),
            interruptedBanner.centerYAnchor.constraint(equalTo: viewfinderContainer.centerYAnchor),
            interruptedBanner.widthAnchor.constraint(equalToConstant: 132),
            interruptedBanner.heightAnchor.constraint(equalToConstant: 28),

            zoomPill.bottomAnchor.constraint(equalTo: viewfinderContainer.bottomAnchor, constant: -12),
            zoomPill.centerXAnchor.constraint(equalTo: viewfinderContainer.centerXAnchor),
            zoomPill.heightAnchor.constraint(equalToConstant: 30),

            zoom1xButton.leadingAnchor.constraint(equalTo: zoomPill.leadingAnchor, constant: 3),
            zoom1xButton.centerYAnchor.constraint(equalTo: zoomPill.centerYAnchor),
            zoom1xButton.widthAnchor.constraint(equalToConstant: 32),
            zoom1xButton.heightAnchor.constraint(equalToConstant: 24),

            zoom2xButton.leadingAnchor.constraint(equalTo: zoom1xButton.trailingAnchor, constant: 2),
            zoom2xButton.trailingAnchor.constraint(equalTo: zoomPill.trailingAnchor, constant: -3),
            zoom2xButton.centerYAnchor.constraint(equalTo: zoomPill.centerYAnchor),
            zoom2xButton.widthAnchor.constraint(equalToConstant: 32),
            zoom2xButton.heightAnchor.constraint(equalToConstant: 24),

            resolutionButton.centerYAnchor.constraint(equalTo: zoomPill.centerYAnchor),
            resolutionButton.trailingAnchor.constraint(equalTo: viewfinderContainer.trailingAnchor, constant: -12),
            resolutionButton.heightAnchor.constraint(equalToConstant: 26),

            noticeBanner.topAnchor.constraint(equalTo: lockBanner.bottomAnchor, constant: 8),
            noticeBanner.centerXAnchor.constraint(equalTo: viewfinderContainer.centerXAnchor),
            noticeBanner.widthAnchor.constraint(greaterThanOrEqualToConstant: 120),
            noticeBanner.heightAnchor.constraint(equalToConstant: 24),

            zoomReadoutLabel.bottomAnchor.constraint(equalTo: zoomPill.topAnchor, constant: -8),
            zoomReadoutLabel.centerXAnchor.constraint(equalTo: viewfinderContainer.centerXAnchor),
            zoomReadoutLabel.widthAnchor.constraint(equalToConstant: 46),
            zoomReadoutLabel.heightAnchor.constraint(equalToConstant: 20),

            permissionView.topAnchor.constraint(equalTo: viewfinderContainer.topAnchor),
            permissionView.leadingAnchor.constraint(equalTo: viewfinderContainer.leadingAnchor),
            permissionView.trailingAnchor.constraint(equalTo: viewfinderContainer.trailingAnchor),
            permissionView.bottomAnchor.constraint(equalTo: viewfinderContainer.bottomAnchor),

            permissionLabel.centerXAnchor.constraint(equalTo: permissionView.centerXAnchor),
            permissionLabel.centerYAnchor.constraint(equalTo: permissionView.centerYAnchor, constant: -14),
            permissionLabel.leadingAnchor.constraint(greaterThanOrEqualTo: permissionView.leadingAnchor, constant: 28),
            permissionLabel.trailingAnchor.constraint(lessThanOrEqualTo: permissionView.trailingAnchor, constant: -28),

            settingsButton.topAnchor.constraint(equalTo: permissionLabel.bottomAnchor, constant: 12),
            settingsButton.centerXAnchor.constraint(equalTo: permissionView.centerXAnchor)
        ])
    }

    private func buildBottomBar() {
        // Minimal iOS 9 centered "PHOTO" label
        photoLabel.attributedText = NSAttributedString(
            string: "PHOTO",
            attributes: [
                .font: UIFont.systemFont(ofSize: 12.5, weight: .medium),
                .kern: 1.1,
                .foregroundColor: iosYellow
            ]
        )
        photoLabel.translatesAutoresizingMaskIntoConstraints = false
        bottomBar.addSubview(photoLabel)

        // Gallery thumbnail (sharp 48x48 iOS 9 square)
        thumbnailButton.backgroundColor = UIColor(white: 0.12, alpha: 1.0)
        thumbnailButton.layer.cornerRadius = 3
        thumbnailButton.layer.borderWidth = 0.5
        thumbnailButton.layer.borderColor = UIColor(white: 1.0, alpha: 0.18).cgColor
        thumbnailButton.clipsToBounds = true
        thumbnailButton.imageView?.contentMode = .scaleAspectFill
        thumbnailButton.accessibilityLabel = "Photos"
        thumbnailButton.translatesAutoresizingMaskIntoConstraints = false
        thumbnailButton.addTarget(self, action: #selector(handleThumbnailTap), for: .touchUpInside)
        bottomBar.addSubview(thumbnailButton)

        // Large circular iOS 9 shutter button
        shutterButton.translatesAutoresizingMaskIntoConstraints = false
        shutterButton.addTarget(self, action: #selector(handleShutterTap), for: .touchUpInside)
        bottomBar.addSubview(shutterButton)

        // Camera switching button
        switchButton.accessibilityLabel = "Switch Camera"
        switchButton.translatesAutoresizingMaskIntoConstraints = false
        switchButton.addTarget(self, action: #selector(handleSwitchCameraTap), for: .touchUpInside)
        bottomBar.addSubview(switchButton)

        switchIcon.translatesAutoresizingMaskIntoConstraints = false
        switchButton.addSubview(switchIcon)

        NSLayoutConstraint.activate([
            photoLabel.topAnchor.constraint(equalTo: bottomBar.topAnchor, constant: 12),
            photoLabel.centerXAnchor.constraint(equalTo: bottomBar.centerXAnchor),

            shutterButton.centerXAnchor.constraint(equalTo: bottomBar.centerXAnchor),
            shutterButton.topAnchor.constraint(equalTo: photoLabel.bottomAnchor, constant: 14),
            shutterButton.widthAnchor.constraint(equalToConstant: 68),
            shutterButton.heightAnchor.constraint(equalToConstant: 68),

            thumbnailButton.leadingAnchor.constraint(equalTo: bottomBar.leadingAnchor, constant: 24),
            thumbnailButton.centerYAnchor.constraint(equalTo: shutterButton.centerYAnchor),
            thumbnailButton.widthAnchor.constraint(equalToConstant: 48),
            thumbnailButton.heightAnchor.constraint(equalToConstant: 48),

            switchButton.trailingAnchor.constraint(equalTo: bottomBar.trailingAnchor, constant: -20),
            switchButton.centerYAnchor.constraint(equalTo: shutterButton.centerYAnchor),
            switchButton.widthAnchor.constraint(equalToConstant: 48),
            switchButton.heightAnchor.constraint(equalToConstant: 48),

            switchIcon.centerXAnchor.constraint(equalTo: switchButton.centerXAnchor),
            switchIcon.centerYAnchor.constraint(equalTo: switchButton.centerYAnchor),
            switchIcon.widthAnchor.constraint(equalToConstant: 32),
            switchIcon.heightAnchor.constraint(equalToConstant: 24)
        ])
    }

    // MARK: - Gestures (Tap-to-Focus, Double-Tap Reset, Long-Press Lock, Vertical EV Drag, Pinch Zoom)
    private func setupGestures() {
        let doubleTapReset = UITapGestureRecognizer(target: self, action: #selector(handleDoubleTapReset))
        doubleTapReset.numberOfTapsRequired = 2
        doubleTapReset.delegate = self
        viewfinderContainer.addGestureRecognizer(doubleTapReset)

        let tapFocus = UITapGestureRecognizer(target: self, action: #selector(handleViewfinderTap(_:)))
        tapFocus.require(toFail: doubleTapReset)
        tapFocus.delegate = self
        viewfinderContainer.addGestureRecognizer(tapFocus)

        let longPressLock = UILongPressGestureRecognizer(target: self, action: #selector(handleLongPressLock(_:)))
        longPressLock.minimumPressDuration = 0.5
        longPressLock.delegate = self
        viewfinderContainer.addGestureRecognizer(longPressLock)

        let panEV = UIPanGestureRecognizer(target: self, action: #selector(handleExposurePan(_:)))
        panEV.maximumNumberOfTouches = 1
        panEV.delegate = self
        viewfinderContainer.addGestureRecognizer(panEV)

        let pinchZoom = UIPinchGestureRecognizer(target: self, action: #selector(handlePinchZoom(_:)))
        viewfinderContainer.addGestureRecognizer(pinchZoom)
    }

    // MARK: - Actions
    @objc private func handleFlashTap() {
        impactLight.impactOccurred()
        if openSubMenu == .flash {
            openSubMenu = nil
        } else {
            openSubMenu = .flash
            buildSubMenu(kind: .flash)
        }
        updateTopBarState()
    }

    @objc private func handleHDRTap() {
        impactLight.impactOccurred()
        if openSubMenu == .hdr {
            openSubMenu = nil
        } else {
            openSubMenu = .hdr
            buildSubMenu(kind: .hdr)
        }
        updateTopBarState()
    }

    @objc private func handleEVResetTap() {
        impactLight.impactOccurred()
        cameraController.resetExposureAndFocus()
        lockBanner.isHidden = true
        focusReticle.hide()
        updateEVResetBadge(bias: 0.0)
    }

    @objc private func handleShutterTap() {
        openSubMenu = nil
        updateTopBarState()
        impactMedium.impactOccurred()

        if cameraController.shouldUseRetinaFlash {
            triggerRetinaFlashAndCapture()
            return
        }

        triggerShutterBlink()
        cameraController.capturePhoto(videoOrientation: currentVideoOrientation())
    }

    private func triggerRetinaFlashAndCapture() {
        previousScreenBrightness = UIScreen.main.brightness
        retinaFlashView.backgroundColor = cameraController.retinaFlashColor
        retinaFlashView.alpha = 1.0
        retinaFlashView.isHidden = false
        UIScreen.main.brightness = 1.0

        // Allow display panel to reach full illumination before shutter capture
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.14) { [weak self] in
            guard let self else { return }
            self.cameraController.capturePhoto(videoOrientation: self.currentVideoOrientation())
        }
    }

    private func dismissRetinaFlashIfActive() {
        guard !retinaFlashView.isHidden else { return }
        if let prev = previousScreenBrightness {
            UIScreen.main.brightness = prev
            previousScreenBrightness = nil
        }
        UIView.animate(withDuration: 0.12, animations: {
            self.retinaFlashView.alpha = 0.0
        }, completion: { _ in
            self.retinaFlashView.isHidden = true
            self.retinaFlashView.alpha = 1.0
        })
    }

    @objc private func handleSwitchCameraTap() {
        openSubMenu = nil
        updateTopBarState()
        impactLight.impactOccurred()

        UIView.animate(withDuration: 0.25) {
            self.switchIcon.transform = self.switchIcon.transform.rotated(by: .pi)
        }
        UIView.transition(
            with: viewfinderContainer,
            duration: 0.30,
            options: [.transitionFlipFromLeft, .allowAnimatedContent],
            animations: nil
        )
        lockBanner.isHidden = true
        focusReticle.hide()
        cameraController.switchCamera { [weak self] _ in
            guard let self else { return }
            self.updateZoomButtons(for: 1.0)
            self.updateResolutionButton()
            self.updateTopBarState()
        }
    }

    @objc private func handleThumbnailTap() {
        impactLight.impactOccurred()
        previewView.isPaused = true
        let previewVC = MediaPreviewViewController(asset: latestAsset, fallbackImage: latestImage)
        previewVC.onAssetDeleted = { [weak self] in
            self?.refreshThumbnail()
        }
        previewVC.onDismissed = { [weak self] in
            self?.previewView.isPaused = false
            self?.cameraController.resumeSession()
        }
        previewVC.modalPresentationStyle = .fullScreen
        present(previewVC, animated: true)
    }

    @objc private func handleResolutionTap() {
        impactLight.impactOccurred()
        cameraController.resolutionMode = (cameraController.resolutionMode == .standard12MP) ? .maxResolution : .standard12MP
        updateResolutionButton()
        let msg = (cameraController.resolutionMode == .maxResolution) ? "Max Resolution On" : "12MP Standard"
        showNotice(msg)
    }

    @objc private func handleDoubleTapReset() {
        impactLight.impactOccurred()
        cameraController.resetExposureAndFocus()
        lockBanner.isHidden = true
        focusReticle.hide()
        updateEVResetBadge(bias: 0.0)
        showNotice("AE/AF Reset")
    }

    @objc private func handleZoom1xTap() {
        impactLight.impactOccurred()
        let applied = cameraController.setZoom(factor: 1.0)
        updateZoomButtons(for: applied)
        showZoomReadout(applied)
    }

    @objc private func handleZoom2xTap() {
        impactLight.impactOccurred()
        let applied = cameraController.setZoom(factor: 2.0)
        updateZoomButtons(for: applied)
        showZoomReadout(applied)
    }

    @objc private func handleOpenSettings() {
        guard let url = URL(string: UIApplication.openSettingsURLString) else { return }
        UIApplication.shared.open(url)
    }

    @objc private func handleViewfinderTap(_ gesture: UITapGestureRecognizer) {
        if openSubMenu != nil {
            openSubMenu = nil
            updateTopBarState()
        }
        let point = gesture.location(in: viewfinderContainer)
        let devicePoint = previewView.captureDevicePoint(fromViewPoint: point, isMirrored: cameraController.isMirrored)
        activeCameraPoint = devicePoint
        lockBanner.isHidden = true
        focusReticle.show(at: point, in: viewfinderContainer.bounds, evBias: cameraController.currentExposureBias, locked: false)
        impactLight.impactOccurred()
        cameraController.focus(at: devicePoint, lock: false)
    }

    @objc private func handleLongPressLock(_ gesture: UILongPressGestureRecognizer) {
        guard gesture.state == .began else { return }
        let point = gesture.location(in: viewfinderContainer)
        let devicePoint = previewView.captureDevicePoint(fromViewPoint: point, isMirrored: cameraController.isMirrored)
        activeCameraPoint = devicePoint
        impactMedium.impactOccurred()
        lockBanner.isHidden = false
        focusReticle.show(at: point, in: viewfinderContainer.bounds, evBias: cameraController.currentExposureBias, locked: true)
        cameraController.focus(at: devicePoint, lock: true)
    }

    @objc private func handleExposurePan(_ gesture: UIPanGestureRecognizer) {
        switch gesture.state {
        case .began:
            isAdjustingEV = true
            panStartEV = cameraController.currentExposureBias
            if !focusReticle.isVisible {
                let pt = gesture.location(in: viewfinderContainer)
                focusReticle.show(at: pt, in: viewfinderContainer.bounds, evBias: panStartEV, locked: cameraController.isAEAFlocked)
            }
        case .changed:
            let translation = gesture.translation(in: viewfinderContainer)
            // Swipe UP (negative Y) -> increase exposure (+EV); swipe DOWN -> decrease (-EV)
            let deltaEV = Float(-translation.y / 140.0) * 2.0
            let applied = cameraController.setExposureBias(panStartEV + deltaEV)
            focusReticle.updateExposure(bias: applied, activeDragging: true)
            updateEVResetBadge(bias: applied)
        case .ended, .cancelled, .failed:
            isAdjustingEV = false
            focusReticle.updateExposure(bias: cameraController.currentExposureBias, activeDragging: false)
        default:
            break
        }
    }

    @objc private func handlePinchZoom(_ gesture: UIPinchGestureRecognizer) {
        switch gesture.state {
        case .began:
            initialPinchZoom = cameraController.currentZoomFactor
        case .changed:
            let applied = cameraController.setZoom(factor: initialPinchZoom * gesture.scale)
            updateZoomButtons(for: applied)
            showZoomReadout(applied)
        default:
            break
        }
    }

    // MARK: - Inline Top Sub-Menus (iOS 9 Style)
    private func buildSubMenu(kind: SubMenu) {
        topSubIconContainer.subviews.forEach { $0.removeFromSuperview() }
        topSubStack.arrangedSubviews.forEach {
            topSubStack.removeArrangedSubview($0)
            $0.removeFromSuperview()
        }

        switch kind {
        case .flash:
            let icon = FlashIconView(frame: CGRect(x: 4, y: 2, width: 20, height: 24))
            icon.mode = .on
            topSubIconContainer.addSubview(icon)

            for mode in FlashIconView.Mode.allCases {
                let btn = UIButton(type: .system)
                btn.setTitle(mode.labelText, for: .normal)
                let active = (mode == cameraController.flashMode)
                btn.setTitleColor(active ? iosYellow : .white, for: .normal)
                btn.titleLabel?.font = UIFont.systemFont(ofSize: 13.5, weight: active ? .medium : .regular)
                btn.addAction(UIAction { [weak self] _ in
                    guard let self else { return }
                    self.impactLight.impactOccurred()
                    self.cameraController.flashMode = mode
                    self.openSubMenu = nil
                    self.updateTopBarState()
                }, for: .touchUpInside)
                topSubStack.addArrangedSubview(btn)
            }

        case .hdr:
            let lbl = UILabel(frame: CGRect(x: -4, y: 4, width: 36, height: 20))
            lbl.text = "HDR"
            lbl.font = UIFont.systemFont(ofSize: 12.5, weight: .semibold)
            lbl.textColor = iosYellow
            topSubIconContainer.addSubview(lbl)

            for mode in HDRMode.allCases {
                let btn = UIButton(type: .system)
                btn.setTitle(mode.label, for: .normal)
                let active = (mode == cameraController.hdrMode)
                btn.setTitleColor(active ? iosYellow : .white, for: .normal)
                btn.titleLabel?.font = UIFont.systemFont(ofSize: 13.5, weight: active ? .medium : .regular)
                btn.addAction(UIAction { [weak self] _ in
                    guard let self else { return }
                    self.impactLight.impactOccurred()
                    self.cameraController.hdrMode = mode
                    self.openSubMenu = nil
                    self.updateTopBarState()
                }, for: .touchUpInside)
                topSubStack.addArrangedSubview(btn)
            }
        }
    }

    private func updateTopBarState() {
        let showingSub = (openSubMenu != nil)
        topDefaultRow.isHidden = showingSub
        topSubRow.isHidden = !showingSub

        flashIcon.mode = cameraController.flashMode
        // Enable Flash button on rear LED flash AND on front Retina Flash!
        flashButton.alpha = 1.0

        let hdrAuto = (cameraController.hdrMode == .auto)
        hdrButton.setTitle(hdrAuto ? "HDR" : "HDR Off", for: .normal)
        hdrButton.setTitleColor(hdrAuto ? iosYellow : UIColor(white: 0.78, alpha: 1.0), for: .normal)
    }

    private func updateEVResetBadge(bias: Float) {
        if abs(bias) < 0.06 {
            evResetButton.isHidden = true
        } else {
            var cfg = evResetButton.configuration ?? UIButton.Configuration.filled()
            cfg.title = String(format: "%+.1f EV", bias)
            cfg.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { incoming in
                var out = incoming
                out.font = UIFont.monospacedDigitSystemFont(ofSize: 11.5, weight: .semibold)
                return out
            }
            evResetButton.configuration = cfg
            evResetButton.isHidden = false
        }
    }

    private func updateResolutionButton() {
        let supported = cameraController.supportsMaxResolution
        resolutionButton.isHidden = !supported
        let isMax = (cameraController.resolutionMode == .maxResolution)
        var cfg = resolutionButton.configuration ?? UIButton.Configuration.filled()
        cfg.title = isMax ? "MAX" : "12MP"
        cfg.baseForegroundColor = isMax ? iosYellow : .white
        resolutionButton.configuration = cfg
    }

    private func showNotice(_ message: String) {
        noticeHideWork?.cancel()
        noticeBanner.text = "  \(message)  "
        UIView.animate(withDuration: 0.14) { self.noticeBanner.alpha = 1.0 }
        let work = DispatchWorkItem { [weak self] in
            UIView.animate(withDuration: 0.25) { self?.noticeBanner.alpha = 0.0 }
        }
        noticeHideWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.4, execute: work)
    }

    private func updateZoomButtons(for factor: CGFloat) {
        let is2x = factor >= 1.5
        zoom1xButton.backgroundColor = is2x ? .clear : UIColor.white.withAlphaComponent(0.22)
        zoom1xButton.setTitleColor(is2x ? .white : iosYellow, for: .normal)
        zoom2xButton.backgroundColor = is2x ? UIColor.white.withAlphaComponent(0.22) : .clear
        zoom2xButton.setTitleColor(is2x ? iosYellow : .white, for: .normal)
    }

    private func showZoomReadout(_ factor: CGFloat) {
        zoomReadoutHideWork?.cancel()
        zoomReadoutLabel.text = String(format: "%.1fx", factor)
        UIView.animate(withDuration: 0.12) { self.zoomReadoutLabel.alpha = 1.0 }
        let work = DispatchWorkItem { [weak self] in
            UIView.animate(withDuration: 0.25) { self?.zoomReadoutLabel.alpha = 0.0 }
        }
        zoomReadoutHideWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2, execute: work)
    }

    private func triggerShutterBlink() {
        shutterBlinkView.layer.removeAllAnimations()
        shutterBlinkView.alpha = 0.88
        UIView.animate(withDuration: 0.16, delay: 0.02, options: [.curveEaseOut]) {
            self.shutterBlinkView.alpha = 0.0
        }
    }

    private func refreshThumbnail() {
        PhotoLibraryService.shared.fetchLatestThumbnail(targetSize: CGSize(width: 48, height: 48)) { [weak self] image, asset in
            guard let self else { return }
            self.latestAsset = asset
            if let image {
                self.latestImage = image
                self.thumbnailButton.setImage(image, for: .normal)
            } else {
                self.latestImage = nil
                self.thumbnailButton.setImage(nil, for: .normal)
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

    // MARK: - App Lifecycle
    private func registerAppLifecycleObservers() {
        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(handleEnterBackground), name: UIApplication.didEnterBackgroundNotification, object: nil)
        nc.addObserver(self, selector: #selector(handleWillEnterForeground), name: UIApplication.willEnterForegroundNotification, object: nil)
    }

    @objc private func handleEnterBackground() {
        dismissRetinaFlashIfActive()
        previewView.isPaused = true
        cameraController.stopSession()
    }

    @objc private func handleWillEnterForeground() {
        previewView.isPaused = false
        cameraController.resumeSession()
        PhotoLibraryService.shared.retryPendingCaptures()
        refreshThumbnail()
    }
}

// MARK: - UIGestureRecognizerDelegate
extension CameraViewController: UIGestureRecognizerDelegate {
    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        let pt = touch.location(in: viewfinderContainer)
        if zoomPill.frame.contains(pt) || (!resolutionButton.isHidden && resolutionButton.frame.contains(pt)) {
            return false
        }
        return permissionView.isHidden
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool {
        return true
    }
}

// MARK: - CameraControllerDelegate
extension CameraViewController: CameraControllerDelegate {
    func cameraController(_ controller: CameraController, didUpdatePreviewImage image: CIImage) {
        previewView.update(image: image)
    }

    func cameraController(_ controller: CameraController, didCapturePhotoData data: Data, previewImage: UIImage?, usedRawFallback: Bool) {
        dismissRetinaFlashIfActive()
        if let previewImage {
            latestImage = previewImage
            thumbnailButton.setImage(previewImage, for: .normal)
        }
        if usedRawFallback {
            showNotice("Saved Original")
        }
        PhotoLibraryService.shared.savePhotoData(data) { [weak self] success, backedUpLocally in
            if success {
                self?.refreshThumbnail()
            } else if backedUpLocally {
                self?.showNotice("Saved to App Recovery")
            }
        }
    }

    func cameraController(_ controller: CameraController, didChangeExposureBias bias: Float) {
        updateEVResetBadge(bias: bias)
        if !isAdjustingEV && focusReticle.isVisible {
            focusReticle.updateExposure(bias: bias, activeDragging: false)
        }
    }

    func cameraController(_ controller: CameraController, didChangeInterruption interrupted: Bool) {
        interruptedBanner.isHidden = !interrupted
    }

    func cameraController(_ controller: CameraController, didFailWithError error: Error) {
        dismissRetinaFlashIfActive()
    }
}
