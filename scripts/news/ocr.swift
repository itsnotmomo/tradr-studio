// #432 repeat check: the words on each slide (macOS Vision, on this Mac only). Prints {"<file>": "<text>"} as JSON.
//   swiftc -O scripts/news/ocr.swift -o .news/bin/ocr   then   .news/bin/ocr a.jpg b.jpg …
import Foundation
import Vision
import AppKit

var out: [String: String] = [:]
for file in CommandLine.arguments.dropFirst() {
  guard let img = NSImage(contentsOfFile: file), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { out[file] = ""; continue }
  let req = VNRecognizeTextRequest()
  req.recognitionLevel = .accurate
  req.usesLanguageCorrection = false
  try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
  let lines = (req.results ?? []).sorted { a, b in
    abs(a.boundingBox.midY - b.boundingBox.midY) > 0.01 ? a.boundingBox.midY > b.boundingBox.midY : a.boundingBox.minX < b.boundingBox.minX
  }.compactMap { $0.topCandidates(1).first?.string }
  out[file] = lines.joined(separator: "\n")
}
let data = try JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .sortedKeys])
FileHandle.standardOutput.write(data)
