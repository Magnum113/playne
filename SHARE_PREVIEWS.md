# Friend challenge preview — selected option B

Visual source: `output/imagegen/playne-field-refinements-2026-10-30/B-dot-grid.png`
in the primary SizeIT workspace. It remains the approved design; it is not a
production asset because its score and circle are baked into a single bitmap.

The production PNG is rendered from the same 1200×630 SVG/embedded-font/WASM
pipeline as before. `server/challenge-preview.ts` reproduces the selected layout:
cream field, faint mint dots outside, a lavender backing panel, white grid,
large real result, a game-specific illustration and the short green invitation.
The logo uses the supplied Playne geometry from `SiteHeader.PlayneMark`.

`server/challenge-art.ts` exhaustively covers all thirteen ChallengeGame values:

- circle: green drawn circle and centre dot;
- naglaz: tower/pen size comparison;
- colorfle: seven coloured hexagons for palette modes or a public 3×3 example for `grid`;
- geo: globe and location pin;
- pressure: dial and needle;
- line: the public introductory puzzle;
- flash: memory grid;
- rotate: rotated tile figures;
- slide: sliding-block board;
- dispatch: branching railway and destinations;
- flow: the public level or daily puzzle;
- perception: an array of perception tasks;
- malokto: an underwater scene.

Illustrations use public examples or a public level. They never include private
answers or location data. The game name, mode and score scale come from the
challenge metadata. The grid example always uses the same demonstration cells.

Circle uses a percentage. Pressure uses points. Flow shows a score out of 1000.
Other games show the result against the maximum for that game. At a maximum score the invitation is “Сможешь повторить?”, otherwise
“Побьёшь мой результат?”. The image omits nickname/date/extra badges as in B;
the sender remains named in the existing OG title and landing page.

Version: `field-b-v6`. Both the bounded image cache and `og:image` URL carry the
version. Public short URLs and legacy `/challenge/:token` links are unchanged.
The PNG route still serves requests without a version query. It remains no-store
and checks revocation before rendering or consulting the renderer cache.
Existing messages can retain chat-provider preview caches until re-fetched.

The same URL feeds the sharing-dialog image, OG metadata and Twitter large-image
metadata. `og:image:alt` and `twitter:image:alt` provide a textual equivalent.
No external image service, fonts or native production dependencies are added.

The explicit challenge button prepares an invitation with a score and a URL.
The operating system share sheet takes priority when available. Elsewhere,
the button copies both parts and opens the preview. Users may copy only the
URL or select the message manually. Cancelling native share leaves the
clipboard untouched. A successful handoff does not establish delivery.

Run the image and sharing tests before publishing. The main server and
[share gateway](ops/share-gateway/README.md) both render previews. Rebuild
the gateway when changing the template, then verify the public landing and
1200×630 PNG on both domains using an existing approved link. No message
needs to be sent for this check.
