# App Store privacy & compliance (Fleet Files)

Privacy policy URL (public, no sign-in): https://fleet-files.onrender.com/privacy
(`/privacy.html` and `/privacy-policy` serve the same page.) Source: `legal/privacy.html`. Contact email comes from the `PRIVACY_CONTACT_EMAIL` env var (default rboettner15@gmail.com).

## In the app
- Login screen: one-line data notice + Privacy Policy link.
- Settings → 🔒 Privacy & Data: what is stored, Read the Privacy Policy, Delete My Account (hidden in demo).
- Delete My Account (`POST /api/me/delete`, PIN required): the account is removed and the person’s name is taken off notes and records they wrote. Equipment, parts, and shop history stay. The owner PIN still works; the next sign-in with it starts a new owner profile. Hidden in demo.
- Under every photo/document picker: "Photos and files you add are saved to your shop's records and can be seen by everyone in your shop."
- Not needed: Sign in with Apple (no third-party login, Guideline 4.8), App Tracking Transparency prompt (no tracking; must not be shown), cookie banner, encryption wording in the UI.

## App Store Connect → Apps → Fleet Files → App Privacy
1. Privacy Policy URL → Edit → `https://fleet-files.onrender.com/privacy` → Save.
2. Data Types → Get Started → "Yes, we collect data from this app". Select ONLY:
   - Contact Info → Name
   - Contact Info → Email Address
   - Contact Info → Phone Number
   - Identifiers → User ID
   - User Content → Photos or Videos
   - User Content → Customer Support
   - User Content → Other User Content
   - Purchases → Purchase History
3. For each of the eight: Purpose = App Functionality only; Linked to the user's identity = Yes; Used for tracking = No.
4. Email Address, Phone Number, and Customer Support are optional. They come only from the support form.
5. Publish. Expected product page: "Data Linked to You: Contact Info, Identifiers, User Content, Purchases". No "Data Used to Track You".

## iOS wrapper (when it is added)
- Info.plist: `ITSAppUsesNonExemptEncryption` = NO. It stays NO because StoreKit and JWS verification use Apple's built-in crypto.
- Info.plist: `NSCameraUsageDescription` = "Fleet Files uses the camera so you can take photos of equipment and parts for your shop's records."
- ATS: no exceptions, and no `NSAllowsArbitraryLoads`. Load only https://fleet-files.onrender.com.
- Add `ios-privacy/PrivacyInfo.xcprivacy` to the app target. Add `NSPrivacyAccessedAPITypes` entries for any plugin that uses required-reason APIs (for example, UserDefaults → CA92.1).
- If push notifications, crash reporting, analytics, or Sign in with Apple are added, update the App Privacy answers and the policy first.
