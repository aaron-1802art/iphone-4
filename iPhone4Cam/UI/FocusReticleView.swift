import UIKit

/// Authentic iOS 9 thin #FFD60A yellow focus square with midpoint tick marks
/// and a vertical sun exposure slider showing live EV compensation.
final class FocusReticleView: UIView {
    private let iosYellow = UIColor(red: 1.0, green: 0.84, blue: 0.04, alpha: 1.0)
    private let squareView = FocusSquareView()
    private let exposureTrackView = UIView()
    private let topLineView = UIView()
    private let bottomLineView = UIView()
    private let sunImageView = UIImageView()
    private let evReadoutLabel = UILabel()

    private var trackLeadingConstraint: NSLayoutConstraint!
    private var trackTrailingConstraint: NSLayoutConstraint!
    private var sunCenterYConstraint: NSLayoutConstraint!
    private var topLineHeightConstraint: NSLayoutConstraint!
    private var bottomLineHeightConstraint: NSLayoutConstraint!

    private var fadeWorkItem: DispatchWorkItem?
    private var hideWorkItem: DispatchWorkItem?

    private let trackHeight: CGFloat = 124
    private let boxSize: CGFloat = 72

    private(set) var isVisible = false
    private(set) var isLocked = false

    override init(frame: CGRect) {
        super.init(frame: CGRect(x: 0, y: 0, width: 72, height: 72))
        setup()
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    private func setup() {
        backgroundColor = .clear
        isUserInteractionEnabled = false
        alpha = 0

        squareView.translatesAutoresizingMaskIntoConstraints = false
        addSubview(squareView)

        exposureTrackView.translatesAutoresizingMaskIntoConstraints = false
        addSubview(exposureTrackView)

        topLineView.backgroundColor = iosYellow.withAlphaComponent(0.55)
        topLineView.translatesAutoresizingMaskIntoConstraints = false
        exposureTrackView.addSubview(topLineView)

        bottomLineView.backgroundColor = iosYellow.withAlphaComponent(0.55)
        bottomLineView.translatesAutoresizingMaskIntoConstraints = false
        exposureTrackView.addSubview(bottomLineView)

        let cfg = UIImage.SymbolConfiguration(pointSize: 17, weight: .regular)
        sunImageView.image = UIImage(systemName: "sun.max.fill", withConfiguration: cfg)
        sunImageView.tintColor = iosYellow
        sunImageView.contentMode = .scaleAspectFit
        sunImageView.translatesAutoresizingMaskIntoConstraints = false
        exposureTrackView.addSubview(sunImageView)

        evReadoutLabel.font = UIFont.monospacedDigitSystemFont(ofSize: 10.5, weight: .semibold)
        evReadoutLabel.textColor = iosYellow
        evReadoutLabel.textAlignment = .center
        evReadoutLabel.alpha = 0
        evReadoutLabel.translatesAutoresizingMaskIntoConstraints = false
        exposureTrackView.addSubview(evReadoutLabel)

        trackLeadingConstraint = exposureTrackView.leadingAnchor.constraint(equalTo: squareView.trailingAnchor, constant: 12)
        trackTrailingConstraint = exposureTrackView.trailingAnchor.constraint(equalTo: squareView.leadingAnchor, constant: -12)
        sunCenterYConstraint = sunImageView.centerYAnchor.constraint(equalTo: exposureTrackView.centerYAnchor, constant: 0)
        topLineHeightConstraint = topLineView.heightAnchor.constraint(equalToConstant: 44)
        bottomLineHeightConstraint = bottomLineView.heightAnchor.constraint(equalToConstant: 44)

        NSLayoutConstraint.activate([
            squareView.centerXAnchor.constraint(equalTo: centerXAnchor),
            squareView.centerYAnchor.constraint(equalTo: centerYAnchor),
            squareView.widthAnchor.constraint(equalToConstant: boxSize),
            squareView.heightAnchor.constraint(equalToConstant: boxSize),

            exposureTrackView.centerYAnchor.constraint(equalTo: squareView.centerYAnchor),
            exposureTrackView.widthAnchor.constraint(equalToConstant: 24),
            exposureTrackView.heightAnchor.constraint(equalToConstant: trackHeight),
            trackLeadingConstraint,

            topLineView.topAnchor.constraint(equalTo: exposureTrackView.topAnchor),
            topLineView.centerXAnchor.constraint(equalTo: exposureTrackView.centerXAnchor),
            topLineView.widthAnchor.constraint(equalToConstant: 1.0),
            topLineHeightConstraint,

            bottomLineView.bottomAnchor.constraint(equalTo: exposureTrackView.bottomAnchor),
            bottomLineView.centerXAnchor.constraint(equalTo: exposureTrackView.centerXAnchor),
            bottomLineView.widthAnchor.constraint(equalToConstant: 1.0),
            bottomLineHeightConstraint,

            sunImageView.centerXAnchor.constraint(equalTo: exposureTrackView.centerXAnchor),
            sunImageView.widthAnchor.constraint(equalToConstant: 22),
            sunImageView.heightAnchor.constraint(equalToConstant: 22),
            sunCenterYConstraint,

            evReadoutLabel.bottomAnchor.constraint(equalTo: exposureTrackView.topAnchor, constant: -6),
            evReadoutLabel.centerXAnchor.constraint(equalTo: exposureTrackView.centerXAnchor)
        ])
    }

    func show(at point: CGPoint, in containerBounds: CGRect, evBias: Float, locked: Bool) {
        fadeWorkItem?.cancel()
        hideWorkItem?.cancel()

        let marginX: CGFloat = boxSize * 0.5 + 8
        let marginY: CGFloat = boxSize * 0.5 + 10
        let cx = min(max(point.x, marginX), max(marginX, containerBounds.width - marginX))
        let cy = min(max(point.y, marginY), max(marginY, containerBounds.height - marginY))
        center = CGPoint(x: cx, y: cy)

        let flipLeft = cx > containerBounds.width * 0.68
        trackLeadingConstraint.isActive = !flipLeft
        trackTrailingConstraint.isActive = flipLeft

        isVisible = true
        isLocked = locked
        updateExposure(bias: evBias, activeDragging: false)

        squareView.layer.removeAllAnimations()
        squareView.transform = CGAffineTransform(scaleX: 1.34, y: 1.34)
        alpha = 1.0

        UIView.animate(withDuration: 0.24, delay: 0, usingSpringWithDamping: 0.78, initialSpringVelocity: 0.2, options: []) {
            self.squareView.transform = .identity
        }

        if !locked {
            scheduleFade()
        }
    }

    func updateExposure(bias: Float, activeDragging: Bool) {
        let clamped = max(-2.0, min(2.0, bias))
        // Dragging UP (+EV) moves sun upward (negative Y offset)
        let maxTravel = (trackHeight * 0.5) - 14.0
        let offsetY = CGFloat(-clamped / 2.0) * maxTravel
        sunCenterYConstraint.constant = offsetY

        let sunMid = (trackHeight * 0.5) + offsetY
        topLineHeightConstraint.constant = max(0, sunMid - 14)
        bottomLineHeightConstraint.constant = max(0, trackHeight - sunMid - 14)

        let color = activeDragging ? iosYellow : iosYellow.withAlphaComponent(0.55)
        topLineView.backgroundColor = color
        bottomLineView.backgroundColor = color

        evReadoutLabel.text = String(format: "%+.1f", clamped)
        evReadoutLabel.alpha = (activeDragging || abs(clamped) > 0.05) ? 1.0 : 0.0

        if activeDragging {
            fadeWorkItem?.cancel()
            hideWorkItem?.cancel()
            alpha = 1.0
        } else if !isLocked && isVisible {
            scheduleFade()
        }
    }

    func hide() {
        fadeWorkItem?.cancel()
        hideWorkItem?.cancel()
        isVisible = false
        isLocked = false
        UIView.animate(withDuration: 0.2) {
            self.alpha = 0.0
        }
    }

    private func scheduleFade() {
        fadeWorkItem?.cancel()
        hideWorkItem?.cancel()

        let fade = DispatchWorkItem { [weak self] in
            UIView.animate(withDuration: 0.25) {
                self?.alpha = 0.38
            }
        }
        let hide = DispatchWorkItem { [weak self] in
            UIView.animate(withDuration: 0.3) {
                self?.alpha = 0.0
                self?.isVisible = false
            }
        }
        fadeWorkItem = fade
        hideWorkItem = hide
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.8, execute: fade)
        DispatchQueue.main.asyncAfter(deadline: .now() + 3.4, execute: hide)
    }
}

private final class FocusSquareView: UIView {
    private let iosYellow = UIColor(red: 1.0, green: 0.84, blue: 0.04, alpha: 1.0)

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .clear
        isUserInteractionEnabled = false
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func draw(_ rect: CGRect) {
        guard let ctx = UIGraphicsGetCurrentContext() else { return }
        ctx.clear(rect)

        let box = rect.insetBy(dx: 1, dy: 1)
        iosYellow.setStroke()

        let path = UIBezierPath(rect: box)
        path.lineWidth = 1.2
        let tick: CGFloat = 5.5
        path.move(to: CGPoint(x: box.midX, y: box.minY))
        path.addLine(to: CGPoint(x: box.midX, y: box.minY + tick))
        path.move(to: CGPoint(x: box.midX, y: box.maxY))
        path.addLine(to: CGPoint(x: box.midX, y: box.maxY - tick))
        path.move(to: CGPoint(x: box.minX, y: box.midY))
        path.addLine(to: CGPoint(x: box.minX + tick, y: box.midY))
        path.move(to: CGPoint(x: box.maxX, y: box.midY))
        path.addLine(to: CGPoint(x: box.maxX - tick, y: box.midY))
        path.stroke()
    }
}
