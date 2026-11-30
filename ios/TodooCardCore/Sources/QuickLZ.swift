import Foundation

/// QuickLZ 1.5 level 3; ported from the shipped Kotlin encoder.
public enum TodooQuickLZ {
    public static let blockSize=2048
    private static let hashValues=4096,pointers=16
    @inline(__always) private static func hash(_ value:UInt32)->Int{Int(((value>>12)^value)&UInt32(hashValues-1))}
    @inline(__always) private static func read(_ b:[UInt8],_ o:Int,_ n:Int)->UInt32{var v:UInt32=0;for i in 0..<n where o+i<b.count{v|=UInt32(b[o+i])<<UInt32(i*8)};return v}
    @inline(__always) private static func write(_ b:inout [UInt8],_ o:Int,_ v:UInt32,_ n:Int){for i in 0..<n{b[o+i]=UInt8(truncatingIfNeeded:v>>UInt32(i*8))}}
    public static func encodeBlock(_ source:[UInt8]) throws->[UInt8] {
        guard !source.isEmpty,source.count<=blockSize else{throw TransferError.invalidPayload}
        var core=[UInt8](repeating:0,count:source.count+400),offsets=[Int](repeating:-1,count:hashValues*pointers),counters=[Int](repeating:0,count:hashValues)
        let lastByte=source.count-1,lastMatchStart=lastByte-10
        var src=0,ctrlOffset=0,dst=4;var control:UInt32=0x8000_0000
        func flush(){write(&core,ctrlOffset,(control>>1)|0x8000_0000,4)}
        while src<=lastMatchStart {
            if control&1 != 0 {flush();ctrlOffset=dst;dst+=4;control=0x8000_0000}
            let h=hash(read(source,src,3)),base=h*pointers,count=counters[h],maxLength=min(258,source.count-4-src)
            var previous = -1,match=0
            for slot in 0..<min(count,pointers) {
                let candidate=offsets[base+slot],distance=src-candidate
                if candidate<0 || distance<3 || distance>131071 {continue}
                if source[candidate] != source[src] || source[candidate+1] != source[src+1] || source[candidate+2] != source[src+2] {continue}
                var length=3;while length<maxLength && source[candidate+length]==source[src+length]{length+=1}
                if length>match {match=length;previous=candidate}
            }
            offsets[base+(count&(pointers-1))]=src;counters[h]=(count+1)&0xffff
            if match>=3 {
                let distance=src-previous;control=(control>>1)|0x8000_0000
                for delta in 1..<match where src+delta<=lastMatchStart {
                    let position=src+delta,inner=hash(read(source,position,3)),n=counters[inner]
                    offsets[inner*pointers+(n&(pointers-1))]=position;counters[inner]=(n+1)&0xffff
                }
                src+=match
                if match==3 && distance<=63 {core[dst]=UInt8(truncatingIfNeeded:distance<<2);dst+=1}
                else if match==3 && distance<=16383 {write(&core,dst,UInt32((distance<<2)|1),2);dst+=2}
                else if match<=18 && distance<=1023 {write(&core,dst,UInt32(((match-3)<<2)|(distance<<6)|2),2);dst+=2}
                else if match<=33 {write(&core,dst,UInt32(((match-2)<<2)|(distance<<7)|3),3);dst+=3}
                else {write(&core,dst,UInt32(((match-3)<<7)|(distance<<15)|3),4);dst+=4}
            } else {core[dst]=source[src];dst+=1;src+=1;control>>=1}
        }
        while src<=lastByte {
            if control&1 != 0 {flush();ctrlOffset=dst;dst+=4;control=0x8000_0000}
            core[dst]=source[src];dst+=1;src+=1;control>>=1
        }
        while control&1==0{control>>=1};flush()
        let coreLength=max(dst,9),header=source.count<216 ? 3:9
        let compressedLength=header+coreLength,compressed=compressedLength<header+source.count
        var output=[UInt8](repeating:0,count:header+(compressed ? coreLength:source.count))
        output[0]=UInt8((compressed ? 0x7d:0x7c)|(header==9 ? 2:0))
        if header==3 {output[1]=UInt8(truncatingIfNeeded:output.count);output[2]=UInt8(truncatingIfNeeded:source.count)}
        else {write(&output,1,UInt32(output.count),4);write(&output,5,UInt32(source.count),4)}
        output.replaceSubrange(header...,with:compressed ? Array(core.prefix(coreLength)):source)
        return output
    }
    public static func buildPayload(_ raw:[UInt8]) throws->[UInt8] {
        var result:[UInt8]=[0,0,0,0]
        for start in stride(from:0,to:raw.count,by:blockSize){result += try encodeBlock(Array(raw[start..<min(start+blockSize,raw.count)]))}
        return result
    }
}
