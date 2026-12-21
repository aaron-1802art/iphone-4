import AVFoundation
import UIKit

/// Synthesizes authentic iOS 4-era mechanical camera interaction sounds and haptics.
final class VintageSoundEngine {
    static let shared = VintageSoundEngine()

    private var shutterPlayer: AVAudioPlayer?
    private var recordStartPlayer: AVAudioPlayer?
    private var recordStopPlayer: AVAudioPlayer?
    private var tickPlayer: AVAudioPlayer?

    private let mediumHaptic = UIImpactFeedbackGenerator(style: .medium)
    private let lightHaptic = UIImpactFeedbackGenerator(style: .light)

    private init() {
        mediumHaptic.prepare()
        lightHaptic.prepare()
        preparePlayers()
    }

    func playShutter() {
        mediumHaptic.impactOccurred()
        shutterPlayer?.currentTime = 0
        shutterPlayer?.play()
    }

    func playRecordStart() {
        mediumHaptic.impactOccurred()
        recordStartPlayer?.currentTime = 0
        recordStartPlayer?.play()
    }

    func playRecordStop() {
        mediumHaptic.impactOccurred()
        recordStopPlayer?.currentTime = 0
        recordStopPlayer?.play()
    }

    func playTapTick() {
        lightHaptic.impactOccurred()
        tickPlayer?.currentTime = 0
        tickPlayer?.play()
    }

    func playLightHaptic() {
        lightHaptic.impactOccurred()
    }

    private func preparePlayers() {
        shutterPlayer = makePlayer(samples: synthesizeShutterSamples())
        shutterPlayer?.volume = 0.85

        recordStartPlayer = makePlayer(samples: synthesizeChime(frequencies: [880, 1174.66], durationPerNote: 0.065))
        recordStartPlayer?.volume = 0.45

        recordStopPlayer = makePlayer(samples: synthesizeChime(frequencies: [1174.66, 783.99], durationPerNote: 0.07))
        recordStopPlayer?.volume = 0.45

        tickPlayer = makePlayer(samples: synthesizeTickSamples())
        tickPlayer?.volume = 0.25
    }

    private func makePlayer(samples: [Float], sampleRate: Double = 44_100) -> AVAudioPlayer? {
        let wavData = encodeWAV(samples: samples, sampleRate: Int(sampleRate))
        let player = try? AVAudioPlayer(data: wavData, fileTypeHint: AVFileType.wav.rawValue)
        player?.prepareToPlay()
        return player
    }

    private func synthesizeShutterSamples(sampleRate: Double = 44_100) -> [Float] {
        let totalSamples = Int(sampleRate * 0.14)
        var out = [Float](repeating: 0, count: totalSamples)
        var prevNoise: Float = 0

        for i in 0..<totalSamples {
            let t = Double(i) / sampleRate
            // First curtain click at 0ms, second curtain click at 48ms
            let env1 = exp(-t * 140.0)
            let t2 = max(0.0, t - 0.048)
            let env2 = (t >= 0.048) ? exp(-t2 * 130.0) : 0.0

            let rawNoise = Float.random(in: -1...1)
            // Simple band-shaped noise + mechanical thump
            let filtered = rawNoise * 0.6 + prevNoise * 0.4
            prevNoise = rawNoise

            let thump1 = Float(sin(2.0 * .pi * 240.0 * t)) * Float(exp(-t * 110.0)) * 0.45
            let thump2 = (t >= 0.048)
                ? Float(sin(2.0 * .pi * 195.0 * t2)) * Float(exp(-t2 * 100.0)) * 0.35
                : 0.0

            let sample = filtered * Float(env1 * 0.65 + env2 * 0.50) + thump1 + thump2
            out[i] = max(-0.95, min(0.95, sample))
        }
        return out
    }

    private func synthesizeChime(frequencies: [Double], durationPerNote: Double, sampleRate: Double = 44_100) -> [Float] {
        let noteSamples = Int(sampleRate * durationPerNote)
        var out = [Float](repeating: 0, count: noteSamples * frequencies.count)

        for (idx, freq) in frequencies.enumerated() {
            let offset = idx * noteSamples
            for i in 0..<noteSamples {
                let t = Double(i) / sampleRate
                let attack = min(1.0, t / 0.006)
                let decay = exp(-t * 28.0)
                let tone = sin(2.0 * .pi * freq * t) + 0.2 * sin(4.0 * .pi * freq * t)
                out[offset + i] = Float(tone * attack * decay * 0.45)
            }
        }
        return out
    }

    private func synthesizeTickSamples(sampleRate: Double = 44_100) -> [Float] {
        let count = Int(sampleRate * 0.022)
        var out = [Float](repeating: 0, count: count)
        for i in 0..<count {
            let t = Double(i) / sampleRate
            let env = exp(-t * 220.0)
            out[i] = Float(sin(2.0 * .pi * 1200.0 * t) * env * 0.35)
        }
        return out
    }

    private func encodeWAV(samples: [Float], sampleRate: Int) -> Data {
        let numChannels: UInt16 = 1
        let bitsPerSample: UInt16 = 16
        let byteRate = UInt32(sampleRate * Int(numChannels) * Int(bitsPerSample / 8))
        let blockAlign = UInt16(numChannels * (bitsPerSample / 8))
        let dataSize = UInt32(samples.count * 2)
        let chunkSize = 36 + dataSize

        var data = Data()
        data.append(contentsOf: "RIFF".utf8)
        data.append(littleEndian: chunkSize)
        data.append(contentsOf: "WAVE".utf8)
        data.append(contentsOf: "fmt ".utf8)
        data.append(littleEndian: UInt32(16))
        data.append(littleEndian: UInt16(1)) // PCM
        data.append(littleEndian: numChannels)
        data.append(littleEndian: UInt32(sampleRate))
        data.append(littleEndian: byteRate)
        data.append(littleEndian: blockAlign)
        data.append(littleEndian: bitsPerSample)
        data.append(contentsOf: "data".utf8)
        data.append(littleEndian: dataSize)

        for sample in samples {
            let clamped = max(-1.0, min(1.0, sample))
            let intSample = Int16(clamped * Float(Int16.max))
            data.append(littleEndian: intSample)
        }
        return data
    }
}

private extension Data {
    mutating func append<T: FixedWidthInteger>(littleEndian value: T) {
        var le = value.littleEndian
        Swift.withUnsafeBytes(of: &le) { append(contentsOf: $0) }
    }
}
