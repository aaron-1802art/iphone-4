import UIKit

/// Authentic iOS 9-era lightning-bolt flash icon (#FFD60A when On, crisp white otherwise).
final class FlashIconView: UIView {
    enum Mode: CaseIterable {
        case auto
        case on
        case off

        var labelText: String {
            switch self {
            case .auto: return "Auto"
            case .on: return "On"
            case .off: return "Off"
            }
        }
    }

    var mode: Mode = .auto {
        didSet { setNeedsDisplay() }
    }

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

        let iconColor: UIColor = (mode == .on) ? iosYellow : UIColor.white.withAlphaComponent(mode == .off ? 0.70 : 1.0)
        iconColor.setFill()

        let w = min(rect.width, 16)
        let h = min(rect.height, 21)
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
            let gap = UIBezierPath()
            gap.lineWidth = 3.2
            gap.lineCapStyle = .round
            gap.move(to: CGPoint(x: ox + w * 0.06, y: oy + h * 0.14))
            gap.addLine(to: CGPoint(x: ox + w * 0.94, y: oy + h * 0.86))
            UIColor.black.setStroke()
            gap.stroke()

            let slash = UIBezierPath()
            slash.lineWidth = 1.5
            slash.lineCapStyle = .round
            slash.move(to: CGPoint(x: ox + w * 0.06, y: oy + h * 0.14))
            slash.addLine(to: CGPoint(x: ox + w * 0.94, y: oy + h * 0.86))
            UIColor.white.withAlphaComponent(0.85).setStroke()
            slash.stroke()
        }
    }
}

/// Minimal iOS 9 camera-outline + dual-curved-arrows flip icon.
final class CameraSwitchIconView: UIView {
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

        UIColor.white.setStroke()

        let w: CGFloat = 28
        let h: CGFloat = 21
        let ox = (rect.width - w) * 0.5
        let oy = (rect.height - h) * 0.5

        let body = UIBezierPath()
        body.lineWidth = 1.5
        body.lineJoinStyle = .round
        body.lineCapStyle = .round

        let topY = oy + 4.0
        let botY = oy + h
        let leftX = ox
        let rightX = ox + w
        let r: CGFloat = 3.0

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

        let center = CGPoint(x: ox + w * 0.5, y: oy + h * 0.60)
        let arcR: CGFloat = 5.0

        let topArc = UIBezierPath(arcCenter: center, radius: arcR, startAngle: .pi * 1.12, endAngle: .pi * 1.88, clockwise: true)
        topArc.lineWidth = 1.4
        topArc.lineCapStyle = .round
        topArc.stroke()

        let topTip = CGPoint(x: center.x + arcR * cos(.pi * 1.88), y: center.y + arcR * sin(.pi * 1.88))
        let topArrow = UIBezierPath()
        topArrow.lineWidth = 1.3
        topArrow.move(to: CGPoint(x: topTip.x - 2.6, y: topTip.y - 0.4))
        topArrow.addLine(to: topTip)
        topArrow.addLine(to: CGPoint(x: topTip.x + 0.5, y: topTip.y - 2.6))
        topArrow.stroke()

        let botArc = UIBezierPath(arcCenter: center, radius: arcR, startAngle: .pi * 0.12, endAngle: .pi * 0.88, clockwise: true)
        botArc.lineWidth = 1.4
        botArc.lineCapStyle = .round
        botArc.stroke()

        let botTip = CGPoint(x: center.x + arcR * cos(.pi * 0.88), y: center.y + arcR * sin(.pi * 0.88))
        let botArrow = UIBezierPath()
        botArrow.lineWidth = 1.3
        botArrow.move(to: CGPoint(x: botTip.x + 2.6, y: botTip.y + 0.4))
        botArrow.addLine(to: botTip)
        botArrow.addLine(to: CGPoint(x: botTip.x - 0.5, y: botTip.y + 2.6))
        botArrow.stroke()
    }
}
