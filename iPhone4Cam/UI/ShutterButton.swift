import UIKit

/// Large circular pink/white shutter button with crisp outer ring.
/// Morphs smoothly into a rounded square stop button when recording video.
final class ShutterButton: UIControl {
    enum Mode {
        case video
        case photo
    }

    var mode: Mode = .video {
        didSet { updateAppearance(animated: true) }
    }

    var isRecording: Bool = false {
        didSet { updateAppearance(animated: true) }
    }

    private let outerRingLayer = CAShapeLayer()
    private let innerView = UIView()

    private let pinkRecordColor = UIColor(red: 1.0, green: 0.176, blue: 0.333, alpha: 1.0) // #FF2D55
    private let whitePhotoColor = UIColor(red: 0.94, green: 0.98, blue: 1.0, alpha: 1.0)
    private let ringColor = UIColor(red: 0.92, green: 0.97, blue: 1.0, alpha: 0.95)

    private var innerWidthConstraint: NSLayoutConstraint!
    private var innerHeightConstraint: NSLayoutConstraint!

    override init(frame: CGRect) {
        super.init(frame: frame)
        setup()
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    private func setup() {
        backgroundColor = .clear
        accessibilityLabel = "Shutter"

        outerRingLayer.fillColor = UIColor.clear.cgColor
        outerRingLayer.strokeColor = ringColor.cgColor
        outerRingLayer.lineWidth = 2.6
        layer.addSublayer(outerRingLayer)

        innerView.isUserInteractionEnabled = false
        innerView.translatesAutoresizingMaskIntoConstraints = false
        addSubview(innerView)

        innerWidthConstraint = innerView.widthAnchor.constraint(equalToConstant: 48)
        innerHeightConstraint = innerView.heightAnchor.constraint(equalToConstant: 48)
        NSLayoutConstraint.activate([
            innerView.centerXAnchor.constraint(equalTo: centerXAnchor),
            innerView.centerYAnchor.constraint(equalTo: centerYAnchor),
            innerWidthConstraint,
            innerHeightConstraint
        ])

        updateAppearance(animated: false)
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let ringInset: CGFloat = 1.5
        let ringBounds = bounds.insetBy(dx: ringInset, dy: ringInset)
        outerRingLayer.frame = bounds
        outerRingLayer.path = UIBezierPath(ovalIn: ringBounds).cgPath

        if !isRecording {
            let side = max(20, bounds.width - 12)
            if innerWidthConstraint.constant != side {
                innerWidthConstraint.constant = side
                innerHeightConstraint.constant = side
                innerView.layer.cornerRadius = side * 0.5
            }
        }
    }

    private func updateAppearance(animated: Bool) {
        let side = max(20, bounds.width > 0 ? bounds.width - 12 : 48)
        let targetSize: CGFloat
        let targetRadius: CGFloat
        let targetColor: UIColor

        switch (mode, isRecording) {
        case (.video, true):
            targetSize = max(18, side * 0.46)
            targetRadius = 4.5
            targetColor = pinkRecordColor
        case (.video, false):
            targetSize = side
            targetRadius = side * 0.5
            targetColor = pinkRecordColor
        case (.photo, _):
            targetSize = side
            targetRadius = side * 0.5
            targetColor = whitePhotoColor
        }

        let apply = {
            self.innerWidthConstraint.constant = targetSize
            self.innerHeightConstraint.constant = targetSize
            self.innerView.layer.cornerRadius = targetRadius
            self.innerView.backgroundColor = targetColor
            self.layoutIfNeeded()
        }

        if animated {
            UIView.animate(
                withDuration: 0.22,
                delay: 0,
                usingSpringWithDamping: 0.85,
                initialSpringVelocity: 0.2,
                options: [.allowUserInteraction, .beginFromCurrentState],
                animations: apply
            )
        } else {
            apply()
        }
    }

    override func beginTracking(_ touch: UITouch, with event: UIEvent?) -> Bool {
        UIView.animate(withDuration: 0.08, delay: 0, options: [.allowUserInteraction]) {
            self.innerView.transform = CGAffineTransform(scaleX: 0.90, y: 0.90)
        }
        return super.beginTracking(touch, with: event)
    }

    override func endTracking(_ touch: UITouch?, with event: UIEvent?) {
        UIView.animate(withDuration: 0.14, delay: 0, options: [.allowUserInteraction]) {
            self.innerView.transform = .identity
        }
        super.endTracking(touch, with: event)
    }

    override func cancelTracking(with event: UIEvent?) {
        UIView.animate(withDuration: 0.14, delay: 0, options: [.allowUserInteraction]) {
            self.innerView.transform = .identity
        }
        super.cancelTracking(with: event)
    }
}
