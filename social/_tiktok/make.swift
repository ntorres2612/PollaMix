import AVFoundation
import CoreImage
import AppKit
import Foundation

let srcPath = "/Users/torrestech/Development/TorresTechSolutions/GolPro/social/registro-borroso.mp4"
let logoPath = "/Users/torrestech/Development/TorresTechSolutions/GolPro/frontend/public/icons/totalgol.png"
let outPath = "/Users/torrestech/Development/TorresTechSolutions/GolPro/social/tiktok-crea-tu-cuenta.mp4"
let outURL = URL(fileURLWithPath: outPath)
try? FileManager.default.removeItem(at: outURL)

let W = 1080
let H = 1920
let extent = CGRect(x: 0, y: 0, width: W, height: H)
let ci = CIContext(options: nil)

let asset = AVAsset(url: URL(fileURLWithPath: srcPath))
let gen = AVAssetImageGenerator(asset: asset)
gen.appliesPreferredTrackTransform = true
gen.maximumSize = CGSize(width: 1080, height: 1080)
gen.requestedTimeToleranceBefore = CMTime(seconds: 0.05, preferredTimescale: 600)
gen.requestedTimeToleranceAfter = CMTime(seconds: 0.05, preferredTimescale: 600)

let logoNS = NSImage(contentsOfFile: logoPath)!
var logoRect = NSRect(origin: .zero, size: logoNS.size)
let logoCG = logoNS.cgImage(forProposedRect: &logoRect, context: nil, hints: nil)!
let logoCI = CIImage(cgImage: logoCG)

func label(_ text: String, size: CGFloat, color: NSColor) -> CIImage {
    let font = NSFont(name: "Arial-BoldMT", size: size) ?? NSFont.boldSystemFont(ofSize: size)
    let style = NSMutableParagraphStyle()
    style.alignment = .center
    let attr = NSAttributedString(string: text, attributes: [
        .font: font,
        .foregroundColor: color,
        .paragraphStyle: style
    ])
    let box = NSSize(width: 1000, height: 200)
    let bounds = attr.boundingRect(with: box, options: [.usesLineFragmentOrigin])
    let w = 1000
    let h = Int(ceil(bounds.height)) + 8
    let img = NSImage(size: NSSize(width: w, height: h))
    img.lockFocus()
    attr.draw(with: NSRect(x: 0, y: 4, width: w, height: h), options: [.usesLineFragmentOrigin])
    img.unlockFocus()
    var r = NSRect(origin: .zero, size: img.size)
    let cg = img.cgImage(forProposedRect: &r, context: nil, hints: nil)!
    return CIImage(cgImage: cg)
}

let kicker = label("TOTAL GOL", size: 28, color: NSColor(red: 0.86, green: 0.15, blue: 0.15, alpha: 1))
let url = label("totalgol.tech", size: 36, color: .white)
let titles = [
    label("Cada jornada cuenta.", size: 54, color: .white),
    label("Crea tu cuenta.", size: 54, color: .white),
    label("Elige local, empate o visita.", size: 44, color: .white)
]

struct Seg { var outStart: Double; var outEnd: Double; var srcStart: Double; var title: Int }
let segs = [
    Seg(outStart: 0, outEnd: 3.8, srcStart: 0.2, title: 0),
    Seg(outStart: 3.8, outEnd: 10.6, srcStart: 12.4, title: 1),
    Seg(outStart: 10.6, outEnd: 16.6, srcStart: 89.2, title: 2)
]

let bg = CIImage(color: CIColor(red: 7.0/255, green: 19.0/255, blue: 33.0/255)).cropped(to: extent)

let writer = try AVAssetWriter(outputURL: outURL, fileType: .mp4)
let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
    AVVideoCodecKey: AVVideoCodecType.h264,
    AVVideoWidthKey: W,
    AVVideoHeightKey: H,
    AVVideoCompressionPropertiesKey: [
        AVVideoAverageBitRateKey: 4_000_000,
        AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel
    ]
])
input.expectsMediaDataInRealTime = false
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
    kCVPixelBufferWidthKey as String: W,
    kCVPixelBufferHeightKey as String: H,
    kCVPixelBufferIOSurfacePropertiesKey as String: [:] as [String: Any]
])
writer.add(input)
guard writer.startWriting() else { fputs("\(writer.error?.localizedDescription ?? "")\n", stderr); exit(1) }
writer.startSession(atSourceTime: .zero)

func place(_ image: CIImage, in canvas: CIImage, x: CGFloat, y: CGFloat, w: CGFloat, h: CGFloat) -> CIImage {
    let sx = w / image.extent.width
    let sy = h / image.extent.height
    let moved = image.transformed(by: CGAffineTransform(scaleX: sx, y: sy).translatedBy(x: 0, y: 0))
        .transformed(by: CGAffineTransform(translationX: x - image.extent.origin.x * sx, y: y - image.extent.origin.y * sy))
    return moved.composited(over: canvas)
}

var t = 0.0
var written = 0
let step = 0.1
while t < segs.last!.outEnd - 0.01 {
    let seg = segs.first { t >= $0.outStart && t < $0.outEnd }!
    let srcT = seg.srcStart + (t - seg.outStart)
    let cg = try gen.copyCGImage(at: CMTime(seconds: srcT, preferredTimescale: 600), actualTime: nil)
    let frame = CIImage(cgImage: cg)
    let vidW: CGFloat = 1080
    let vidH = vidW * frame.extent.height / frame.extent.width
    let vidX: CGFloat = 0
    let vidY: CGFloat = 430
    var image = bg
    image = place(frame, in: image, x: vidX, y: vidY, w: vidW, h: vidH)
    let logoS: CGFloat = 108
    image = place(logoCI, in: image, x: (CGFloat(W) - logoS) / 2, y: 1720, w: logoS, h: logoS)
    let title = titles[seg.title]
    image = place(kicker, in: image, x: 40, y: 1648, w: 1000, h: kicker.extent.height)
    image = place(title, in: image, x: 40, y: vidY + vidH + 28, w: 1000, h: title.extent.height)
    image = place(url, in: image, x: 40, y: 300, w: 1000, h: url.extent.height)

    while !input.isReadyForMoreMediaData { Thread.sleep(forTimeInterval: 0.002) }
    guard let pool = adaptor.pixelBufferPool else { fputs("no pool\n", stderr); exit(1) }
    var dst: CVPixelBuffer?
    CVPixelBufferPoolCreatePixelBuffer(nil, pool, &dst)
    ci.render(image, to: dst!, bounds: extent, colorSpace: CGColorSpaceCreateDeviceRGB())
    if !adaptor.append(dst!, withPresentationTime: CMTime(seconds: t, preferredTimescale: 600)) {
        fputs("append \(writer.error?.localizedDescription ?? "")\n", stderr); exit(1)
    }
    written += 1
    t += step
}
input.markAsFinished()
let sem = DispatchSemaphore(value: 0)
writer.finishWriting { sem.signal() }
sem.wait()
if writer.status != .completed { fputs("\(writer.error?.localizedDescription ?? "")\n", stderr); exit(1) }
print("done", written, outPath)
