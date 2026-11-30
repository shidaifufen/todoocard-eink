import SwiftUI

@main
struct TodooCardApp: App {
    @StateObject private var bluetooth=CardBluetooth()
    @StateObject private var model=AppModel()
    var body: some Scene {
        WindowGroup {
            WorkspaceView().environmentObject(bluetooth).environmentObject(model)
                .task {
                    model.bluetoothReference = bluetooth
                    while !Task.isCancelled {
                        await model.checkDuePlans(bluetooth: bluetooth)
                        try? await Task.sleep(for: .seconds(20))
                    }
                }
        }
    }
}
