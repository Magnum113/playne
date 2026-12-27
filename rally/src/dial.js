const $ = (id) => document.getElementById(id);
export function setupDial(motor) {
  const step = motor.redline > 12000 ? 2000 : 1000;
  const maxRPM = Math.ceil(motor.redline / step) * step;
  const count = (5 * maxRPM) / step;
  const point = (k, r) => {
    const a = ((135 + 270 * k) * Math.PI) / 180;
    return [120 + r * Math.cos(a), 120 + r * Math.sin(a)];
  };
  const arc = 'M' + point(0, 108) + ' A108 108 0 1 1 ' + point(1, 108);
  for (const id of ['arc', 'arcBack']) $(id).setAttribute('d', arc);
  let scale = '';
  let cuts = '';
  for (let i = 0; i <= count; i++) {
    const [x, y] = point(i / count, 77),
      big = i % 5 === 0,
      color = (i / count) * maxRPM >= motor.redline * 0.91 ? '#ffa072' : '#f7f7f2';
    if (i > 0 && i < count)
      cuts += '<path d="M' + point(i / count, 101) + 'L' + point(i / count, 115) + '"/>';
    scale +=
      '<path d="M' +
      point(i / count, 99) +
      ' L' +
      point(i / count, big ? 88 : 94) +
      '" stroke="' +
      color +
      '" stroke-width="' +
      (big ? 2.7 : 1.2) +
      '"/>';
    if (big)
      scale +=
        '<text x="' +
        x +
        '" y="' +
        y +
        '" fill="' +
        color +
        '" stroke="none">' +
        (i * step) / 5000 +
        '</text>';
  }
  $('scale').innerHTML = scale;
  $('notches').innerHTML = cuts;
  return maxRPM;
}
