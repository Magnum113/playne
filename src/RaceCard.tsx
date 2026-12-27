import CategoryGlyph from "./CategoryGlyph";
import { clickRaceCard } from "./homeCard";
import "./race-card.css";

// A frame and a short pass recorded with the game's own race and renderer.
// The home page never initializes the Three.js scene or starts an attempt.
export default function RaceCard({ heading: Heading = "h2", home = false }: { heading?: "h2" | "h3"; home?: boolean }) {
  return (
    <a
      className="game-card game-card-live race-card"
      href="/race/"
      onClick={home ? clickRaceCard : undefined}
      onAuxClick={home ? clickRaceCard : undefined}
      aria-label="Играть в «Гонки» — новинка"
      data-preview-on-view=""
    >
      <div className="card-topline">
        <span className="card-category"><CategoryGlyph kind="race" />СКОРОСТЬ</span>
        <span className="card-badge available"><i aria-hidden="true" />Новинка</span>
      </div>
      <div className="size-preview race-preview" aria-hidden="true">
        <div className="race-preview-track">
          <img
            src="/art/aurora-grid-ce0ae062.png"
            width="512"
            height="256"
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
          />
          <img
            className="race-clip"
            data-preview-src="/race/assets/aurora-pass-d0f4f996.webp"
            width="424"
            height="212"
            alt=""
            decoding="async"
            draggable={false}
          />
        </div>
      </div>
      <div className="card-copy">
        <Heading>Гонки<span className="brand-dot">.</span></Heading>
        <p>Обгони соперников в Порту Аврора.<br /> Или покори снежный перевал.</p>
      </div>
      <div className="card-bottom">
        <span>2 трассы · 11 машин</span>
        <span className="card-play">
          Играть
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M4 12h15m-6-6 6 6-6 6" stroke="currentColor" strokeWidth="1.8"
              strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </div>
    </a>
  );
}
