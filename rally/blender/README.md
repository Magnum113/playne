# Модели для гонок Playne

Кроме городских машин и зданий здесь собираются 11 болидов, 23 автодрома и механики. В локальной папке `scenes/` лежат редактируемые проекты. `port-aurora.blend` содержит полную расстановку, отдельные здания и коллекцию Catalog с объектами. В репозитории хранятся скрипты, оптимизированные ресурсы и данные об источниках. Файлы .blend можно получить повторной сборкой.

## Подготовка

Проверено в Blender 4.5.9 LTS, Node.js 24 и Python 3 на macOS. Нужны curl и примерно 1 ГБ свободного места для исходных моделей и промежуточного экспорта. Запускайте команды из корня репозитория в одном терминале. Задайте путь к Blender для своей системы.

```sh
TOOLS="$PWD/rally/blender"
BLENDER="/Applications/Blender.app/Contents/MacOS/Blender"
WORK="$(mktemp -d)"
cd "$WORK"
npm install --ignore-scripts gltfpack@1.3.0
python3 "$TOOLS/fetch_assets.py"
```

Скрипт загружает оригиналы в рабочую папку и сверяет SHA-256 с [данными об источниках](sources.json). Входящие GLB для гаража находятся в `real/`, изображения Poly Haven — в корне рабочей папки. При изменении файла у автора сверка остановит импорт. Загруженные оригиналы для запуска игры не нужны.

## Сборка

Скрипты обновляют ресурсы в `rally/src` и .blend в `rally/blender/scenes`. Для сохранения в другом каталоге перед запуском укажите переменную окружения `PLAYNE_SCENES`. Перед повторной сборкой сохраните свои ручные правки в отдельных файлах.

```sh
"$BLENDER" -b --factory-startup --disable-autoexec --python-exit-code 1 -P "$TOOLS/garage.py" --
"$BLENDER" -b --factory-startup --disable-autoexec --python-exit-code 1 -P "$TOOLS/thumbnails.py" --
"$BLENDER" -b --factory-startup --disable-autoexec --python-exit-code 1 -P "$TOOLS/harbor.py" --
"$BLENDER" -b --factory-startup --disable-autoexec --python-exit-code 1 -P "$TOOLS/crash.py" -- "$TOOLS/../src" "${PLAYNE_SCENES:-$TOOLS/scenes}/crash.blend"
cd "$TOOLS/.."
npm test
npm run build
```

Скрипты `garage.py` и `thumbnails.py` принимают после `--` список ключей, например `bmw porsche`. Первый скрипт собирает геометрию, задаёт материалы, масштаб, отдельные оси четырёх колёс и элементы обвеса. Второй заново открывает оптимизированные GLB в Blender и проверяет габариты, высоту колёс и структуру. Рендеры для гаража сохраняются в `src/assets/show-*.webp`, контрольные виды сзади остаются в рабочей папке `thumbs/`.

В Blender ось Z направлена вверх, автомобиль едет вдоль +Y. После экспорта glTF ось Y направлена вверх, перед автомобиля смотрит вдоль −Z. Единица длины равна метру. Кузов называется `Body`, оси колёс — `WheelFL`, `WheelFR`, `WheelRL`, `WheelRR`. У части машин есть съёмное крыло `Wing`. Скрипт выравнивает ступицу по распределению вершин шины и центрирует геометрию относительно оси вращения. Суппорты `CaliperFL`, `CaliperFR`, `CaliperRL`, `CaliperRR` у моделей с отдельными тормозами поворачиваются вместе с колёсами, но остаются неподвижными относительно оси.

Для исходного раллийного хэтчбека скрипт `thumbnails.py` принимает ключ `rally`. Он собирает машину из деталей `car.glb` с номером 56 и сохраняет изображение для зимнего гаража.

Скрипт `route.py` задаёт профиль кольца. Скрипт `harbor.py` строит геометрию в Blender и одновременно записывает данные для игры. В `harbor.glb` каждая сетка хранится в одном экземпляре. Игровая расстановка берётся из `city-layout.json`, положения разрушаемых витрин — из `shop-sites.json`. В `loop.json` хранятся точки оси с шагом 2 м, векторы поперечного направления и кривизна. Дорожная разметка, отражения, вода, деформация кузова и движение осколков рассчитываются в браузере.

В «Порту Аврора» вдоль стартовой прямой стоят низкие террасы. На участке с 220 до 420 м у дороги посажены два ряда деревьев. В каталоге есть облегчённые кроны `TreeLow` и `PalmLow`, их браузер подставляет в отдалении. Для кустов используется уменьшенная `TreeLow`. При сборке `harbor.py` берёт из рабочей папки панораму `belfast.hdr` и записывает в ресурсы `lagoon.hdr` размером 1280 × 640. Исходная панорама [Belfast Sunset](https://polyhaven.com/a/belfast_sunset_puresky) хранится локально после загрузки через `fetch_assets.py`. В браузере не нужен доступ к Poly Haven.

## Формула 1

Для этой части нужны установленные зависимости игры, Blender, Python с NumPy и SciPy, Node и Chrome. Достаточно задать переменные из раздела «Подготовка». Загружать модели городских машин для автодромов не нужно.

```sh
cd "$WORK"
npm install --ignore-scripts gltfpack@1.3.0 playwright sharp@0.34.5
python3 -m venv .venv
.venv/bin/python -m pip install numpy scipy
.venv/bin/python "$TOOLS/gp_tracks_routes.py"
"$BLENDER" -b --factory-startup --disable-autoexec --python-exit-code 1 -P "$TOOLS/gp_tracks.py"
"$BLENDER" -b --factory-startup --disable-autoexec --python-exit-code 1 -P "$TOOLS/gp_pit.py"
"$BLENDER" -b --factory-startup --disable-autoexec --python-exit-code 1 -P "$TOOLS/formula26.py"
if test -f "$TOOLS/../../server/gp.ts"; then
  export PLAYNE_GP_PORTRAITS="$TOOLS/../../server/assets/race"
fi
CHROME_CHANNEL=chrome node "$TOOLS/formula26_atlas.mjs" \
  "$WORK/node_modules/playwright/index.mjs" "$WORK/node_modules/sharp/lib/index.js"
"$BLENDER" -b --factory-startup --disable-autoexec --python-exit-code 1 -P "$TOOLS/formula26.py"
```

- `gp_tracks_routes.py` сверяет контрольную сумму [геоданных](../src/assets/gp-tracks-LICENSE.txt) и рассчитывает точки осевой линии. Ему можно передать путь к локальному файлу GeoJSON первым аргументом. В `gp-tracks.blend` есть библиотека объектов и по сцене на каждую трассу. В браузере по тем же данным строится полотно. Координаты зданий и ориентиров задаются в `src/gp/landmarks.json` и `src/gp/venues.js`.
- `gp-pit.blend` содержит механиков, колёса, домкраты, гайковёрты и маячки машины безопасности. Подвижные части бригады, рукоятки домкратов и поворотный светофор экспортируются отдельно. В `src/gp/crew.js` руки следуют за колёсами, инструментами и передними крыльями. Время операций, штрафа и выпуска задают `src/gp/pit.js` и `src/gp/race.js`.
- Первый запуск `formula26.py` создаёт геометрию и развёртки. Скрипт `formula26_atlas.mjs` строит атласы ливрей, изображения для гаража и, если задана `PLAYNE_GP_PORTRAITS`, для карточек вызова. Второй запуск встраивает текстуры в `gp26.blend`. В браузере ливреи собираются из тех же цветов и рисунков. Идентификаторы 11–21 закреплены за командами в порядке из `src/gp/teams.js` и используются в записях заездов.

## Детали кузова

`crash.py` читает уже собранные GLB всех одиннадцати машин и отделяет передние и задние панели по плоскостям из словаря `profile`. Скрипт создаёт усилитель с решёткой и креплениями. Для игры он экспортирует `assets/crash.glb` с 23 узлами и `crash-fit.json` с параметрами срезов. Скрипту не нужна повторная загрузка исходных моделей.

В `scenes/crash.blend` передний и задний бамперы разложены по парам и сгруппированы по моделям. Оригинальные центры записаны в свойстве `game_origin`. Для изменения формы среза обновите `profile` и запустите `crash.py` повторно. Для игры экспорт выполняется до раскладки деталей в сцене.

Для нового автомобиля задайте параметры в `src/motors.js`, `sound/generate.mjs`, `src/suspension.js` и `blender/crash.py`. Добавьте запись в конец `src/vehicles.js`, добавьте размеры осей, длину и игровую массу в `src/tyres.js`, настройте соответствие частей и материалов в `garage.py` и проверьте диапазон поля `vehicle` базы Playne. Индексы существующих машин связаны с повторами. Сохраните авторство и лицензию модели вместе с ресурсами.

## Тени на телефонах

Файл `src/assets/casters.glb` содержит одиннадцать упрощённых кузовов и колесо хэтчбека. `casters.py` использует готовые GLB из `src/assets`, объединяет детали, уменьшает число треугольников и упаковывает сетки в gltfpack. Цветные модели он не перезаписывает. Для подготовки использовались Blender 4.5.9 и gltfpack 1.3.0. Запускайте в отдельном пустом рабочем каталоге, поскольку промежуточный файл создаётся в текущей папке.

```sh
script="$PWD/blender/casters.py"
work="$(mktemp -d)"
cd "$work"
npm install --no-save gltfpack@1.3.0
blender -b --factory-startup --python-exit-code 1 --python "$script"
```
## Карты света и дальние модели

Для обычной сборки игры достаточно ресурсов из `src/assets`. Команды ниже нужны при изменении моделей, освещения, длины трассы или расположения объектов. Их запускают после сборки основных GLB. Для подготовки панорам используется установленный Chrome, управляемый Playwright, и временный сервер Vite на локальном интерфейсе. Отдельно устанавливать Playwright в игре не требуется.

Из каталога `rally` можно запустить подготовку с переменными `WORK` и `BLENDER` из раздела выше. При использовании Python с установленными `bpy` 4.5 и `numpy` вместо вызовов Blender можно запускать файлы напрямую через Python.

```sh
export PATH="$WORK/node_modules/.bin:$PATH"
npm install --prefix "$WORK" --ignore-scripts playwright
export PLAYWRIGHT_MODULE="$WORK/node_modules/playwright/index.mjs"
"$BLENDER" -b --factory-startup --disable-autoexec --python-exit-code 1 -P blender/boulevard.py
"$BLENDER" -b --factory-startup --disable-autoexec --python-exit-code 1 -P blender/rally_lod.py
"$BLENDER" -b --factory-startup --disable-autoexec --python-exit-code 1 -P blender/occlusion.py
node blender/rival-indices.mjs
node blender/bake-probes.mjs Crown Needles Spruce
node blender/bake-probes.mjs
npm test
```

- `boulevard.py` строит деревья и пальмы с двумя уровнями детализации, рендерит атлас листьев в Cycles и сохраняет редактируемую сцену `scenes/boulevard.blend`.
- `rally_lod.py` упрощает пять самых крупных деталей раллийного автомобиля. `rival-indices.mjs` строит индексы для десяти машин GT через MeshoptSimplifier из поставки Three.js. В `rivals.bin` находятся только разности индексов, без копий вершин, материалов и текстур.
- `occlusion.py` измеряет видимость полусферы над вершинами с помощью дерева BVH в Blender. Для тонких двусторонних панелей проверяется обратное направление. В `shade.bin` записана таблица по исходным моделям и примитивам. После переупаковки GLB пересоберите и затенение, и индексы, даже если формы не менялись.
- `bake-probes.mjs Crown Needles Spruce` сохраняет дальние силуэты деревьев. Второй запуск без аргументов проходит по всем 25 трассам. Например, для изменения только порта и Монцы достаточно `node blender/bake-probes.mjs port monza`. Переменная `PROBE_OUTPUT` задаёт каталог для пробной сборки.
- В `light-<ключ>.webp` каждая сфера занимает квадрат 40 × 40. Справа расположен предфильтрованный горизонт для материала асфальта. Цвета кодируются после извлечения квадратного корня из линейной яркости. В браузере не нужно заново рендерить шесть граней куба. Геометрия проекции и шаг задаются в `src/probe-layout.js`. При их изменении пересоберите все панорамы.

Проверки `test/lighting.mjs` сверяют размеры карт со всеми трассами, переход через финиш, разметку вершин и индексов, переключение геометрии и условия для зеркальной камеры.

Сборка `model-pack.mjs` применяет meshoptimizer к готовым моделям. Для сборки нужен пакет из `devDependencies`. В браузере работает декодер на JavaScript, в том числе при запрете WebAssembly на сайте. Проверка `test/model-pack.mjs` распаковывает каждую модель тем же кодом, сравнивает потоки атрибутов побайтно и проверяет порядок обхода треугольников. Геометрию, затенение и дальние индексы всегда готовьте из исходных файлов в `src/assets`.
