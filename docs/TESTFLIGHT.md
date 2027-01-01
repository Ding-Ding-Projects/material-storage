# The iPhone app in TestFlight

`.github/workflows/testflight.yml` sends the iPhone and iPad app of the newest release to TestFlight. It needs a paid
membership in the Apple Developer Program. Nothing of Apple's is in this repository: the owner puts four values into
GitHub, once.

## 1. Register the app at Apple

1. Open [Identifiers](https://developer.apple.com/account/resources/identifiers/list) and press **+**. Choose **App IDs**, then **App**.
2. Description: `Material Storage`. Bundle ID: **Explicit**, `dev.dingding.materialstorage`. Leave the capabilities as they are. **Continue**, **Register**.
3. Open [Apps](https://appstoreconnect.apple.com/apps) and press **+**, **New App**. Platform **iOS**, a name that nobody else has in the App Store, the main language, the bundle ID from step 2, and any SKU, such as `material-storage`. Full access. **Create**.

The bundle ID cannot be changed after the first upload.

## 2. Make a key for GitHub

1. Open [Users and Access, Integrations](https://appstoreconnect.apple.com/access/integrations/api), **App Store Connect API**, **Team Keys**. The first time, the account holder presses **Request Access**. Apple looks at each request, so it may take a while.
2. Press **+**. Name: `GitHub`. Access: **Admin**, so that Apple may make and keep the certificate for the App Store.
3. Download the `AuthKey_….p8` file. Apple gives it out once. Keep it somewhere safe and show it to nobody.

## 3. Give it to GitHub

In the repository: **Settings**, **Environments**, **app-store**, **Add environment secret**. Only the main branch may use them.

| Name | What goes in |
| --- | --- |
| `APPLE_KEY_P8` | The whole text of the `.p8` file, with its first and last line |
| `APPLE_KEY_ID` | The key ID, next to the key in the list |
| `APPLE_ISSUER_ID` | The issuer ID, above the list |
| `APPLE_TEAM_ID` | The team ID, under **Membership details** in the [developer account](https://developer.apple.com/account) |

## 4. Send it

**Actions**, **TestFlight**, **Run workflow**. Apple works on a build for some minutes after it arrived. Then, in App Store Connect under **TestFlight**:

1. Apple does not ask about encryption any more. The workflow answers for each build that no papers are needed (`ITSAppUsesNonExemptEncryption` is `NO`). That does not mean the app has no encryption: it locks files with standard, published algorithms, and [Apple asks for the French form](https://developer.apple.com/help/app-store-connect/reference/app-information/export-compliance-documentation-for-encryption) for those only when an app is offered in France. The owner decided on 2027-01-01 to offer it in Canada only. Decide this again before choosing another country, and read [Apple's rules](https://developer.apple.com/documentation/security/complying-with-encryption-export-regulations), which also mention a yearly report to the US government for some. Builds from before that day still have to be answered by hand.
2. Make a group under **Internal Testing** and add yourself. Apple's review is meant for testers from outside.
3. Install **TestFlight** on the iPhone and accept the invitation.

A build works for 90 days in TestFlight. The same release can be sent again, because the build number rises with every run.

## When it stops

- **is not set in the environment**: a value from step 3 is missing, or its name is different.
- **No profiles / cloud signing permission**: the key does not have the role Admin.
- **No suitable application records**: the app from step 1.3 is missing, or has another bundle ID.

To take the key away, press **Revoke** at Apple and delete the four secrets.
