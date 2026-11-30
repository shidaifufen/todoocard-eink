import CryptoKit
import XCTest
@testable import TodooCardCore

final class TransferTests:XCTestCase {
    func testQuickLZStoredFixture() throws {XCTAssertEqual(try TodooQuickLZ.encodeBlock([0x07]),[0x7c,0x04,0x01,0x07])}
    func testRealisticQuickLZPayloadMatchesAndroidGoldenHash() throws {
        var seed:UInt32=12345;var raw=[UInt8](repeating:0,count:209088)
        for i in raw.indices{if(i/4096)%3==0{raw[i]=0x11}else{seed=(seed &* 1103515245 &+ 12345)&0x7fff_ffff;raw[i]=UInt8((seed>>16)&0xff)}}
        let payload=try TodooQuickLZ.buildPayload(raw)
        XCTAssertEqual(payload.count,141666)
        XCTAssertEqual(SHA256.hash(data:Data(payload)).map{String(format:"%02x",$0)}.joined(),"9840894e8ca90ef7ad3459ab964f1d10c1f6ad082ae38c47dda2a23df3ab4c54")
    }
    func testSixColorPackingAndGeometry() throws {
        var rgba=[UInt8](repeating:255,count:528*792*4)
        for i in stride(from:0,to:rgba.count,by:4){rgba[i]=255;rgba[i+1]=255;rgba[i+2]=0}
        let data=try TodooPayload.encodeRGBA(rgba)
        XCTAssertEqual(data.count,528*792/2)
        XCTAssertTrue(data.allSatisfy{$0==0x22})
        XCTAssertThrowsError(try TodooPayload.encodeRGBA([],width:1,height:1))
    }

    func testSpeckleSnapControlsErrorDiffusionWithoutChangingPayloadGeometry() throws {
        var rgba = [UInt8](repeating: 255, count: 528 * 792 * 4)
        for i in stride(from: 0, to: rgba.count, by: 4) {
            rgba[i] = 174; rgba[i + 1] = 174; rgba[i + 2] = 174
        }
        let soft = try TodooPayload.encodeRGBA(rgba, settings: .init(speckleSnap: 0))
        let snapped = try TodooPayload.encodeRGBA(rgba, settings: .init(speckleSnap: 1))
        XCTAssertEqual(soft.count, 528 * 792 / 2)
        XCTAssertEqual(snapped.count, soft.count)
        XCTAssertNotEqual(soft, snapped)
        XCTAssertEqual(snapped, try TodooPayload.encodeRGBA(rgba, settings: .init(speckleSnap: 1)))
    }
}
