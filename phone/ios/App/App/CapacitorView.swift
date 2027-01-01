import Capacitor
import SwiftUI

/// The page of the app, with the part of the app that belongs to the phone.
class StorageViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(StoragePlugin())
        bridge?.registerPluginInstance(PickPlugin())
        bridge?.registerPluginInstance(WorkPlugin())
        bridge?.registerPluginInstance(ProxmoxPlugin())
        bridge?.registerPluginInstance(VaultPlugin())
        bridge?.registerPluginInstance(PickPlugin())
        bridge?.registerPluginInstance(WorkPlugin())
        #if FILES_PLACE
        bridge?.registerPluginInstance(FilesPlacePlugin())
        #endif
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        StorageViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
