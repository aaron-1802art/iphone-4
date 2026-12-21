import AVFoundation
import Photos
import UIKit

/// Handles Photo Library permissions, saving captured photos/videos, and fetching the latest thumbnail.
final class PhotoLibraryService {
    static let shared = PhotoLibraryService()
    private init() {}

    func requestAuthorization(completion: @escaping (Bool) -> Void) {
        let status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
        switch status {
        case .authorized, .limited:
            DispatchQueue.main.async { completion(true) }
        case .notDetermined:
            PHPhotoLibrary.requestAuthorization(for: .readWrite) { newStatus in
                DispatchQueue.main.async {
                    completion(newStatus == .authorized || newStatus == .limited)
                }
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

    func savePhotoData(_ data: Data, completion: ((Bool) -> Void)? = nil) {
        PHPhotoLibrary.shared().performChanges({
            let request = PHAssetCreationRequest.forAsset()
            request.addResource(with: .photo, data: data, options: nil)
        }) { success, _ in
            DispatchQueue.main.async { completion?(success) }
        }
    }

    func saveVideo(at url: URL, completion: ((Bool) -> Void)? = nil) {
        PHPhotoLibrary.shared().performChanges({
            PHAssetCreationRequest.creationRequestForAssetFromVideo(atFileURL: url)
        }) { success, _ in
            try? FileManager.default.removeItem(at: url)
            DispatchQueue.main.async { completion?(success) }
        }
    }
}
