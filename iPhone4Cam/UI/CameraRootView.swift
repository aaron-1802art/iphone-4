import SwiftUI

/// Lightweight SwiftUI root container hosting the Metal-backed AVFoundation camera controller.
struct CameraRootView: View {
    var body: some View {
        CameraViewControllerRepresentable()
            .ignoresSafeArea()
            .statusBar(hidden: true)
            .background(Color.black)
    }
}

private struct CameraViewControllerRepresentable: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> CameraViewController {
        CameraViewController()
    }

    func updateUIViewController(_ uiViewController: CameraViewController, context: Context) {}
}
