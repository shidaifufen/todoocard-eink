import Foundation

public enum TransferError: Error, LocalizedError {
    case invalidPayload, invalidImage, bluetooth(String)
    public var errorDescription: String? {
        switch self {
        case .invalidPayload: return "图片数据无效"
        case .invalidImage: return "图片无法转换为墨水屏卡面"
        case .bluetooth(let message): return message
        }
    }
}

/// Pixel indexing, palette tie-breaking, error diffusion and orientation match Payload.kt.
public enum TodooPayload {
    public static let width = 528
    public static let height = 792
    private static let palette: [(Int, Int, Int, UInt8)] = [
        (0,0,0,0),(255,255,255,1),(255,255,0,2),(255,0,0,3),(0,0,255,5),(0,255,0,6)
    ]

    public struct PaletteSettings {
        public var speckleSnap: Float
        public init(speckleSnap: Float = 0.35) { self.speckleSnap = min(1, max(0, speckleSnap)) }
        fileprivate var diffusion: Float { 1 - speckleSnap }
    }

    public static func encodeRGBA(_ source: [UInt8], width: Int = Self.width, height: Int = Self.height,
                                  settings: PaletteSettings = .init()) throws -> [UInt8] {
        guard width == Self.width, height == Self.height, source.count == width * height * 4 else { throw TransferError.invalidImage }
        let count=width*height
        var working=[Float](repeating: 0,count:count*3), codes=[UInt8](repeating:0,count:count)
        for index in 0..<count {
            working[index*3]=Float(source[index*4]);working[index*3+1]=Float(source[index*4+1]);working[index*3+2]=Float(source[index*4+2])
        }
        @inline(__always) func add(_ x:Int,_ y:Int,_ er:Float,_ eg:Float,_ eb:Float,_ ratio:Float) {
            guard x>=0,x<width,y>=0,y<height else{return};let offset=(y*width+x)*3
            working[offset]+=er*ratio;working[offset+1]+=eg*ratio;working[offset+2]+=eb*ratio
        }
        for y in 0..<height { for x in 0..<width {
            let index=y*width+x,offset=index*3
            let r=min(255,max(0,working[offset])),g=min(255,max(0,working[offset+1])),b=min(255,max(0,working[offset+2]))
            var best=palette[0],distance=Float.greatestFiniteMagnitude
            for color in palette {
                let dr=r-Float(color.0),dg=g-Float(color.1),db=b-Float(color.2),d=dr*dr+dg*dg+db*db
                if d<distance {distance=d;best=color}
            }
            codes[index]=best.3
            let er=r-Float(best.0),eg=g-Float(best.1),eb=b-Float(best.2)
            add(x+1,y,er,eg,eb,(7/16) * settings.diffusion);add(x-1,y+1,er,eg,eb,(3/16) * settings.diffusion)
            add(x,y+1,er,eg,eb,(5/16) * settings.diffusion);add(x+1,y+1,er,eg,eb,(1/16) * settings.diffusion)
        }}
        var packed=[UInt8](repeating:0,count:(count+1)/2)
        for index in 0..<count {
            if index.isMultiple(of:2) {packed[index/2]=(codes[index]&0x0f)<<4}
            else {packed[index/2]|=codes[index]&0x0f}
        }
        let calibrated=flipHorizontal(rotate180(packed))
        return rotateClockwiseMirrored(calibrated)
    }

    public static func pixelCode(_ buffer:[UInt8],_ index:Int)->UInt8 {
        let byte=buffer[index/2];return index.isMultiple(of:2) ? byte>>4 : byte&0x0f
    }
    public static func setPixelCode(_ buffer:inout [UInt8],_ index:Int,_ value:UInt8) {
        if index.isMultiple(of:2) {buffer[index/2]=(buffer[index/2]&0x0f)|((value&0x0f)<<4)}
        else {buffer[index/2]=(buffer[index/2]&0xf0)|(value&0x0f)}
    }
    private static func rotate180(_ input:[UInt8])->[UInt8] {
        let n=width*height;var output=[UInt8](repeating:0,count:input.count)
        for i in 0..<n {setPixelCode(&output,n-1-i,pixelCode(input,i))};return output
    }
    private static func flipHorizontal(_ input:[UInt8])->[UInt8] {
        var output=[UInt8](repeating:0,count:input.count)
        for y in 0..<height {for x in 0..<width {setPixelCode(&output,y*width+(width-1-x),pixelCode(input,y*width+x))}}
        return output
    }
    private static func rotateClockwiseMirrored(_ input:[UInt8])->[UInt8] {
        var output=[UInt8](repeating:0,count:input.count)
        for destination in 0..<(width*height) {
            let dx=destination%height,dy=destination/height,sx=width-1-dy,sy=height-1-dx
            setPixelCode(&output,destination,pixelCode(input,sy*width+sx))
        }
        return output
    }
    public static func protocolPayload(_ controller:[UInt8]) throws -> [UInt8] { try TodooQuickLZ.buildPayload(controller) }
}
