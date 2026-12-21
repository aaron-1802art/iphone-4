import UIKit

enum CaptureMode: Int, CaseIterable {
    case video = 0
    case photo = 1
    case square = 2

    var title: String {
        switch self {
        case .video: return "VIDEO"
        case .photo: return "PHOTO"
        case .square: return "SQUARE"
        }
    }
}

/// Compact horizontal VIDEO / PHOTO / SQUARE mode selector with active mode centered.
final class ModeSelectorView: UIView {
    var onModeSelected: ((CaptureMode) -> Void)?

    private(set) var selectedMode: CaptureMode = .video

    private let stackView = UIStackView()
    private let indicatorDot = UIView()
    private var labels: [CaptureMode: UILabel] = [:]
    private var centerOffsetConstraint: NSLayoutConstraint!

    private let cyanActive = UIColor(red: 0.42, green: 0.87, blue: 1.0, alpha: 1.0) // #6BDEFF
    private let whiteInactive = UIColor(red: 0.86, green: 0.94, blue: 0.98, alpha: 0.78)
    private let itemSpacing: CGFloat = 22

    override init(frame: CGRect) {
        super.init(frame: frame)
        setup()
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    private func setup() {
        clipsToBounds = true
        backgroundColor = .clear

        stackView.axis = .horizontal
        stackView.alignment = .center
        stackView.distribution = .fill
        stackView.spacing = itemSpacing
        stackView.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stackView)

        for mode in CaptureMode.allCases {
            let label = UILabel()
            label.tag = mode.rawValue
            label.isUserInteractionEnabled = true
            label.textAlignment = .center
            let tap = UITapGestureRecognizer(target: self, action: #selector(handleLabelTap(_:)))
            label.addGestureRecognizer(tap)
            stackView.addArrangedSubview(label)
            labels[mode] = label
        }

        indicatorDot.backgroundColor = cyanActive
        indicatorDot.layer.cornerRadius = 1.5
        indicatorDot.translatesAutoresizingMaskIntoConstraints = false
        addSubview(indicatorDot)

        centerOffsetConstraint = stackView.centerXAnchor.constraint(equalTo: centerXAnchor)
        NSLayoutConstraint.activate([
            stackView.topAnchor.constraint(equalTo: topAnchor, constant: 2),
            centerOffsetConstraint,
            indicatorDot.centerXAnchor.constraint(equalTo: centerXAnchor),
            indicatorDot.topAnchor.constraint(equalTo: stackView.bottomAnchor, constant: 2),
            indicatorDot.widthAnchor.constraint(equalToConstant: 3),
            indicatorDot.heightAnchor.constraint(equalToConstant: 3)
        ])

        applyTextStyling()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        recenter(animated: false)
    }

    func setMode(_ mode: CaptureMode, animated: Bool) {
        guard mode != selectedMode else { return }
        selectedMode = mode
        applyTextStyling()
        recenter(animated: animated)
    }

    private func applyTextStyling() {
        let font = UIFont(name: "HelveticaNeue-Medium", size: 10.5) ?? UIFont.systemFont(ofSize: 10.5, weight: .medium)
        for mode in CaptureMode.allCases {
            guard let label = labels[mode] else { continue }
            let isSelected = (mode == selectedMode)
            let attrs: [NSAttributedString.Key: Any] = [
                .font: font,
                .kern: 1.0,
                .foregroundColor: isSelected ? cyanActive : whiteInactive
            ]
            label.attributedText = NSAttributedString(string: mode.title, attributes: attrs)
        }
    }

    private func recenter(animated: Bool) {
        stackView.layoutIfNeeded()
        guard let activeLabel = labels[selectedMode] else { return }
        let labelCenterInStack = activeLabel.center.x
        let stackMidX = stackView.bounds.width * 0.5
        let targetOffset = stackMidX - labelCenterInStack

        let apply = {
            self.centerOffsetConstraint.constant = targetOffset
            self.layoutIfNeeded()
        }

        if animated {
            UIView.animate(withDuration: 0.24, delay: 0, options: [.curveEaseOut, .beginFromCurrentState], animations: apply)
        } else {
            apply()
        }
    }

    @objc private func handleLabelTap(_ gesture: UITapGestureRecognizer) {
        guard let tag = gesture.view?.tag, let mode = CaptureMode(rawValue: tag) else { return }
        guard mode != selectedMode else { return }
        setMode(mode, animated: true)
        onModeSelected?(mode)
    }
}
