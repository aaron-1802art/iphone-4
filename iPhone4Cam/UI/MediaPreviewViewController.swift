import AVKit
import Photos
import UIKit

/// Classic minimal quick-preview modal when tapping the bottom-left Camera Roll thumbnail.
final class MediaPreviewViewController: UIViewController {
    private let asset: PHAsset?
    private let fallbackImage: UIImage?

    private let imageView = UIImageView()
    private var playerController: AVPlayerViewController?

    init(asset: PHAsset?, fallbackImage: UIImage?) {
        self.asset = asset
        self.fallbackImage = fallbackImage
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override var prefersStatusBarHidden: Bool { true }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black

        imageView.contentMode = .scaleAspectFit
        imageView.image = fallbackImage
        imageView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(imageView)

        let topBar = UIView()
        topBar.backgroundColor = UIColor.black.withAlphaComponent(0.72)
        topBar.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(topBar)

        let doneButton = UIButton(type: .system)
        doneButton.setTitle("Done", for: .normal)
        doneButton.setTitleColor(UIColor(red: 0.39, green: 0.82, blue: 1.0, alpha: 1.0), for: .normal)
        doneButton.titleLabel?.font = UIFont.systemFont(ofSize: 15, weight: .medium)
        doneButton.addTarget(self, action: #selector(dismissSelf), for: .touchUpInside)
        doneButton.translatesAutoresizingMaskIntoConstraints = false
        topBar.addSubview(doneButton)

        NSLayoutConstraint.activate([
            imageView.topAnchor.constraint(equalTo: view.topAnchor),
            imageView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            imageView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            imageView.bottomAnchor.constraint(equalTo: view.bottomAnchor),

            topBar.topAnchor.constraint(equalTo: view.topAnchor),
            topBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            topBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            topBar.heightAnchor.constraint(equalToConstant: 52),

            doneButton.trailingAnchor.constraint(equalTo: topBar.trailingAnchor, constant: -16),
            doneButton.centerYAnchor.constraint(equalTo: topBar.centerYAnchor)
        ])

        loadFullMedia()
    }

    private func loadFullMedia() {
        guard let asset else { return }
        if asset.mediaType == .video {
            let options = PHVideoRequestOptions()
            options.isNetworkAccessAllowed = true
            PHImageManager.default().requestPlayerItem(forVideo: asset, options: options) { [weak self] item, _ in
                guard let self, let item else { return }
                DispatchQueue.main.async {
                    let player = AVPlayer(playerItem: item)
                    let avVC = AVPlayerViewController()
                    avVC.player = player
                    self.addChild(avVC)
                    avVC.view.frame = self.view.bounds
                    avVC.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
                    self.view.insertSubview(avVC.view, at: 0)
                    avVC.didMove(toParent: self)
                    self.imageView.isHidden = true
                    self.playerController = avVC
                    player.play()
                }
            }
        } else {
            let options = PHImageRequestOptions()
            options.deliveryMode = .highQualityFormat
            options.isNetworkAccessAllowed = true
            PHImageManager.default().requestImage(
                for: asset,
                targetSize: PHImageManagerMaximumSize,
                contentMode: .aspectFit,
                options: options
            ) { [weak self] image, _ in
                guard let image else { return }
                DispatchQueue.main.async {
                    self?.imageView.image = image
                }
            }
        }
    }

    @objc private func dismissSelf() {
        playerController?.player?.pause()
        dismiss(animated: true)
    }
}
