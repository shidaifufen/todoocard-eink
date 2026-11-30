import CoreGraphics
import CoreImage
import CoreImage.CIFilterBuiltins
import Foundation
import TodooCardCore
import UIKit

struct ImageAdjustments: Codable {
    var brightness: Double = 0
    var contrast: Double = 1
    var saturation: Double = 1
    var speckleSnap: Double = 0.35
    var zoom: Double = 1
    var panX: Double = 0
    var panY: Double = 0
}

enum CardRenderer {
    static let size = CGSize(width: TodooPayload.width, height: TodooPayload.height)
    private static let ciContext = CIContext(options: [.useSoftwareRenderer: false])

    static func render(_ card: CardRecord, photo: UIImage?, adjustments: ImageAdjustments = .init()) -> UIImage {
        let format = UIGraphicsImageRendererFormat(); format.scale = 1; format.opaque = true
        return UIGraphicsImageRenderer(size: size, format: format).image { renderer in
            let c = renderer.cgContext
            UIColor.white.setFill(); c.fill(CGRect(origin: .zero, size: size))
            if card.kind == .photo || card.kind == .music || card.kind == .movie || card.kind == .series || card.kind == .manga {
                if let photo { drawPhoto(adjust(photo, adjustments: adjustments), into: c, adjustments: adjustments) }
                else { drawCoverPlaceholder(card, context: c) }
                if card.kind == .music { drawMusicOverlay(card, context: c) }
                if [.movie, .series, .manga].contains(card.kind) { drawMovieOverlay(card, context: c) }
            } else {
                drawCard(card, context: c)
            }
        }
    }

    static func rgba(_ image: UIImage) throws -> [UInt8] {
        guard let cg = image.cgImage, cg.width == TodooPayload.width, cg.height == TodooPayload.height else { throw TransferError.invalidImage }
        var bytes = [UInt8](repeating: 255, count: TodooPayload.width * TodooPayload.height * 4)
        let info = CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.premultipliedLast.rawValue
        guard let context = CGContext(data: &bytes, width: TodooPayload.width, height: TodooPayload.height,
                                      bitsPerComponent: 8, bytesPerRow: TodooPayload.width * 4,
                                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: info) else { throw TransferError.invalidImage }
        context.translateBy(x: 0, y: CGFloat(TodooPayload.height)); context.scaleBy(x: 1, y: -1)
        context.interpolationQuality = .high; context.draw(cg, in: CGRect(origin: .zero, size: size))
        return bytes
    }

    private static func drawCard(_ card: CardRecord, context c: CGContext) {
        let accent: UIColor = switch card.kind {
        case .poem: UIColor(red: 0.98, green: 0.84, blue: 0.25, alpha: 1)
        case .weather: UIColor(red: 0.24, green: 0.59, blue: 0.88, alpha: 1)
        case .holiday: UIColor(red: 0.88, green: 0.30, blue: 0.20, alpha: 1)
        case .music: UIColor(red: 0.20, green: 0.58, blue: 0.39, alpha: 1)
        default: UIColor.black
        }
        switch card.kind {
        case .summary:
            c.setFillColor(UIColor.black.cgColor); c.fill(CGRect(x: 0, y: 0, width: size.width, height: 18))
            text("TODAY", at: CGPoint(x: 34, y: 58), size: 24, color: .darkGray, tracking: 3)
            text(Date.now.formatted(date: .complete, time: .omitted), at: CGPoint(x: 34, y: 100), size: 20, color: .darkGray)
            text("今日总结", at: CGPoint(x: 34, y: 190), size: 42, color: .black, bold: true)
            paragraph(card.title, in: CGRect(x: 36, y: 270, width: 456, height: 370), size: 35, color: .black, bold: true)
        case .quote:
            c.setFillColor(accent.cgColor); c.fill(CGRect(x: 36, y: 75, width: 72, height: 8))
            paragraph("“\(card.title)”", in: CGRect(x: 38, y: 165, width: 452, height: 430), size: 43, color: .black, bold: true)
            text(card.attribution.isEmpty ? "— 佚名" : "— \(card.attribution)", at: CGPoint(x: 42, y: 645), size: 22, color: .darkGray)
        case .poem:
            c.setFillColor(accent.cgColor); c.fill(CGRect(x: 0, y: 0, width: size.width, height: 154))
            text(card.title, at: CGPoint(x: 32, y: 40), size: 36, color: .black, bold: true)
            text(card.subtitle, at: CGPoint(x: 34, y: 100), size: 20, color: .darkGray)
            paragraph(card.body, in: CGRect(x: 45, y: 210, width: 438, height: 340), size: 36, color: .black, bold: true)
            paragraph(card.attribution, in: CGRect(x: 40, y: 580, width: 445, height: 130), size: 19, color: .darkGray)
        case .weather:
            c.setFillColor(accent.cgColor); c.fill(CGRect(x: 0, y: 0, width: size.width, height: 165))
            text("天气", at: CGPoint(x: 30, y: 35), size: 26, color: .white)
            text(card.title, at: CGPoint(x: 30, y: 83), size: 35, color: .white, bold: true)
            paragraph(card.subtitle, in: CGRect(x: 34, y: 200, width: 460, height: 110), size: 21, color: .black)
            weatherBars(card.body, context: c)
            text(card.attribution, at: CGPoint(x: 32, y: 730), size: 15, color: .darkGray)
        case .history, .holiday, .english, .custom:
            if card.kind == .custom, !card.layoutNodes.isEmpty {
                drawCustomLayout(card, context: c)
                break
            }
            c.setFillColor(accent.cgColor); c.fill(CGRect(x: 0, y: 0, width: size.width, height: 125))
            text(card.kind.rawValue, at: CGPoint(x: 32, y: 24), size: 25, color: .white)
            paragraph(card.title, in: CGRect(x: 32, y: 66, width: 466, height: 54), size: 27, color: .white, bold: true)
            paragraph(card.subtitle, in: CGRect(x: 34, y: 155, width: 458, height: 75), size: 23, color: .black, bold: true)
            paragraph(card.body, in: CGRect(x: 34, y: 245, width: 458, height: 475), size: 21, color: .black)
        case .todo:
            text(card.title, at: CGPoint(x: 32, y: 38), size: 38, color: .black, bold: true)
            for (index, line) in card.body.split(separator: "\n").prefix(8).enumerated() {
                let y = CGFloat(130 + index * 77)
                c.setStrokeColor(UIColor.black.cgColor); c.setLineWidth(2); c.stroke(CGRect(x: 36, y: y, width: 25, height: 25))
                paragraph(String(line), in: CGRect(x: 78, y: y - 6, width: 414, height: 58), size: 25, color: .black)
                c.setStrokeColor(UIColor.lightGray.cgColor); c.setLineWidth(1); c.move(to: CGPoint(x: 34, y: y + 48)); c.addLine(to: CGPoint(x: 494, y: y + 48)); c.strokePath()
            }
        case .music, .movie, .series, .manga, .photo: break
        }
        c.setFillColor(accent.cgColor); c.fill(CGRect(x: 30, y: 766, width: 468, height: 3))
    }

    private static func drawCustomLayout(_ card: CardRecord, context c: CGContext) {
        for node in card.layoutNodes {
            let rect = CGRect(x: CGFloat(node.x), y: CGFloat(node.y), width: CGFloat(node.width), height: CGFloat(node.height))
            switch node.type {
            case "rect", "roundRect":
                let color = paletteColor(node.fill)
                c.setFillColor(color.cgColor)
                if node.type == "roundRect" { c.addPath(UIBezierPath(roundedRect: rect, cornerRadius: 12).cgPath); c.fillPath() }
                else { c.fill(rect) }
            case "line":
                c.setStrokeColor(paletteColor(node.color).cgColor); c.setLineWidth(max(1, CGFloat(node.textSize / 8)))
                c.move(to: CGPoint(x: rect.minX, y: rect.minY)); c.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY)); c.strokePath()
            case "text":
                var value = node.text
                for (key, replacement) in card.fieldValues { value = value.replacingOccurrences(of: "{{\(key)}}", with: replacement) }
                let paragraph = NSMutableParagraphStyle()
                paragraph.lineSpacing = 3
                paragraph.alignment = node.align == "center" ? .center : node.align == "right" ? .right : .left
                let font = node.bold ? UIFont.boldSystemFont(ofSize: CGFloat(node.textSize)) : UIFont.systemFont(ofSize: CGFloat(node.textSize))
                (value as NSString).draw(in: rect, withAttributes: [.font: font, .foregroundColor: paletteColor(node.color), .paragraphStyle: paragraph])
            default: continue
            }
        }
    }
    private static func paletteColor(_ name: String) -> UIColor {
        switch name.lowercased() {
        case "white", "#ffffff": .white
        case "yellow", "#ffff00": .yellow
        case "red", "#ff0000": .red
        case "blue", "#0000ff": .blue
        case "green", "#00ff00": .green
        default: .black
        }
    }

    private static func weatherBars(_ body: String, context c: CGContext) {
        let rows = body.split(separator: "\n").prefix(4)
        guard !rows.isEmpty else { return }
        let baseline: CGFloat = 590, top: CGFloat = 355, rowH: CGFloat = 49
        for (index, row) in rows.enumerated() {
            let y = CGFloat(index) * rowH + top
            text(String(row), at: CGPoint(x: 36, y: y), size: 17, color: .black)
            let widths: [CGFloat] = [150, 220, 190, 260]
            c.setFillColor(UIColor(red: 0.25, green: 0.59, blue: 0.87, alpha: 1).cgColor)
            c.fill(CGRect(x: 36, y: baseline + CGFloat(index) * 8, width: widths[index], height: 13))
        }
    }

    private static func drawPhoto(_ image: UIImage, into c: CGContext, adjustments: ImageAdjustments) {
        guard let cg = image.cgImage else { return }
        let s = max(size.width / CGFloat(cg.width), size.height / CGFloat(cg.height)) * CGFloat(max(1, adjustments.zoom))
        let rect = CGRect(x: (size.width - CGFloat(cg.width) * s) / 2 + CGFloat(adjustments.panX) * size.width,
                          y: (size.height - CGFloat(cg.height) * s) / 2 + CGFloat(adjustments.panY) * size.height,
                          width: CGFloat(cg.width) * s, height: CGFloat(cg.height) * s)
        c.saveGState(); c.translateBy(x: 0, y: size.height); c.scaleBy(x: 1, y: -1); c.interpolationQuality = .high; c.draw(cg, in: rect); c.restoreGState()
    }
    private static func drawCoverPlaceholder(_ card: CardRecord, context c: CGContext) {
        c.setFillColor(UIColor(red: 0.08, green: 0.08, blue: 0.08, alpha: 1).cgColor); c.fill(CGRect(origin: .zero, size: size))
        paragraph(card.title, in: CGRect(x: 35, y: 500, width: 458, height: 105), size: 34, color: .white, bold: true)
        text(card.subtitle, at: CGPoint(x: 38, y: 630), size: 22, color: .white)
    }
    private static func drawCoverGradient(_ c: CGContext, top: CGFloat) {
        let colors = [UIColor.clear.cgColor, UIColor.black.withAlphaComponent(0.9).cgColor] as CFArray
        guard let gradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: [0, 1]) else { return }
        c.saveGState(); c.drawLinearGradient(gradient, start: CGPoint(x: 0, y: top), end: CGPoint(x: 0, y: size.height), options: []); c.restoreGState()
    }
    private static func drawMovieOverlay(_ card: CardRecord, context c: CGContext) {
        drawCoverGradient(c, top: 535)
        paragraph(card.title, in: CGRect(x: 28, y: 635, width: 470, height: 76), size: 33, color: .white, bold: true)
        text(card.subtitle, at: CGPoint(x: 32, y: 718), size: 19, color: .white)
    }
    private static func drawMusicOverlay(_ card: CardRecord, context c: CGContext) {
        drawCoverGradient(c, top: 515)
        paragraph(card.title, in: CGRect(x: 30, y: 610, width: 468, height: 58), size: 29, color: .white, bold: true)
        text(card.subtitle, at: CGPoint(x: 33, y: 669), size: 19, color: .white)
        let lyric = card.body.split(separator: "\n").first.map(String.init) ?? ""
        if !lyric.isEmpty { paragraph(lyric, in: CGRect(x: 30, y: 705, width: 468, height: 60), size: 20, color: .white) }
    }
    private static func adjust(_ image: UIImage, adjustments: ImageAdjustments) -> UIImage {
        guard let ci = CIImage(image: normalized(image)) else { return image }
        let filter = CIFilter.colorControls(); filter.inputImage = ci
        filter.brightness = Float(adjustments.brightness); filter.contrast = Float(adjustments.contrast); filter.saturation = Float(adjustments.saturation)
        guard let output = filter.outputImage, let cg = ciContext.createCGImage(output, from: output.extent) else { return image }
        return UIImage(cgImage: cg)
    }
    private static func normalized(_ image: UIImage) -> UIImage {
        guard image.imageOrientation != .up else { return image }
        return UIGraphicsImageRenderer(size: image.size).image { _ in image.draw(in: CGRect(origin: .zero, size: image.size)) }
    }
    private static func paragraph(_ value: String, in rect: CGRect, size: CGFloat, color: UIColor, bold: Bool = false) {
        let paragraph = NSMutableParagraphStyle(); paragraph.lineSpacing = max(3, size * 0.25)
        (value as NSString).draw(in: rect, withAttributes: [.font: bold ? UIFont.boldSystemFont(ofSize: size) : UIFont.systemFont(ofSize: size), .foregroundColor: color, .paragraphStyle: paragraph])
    }
    private static func text(_ value: String, at point: CGPoint, size: CGFloat, color: UIColor, bold: Bool = false, tracking: CGFloat = 0) {
        let font = bold ? UIFont.boldSystemFont(ofSize: size) : UIFont.systemFont(ofSize: size)
        (value as NSString).draw(at: point, withAttributes: [.font: font, .foregroundColor: color, .kern: tracking])
    }
}
