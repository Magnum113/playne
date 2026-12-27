// Координаты участков исходной трассы по продольной оси, в метрах.
export const LEN = 2900;
export const Z = {
  crest: [91.15, 2128.39103],
  open: [380.2, 530.6],
  rocks: [540, 666.9],
  ice: [662.2, 812.6],
  pines: [737.4, 916],
  view: [953.6, 1085.2],
  avenue: [1089.9, 1230.87448],
  lake: [1233.21878, 1387.44693],
  banks: [1389.70505, 1542.30008],
  dark: [1576.75186, 1792.50243],
  last: [1822.47928, 9e9],
};
export const START = 60,
  LENGTH = 2400,
  FINISH = START + LENGTH;
export const drivers = [
  { name: 'Вы', number: '56', paint: '#ff8412', color: '#ff7324', lane: 1.28 },
  { name: 'А. Волков', number: '17', paint: '#1c6fb8', color: '#4baaff', lane: -1.28, speed: 42 },
  { name: 'М. Соколов', number: '08', paint: '#d7dbe0', color: '#e4ebf3', lane: 1.28, speed: 45 },
  { name: 'К. Орлов', number: '31', paint: '#12806a', color: '#28ddab', lane: -1.28, speed: 47 },
];
