// Постоянный порядок игровых машин. Составы на заключительном этапе сезона 2026.
export const teams = [
  ['ferrari', 'Ferrari', 'SF-26', '#fa2039', 'Ferrari', [16, 44], ['Leclerc', 'Hamilton']],
  ['mclaren', 'McLaren', 'MCL40', '#ff8b16', 'Mercedes', [1, 81], ['Norris', 'Piastri']],
  ['mercedes', 'Mercedes', 'W17', '#16ebc8', 'Mercedes', [63, 12], ['Russell', 'Antonelli']],
  ['redbull', 'Red Bull', 'RB22', '#4679ff', 'Red Bull Ford', [3, 6], ['Verstappen', 'Hadjar']],
  ['aston', 'Aston Martin', 'AMR26', '#00ac88', 'Honda', [14, 18], ['Alonso', 'Stroll']],
  ['alpine', 'Alpine', 'A526', '#fc91cc', 'Mercedes', [10, 43], ['Gasly', 'Colapinto']],
  ['williams', 'Williams', 'FW48', '#239dff', 'Mercedes', [55, 23], ['Sainz', 'Albon']],
  ['audi', 'Audi', 'R26', '#fa4631', 'Audi', [27, 5], ['Hülkenberg', 'Bortoleto']],
  ['haas', 'Haas', 'VF-26', '#d2d7de', 'Ferrari', [87, 51], ['Bearman', 'Câmara']],
  ['racingbulls', 'Racing Bulls', 'VCARB 03', '#88a5ff', 'Red Bull Ford', [30, 41], ['Lawson', 'Lindblad']],
  ['cadillac', 'Cadillac', 'MAC-26', '#f0f0ef', 'Ferrari', [11, 77], ['Pérez', 'Bottas']],
].map(([key, name, car, color, engine, numbers, drivers]) => ({
  key,
  name,
  car,
  color,
  engine,
  numbers,
  drivers,
}));
