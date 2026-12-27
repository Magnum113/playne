import { hsvToHex, type HSV, type ShadeAnswer } from "./colorfle";

// Hue wraps around red. Treating it as a linear distance gives a misleading
// instruction for, e.g., 359° and 1°. Hue is irrelevant for greys.
export function shadeFeedback(target: HSV, answer: ShadeAnswer) {
  const { choice, score, noChoice } = answer;
  if (noChoice) return "Цвет не выбран — 0 очков.";
  if (answer.timedOut) return "Засчитан последний выбранный оттенок.";
  if (score === 100) return "Точное совпадение!";
  if (score >= 95) return "Почти не отличить!";
  const dh = Math.abs(choice.h - target.h);
  const hue = (Math.min(dh, 360 - dh) * Math.min(target.s, choice.s)) / 55;
  const ds = choice.s - target.s,
    dv = choice.v - target.v;
  if (hue > Math.max(Math.abs(ds), Math.abs(dv))) return "Попробуй точнее подобрать тон на шкале.";
  if (Math.abs(dv) > Math.abs(ds))
    return dv < 0 ? "Твой цвет темнее. Подними точку выше." : "Твой цвет светлее. Опусти точку ниже.";
  if (target.s === 0) return "Для серого сдвинь точку до конца влево.";
  return ds > 0 ? "Цвет насыщеннее. Сдвинь точку влево." : "Цвет бледнее. Сдвинь точку вправо.";
}

function Scale({
  title,
  target,
  choice,
  gradient,
}: {
  title: string;
  target: number;
  choice: number;
  gradient: string;
}) {
  return (
    <div className="shade-scale">
      <span>{title}</span>
      <span className="shade-scale-track" style={{ background: gradient }}>
        <i className="shade-goal-mark" style={{ left: target + "%" }} />
        <i className="shade-answer-mark" style={{ left: choice + "%" }} />
      </span>
    </div>
  );
}

export function ShadeFeedback({ target, answer }: { target: HSV; answer: ShadeAnswer }) {
  const { choice } = answer;
  const hue = "hsl(" + target.h + " 100% 50%)";
  return (
    <div className="shade-comparison">
      <div className="shade-feedback-title">
        <h2>
          {answer.score} <span>из 100</span>
        </h2>
        {answer.timedOut && <span>Время вышло</span>}
      </div>
      <p>{shadeFeedback(target, answer)}</p>
      {answer.noChoice ? (
        <p className="shade-no-answer">
          Выбери тон на полоске и передвинь точку на поле. В конце раунда засчитаем последний выбранный цвет.
        </p>
      ) : (
        <div className="shade-breakdown">
          <div className="shade-keys">
            <span>
              <i className="shade-goal-mark" />
              Образец
            </span>
            <span>
              <i className="shade-answer-mark" />
              Твой цвет
            </span>
          </div>
          <div aria-hidden="true">
            {target.s > 0 && choice.s > 0 && (
              <Scale
                title="Тон"
                choice={(choice.h * 100) / 359}
                target={(target.h * 100) / 359}
                gradient="linear-gradient(to right, red, yellow, lime, cyan, blue, magenta, red)"
              />
            )}
            <Scale
              title="Насыщенность"
              target={target.s}
              choice={choice.s}
              gradient={"linear-gradient(to right, white, " + hue + ")"}
            />
            <Scale
              title="Яркость"
              target={target.v}
              choice={choice.v}
              gradient={"linear-gradient(to right, black, " + hsvToHex({ ...target, v: 100 }) + ")"}
            />
          </div>
          <p className="sr-only">
            {target.s > 0 && choice.s > 0 && (
              <>
                Тон {target.h}° и {choice.h}°.{" "}
              </>
            )}
            Насыщенность {target.s}% и {choice.s}%. Яркость {target.v}% и {choice.v}%.
          </p>
        </div>
      )}
    </div>
  );
}
