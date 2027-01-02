import CoreImage
import Metal
import MetalKit
import UIKit

/// Hardware-accelerated live preview displaying the exact Core Image iPhone 6s pipeline
/// in real time using Metal (aspect-fill with accurate touch-to-sensor coordinate mapping).
final class ProcessedPreviewView: MTKView {
    private let processor = IPhone6sImageProcessor.shared
    private let commandQueue: MTLCommandQueue?
    private let renderLock = NSLock()
    private var currentImage: CIImage?
    private var lastImageSize: CGSize = .zero

    override init(frame frameRect: CGRect, device: MTLDevice?) {
        let metalDevice = device ?? processor.mtlDevice
        self.commandQueue = metalDevice?.makeCommandQueue()
        super.init(frame: frameRect, device: metalDevice)
        configure()
    }

    required init(coder: NSCoder) {
        self.commandQueue = processor.mtlDevice?.makeCommandQueue()
        super.init(coder: coder)
        self.device = processor.mtlDevice
        configure()
    }

    private func configure() {
        backgroundColor = .black
        isOpaque = true
        framebufferOnly = false
        enableSetNeedsDisplay = false
        isPaused = false
        preferredFramesPerSecond = 60
        colorPixelFormat = .bgra8Unorm
        contentMode = .scaleAspectFill
        delegate = self
    }

    func update(image: CIImage) {
        renderLock.lock()
        currentImage = image
        lastImageSize = image.extent.size
        renderLock.unlock()
    }

    func clear() {
        renderLock.lock()
        currentImage = nil
        renderLock.unlock()
    }

    /// Converts a tap point in view coordinates into normalized AVCaptureDevice coordinates
    /// (0,0 top-left in landscape-right sensor orientation), matching aspect-fill display.
    func captureDevicePoint(fromViewPoint point: CGPoint, isMirrored: Bool) -> CGPoint {
        let viewW = max(bounds.width, 1)
        let viewH = max(bounds.height, 1)
        renderLock.lock()
        let imgSize = lastImageSize
        renderLock.unlock()

        var u = point.x / viewW
        var v = point.y / viewH

        if imgSize.width > 0 && imgSize.height > 0 {
            let imgAspect = imgSize.width / imgSize.height
            let viewAspect = viewW / viewH
            if imgAspect > viewAspect {
                let scale = viewAspect / imgAspect
                u = (u - 0.5) * scale + 0.5
            } else {
                let scale = imgAspect / viewAspect
                v = (v - 0.5) * scale + 0.5
            }
        }

        u = max(0, min(1, u))
        v = max(0, min(1, v))
        if isMirrored {
            u = 1.0 - u
        }
        // Portrait screen -> landscape-right rear camera sensor coordinates
        return CGPoint(x: v, y: 1.0 - u)
    }
}

extension ProcessedPreviewView: MTKViewDelegate {
    func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {}

    func draw(in view: MTKView) {
        renderLock.lock()
        let image = currentImage
        renderLock.unlock()

        guard let image,
              let commandQueue,
              let drawable = view.currentDrawable,
              let commandBuffer = commandQueue.makeCommandBuffer() else {
            return
        }

        let drawSize = view.drawableSize
        guard drawSize.width > 0, drawSize.height > 0 else { return }

        let srcExtent = image.extent
        guard srcExtent.width > 0, srcExtent.height > 0 else { return }

        // Aspect-fill transform into drawable bounds (zero stretching, zero black strips)
        let scaleX = drawSize.width / srcExtent.width
        let scaleY = drawSize.height / srcExtent.height
        let scale = max(scaleX, scaleY)

        let scaledW = srcExtent.width * scale
        let scaledH = srcExtent.height * scale
        let tx = (drawSize.width - scaledW) * 0.5 - srcExtent.origin.x * scale
        let ty = (drawSize.height - scaledH) * 0.5 - srcExtent.origin.y * scale

        let transformed = image.transformed(by: CGAffineTransform(a: scale, b: 0, c: 0, d: scale, tx: tx, ty: ty))
        let boundsRect = CGRect(origin: .zero, size: drawSize)

        let destination = CIRenderDestination(
            width: Int(drawSize.width),
            height: Int(drawSize.height),
            pixelFormat: view.colorPixelFormat,
            commandBuffer: commandBuffer
        ) {
            drawable.texture
        }
        destination.colorSpace = processor.outputColorSpace

        do {
            try processor.ciContext.startTask(toRender: transformed.cropped(to: boundsRect), to: destination)
        } catch {
            // Skip dropped frame silently to keep preview responsive
        }

        commandBuffer.present(drawable)
        commandBuffer.commit()
    }
}
