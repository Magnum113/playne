// Индекс — постоянный идентификатор для сохранённых повторов. Новые машины добавляются в конец.
// Скорость, ускорение и сцепление — баланс аркады на асфальте.
export const vehicles = [
  ['rally', 'Раллийный хэтчбек', 0, 0, 0],
  ['ferrari', 'Ferrari 458 Italia', 275, 12.75, 1],
  ['bmw', 'BMW M3 E46', 257, 13.3, 1.055],
  ['mercedes', 'Mercedes-AMG GT', 279, 13.25, 0.974],
  ['lamborghini', 'Lamborghini Gallardo', 284, 12.65, 0.987],
  ['porsche', 'Porsche 911 Carrera 4S', 271, 12.81, 1.018],
  ['mclaren', 'McLaren P1 GTR', 289, 12.44, 0.986],
  ['audi', 'Audi R8 LMS', 267, 13.22, 1.022],
  ['viper', 'Dodge Viper', 295, 13.04, 0.948],
  ['nissan', 'Nissan Skyline GT-R R34', 261, 13.58, 1.033],
  ['formula', 'Dallara GP208', 304, 12.07, 0.99],
].map(([key, name, speed, power, grip], id) => ({ id, key, name, speed, power, grip }));

export function grid(vehicle) {
  const others = [
    [2, 9],
    [3, 7],
    [6, 4],
  ];
  return [vehicle, ...others.map(([main, spare]) => (vehicle === main ? spare : main))];
}
