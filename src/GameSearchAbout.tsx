import GameAbout from "./GameAbout";
import { maloktoFaq, naglazFaq, colorFaq, perceptionFaq } from "./gameSeoContent";
import "./game-search-about.css";

const content = {
  malokto: {
    title: "«Мало кто» — викторина на редкие ответы в духе Krillion",
    intro: "Когда вопрос просит назвать птицу, первым может прийти в голову воробей. А вспомнишь ли ты поползня? В «Мало кто» за необычные правильные ответы фонарь опускается глубже. Каждый день все игроки проходят одну и ту же пятёрку вопросов на эрудицию.",
    guide: "/guides/malokto/", guideLabel: "Как найти редкий ответ и набрать больше очков", faq: maloktoFaq,
  },
  perception: {
    title: "Perceptle на русском: пять заданий на восприятие",
    intro: "«Приметь» — бесплатная игра Playne в духе Perceptle. Посчитай точки на глаз, продолжи траекторию, оцени угол, повтори ритм и найди нужную долю отрезка. Каждый день — новые условия, пять заданий и отдельный рейтинг.",
    guide: "/leaderboard/?game=perception&mode=daily", guideLabel: "Рейтинг дня «Приметь»", faq: perceptionFaq,
  },
  naglaz: {
    title: "Size It Up на русском: сравни размеры в «На глаз»",
    intro: "«На глаз» — бесплатная игра на глазомер в духе Size It Up. Сравнивай реальные размеры животных, зданий и предметов: один силуэт служит ориентиром, а размер второго нужно подобрать самому.",
    guide: "/guides/naglaz/", guideLabel: "Правила и советы по сравнению размеров", faq: naglazFaq,
  },
  colorfle: {
    title: "Угадай цвет по образцу или найди лишний оттенок",
    intro: "Попади в цвет на палитре без спешки или за 30 секунд. Для каждого раунда игра выбирает один из 150 оттенков. Хочешь проверить, как быстро замечаешь разницу? В режиме «Найди лишний» выбери один квадрат другого цвета. С каждым раундом квадратиков всё больше, а разница всё тоньше.",
    guide: "/guides/colorfle/", guideLabel: "Правила трёх режимов и советы по подбору цвета", faq: colorFaq,
  },
} as const;

export default function GameSearchAbout({ game }: { game: keyof typeof content }) {
  const item = content[game];
  return (
    <GameAbout>
      <section className="game-search-about" id={`${game}-about`} aria-labelledby={`${game}-about-title`}>
        <h2 id={`${game}-about-title`}>{item.title}</h2>
        <p>{item.intro}</p>
        <a href={item.guide}>{item.guideLabel} →</a>
        <section id={`${game}-faq`} aria-labelledby={`${game}-faq-title`}>
          <h3 id={`${game}-faq-title`}>Вопросы об игре</h3>
          {item.faq.map(({ question, answer }) => (
            <details key={question}>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </section>
      </section>
    </GameAbout>
  );
}
