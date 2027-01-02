import Foundation
import Photos
import UIKit

/// Handles PhotoKit permissions, saving captured photos directly to the Photos library,
/// fail-safe local recovery if saving ever fails, and fetching the latest thumbnail.
final class PhotoLibraryService {
    static let shared = PhotoLibraryService()
    private init() {}

    private var pendingDirectory: URL {
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let dir = docs.appendingPathComponent("PendingCaptures", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    func requestAuthorization(completion: @escaping (Bool) -> Void) {
        let status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
        switch status {
        case .authorized, .limited:
            retryPendingCaptures()
            DispatchQueue.main.async { completion(true) }
        case .notDetermined:
            PHPhotoLibrary.requestAuthorization(for: .readWrite) { [weak self] newStatus in
                let ok = (newStatus == .authorized || newStatus == .limited)
                if ok { self?.retryPendingCaptures() }
                DispatchQueue.main.async { completion(ok) }
            }
        default:
            DispatchQueue.main.async { completion(false) }
        }
    }

    func fetchLatestThumbnail(targetSize: CGSize, completion: @escaping (UIImage?, PHAsset?) -> Void) {
        let status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
        guard status == .authorized || status == .limited else {
            DispatchQueue.main.async { completion(nil, nil) }
            return
        }

        let options = PHFetchOptions()
        options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
        options.fetchLimit = 1

        let result = PHAsset.fetchAssets(with: options)
        guard let asset = result.firstObject else {
            DispatchQueue.main.async { completion(nil, nil) }
            return
        }

        let imgOptions = PHImageRequestOptions()
        imgOptions.deliveryMode = .opportunistic
        imgOptions.resizeMode = .fast
        imgOptions.isNetworkAccessAllowed = true

        let scale = UIScreen.main.scale
        let pixelSize = CGSize(width: targetSize.width * scale, height: targetSize.height * scale)

        PHImageManager.default().requestImage(
            for: asset,
            targetSize: pixelSize,
            contentMode: .aspectFill,
            options: imgOptions
        ) { image, _ in
            DispatchQueue.main.async {
                completion(image, asset)
            }
        }
    }

    /// Saves photo data to Photos. If permission is denied or PhotoKit fails, persists to
    /// `Documents/PendingCaptures/` so the captured original is never lost.
    func savePhotoData(_ data: Data, completion: ((Bool, Bool) -> Void)? = nil) {
        let status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
        guard status == .authorized || status == .limited else {
            let backedUp = persistPendingCapture(data)
            DispatchQueue.main.async { completion?(false, backedUp) }
            return
        }

        PHPhotoLibrary.shared().performChanges({
            let request = PHAssetCreationRequest.forAsset()
            request.addResource(with: .photo, data: data, options: nil)
        }) { [weak self] success, _ in
            if !success {
                let backedUp = self?.persistPendingCapture(data) ?? false
                DispatchQueue.main.async { completion?(false, backedUp) }
            } else {
                DispatchQueue.main.async { completion?(true, false) }
            }
        }
    }

    func retryPendingCaptures() {
        let status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
        guard status == .authorized || status == .limited else { return }

        let files = (try? FileManager.default.contentsOfDirectory(at: pendingDirectory, includingPropertiesForKeys: nil)) ?? []
        for url in files where url.pathExtension.lowercased() == "jpg" {
            guard let data = try? Data(contentsOf: url) else { continue }
            PHPhotoLibrary.shared().performChanges({
                let request = PHAssetCreationRequest.forAsset()
                request.addResource(with: .photo, data: data, options: nil)
            }) { success, _ in
                if success {
                    try? FileManager.default.removeItem(at: url)
                }
            }
        }
    }

    private func persistPendingCapture(_ data: Data) -> Bool {
        let url = pendingDirectory.appendingPathComponent("capture_\(Int(Date().timeIntervalSince1970 * 1000)).jpg")
        do {
            try data.write(to: url, options: .atomic)
            return true
        } catch {
            return false
        }
    }
}
