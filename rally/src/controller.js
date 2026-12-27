// Обе оси независимы. На диагонали доступны полный газ и полный поворот.
// На выходе ровно те деления, которые можно записать для серверного повтора.
export function axes(x, up) {
  const scale = (v, dead, max) => Math.min(1, Math.max(0, (v - dead) / (max - dead)));
  const turn = scale(Math.abs(x), 0.13, 0.73);
  // Почти прямое движение требует более мелких поправок, чем шпилька.
  const steer = Math.round(31 * turn * (0.53 + 0.47 * turn));
  return {
    steer: (x < 0 ? -steer : steer) / 31 || 0,
    gas: Math.round(63 * scale(up, 0.09, 0.65)) / 63,
  };
}

export function touchControls(active, shift) {
  const pad = document.getElementById('joystick');
  const knob = pad.querySelector('.knob');
  const pedals = new Map();
  const input = { steer: 0, gas: 0, brake: false, hand: false };
  let finger = null,
    cx,
    cy,
    radius;
  function move(e) {
    if (finger !== e.pointerId) return;
    const x = (e.clientX - cx) / radius;
    const y = Math.max(-0.4, (cy - e.clientY) / radius);
    const { steer, gas } = axes(x, y);
    input.steer = steer;
    input.gas = gas;
    const length = Math.max(1, Math.hypot(x, y) / 0.72);
    const dx = (x * radius) / length;
    const dy = (-y * radius) / length;
    knob.style.transform = 'translate3d(' + dx + 'px,' + dy + 'px,0)';
    pad.classList.toggle('power', gas > 0);
  }
  function neutral() {
    finger = null;
    input.steer = input.gas = 0;
    pad.classList.remove('held', 'power');
    knob.style.transform = '';
  }
  function listen(el, press, release) {
    el.addEventListener('pointerdown', (e) => {
      if (!active() || e.button !== 0) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      press(e);
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
      el.addEventListener(name, release);
    el.oncontextmenu = (e) => e.preventDefault();
  }
  listen(
    pad,
    (e) => {
      if (finger !== null) return;
      const bounds = pad.getBoundingClientRect();
      radius = bounds.width / 2;
      cx = bounds.left + radius;
      cy = bounds.top + radius;
      finger = e.pointerId;
      pad.classList.add('held');
      move(e);
    },
    (e) => {
      if (finger === e.pointerId) neutral();
    },
  );
  pad.addEventListener('pointermove', move, { passive: true });
  for (const button of document.querySelectorAll('.touch [data-control]')) {
    const key = button.dataset.control;
    const ids = new Set();
    pedals.set(button, ids);
    listen(
      button,
      (e) => {
        ids.add(e.pointerId);
        if (key === 'up' || key === 'down') shift(key === 'up' ? 1 : -1);
        else input[key] = true;
        button.classList.add('active');
      },
      (e) => {
        if (!ids.delete(e.pointerId) || ids.size) return;
        if (key === 'brake' || key === 'hand') input[key] = false;
        button.classList.remove('active');
      },
    );
  }
  function clear() {
    neutral();
    input.brake = input.hand = false;
    for (const [button, ids] of pedals) {
      ids.clear();
      button.classList.remove('active');
    }
  }
  return { input, clear };
}
