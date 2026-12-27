# Public friend-challenge previews

Telegram failed to generate previews for playne.ru despite valid initial HTML,
public PNGs, DNS/TLS and WebpageBot refreshes. Serving the same live HTML and PNG
through this external gateway produced the full result card in Telegram.

- Production domain: `go.playne.ru` (Vercel project `playne-share`,
  `prj_cDN7MVNmecxQ2dvew7peeZ5M0dGX`). A `go` → `76.76.21.21`, a supported
  Vercel address returned by domain config. New share URLs, canonical, Open Graph
  and Twitter image URLs use the branded domain.
- Existing `playne-results.vercel.app` and `playne-share.vercel.app` aliases remain
  for previously shared links; new links use go.playne.ru. The local network's DNS
  cached NXDOMAIN during initial setup, so verify authoritative/public DNS and HTTPS
  independently when a local browser still reports an unresolved hostname.
- Only public short/legacy challenge landings and their images are served.
  All cookies, authorization and query strings are discarded. No arbitrary URLs.
- PNGs are rendered on the gateway from small public challenge metadata, using
  the exact shared artwork, WASM renderer and fonts. Transferring the original
  PNG from Russia to the gateway intermittently exceeded the request timeout,
  even when the source logged 200; do not restore that binary proxy path.
- HTML/PNG always recheck the original challenge and use `no-store`; revocation
  therefore remains effective. Upstream errors fail closed.
- JavaScript-capable visitors continue to the original challenge on playne.ru.
  Accounts, gameplay, comparison and Metrika stay on the main site.
- Open Graph images and URLs use the gateway host. Canonical and noindex remain.
- New share URLs are selected centrally by `server/challenge-links.ts`; local
  and test installations retain their own origin. Old playne.ru links still work.

## Race challenges

The link `/r/<12-character code>` reads the landing from
`/api/race/links/<code>`. The original game URL includes the correct course
and replay token, so existing login and older direct links continue to work.
The shared `race-policy.mjs` allows only the fixed continuation script on the
landing. The main host adds a second, API-only deny-all policy to `/api/`.

The gateway checks `/api/race/links/<code>/card` before rendering
`/r/<code>/image.png`. The response contains only code, nickname, elapsed
milliseconds, vehicle number and course flag. For current single-seaters and
GP circuits it includes a public `gp` field with the mode, circuit ID, course
name, car label and lap count. The gateway receives no inputs or telemetry.
The game itself can load the same PNG from its own domain. Both renderers use the same car portraits, font and
artwork. An expired guest challenge returns 404 for both the page and the image.
Race reads retry timeouts and 5xx responses within an eight-second total
budget. A 404 or 429 ends the read immediately. Verify that the function runs
in Frankfurt (`fra1` in the response's `x-vercel-id`) after deployment.

## Build and verification

Run `node scripts/build-share-gateway.mjs` from the repository root. Deploy the
generated `.ai/telegram-preview/gateway-dist` as the root of the existing Vercel
project, production target, no framework or build command. Install its pinned
`@resvg/resvg-wasm` dependency with npm; do not disable installation. The build
copies the fonts, licenses and race artwork and bundles the shared renderer, leaving
the WASM npm dependency external. There are no secrets. Verify public GET/HEAD,
fresh PNG hashes/timings and the actual Telegram card after changes.
Do not infer preview success from a 200 response or WebpageBot's success message.

Rollback: return the production URL mapping in `challenge-links.ts` to playne.ru;
keep the gateway available so previously shared gateway links keep working.
The main API release uses the existing exact-SHA deployment workflow.
