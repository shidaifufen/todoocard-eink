import SwiftUI

@main
struct TodooCardApp: App {
    @StateObject private var bluetooth=CardBluetooth()
    var body: some Scene {
        WindowGroup { WorkspaceView().environmentObject(bluetooth) }
    }
}
