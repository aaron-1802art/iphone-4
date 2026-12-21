import UIKit

/// Classic thin square focus reticle with inward tick marks.
final class FocusReticleView: UIView {
    private let reticleColor = UIColor(red: 0.39, green: 0.82, blue: 1.0, alpha: 0.95)
    private var fadeWorkItem: DispatchWorkItem?

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .clear
        isUserInteractionEnabled = false
        alpha = 0
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func draw(_ rect: CGRect) {
        guard let ctx = UIGraphicsGetCurrentContext() else { return }
        ctx.clear(rect)

        let box = rect.insetBy(dx: 1, dy: 1)
        reticleColor.setStroke()

        let path = UIBezierPath(rect: box)
        path.lineWidth = 1.0

        let tick: CGFloat = 5.0
        // Top tick
        path.move(to: CGPoint(x: box.midX, y: box.minY))
        path.addLine(to: CGPoint(x: box.midX, y: box.minY + tick))
        // Bottom tick
        path.move(to: CGPoint(x: box.midX, y: box.maxY))
        path.addLine(to: CGPoint(x: box.midX, y: box.maxY - tick))
        // Left tick
        path.move(to: CGPoint(x: box.minX, y: box.midY))
        path.addLine(to: CGPoint(x: box.minX + tick, y: box.midY))
        // Right tick
        path.move(to: CGPoint(x: box.maxX, y: box.midY))
        path.addLine(to: CGPoint(x: box.maxX - tick, y: box.midY))

        path.stroke()
    }

    func show(at point: CGPoint, in containerBounds: CGRect) {
        fadeWorkItem?.cancel()

        let clampedX = min(max(point.x, 36), containerBounds.width - 36)
        let clampedY = min(max(point.y, 36), containerBounds.height - 36)
        center = CGPoint(x: clampedX, y: clampedY)

        layer.removeAllAnimations()
        transform = CGAffineTransform(scaleX: 1.32, y: 1.32)
        alpha = 1.0

        UIView.animate(withDuration: 0.18, delay: 0, options: [.curveEaseOut]) {
            self.transform = .identity
        }

        let work = DispatchWorkItem { [weak self] in
            UIView.animate(withDuration: 0.35) {
                self?.alpha = 0.0
            }
        }
        fadeWorkItem = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.4, execute: work)
    }
}
