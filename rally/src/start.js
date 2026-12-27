const q = new URLSearchParams(location.search);
const championship = q.get('mode') === 'formula';
const circuit = q.get('mode') === 'asphalt' && (q.has('circuit') || q.has('duel'));
// Keep separate dynamic entry points. Otherwise the bundler can preload
// the city bundle on a race that only needs the circuit renderer.
async function start() {
  if ((championship || circuit) && q.get('battle') !== '1') {
    await import('./gp/game.js');
    return;
  }
  await import('./play.js');
}
start().catch((error) => {
  console.error(error);
  document.getElementById('loadingStatus').textContent = 'Не удалось открыть игру. Обновите страницу.';
  const retry = document.getElementById('retry');
  retry.hidden = false;
  retry.onclick = () => location.reload();
});
