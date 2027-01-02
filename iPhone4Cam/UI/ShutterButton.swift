import UIKit

/// Iconic 2015 iOS 9 large circular white-ring shutter button.
final class ShutterButton: UIControl {
    private let outerRingLayer = CAShapeLayer()
    private let innerView = UIView()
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
        accessibilityLabel = "Take Photo"

        outerRingLayer.fillColor = UIColor.clear.cgColor
        outerRingLayer.strokeColor = UIColor.white.cgColor
        outerRingLayer.lineWidth = 4.6
        layer.addSublayer(outerRingLayer)

        innerView.backgroundColor = .white
        innerView.isUserInteractionEnabled = false
        innerView.translatesAutoresizingMaskIntoConstraints = false
        addSubview(innerView)

        innerWidthConstraint = innerView.widthAnchor.constraint(equalToConstant: 54)
        innerHeightConstraint = innerView.heightAnchor.constraint(equalToConstant: 54)
        NSLayoutConstraint.activate([
            innerView.centerXAnchor.constraint(equalTo: centerXAnchor),
            innerView.centerYAnchor.constraint(equalTo: centerYAnchor),
            innerWidthConstraint,
            innerHeightConstraint
        ])
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let ringBounds = bounds.insetBy(dx: 2.3, dy: 2.3)
        outerRingLayer.frame = bounds
        outerRingLayer.path = UIBezierPath(ovalIn: ringBounds).cgPath

        let side = max(24, bounds.width - 14)
        if innerWidthConstraint.constant != side {
            innerWidthConstraint.constant = side
            innerHeightConstraint.constant = side
            innerView.layer.cornerRadius = side * 0.5
        }
    }

    override func beginTracking(_ touch: UITouch, with event: UIEvent?) -> Bool {
        UIView.animate(withDuration: 0.08, delay: 0, options: [.allowUserInteraction]) {
            self.innerView.transform = CGAffineTransform(scaleX: 0.89, y: 0.89)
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
