import CoreGraphics
import Foundation
import TodooCardCore
import UIKit

public enum CardKind:String,CaseIterable,Identifiable {
    case summary="每日总结",quote="每日一句",poem="每日诗词",todo="待办清单",photo="照片"
    public var id:String{rawValue}
}

public enum CardRenderer {
    public static func render(kind:CardKind,image:UIImage?=nil,title:String="",detail:String="",attribution:String="")->UIImage {
        let canvas=CGSize(width:528,height:792),format=UIGraphicsImageRendererFormat()
        format.scale=1;format.opaque=true
        return UIGraphicsImageRenderer(size:canvas,format:format).image { renderer in
            UIColor.white.setFill();renderer.fill(CGRect(origin:.zero,size:canvas))
            let c=renderer.cgContext
            switch kind {
            case .photo:
                if let source=image?.normalized() {
                    let s=max(canvas.width/source.size.width,canvas.height/source.size.height)
                    let fitted=CGSize(width:source.size.width*s,height:source.size.height*s)
                    source.draw(in:CGRect(x:(canvas.width-fitted.width)/2,y:(canvas.height-fitted.height)/2,
                                          width:fitted.width,height:fitted.height))
                }
            case .summary:
                UIColor.systemBlue.setFill();c.fill(CGRect(x:0,y:0,width:528,height:120))
                draw("今日卡片",at:CGPoint(x:28,y:28),size:38,color:.white,bold:true)
                draw(Date.now.formatted(date:.complete,time:.omitted),at:CGPoint(x:30,y:78),size:21,color:.white)
                draw(title.isEmpty ? "把今天过好，就是对明天最好的准备。" : title,
                     in:CGRect(x:30,y:188,width:468,height:300),size:35,color:.black,bold:true)
            case .quote:
                UIColor.systemBlue.setFill();c.fill(CGRect(x:28,y:52,width:64,height:8))
                draw(title.isEmpty ? "把今天过好，就是对明天最好的准备。" : title,
                     in:CGRect(x:38,y:145,width:452,height:400),size:47,color:.black,bold:true)
                draw(attribution.isEmpty ? "— 土豆片" : "— "+attribution,
                     in:CGRect(x:40,y:600,width:450,height:70),size:25,color:.darkGray)
            case .poem:
                UIColor.systemYellow.setFill();c.fill(CGRect(x:0,y:0,width:528,height:150))
                draw(title.isEmpty ? "每日诗词" : title,at:CGPoint(x:30,y:34),size:36,color:.black,bold:true)
                draw(attribution,in:CGRect(x:32,y:100,width:460,height:36),size:20,color:.darkGray)
                draw(detail,in:CGRect(x:50,y:218,width:428,height:380),size:37,color:.black)
            case .todo:
                draw(title.isEmpty ? "今日待办" : title,at:CGPoint(x:30,y:40),size:38,color:.black,bold:true)
                for (index,line) in detail.split(separator:"\n").prefix(7).enumerated() {
                    let y=128+index*82
                    c.setStrokeColor(UIColor.black.cgColor);c.setLineWidth(2);c.stroke(CGRect(x:34,y:y,width:24,height:24))
                    draw(String(line),at:CGPoint(x:78,y:y-4),size:27,color:.black)
                    c.setStrokeColor(UIColor.lightGray.cgColor);c.setLineWidth(1)
                    c.move(to:CGPoint(x:32,y:y+53));c.addLine(to:CGPoint(x:496,y:y+53));c.strokePath()
                }
            }
            UIColor.systemBlue.setFill();c.fill(CGRect(x:28,y:752,width:472,height:3))
        }
    }

    /// Convert to explicit top-to-bottom RGBA pixels before the deterministic quantizer.
    public static func rgba(_ image:UIImage)throws->[UInt8]{
        guard let cg=image.cgImage,cg.width==528,cg.height==792 else{throw TransferError.invalidImage}
        var bytes=[UInt8](repeating:255,count:528*792*4)
        let info=CGBitmapInfo.byteOrder32Big.rawValue|CGImageAlphaInfo.premultipliedLast.rawValue
        guard let context=CGContext(data:&bytes,width:528,height:792,bitsPerComponent:8,bytesPerRow:528*4,
                                    space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:info) else{throw TransferError.invalidImage}
        context.translateBy(x:0,y:792);context.scaleBy(x:1,y:-1);context.interpolationQuality = .high
        context.draw(cg,in:CGRect(x:0,y:0,width:528,height:792))
        return bytes
    }
}

private func draw(_ value:String,at point:CGPoint,size:CGFloat,color:UIColor,bold:Bool=false){
    (value as NSString).draw(at:point,withAttributes:[.font:bold ? UIFont.boldSystemFont(ofSize:size):UIFont.systemFont(ofSize:size),.foregroundColor:color])
}
private func draw(_ value:String,in box:CGRect,size:CGFloat,color:UIColor,bold:Bool=false){
    (value as NSString).draw(in:box,withAttributes:[.font:bold ? UIFont.boldSystemFont(ofSize:size):UIFont.systemFont(ofSize:size),.foregroundColor:color])
}
private extension UIImage {
    func normalized()->UIImage {
        if imageOrientation == .up{return self}
        return UIGraphicsImageRenderer(size:size).image{_ in draw(in:CGRect(origin:.zero,size:size))}
    }
}
