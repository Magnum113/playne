import { HZ } from './race.js';
export const MAX_TICKS = HZ * 300;
export const MAX_RECORDING = 2 + MAX_TICKS * 4;
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

// Старые версии записывают один символ на шаг. Те же пять младших битов
// нужны для подсказки о действиях призрака, в том числе у новых записей.
export function buttons(input, recover = false) {
  return (
    (input.gas ? 1 : 0) |
    (input.brake ? 2 : 0) |
    ((input.steer ?? -Number(!!input.left)) < 0 ? 4 : 0) |
    ((input.steer ?? Number(!!input.right)) > 0 ? 8 : 0) |
    (input.hand ? 16 : 0) |
    (recover ? 32 : 0)
  );
}
export function encodeInput(input, recover = false) {
  return alphabet[buttons(input, recover)];
}

// Вариант записи !A (автомат) или !M (ручная). Четыре символа на серию
// одинаковых команд: длительность, руль, газ, тормоза/возврат/переключение.
export function recorder(manual) {
  let text = manual ? '!M' : '!A',
    size = 0,
    last = '',
    count = 0;
  function tail() {
    return count ? alphabet[count - 1] + last : '';
  }
  return {
    add(input, recover = false) {
      if (size++ >= MAX_TICKS) return;
      const turn = input.steer ?? Number(!!input.right) - Number(!!input.left);
      const flags =
        (input.brake ? 1 : 0) |
        (input.hand ? 2 : 0) |
        (recover ? 4 : 0) |
        (manual && input.shift ? (input.shift === 1 ? 8 : 16) : 0);
      const code =
        alphabet[31 + Math.round(31 * turn)] + alphabet[Math.round(63 * (input.gas || 0))] + alphabet[flags];
      if (code !== last || count === 64) {
        text += tail();
        count = 0;
        last = code;
      }
      count++;
    },
    get ticks() {
      return size;
    },
    value() {
      return text + tail();
    },
  };
}

export function recordingTicks(text) {
  if (typeof text !== 'string' || text.length > MAX_RECORDING) return 0;
  let ticks = 0;
  if (text.startsWith('!')) {
    if ((text.length - 2) % 4 || !/^![AM][a-zA-Z0-9_-]+$/.test(text)) return 0;
    for (let i = 2; i < text.length; i += 4) {
      if (text[i + 1] === '_' || alphabet.indexOf(text[i + 3]) >= (text[1] === 'M' ? 24 : 8)) return 0;
      ticks += alphabet.indexOf(text[i]) + 1;
    }
  } else {
    if (!/^[a-zA-Z0-9_-]+$/.test(text)) return 0;
    ticks = text.length;
  }
  return ticks >= 30 * HZ && ticks <= MAX_TICKS ? ticks : 0;
}

export const validRecording = (text) => recordingTicks(text) > 0;
export function reader(text) {
  let at = 2,
    remaining = 0,
    input;
  return (i) => {
    if (text[0] !== '!') {
      const bits = alphabet.indexOf(text[i]);
      return {
        gas: !!(bits & 1),
        brake: !!(bits & 2),
        left: !!(bits & 4),
        right: !!(bits & 8),
        hand: !!(bits & 16),
        recover: !!(bits & 32),
        bits,
      };
    }
    if (remaining === 0) {
      remaining = alphabet.indexOf(text[at++]) + 1;
      const steer = (alphabet.indexOf(text[at++]) - 31) / 31;
      const gas = alphabet.indexOf(text[at++]) / 63;
      const flags = alphabet.indexOf(text[at++]);
      input = {
        gas,
        steer,
        brake: !!(flags & 1),
        hand: !!(flags & 2),
        recover: !!(flags & 4),
        shift: flags & 8 ? 1 : flags & 16 ? -1 : 0,
      };
      input.bits = buttons(input);
    }
    remaining--;
    return input;
  };
}
