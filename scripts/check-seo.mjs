import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { createServer } from "vite";
const dist = new URL("../dist/", import.meta.url);
const server = await createServer({
  server: { middlewareMode: true, watch: null },
  appType: "custom",
});
try {
  const { pages, SITE_URL } = await server.ssrLoadModule("/src/seo.ts");
  const { pressureFaq } = await server.ssrLoadModule("/src/pressureContent.ts");
  const { lineFaq } = await server.ssrLoadModule("/src/lineContent.ts");
  const { brainGames } = await server.ssrLoadModule("/src/brainContent.ts");
  const { searchGameFaqs } = await server.ssrLoadModule("/src/gameSeoContent.ts");
  const aliases = { "/malokto/": "Krillion", "/perception/": "Perceptle", "/naglaz/": "Size It Up", "/circle/": "Perfect Circle", "/one-line/": "Zip", "/brain/flash/": "Visual Memory", "/brain/slide/": "Rush Hour", "/brain/dispatch/": "Train of Thought" };
  // У гонок отдельная точка входа и сборка Three.js.
  const race = await readFile(new URL("race/index.html", dist), "utf8");
  assert(race.includes(`rel="canonical" href="${SITE_URL}/race/"`));
  assert(race.includes('id="stage"') && race.includes('id="leaders"'));
  assert(race.includes('id="garage"') && race.includes('href="?mode=snow"'));
  for (const [, asset] of race.matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g))
    await access(new URL("race/" + asset, dist));
  const paths = new Set([...pages.map((p) => p.path), "/race/"]);
  const titles = new Set();
  const descriptions = new Set();
  for (const page of pages) {
    const html = await readFile(
      new URL(`${page.path.slice(1)}index.html`, dist),
      "utf8",
    );
    const title = html.match(/<title>(.*?)<\/title>/s)?.[1];
    assert(
      html.includes(`id="root" data-page-path="${page.path}"`),
      `${page.path}: stable route for proxied documents`,
    );
    const inlineCss = html.match(
      /<style data-playne-styles data-source="(\/assets\/[^"/]+\.css)">([\s\S]*?)<\/style>/,
    );
    assert(inlineCss, `${page.path}: self-contained styles`);
    assert.equal(
      inlineCss[2],
      await readFile(new URL(inlineCss[1].slice(1), dist), "utf8"),
    );
    assert(
      !/<link\b[^>]*rel="stylesheet"/.test(html),
      `${page.path}: no external CSS dependency`,
    );
    assert(title && !titles.has(title), `${page.path}: unique title`);
    titles.add(title);
    const description = html.match(
      /<meta name="description" content="([^"]+)"/,
    )?.[1];
    assert(
      description && !descriptions.has(description),
      `${page.path}: unique description`,
    );
    descriptions.add(description);
    assert.equal((html.match(/rel="canonical"/g) || []).length, 1);
    assert(html.includes(`rel="canonical" href="${SITE_URL}${page.path}"`));
    assert.equal(
      (html.match(/<h1[\s>]/g) || []).length,
      1,
      `${page.path}: exactly one H1`,
    );
    assert(
      html.includes('lang="ru"') &&
        (page.noindex || !html.includes('content="noindex')),
    );
    assert(html.includes("og:image") && html.includes("twitter:card"));
    assert(html.includes('data-playne-mark="vector"'));
    assert(
      !/<img\b[^>]*src="\/art\/playne-logo\.png/i.test(html),
      `${page.path}: the large social image must not be used in page chrome`,
    );
    assert(
      html.includes('class="footer-links"'),
      `${page.path}: footer links rendered without JS`,
    );
    const json = html.match(
      /<script type="application\/ld\+json">(.*?)<\/script>/s,
    )?.[1];
    assert(json, `${page.path}: structured data`);
    const data = JSON.parse(json);
    assert.equal(data["@context"], "https://schema.org");
    assert(data["@graph"].some((x) => x.url === SITE_URL + page.path));
    for (const match of html.matchAll(
      /(?:href|src)="(\/[^"?#]*)(?:[?#][^"]*)?"/g,
    )) {
      const path = match[1];
      if (path.startsWith("/api/")) {
        assert(path === "/api/auth/yandex/start");
        continue;
      }
      if (path.endsWith("/"))
        assert(paths.has(path), `${page.path}: broken route ${path}`);
      else await access(new URL(path.slice(1), dist));
    }
    for (const match of html.matchAll(/href="#([^"]+)"/g))
      assert(
        html.includes(`id="${match[1]}"`),
        `${page.path}: broken section ${match[1]}`,
      );
    // A source edit must produce useful readable HTML, not just an app shell.
    const text = html
      .replace(/<script[\s\S]*?<\/script>/g, "")
      .replace(/<style[\s\S]*?<\/style>/g, "")
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ");
    const alias = aliases[page.path];
    if (alias) {
      assert(title.includes(alias), `${page.path}: original game search phrase in title`);
      assert(description.includes(alias), `${page.path}: original game search phrase in description`);
      assert(text.includes(alias), `${page.path}: search phrase must also occur in readable content`);
    }
    if (page.kind === "game") {
      const gameSchema = data["@graph"].find(x => x["@type"] === "VideoGame");
      assert.equal(gameSchema?.name, page.name, `${page.path}: retain Playne's own game name`);
      assert.equal(gameSchema?.offers?.price, "0");
      assert.equal(gameSchema?.inLanguage, "ru");
    }
    if (page.path === "/malokto/") {
      const keywords = html.match(/<meta name="keywords" content="([^"]+)"/)?.[1];
      assert(keywords?.split(", ").includes("Krillion на русском"));
      const ogImage = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
      assert.equal(ogImage, SITE_URL + "/art/malokto-social.png");
      await access(new URL("art/malokto-social.png", dist));
    }
    if (page.path === "/colorfle/") {
      assert(title.includes("Угадай цвет") && text.includes("Найди лишний"));
      assert(html.includes('href="/guides/colorfle/"'));
      assert(!text.includes("у двух режимов отдельные рейтинги"));
    }
    if (page.path === "/guides/colorfle/") {
      assert(html.includes('href="/colorfle/?mode=grid"'));
      assert(text.includes("10 секунд") && text.includes("6×6"));
      assert.equal((html.match(/class="shade-grid-cell"/g) || []).length, 9);
    }
    if (page.path === "/malokto/") assert(html.includes('href="/guides/malokto/"'));
    if (page.path === "/guides/malokto/") {
      assert(html.includes('href="/malokto/"'));
      assert(text.includes("Суринам") && text.includes("Krillion"));
    }
    const sharedFaq = searchGameFaqs[page.path];
    if (sharedFaq) {
      assert(html.includes(`id="${page.path.slice(1, -1)}-about"`));
      const faqSchema = data["@graph"].find(x => x["@type"] === "FAQPage");
      assert.equal(faqSchema?.mainEntity.length, sharedFaq.length);
      sharedFaq.forEach(({question, answer}, i) => {
        assert(text.includes(question) && text.includes(answer), `${page.path}: FAQ visible without JS`);
        assert.equal(faqSchema.mainEntity[i].name, question);
        assert.equal(faqSchema.mainEntity[i].acceptedAnswer.text, answer);
      });
    }
    const brain = brainGames.find((game) => game.path === page.path);
    if (brain) {
      assert(
        text.includes(brain.name) &&
          text
            .toLocaleLowerCase("ru-RU")
            .includes(brain.skill.toLocaleLowerCase("ru-RU")),
      );
      assert(
        html.includes('href="/brain/"'),
        `${page.path}: parent section link`,
      );
      assert(
        html.includes(`id="${brain.id}-faq"`),
        `${page.path}: visible FAQ`,
      );
      const game = data["@graph"].find((x) => x["@type"] === "VideoGame");
      assert(game?.isAccessibleForFree && game.inLanguage === "ru");
      assert(game.image.endsWith(`/art/brain-${brain.id}-social.png`));
      const faq = data["@graph"].find((x) => x["@type"] === "FAQPage");
      assert.equal(faq?.mainEntity.length, brain.faq.length);
      brain.faq.forEach(({ question, answer }, i) => {
        assert.equal(faq.mainEntity[i].name, question);
        assert.equal(faq.mainEntity[i].acceptedAnswer.text, answer);
        assert(
          text.includes(question.replace(/[«»]/g, "")) ||
            html.includes(question) ||
            text.includes(question),
        );
      });
      assert(
        html.includes('href="/guides/brain/"'),
        `${page.path}: shared guide`,
      );
    }
    if (page.path === "/brain/") {
      assert(brainGames.every((game) => html.includes(`href="${game.path}"`)));
      assert(
        text.includes("Три дня игры за неделю") && text.includes("Практика"),
      );
      assert(data["@graph"].some((x) => x["@type"] === "CollectionPage"));
    }
    if (page.path === "/pressure/") {
      assert(
        title.includes("Pressing Under Pressure") &&
          title.includes("играть") &&
          title.includes("на русском"),
      );
      assert(description.includes("Pressing Under Pressure"));
      assert(
        text.includes("Нажимай, удерживай или жди.") &&
          text.includes("Первая попытка до ошибки доступна без входа"),
      );
      assert(
        html.includes('id="pressure-rules"') &&
          html.includes('id="pressure-about"'),
      );
      const game = data["@graph"].find((x) => x["@type"] === "VideoGame");
      assert(game?.isAccessibleForFree && game.inLanguage === "ru");
      assert.equal(game.offers.price, "0");
      const faq = data["@graph"].find((x) => x["@type"] === "FAQPage");
      assert.equal(faq?.mainEntity.length, pressureFaq.length);
      pressureFaq.forEach(({ question, answer }, i) => {
        assert(
          text.includes(question) && text.includes(answer),
          "FAQ must be readable in the static HTML",
        );
        assert.equal(faq.mainEntity[i].name, question);
        assert.equal(faq.mainEntity[i].acceptedAnswer.text, answer);
      });
      assert(
        html.includes(
          `property="og:image" content="${SITE_URL}${page.image.path}"`,
        ),
      );
      assert(
        html.includes('name="twitter:card" content="summary_large_image"'),
      );
      const png = await readFile(new URL(page.image.path.slice(1), dist));
      assert.equal(png.subarray(1, 4).toString(), "PNG");
      assert.equal(png.readUInt32BE(16), page.image.width);
      assert.equal(png.readUInt32BE(20), page.image.height);
    }
    if (page.path === "/one-line/") {
      assert(title.includes("Одной линией"));
      assert(
        description.includes("каждую клетку") && description.includes("Zip"),
      );
      assert(
        html.includes('id="line-rules"') && html.includes('id="line-about"'),
      );
      assert(text.includes("5 полей") && text.includes("500 очков"));
      assert(html.includes('href="/guides/one-line/"'));
      const game = data["@graph"].find((x) => x["@type"] === "VideoGame");
      assert(game?.isAccessibleForFree && game.inLanguage === "ru");
      assert.equal(game.offers.price, "0");
      const faq = data["@graph"].find((x) => x["@type"] === "FAQPage");
      assert.equal(faq?.mainEntity.length, lineFaq.length);
      lineFaq.forEach(({ question, answer }, i) => {
        assert(
          text.includes(question) && text.includes(answer),
          "Line FAQ must be readable without JavaScript",
        );
        assert.equal(faq.mainEntity[i].name, question);
        assert.equal(faq.mainEntity[i].acceptedAnswer.text, answer);
      });
      assert(
        html.includes(
          `property="og:image" content="${SITE_URL}${page.image.path}"`,
        ),
      );
      assert(
        html.includes('name="twitter:card" content="summary_large_image"'),
      );
      const png = await readFile(new URL(page.image.path.slice(1), dist));
      assert.equal(png.subarray(1, 4).toString(), "PNG");
      assert.equal(png.readUInt32BE(16), page.image.width);
      assert.equal(png.readUInt32BE(20), page.image.height);
    }
    assert(
      text.length > (page.kind === "article" ? 2500 : 400),
      `${page.path}: missing prerendered copy`,
    );
  }
  const sitemap = await readFile(new URL("sitemap.xml", dist), "utf8");
  const listed = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(
    listed.sort(),
    pages
      .filter((p) => !p.noindex)
      .map((p) => SITE_URL + p.path)
      .sort(),
  );
  const robots = await readFile(new URL("robots.txt", dist), "utf8");
  assert(robots.includes(`Sitemap: ${SITE_URL}/sitemap.xml`));
  assert(!robots.includes("Disallow: /"));
  const missing = await readFile(new URL("404.html", dist), "utf8");
  assert(
    missing.includes('content="noindex, follow"') &&
      !missing.includes('rel="canonical"'),
  );
  const destroy = await readFile(new URL("destroy.html", dist), "utf8");
  assert(Buffer.byteLength(destroy) < 16_000, "Destroy page should stay small");
  assert(destroy.includes('name="robots" content="noindex, nofollow"'));
  assert(destroy.includes("<style>") && !destroy.includes("<script"));
  assert(!/<(?:img|link|iframe)\b/i.test(destroy));
  assert(!/@import\b|url\s*\(/i.test(destroy));
  for (const game of ["На глаз", "Круг", "Оттенок", "Где я"])
    assert(destroy.includes(game), `Destroy page is missing ${game}`);
  const home = await readFile(new URL("index.html", dist), "utf8");
  const cards = [...home.matchAll(/<a\b[^>]*class="game-card [^"]*"[^>]*>/g)]
    .map(([tag]) => tag.match(/href="([^"]+)"/)?.[1]);
  assert.deepEqual(cards.slice(0, 4), ["/naglaz/", "/geo/", "/race/", "/pressure/"]);
  assert.deepEqual(cards.slice(-2), ["/one-line/", "/swarm/"]);
  assert.equal(cards.filter((path) => path === "/race/").length, 1);
  const clip = home.match(/data-preview-src="(\/race\/assets\/aurora-pass-\w{8}\.webp)"/)?.[1];
  const still = home.match(/\ssrc="(\/art\/aurora-grid-\w{8}\.png)"/)?.[1];
  assert(clip && still && !home.includes(` src="${clip}"`), "Load the race clip only when previewing");
  await access(new URL(still.slice(1), dist));
  await access(new URL(clip.slice(1), dist));
  const palette = cards.indexOf("/colorfle/?mode=classic");
  assert(palette >= 0, "Home must link directly to the palette");
  assert.equal(cards[palette + 1], "/colorfle/?mode=grid", "Place the grid card beside the palette");
  assert.equal(cards.filter((path) => path === "/colorfle/?mode=grid").length, 1);
  assert(
    home.includes("https%3A%2F%2Fplayne.ru%2Fdestroy.html%3Fv%3D1"),
    "Destroy link must use the self-contained page",
  );
  console.log(
    `SEO checks passed: ${pages.length} prerendered routes, internal links, metadata, JSON-LD, sitemap, robots and 404.`,
  );
} finally {
  await server.close();
}
