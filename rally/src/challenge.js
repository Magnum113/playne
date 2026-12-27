import { courseName as trackName, modePath, battle } from './mode.js';
const courseName = battle ? 'Бой · ' + trackName : trackName;
import { vehicles } from './vehicles.js';
import { timeText } from './race.js';

const $ = (id) => document.getElementById(id);
const expiry = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
});

export function challenges(request) {
  const dialog = $('challengeDialog'),
    input = $('shareUrl'),
    actions = $('shareActions'),
    status = $('shareStatus'),
    copy = $('copyLink'),
    send = $('sendLink'),
    retry = $('repeatShare');
  let generation = 0;
  dialog.addEventListener('close', () => {
    if (!dialog.open) generation++;
  });
  $('closeShare').onclick = () => dialog.close();
  input.onclick = () => input.select();
  dialog.addEventListener('click', (e) => {
    if (e.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) dialog.close();
  });

  async function share(entry) {
    const current = ++generation;
    const time = timeText(entry.ms / 1000);
    $('shareCourse').textContent = courseName;
    $('shareVehicle').textContent = vehicles[entry.vehicle ?? 0].name;
    $('shareTime').textContent = time;
    actions.hidden = retry.hidden = true;
    input.value = '';
    const preview = $('sharePreview');
    preview.hidden = true;
    preview.removeAttribute('src');
    status.textContent = 'Готовим ссылку…';
    if (!dialog.open) dialog.showModal();
    try {
      const { token, expiresAt, url: short, imageUrl } = await request(entry.id + '/challenge', {});
      if (!dialog.open || generation !== current) return;
      // Старый API ещё может отвечать во время обновления сервера.
      const url = short || location.origin + '/race/' + modePath('?challenge=' + token);
      if (imageUrl) {
        preview.alt = [courseName, $('shareVehicle').textContent, time].join(' · ');
        preview.onload = () => {
          if (current === generation && dialog.open) preview.hidden = false;
        };
        preview.src = imageUrl;
      }
      const message = {
        title: 'Вызов в гонках Playne',
        text: 'Обгони моего призрака! ' + courseName + ' · ' + time,
        url,
      };
      const hint = expiresAt
        ? 'Ссылка действует до ' +
          expiry.format(new Date(expiresAt)) +
          '. Если сохранить заезд в аккаунте, она продолжит работать с вашим ником.'
        : 'Любой, у кого есть ссылка, увидит ваш ник и повтор этого заезда.';
      input.value = url;
      actions.hidden = false;
      send.hidden = !navigator.share || (navigator.canShare && !navigator.canShare(message));
      copy.textContent = 'Скопировать ссылку';
      status.textContent = hint;
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(url);
          if (current !== generation) return;
          copy.textContent = 'Ссылка скопирована';
          status.textContent = hint;
        } catch {
          if (current !== generation) return;
          input.focus();
          input.select();
          status.textContent = 'Скопируйте выделенную ссылку вручную.';
        }
      };
      send.onclick = async () => {
        try {
          await navigator.share(message);
        } catch (error) {
          if (current === generation && error.name !== 'AbortError')
            status.textContent = 'Скопируйте ссылку и отправьте её другу.';
        }
      };
    } catch (error) {
      if (!dialog.open || generation !== current) return;
      status.textContent =
        error.status === 404
          ? 'Заезд недоступен. Проверьте, что вы вошли в нужный аккаунт или гостевой заезд ещё действует.'
          : 'Не удалось создать ссылку. Проверьте подключение и повторите попытку.';
      retry.hidden = error.status === 404;
      retry.onclick = () => share(entry);
    }
  }

  return share;
}
