# B.Side analytics

Public site: https://postmindcorp-create.github.io/bside/

| Resource | ID |
| --- | --- |
| GTM container | `GTM-NHB6NCV3` |
| GTM account / container resource | `6005938623` / `329809582` |
| GA4 measurement | `G-FJEDNL02C1` |
| GA4 web stream | `16636821900` |
| GA4 account / property | `221089236` / `571689577` |

These are public installation identifiers, not credentials. Never add account passwords, API keys, or Measurement Protocol secrets to this repository.

## Page-view model

`index.html` loads one GTM container. The existing router pushes `bside_page_view` on the initial render and only when the resolved screen changes. The six screen names are `home`, `bside`, `base`, `side`, `letter`, and `contact`.

Each event contains `page_location`, `page_title`, `page_referrer`, and `page_name`. The location has the canonical screen hash; the browser URL keeps the original chapter hash. For example, `#proof` measures `#base`, and `#music` measures `#side`. Moving between chapters within one screen does not add a page view. The first referrer is `document.referrer`; later views use the previous canonical screen URL.

## GTM / GA4 settings to preserve

- Initialize the Google tag for `G-FJEDNL02C1` with `send_page_view: false`.
- Use a Custom Event trigger named `bside_page_view` to send a GA4 `page_view` event, mapping `page_location`, `page_title`, and `page_referrer` from the data layer. `page_name` remains available in the data layer for later use.
- Disable GA4 automatic page changes based on browser-history events. Do not add a separate GTM History Change page-view trigger or a second direct `gtag.js` installation.
- In GTM container settings, disable automatic history events, form interactions, video engagement, and user-provided data capabilities. Keep scroll, outbound clicks, and file downloads enabled. The GA4 stream uses the same applicable measurement choices, with site search disabled and email redaction enabled.
- Use Korea reporting time and KRW. Keep advertising features and advertising product links disabled unless separately requested.
- Use **Page title and screen name** to distinguish the six screens in standard reports; the usual page-path dimension omits URL fragments. If `page_name` is needed in reports, register it as an event-scoped custom dimension.
- The footer links to Google's explanation of information use. Do not send form text, email addresses, or user IDs in custom events.

## Validation

Run `node --test tests/*.test.mjs`. In GTM Preview / GA4 DebugView, verify initial entry and screen changes each produce one `page_view`; chapter links and repeated same-screen navigation produce none. Test a direct chapter URL and back/forward navigation. Preview configuration before publishing a new GTM version, then verify the published site separately.

Official guidance: [SPA measurement](https://developers.google.com/analytics/devguides/collection/ga4/measure-spa-gtm), [page-view setup](https://developers.google.com/analytics/devguides/collection/ga4/views?client_type=gtm), [container installation](https://support.google.com/tagmanager/answer/14847097).
