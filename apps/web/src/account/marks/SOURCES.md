# Sign-in marks

Trademarks of their owners, shown only on the sign-in buttons and the list of sign-in
methods in Settings › Account, to say which service a button signs in with. They are not
covered by this repository's licence. Each file is the owner's own artwork, unchanged
except where noted.

| File | Source | Terms |
|---|---|---|
| `google.svg` | Google, "Sign in with Google" pre-approved assets, `signin-assets.zip` from https://developers.google.com/identity/branding-guidelines (`Android + Web/SVG/Light/Theme=Light, Show text=No, Shape=Square`) | Sign in with Google branding guidelines (same page). Only the button's own white square and its 1 px edge were removed and the view box set to the 20 × 20 "G"; the "G" itself is untouched. |
| `github-black.svg`, `github-white.svg` | GitHub, `GitHub_Logos.zip` from https://brand.github.com (`GitHub_Invertocat_Black.svg`, `GitHub_Invertocat_White.svg`) | GitHub logo guidelines, https://brand.github.com/foundations/logo: use a permitted logo to show that a project integrates with GitHub; black or white only, unmodified. |
| `wca-positive.svg`, `wca-negative.svg` | World Cube Association, `WCA Logo Assets.zip` from https://www.worldcubeassociation.org/logo (`1 Positive Primary/WCA Logo.svg`, `2 Negative Primary/WCA Logo.svg`) | WCA Logo Usage Policy 2.2, https://documents.worldcubeassociation.org/documents/policies/external/Logo%20Usage.pdf: permitted "to indicate that a project integrates with the WCA, such as using the WCA's OAuth login", unmodified and with the ® the files carry. |

Apple's files are listed apart because they are not published with the public source.

| File | Source | Terms |
|---|---|---|
| `apple-left-black-medium.svg` | Apple Design Resources, Sign in with Apple logo artwork (`Left-aligned/Logo - SIWA - Left-aligned - Black - Medium.svg`), https://developer.apple.com/design/resources/ | Licensed by Apple to Apple Developer Program members under the Apple Design Resources licence, used as the Human Interface Guidelines' "Creating a custom Sign in with Apple button" prescribes. Not covered by this project's MPL-2.0. |
| `apple-logo-black.svg`, `apple-logo-white.svg` | The same artwork (`Logo-only/Logo - SIWA - Logo-only - Black.svg`, `... - White.svg`) | As above. |

The files are byte for byte as Apple ships them. The publishing step for the public tree
removes them, and the app builds without them: Apple's button then carries its words alone
and its row in the list has no mark (`../apple-artwork.ts`).
