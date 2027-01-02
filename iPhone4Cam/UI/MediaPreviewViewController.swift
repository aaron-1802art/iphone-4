import Photos
import UIKit

/// Clean full-screen iOS 9-style photo viewer for inspecting, sharing, or deleting the latest capture.
final class MediaPreviewViewController: UIViewController, UIScrollViewDelegate {
    var onAssetDeleted: (() -> Void)?
    var onDismissed: (() -> Void)?

    private let asset: PHAsset?
    private let fallbackImage: UIImage?
    private let iosYellow = UIColor(red: 1.0, green: 0.84, blue: 0.04, alpha: 1.0)

    private let scrollView = UIScrollView()
    private let imageView = UIImageView()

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

        scrollView.delegate = self
        scrollView.minimumZoomScale = 1.0
        scrollView.maximumZoomScale = 4.0
        scrollView.showsVerticalScrollIndicator = false
        scrollView.showsHorizontalScrollIndicator = false
        scrollView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(scrollView)

        imageView.contentMode = .scaleAspectFit
        imageView.image = fallbackImage
        imageView.translatesAutoresizingMaskIntoConstraints = false
        scrollView.addSubview(imageView)

        let topBar = UIView()
        topBar.backgroundColor = UIColor.black.withAlphaComponent(0.75)
        topBar.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(topBar)

        let doneButton = UIButton(type: .system)
        doneButton.setTitle("Done", for: .normal)
        doneButton.setTitleColor(iosYellow, for: .normal)
        doneButton.titleLabel?.font = UIFont.systemFont(ofSize: 16, weight: .medium)
        doneButton.addTarget(self, action: #selector(dismissSelf), for: .touchUpInside)
        doneButton.translatesAutoresizingMaskIntoConstraints = false
        topBar.addSubview(doneButton)

        let bottomBar = UIView()
        bottomBar.backgroundColor = UIColor.black.withAlphaComponent(0.75)
        bottomBar.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(bottomBar)

        let shareButton = UIButton(type: .system)
        shareButton.setImage(UIImage(systemName: "square.and.arrow.up"), for: .normal)
        shareButton.tintColor = .white
        shareButton.addTarget(self, action: #selector(sharePhoto), for: .touchUpInside)
        shareButton.translatesAutoresizingMaskIntoConstraints = false
        bottomBar.addSubview(shareButton)

        let deleteButton = UIButton(type: .system)
        deleteButton.setImage(UIImage(systemName: "trash"), for: .normal)
        deleteButton.tintColor = .white
        deleteButton.addTarget(self, action: #selector(confirmDelete), for: .touchUpInside)
        deleteButton.translatesAutoresizingMaskIntoConstraints = false
        bottomBar.addSubview(deleteButton)

        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            scrollView.topAnchor.constraint(equalTo: view.topAnchor),
            scrollView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            scrollView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            scrollView.bottomAnchor.constraint(equalTo: view.bottomAnchor),

            imageView.widthAnchor.constraint(equalTo: scrollView.frameLayoutGuide.widthAnchor),
            imageView.heightAnchor.constraint(equalTo: scrollView.frameLayoutGuide.heightAnchor),
            imageView.topAnchor.constraint(equalTo: scrollView.contentLayoutGuide.topAnchor),
            imageView.leadingAnchor.constraint(equalTo: scrollView.contentLayoutGuide.leadingAnchor),
            imageView.trailingAnchor.constraint(equalTo: scrollView.contentLayoutGuide.trailingAnchor),
            imageView.bottomAnchor.constraint(equalTo: scrollView.contentLayoutGuide.bottomAnchor),

            topBar.topAnchor.constraint(equalTo: view.topAnchor),
            topBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            topBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            topBar.bottomAnchor.constraint(equalTo: safe.topAnchor, constant: 48),

            doneButton.leadingAnchor.constraint(equalTo: topBar.leadingAnchor, constant: 16),
            doneButton.bottomAnchor.constraint(equalTo: topBar.bottomAnchor, constant: -10),

            bottomBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bottomBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bottomBar.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            bottomBar.topAnchor.constraint(equalTo: safe.bottomAnchor, constant: -50),

            shareButton.leadingAnchor.constraint(equalTo: bottomBar.leadingAnchor, constant: 24),
            shareButton.topAnchor.constraint(equalTo: bottomBar.topAnchor, constant: 10),
            shareButton.widthAnchor.constraint(equalToConstant: 44),
            shareButton.heightAnchor.constraint(equalToConstant: 34),

            deleteButton.trailingAnchor.constraint(equalTo: bottomBar.trailingAnchor, constant: -24),
            deleteButton.topAnchor.constraint(equalTo: bottomBar.topAnchor, constant: 10),
            deleteButton.widthAnchor.constraint(equalToConstant: 44),
            deleteButton.heightAnchor.constraint(equalToConstant: 34)
        ])

        deleteButton.isEnabled = (asset != nil)
        deleteButton.alpha = (asset != nil) ? 1.0 : 0.35

        loadFullImage()
    }

    func viewForZooming(in scrollView: UIScrollView) -> UIView? {
        imageView
    }

    private func loadFullImage() {
        guard let asset, asset.mediaType == .image else { return }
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

    @objc private func sharePhoto() {
        guard let image = imageView.image else { return }
        let vc = UIActivityViewController(activityItems: [image], applicationActivities: nil)
        present(vc, animated: true)
    }

    @objc private func confirmDelete() {
        guard let asset else { return }
        let alert = UIAlertController(title: "Delete Photo?", message: "This will remove the photo from your Photos library.", preferredStyle: .actionSheet)
        alert.addAction(UIAlertAction(title: "Delete Photo", style: .destructive) { [weak self] _ in
            PHPhotoLibrary.shared().performChanges({
                PHAssetChangeRequest.deleteAssets([asset] as NSArray)
            }) { success, _ in
                DispatchQueue.main.async {
                    if success {
                        self?.onAssetDeleted?()
                        self?.dismiss(animated: true)
                    }
                }
            }
        })
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        present(alert, animated: true)
    }

    @objc private func dismissSelf() {
        dismiss(animated: true) { [weak self] in
            self?.onDismissed?()
        }
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if isBeingDismissed {
            onDismissed?()
        }
    }
}
