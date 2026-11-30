import UIKit
import UniformTypeIdentifiers

final class ShareViewController: UIViewController {
    private let status = UILabel()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        status.translatesAutoresizingMaskIntoConstraints = false
        status.textAlignment = .center
        status.numberOfLines = 0
        status.font = .preferredFont(forTextStyle: .body)
        status.text = "正在导入图片到土豆片…"
        view.addSubview(status)
        NSLayoutConstraint.activate([
            status.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 24),
            status.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -24),
            status.centerYAnchor.constraint(equalTo: view.centerYAnchor)
        ])
        importFirstImage()
    }

    private func importFirstImage() {
        let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
        let providers = items.flatMap { $0.attachments ?? [] }
        guard let provider = providers.first(where: { $0.hasItemConformingToTypeIdentifier(UTType.image.identifier) }) else {
            finish("没有找到可导入的图片", success: false)
            return
        }
        provider.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { [weak self] data, error in
            guard let data, let image = UIImage(data: data), let jpeg = image.jpegData(compressionQuality: 0.95) else {
                DispatchQueue.main.async { self?.finish(error?.localizedDescription ?? "图片读取失败", success: false) }
                return
            }
            guard let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.com.shidaifufen.todocard") else {
                DispatchQueue.main.async { self?.finish("共享容器未配置；签名时请启用土豆片 App Group", success: false) }
                return
            }
            let filename = "shared-\(UUID().uuidString).jpg"
            do {
                try jpeg.write(to: container.appendingPathComponent(filename), options: .atomic)
                let defaults = UserDefaults(suiteName: "group.com.shidaifufen.todocard")
                defaults?.set(filename, forKey: "todocard.sharedPhoto")
                defaults?.synchronize()
                DispatchQueue.main.async { self?.finish("图片已交给土豆片。返回桌面打开应用，确认卡面后推送。", success: true) }
            } catch {
                DispatchQueue.main.async { self?.finish("保存图片失败：\(error.localizedDescription)", success: false) }
            }
        }
    }

    private func finish(_ message: String, success: Bool) {
        status.text = message
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) {
            if success { self.extensionContext?.completeRequest(returningItems: nil) }
            else { self.extensionContext?.cancelRequest(withError: NSError(domain: "TodooCardShare", code: 1, userInfo: [NSLocalizedDescriptionKey: message])) }
        }
    }
}

