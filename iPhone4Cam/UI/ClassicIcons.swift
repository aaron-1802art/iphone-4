import UIKit

/// Crisp lightning-bolt flash icon matching the top-left control in the reference video.
final class FlashIconView: UIView {
    enum Mode: CaseIterable {
        case auto
        case on
        case off

        var next: Mode {
            switch self {
            case .auto: return .on
            case .on: return .off
            case .off: return .auto
            }
        }

        var labelText: String {
            switch self {
            case .auto: return "AUTO"
            case .on: return "ON"
            case .off: return "OFF"
            }
        }
    }

    var mode: Mode = .auto {
        didSet { setNeedsDisplay() }
    }

    private let coolWhite = UIColor(red: 0.90, green: 0.96, blue: 0.99, alpha: 1.0)
    private let cyanAccent = UIColor(red: 0.39, green: 0.82, blue: 1.0, alpha: 1.0)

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

        let iconColor: UIColor = (mode == .on) ? cyanAccent : coolWhite.withAlphaComponent(mode == .off ? 0.45 : 1.0)
        iconColor.setFill()
        iconColor.setStroke()

        // Classic slender lightning bolt centered in rect
        let w = min(rect.width, 16)
        let h = min(rect.height, 20)
        let ox = (rect.width - w) * 0.5
        let oy = (rect.height - h) * 0.5

        let bolt = UIBezierPath()
        bolt.move(to: CGPoint(x: ox + w * 0.62, y: oy + h * 0.05))
        bolt.addLine(to: CGPoint(x: ox + w * 0.16, y: oy + h * 0.54))
        bolt.addLine(to: CGPoint(x: ox + w * 0.48, y: oy + h * 0.54))
        bolt.addLine(to: CGPoint(x: ox + w * 0.34, y: oy + h * 0.95))
        bolt.addLine(to: CGPoint(x: ox + w * 0.84, y: oy + h * 0.44))
        bolt.addLine(to: CGPoint(x: ox + w * 0.51, y: oy + h * 0.44))
        bolt.close()
        bolt.fill()

        if mode == .off {
            let slash = UIBezierPath()
            slash.lineWidth = 1.4
            slash.lineCapStyle = .round
            slash.move(to: CGPoint(x: ox + w * 0.12, y: oy + h * 0.15))
            slash.addLine(to: CGPoint(x: ox + w * 0.88, y: oy + h * 0.85))
            coolWhite.withAlphaComponent(0.75).setStroke()
            slash.stroke()
        }
    }
}

/// Classic camera-outline + dual-curved-arrows switch icon matching the top-right control.
final class CameraSwitchIconView: UIView {
    var tintColorOverride: UIColor = UIColor(red: 0.90, green: 0.96, blue: 0.99, alpha: 1.0) {
        didSet { setNeedsDisplay() }
    }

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

        tintColorOverride.setStroke()
        tintColorOverride.setFill()

        let w: CGFloat = 22
        let h: CGFloat = 16
        let ox = (rect.width - w) * 0.5
        let oy = (rect.height - h) * 0.5

        // Camera body with top prism bump
        let body = UIBezierPath()
        body.lineWidth = 1.25
        body.lineJoinStyle = .round
        body.lineCapStyle = .round

        let topY = oy + 3.0
        let botY = oy + h
        let leftX = ox
        let rightX = ox + w
        let r: CGFloat = 2.2

        body.move(to: CGPoint(x: leftX + r, y: topY))
        body.addLine(to: CGPoint(x: ox + w * 0.30, y: topY))
        body.addLine(to: CGPoint(x: ox + w * 0.37, y: oy))
        body.addLine(to: CGPoint(x: ox + w * 0.63, y: oy))
        body.addLine(to: CGPoint(x: ox + w * 0.70, y: topY))
        body.addLine(to: CGPoint(x: rightX - r, y: topY))
        body.addQuadCurve(to: CGPoint(x: rightX, y: topY + r), controlPoint: CGPoint(x: rightX, y: topY))
        body.addLine(to: CGPoint(x: rightX, y: botY - r))
        body.addQuadCurve(to: CGPoint(x: rightX - r, y: botY), controlPoint: CGPoint(x: rightX, y: botY))
        body.addLine(to: CGPoint(x: leftX + r, y: botY))
        body.addQuadCurve(to: CGPoint(x: leftX, y: botY - r), controlPoint: CGPoint(x: leftX, y: botY))
        body.addLine(to: CGPoint(x: leftX, y: topY + r))
        body.addQuadCurve(to: CGPoint(x: leftX + r, y: topY), controlPoint: CGPoint(x: leftX, y: topY))
        body.stroke()

        // Two opposing curved arrows inside camera body
        let center = CGPoint(x: ox + w * 0.5, y: oy + h * 0.60)
        let arcR: CGFloat = 4.0

        let topArc = UIBezierPath(
            arcCenter: center,
            radius: arcR,
            startAngle: .pi * 1.12,
            endAngle: .pi * 1.88,
            clockwise: true
        )
        topArc.lineWidth = 1.2
        topArc.lineCapStyle = .round
        topArc.stroke()

        // Top-right arrowhead
        let topTip = CGPoint(x: center.x + arcR * cos(.pi * 1.88), y: center.y + arcR * sin(.pi * 1.88))
        let topArrow = UIBezierPath()
        topArrow.lineWidth = 1.1
        topArrow.move(to: CGPoint(x: topTip.x - 2.3, y: topTip.y - 0.3))
        topArrow.addLine(to: topTip)
        topArrow.addLine(to: CGPoint(x: topTip.x + 0.5, y: topTip.y - 2.3))
        topArrow.stroke()

        let botArc = UIBezierPath(
            arcCenter: center,
            radius: arcR,
            startAngle: .pi * 0.12,
            endAngle: .pi * 0.88,
            clockwise: true
        )
        botArc.lineWidth = 1.2
        botArc.lineCapStyle = .round
        botArc.stroke()

        // Bottom-left arrowhead
        let botTip = CGPoint(x: center.x + arcR * cos(.pi * 0.88), y: center.y + arcR * sin(.pi * 0.88))
        let botArrow = UIBezierPath()
        botArrow.lineWidth = 1.1
        botArrow.move(to: CGPoint(x: botTip.x + 2.3, y: botTip.y + 0.3))
        botArrow.addLine(to: botTip)
        botArrow.addLine(to: CGPoint(x: botTip.x - 0.5, y: botTip.y + 2.3))
        botArrow.stroke()
    }
}
