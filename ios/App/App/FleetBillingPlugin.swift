import Foundation
import StoreKit
import UIKit
import Capacitor

// Local StoreKit 2 plugin. A third-party purchases plugin finishes transactions itself
// and does not pass appAccountToken through to a server check before finish().
// Purchase, restore, and Transaction.updates only hand the JWS to JavaScript.
// JavaScript calls finish after the server accepts the transaction.
@available(iOS 15.0, *)
@objc(FleetBillingPlugin)
public class FleetBillingPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "FleetBillingPlugin"
    public let jsName = "FleetBilling"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getProduct", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restore", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "manage", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finish", returnType: CAPPluginReturnPromise),
    ]

    private let lock = NSLock()
    private var updatesTask: Task<Void, Never>?
    private var pending: [String: Transaction] = [:]

    override public func load() {
        updatesTask = Task { [weak self] in
            for await result in Transaction.updates {
                await self?.forward(result)
            }
        }
    }

    deinit {
        updatesTask?.cancel()
    }

    @objc func getProduct(_ call: CAPPluginCall) {
        let productId = call.getString("productId") ?? ""
        guard !productId.isEmpty else {
            call.reject("Missing product")
            return
        }
        Task {
            do {
                let products = try await Product.products(for: [productId])
                guard let product = products.first else {
                    call.reject("Product not found")
                    return
                }
                var eligible = false
                if let subscription = product.subscription {
                    eligible = await subscription.isEligibleForIntroOffer
                }
                call.resolve(Self.productPayload(product, eligible: eligible))
            } catch {
                call.reject("Could not load the subscription")
            }
        }
    }

    @objc func purchase(_ call: CAPPluginCall) {
        let productId = call.getString("productId") ?? ""
        guard let token = UUID(uuidString: call.getString("appAccountToken") ?? "") else {
            call.reject("Missing shop account")
            return
        }
        Task {
            do {
                let products = try await Product.products(for: [productId])
                guard let product = products.first else {
                    call.reject("Product not found")
                    return
                }
                let result = try await product.purchase(options: [.appAccountToken(token)])
                switch result {
                case .success(let verification):
                    guard case .verified(let transaction) = verification else {
                        call.reject("Apple could not verify the purchase")
                        return
                    }
                    self.remember(transaction)
                    call.resolve(self.payload(verification, transaction))
                case .userCancelled:
                    call.resolve(["cancelled": true])
                case .pending:
                    call.resolve(["pending": true])
                @unknown default:
                    call.reject("Purchase was not completed")
                }
            } catch {
                call.reject("Could not start the purchase")
            }
        }
    }

    @objc func restore(_ call: CAPPluginCall) {
        Task {
            do {
                try await AppStore.sync()
                var items: [[String: Any]] = []
                for await result in Transaction.currentEntitlements {
                    guard case .verified(let transaction) = result else { continue }
                    self.remember(transaction)
                    items.append(self.payload(result, transaction))
                }
                call.resolve(["transactions": items])
            } catch {
                call.reject("Could not restore purchases")
            }
        }
    }

    @objc func manage(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene else {
                call.reject("Could not open subscriptions")
                return
            }
            do {
                try await AppStore.showManageSubscriptions(in: scene)
                call.resolve(["ok": true])
            } catch {
                call.reject("Could not open subscriptions")
            }
        }
    }

    @objc func finish(_ call: CAPPluginCall) {
        let id = call.getString("transactionId") ?? ""
        Task {
            if let transaction = self.take(id) {
                await transaction.finish()
                call.resolve(["ok": true])
                return
            }
            for await result in Transaction.unfinished {
                guard case .verified(let transaction) = result, String(transaction.id) == id else { continue }
                await transaction.finish()
                call.resolve(["ok": true])
                return
            }
            call.resolve(["ok": true, "missing": true])
        }
    }

    private func forward(_ result: VerificationResult<Transaction>) {
        guard case .verified(let transaction) = result else { return }
        remember(transaction)
        notifyListeners("transactionUpdated", data: payload(result, transaction))
    }

    private func remember(_ transaction: Transaction) {
        lock.lock()
        pending[String(transaction.id)] = transaction
        lock.unlock()
    }

    private func take(_ id: String) -> Transaction? {
        lock.lock()
        let transaction = pending.removeValue(forKey: id)
        lock.unlock()
        return transaction
    }

    private func payload(_ result: VerificationResult<Transaction>, _ transaction: Transaction) -> [String: Any] {
        var isTrial = false
        if let offer = transaction.offer, offer.type == .introductory {
            isTrial = true
        }
        var data: [String: Any] = [
            "jws": result.jwsRepresentation,
            "transactionId": String(transaction.id),
            "productId": transaction.productID,
            "isTrial": isTrial,
        ]
        if let token = transaction.appAccountToken {
            data["appAccountToken"] = token.uuidString.lowercased()
        }
        if let expires = transaction.expirationDate {
            data["expiresDate"] = expires.timeIntervalSince1970 * 1000
        }
        return data
    }

    private static func productPayload(_ product: Product, eligible: Bool) -> [String: Any] {
        var period = ""
        if let subscription = product.subscription {
            switch subscription.subscriptionPeriod.unit {
            case .month: period = "month"
            case .year: period = "year"
            case .week: period = "week"
            case .day: period = "day"
            @unknown default: period = ""
            }
        }
        return [
            "id": product.id,
            "displayName": product.displayName,
            "displayPrice": product.displayPrice,
            "period": period,
            "eligibleForIntroOffer": eligible,
        ]
    }
}
