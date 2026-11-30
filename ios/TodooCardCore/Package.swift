// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "TodooCardCore",
    platforms: [.iOS(.v16)],
    products: [.library(name: "TodooCardCore", targets: ["TodooCardCore"])],
    targets: [
        .target(name: "TodooCardCore"),
        .testTarget(name: "TodooCardCoreTests", dependencies: ["TodooCardCore"])
    ]
)
