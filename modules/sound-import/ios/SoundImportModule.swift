import AVFoundation
import ExpoModulesCore

// iOS plays notification sounds only from the app bundle or Library/Sounds [D46].
private let soundsDir = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0]
  .appendingPathComponent("Sounds", isDirectory: true)

// iOS falls back to the default sound for 30 s or longer, and for AAC (spec module 11).
private let maxSeconds = 29.5

// 16-bit mono linear PCM, which notification sounds accept in a .caf.
private let pcm: [String: Any] = [
  AVFormatIDKey: kAudioFormatLinearPCM,
  AVSampleRateKey: 44_100,
  AVNumberOfChannelsKey: 1,
  AVLinearPCMBitDepthKey: 16,
  AVLinearPCMIsFloatKey: false,
  AVLinearPCMIsBigEndianKey: false,
  AVLinearPCMIsNonInterleaved: false,
]

public class SoundImportModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SoundImport")

    Constant("soundsDir") { soundsDir.absoluteString }

    // Converts the audio of `from` into Library/Sounds/`name` (.caf), trimmed to 29.5 s. Returns its length in seconds.
    AsyncFunction("convert") { (from: URL, name: String) async throws -> Double in
      try await convert(from, to: soundsDir.appendingPathComponent(name))
    }
  }
}

private func convert(_ source: URL, to dest: URL) async throws -> Double {
  let asset = AVURLAsset(url: source)
  guard let track = try await asset.loadTracks(withMediaType: .audio).first else {
    throw Exception(name: "NoAudio", description: "This file has no audio.")
  }
  let seconds = min(try await asset.load(.duration).seconds, maxSeconds)
  guard seconds > 0 else { throw Exception(name: "Empty", description: "This file has no audio.") }

  try FileManager.default.createDirectory(at: soundsDir, withIntermediateDirectories: true)
  try? FileManager.default.removeItem(at: dest)

  let reader = try AVAssetReader(asset: asset)
  reader.timeRange = CMTimeRange(start: .zero, duration: CMTime(seconds: seconds, preferredTimescale: 44_100))
  let output = AVAssetReaderTrackOutput(track: track, outputSettings: pcm)
  reader.add(output)
  let writer = try AVAssetWriter(outputURL: dest, fileType: .caf)
  let input = AVAssetWriterInput(mediaType: .audio, outputSettings: pcm)
  writer.add(input)

  guard reader.startReading(), writer.startWriting() else {
    throw Exception(name: "Unreadable", description: "This file can't be used as a sound (protected or unsupported).")
  }
  writer.startSession(atSourceTime: .zero)
  while let buffer = output.copyNextSampleBuffer() {
    while !input.isReadyForMoreMediaData { try await Task.sleep(nanoseconds: 10_000_000) }
    if !input.append(buffer) { break }
  }
  input.markAsFinished()
  await writer.finishWriting()

  guard reader.status == .completed, writer.status == .completed else {
    try? FileManager.default.removeItem(at: dest)
    throw Exception(name: "ConvertFailed", description: "This file can't be used as a sound (protected or unsupported).")
  }
  return seconds
}
