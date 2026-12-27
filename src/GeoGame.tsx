import { geoFunnel, startContext, type GeoFunnel } from "./geoFunnel";
import { geoProblemText, geoReason, type GeoReason } from "./geoDiagnostics";
import { openGeoRound, showGeoCamera } from "./geoRound";
import { useGameViewport } from "./useGameViewport";
import { SaveResult } from "./GameResult";
import { RulesDialog } from "./RulesDialog";
import { useGuestTrial } from "./account";
import { GameIntro, GameStartAction } from "./GameIntro";
import { IconButton, ModeChoice, RoundDots } from "./ui";
import { AccountNav, useRankedRun } from "./account";
import { useEffect, useRef, useState } from "react";
import { GameHeader } from "./SiteHeader";
import FooterLinks from "./FooterLinks";
import GeoPreview from "./GeoPreview";
import GeoAbout from "./GeoAbout";
import { GEO_GOALS, reachGoal } from "./analytics";
import {
  geoDailyAction,
  trackDailyAction,
  useDailyImpression,
  useGeoResultAnalytics,
  type GeoResultOrigin,
} from "./geoAnalytics";
import {
  GEO_DAILY_URL,
  geoDailyBoardUrl,
  geoDailyElapsed,
  geoDailyLabel,
  geoDailyTime,
} from "./geoDaily";
import { useGeoDailyStatus } from "./useGeoDailyStatus";
import { GeoResultRank, useGeoResultRank } from "./GeoResultRank";
import "./geo-daily.css";
import {
  distanceKm,
  geoBounds,
  geoDistance,
  geoScore,
  GEO_ROUND_POINTS,
  GEO_MAX_POINTS,
  GEO_TIME_LIMIT_MS,
  geoModeName,
  geoCanMove,
  geoIsLandmarks,
  geoIsTimed,
  geoModeFor,
  validGeoMode,
  geoRemaining,
  geoClock,
  geoPoints,
  type GeoMode,
  readGeoStats,
  saveGeoStats,
  type GeoAnswer,
  type GeoPoint,
} from "./geo";
import { type GeoLocation } from "./geoLocations";
import { onMapsAuthFailure } from "./googleMaps";
import "./geo.css";

type Phase =
  | "welcome"
  | "loading"
  | "guessing"
  | "checking"
  | "reveal"
  | "finished"
  | "error";
function Rules({ landmarks = false }: { landmarks?: boolean }) {
  return (
    <div className="geo-rules-copy">
      <p>
        {landmarks
          ? "Узнай достопримечательность и найди её на карте мира."
          : "Ты в незнакомом месте. Осмотрись и найди его на карте мира."}
      </p>
      <ol>
        <li>
          Вращай панораму мышью или пальцем.{" "}
          {landmarks
            ? "Можно приближать детали. Переходы по улицам отключены."
            : "В режиме «С перемещением» можно идти по улице по стрелкам или нажатием на дорогу."}
        </li>
        <li>
          Открой карту, приблизь нужный участок и поставь точку. До ответа её
          можно передвигать.
        </li>
        <li>Нажми «Ответить». Увидишь правильное место, расстояние и очки.</li>
      </ol>
      <p>
        Пять раундов, до 500 очков. За попадание в пределах 250 метров — 100
        очков. Дальше оценка плавно уменьшается с расстоянием. Выбери режим без
        таймера или три минуты на раунд. Когда время закончится, примем
        последнюю выбранную точку; без точки — ноль очков.
      </p>
      <p>
        {landmarks
          ? "Поставь точку на самой достопримечательности — положение камеры не влияет на очки."
          : "Найди на карте место, откуда начался раунд. Кнопка «На старт» возвращает к начальной панораме и не сбрасывает таймер. Ищи подсказки в языке вывесок, архитектуре, растениях и разметке."}{" "}
        Рекорд сохраняется в этом браузере.
      </p>
    </div>
  );
}

export default function GeoGame() {
  const access = useGuestTrial("geo");
  const ranked = useRankedRun("geo");
  const [mode, setMode] = useState<GeoMode>(() => {
    const value =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("mode")
        : null;
    return validGeoMode(value) ? value : "classic";
  });
  const daily = mode === "daily";
  const dailyStatus = useGeoDailyStatus(daily);
  const [routeDay, setRouteDay] = useState<string>();
  const returnedToResult = useRef(false);
  const resultOrigin = useRef<GeoResultOrigin>("played");
  useEffect(() => {
    if (!daily && access.resume && access.trial?.mode)
      chooseMode(access.trial.mode);
  }, [daily, access.resume, access.trial?.mode]);
  const modeRef = useRef<GeoMode>(mode);
  const [deadline, setDeadline] = useState<number | null>(null);
  const deadlineRef = useRef<number | null>(null);
  const [remaining, setRemaining] = useState(GEO_TIME_LIMIT_MS / 1000);
  const timeoutAction = useRef<() => void>(() => {});
  const [phase, setPhaseState] = useState<Phase>("welcome");
  const dailyHeading = useDailyImpression("daily_intro", dailyStatus, daily && phase === "welcome");
  const phaseRef = useRef<Phase>("welcome");
  const setPhase = (value: Phase) => {
    phaseRef.current = value;
    setPhaseState(value);
  };
  const [stats, setStats] = useState(() => readGeoStats(mode));
  const statsRef = useRef(stats);
  const [round, setRound] = useState(0);
  const rounds = useRef<GeoLocation[]>([]);
  const registeredPanoramas = useRef<Record<number, string>>({});
  const [answers, setAnswers] = useState<GeoAnswer[]>([]);
  const answersRef = useRef<GeoAnswer[]>([]);
  const [guess, setGuess] = useState<GeoPoint | null>(null);
  const guessRef = useRef<GeoPoint | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [error, setError] = useState("");
  const playRegion = useRef<HTMLElement>(null);
  useGameViewport(
    playRegion,
    phase === "guessing" || phase === "reveal" ? `${phase}:${round}` : null,
    phase === "reveal" ? ".geo-round-result > .primary" : undefined,
  );
  const panoNode = useRef<HTMLDivElement>(null),
    mapNode = useRef<HTMLDivElement>(null);
  const panorama = useRef<google.maps.StreetViewPanorama | null>(null);
  const map = useRef<google.maps.Map | null>(null);
  const guessMarker = useRef<google.maps.Marker | null>(null),
    actualMarker = useRef<google.maps.Marker | null>(null);
  const line = useRef<google.maps.Polyline | null>(null);
  const actual = useRef<GeoPoint | null>(null);
  const activePlace = useRef<GeoLocation | null>(null);
  const allowedPano = useRef("");
  const startHeading = useRef(0);
  const busy = useRef(false),
    operation = useRef(0);
  const loadController = useRef<AbortController | null>(null);
  const run = useRef<{ id: string; challenge: boolean; resumed: boolean } | null>(null);
  const journey = useRef<GeoFunnel | null>(null);
  const recoveredContext = useRef(false);
  const [failure, setFailure] = useState<GeoReason | null>(null);
  const [retrying, setRetrying] = useState(false);
  const player = access.user ? "account" : "guest";
  const starting = useRef(false);
  useEffect(() => {
    const leaveStart = (event: PageTransitionEvent) => {
      if (starting.current && !event.persisted)
        reachGoal(GEO_GOALS.roundExit, { ...startContext(modeRef.current, player), stage: "start" });
    };
    window.addEventListener("pagehide", leaveStart);
    return () => window.removeEventListener("pagehide", leaveStart);
  }, [player]);
  const rules = useRef<HTMLDialogElement>(null),
    result = useRef<HTMLElement>(null);
  const mapExpand = useRef<HTMLButtonElement>(null),
    mapClose = useRef<HTMLButtonElement>(null),
    mapToggle = useRef<HTMLButtonElement>(null);
  const total =
    Math.round(answers.reduce((sum, answer) => sum + answer.score, 0) * 10) /
    10;
  const routeElapsed = daily && phase === "finished" ? geoDailyElapsed(answers) : null;
  const rankReady =
    !access.loading &&
    (access.user
      ? ranked.state.status === "saved"
      : ranked.state.status === "complete" || ranked.state.status === "save-error");
  const rank = useGeoResultRank(
    rankReady ? ranked.state.id : undefined,
    access.user?.id,
  );
  const resultAnalytics = useGeoResultAnalytics({
    runId: phase === "finished" ? ranked.state.id : undefined,
    mode,
    player: access.loading ? undefined : access.user ? "account" : "guest",
    origin: resultOrigin.current,
    score: total,
    projected: rank?.projected,
    saved: ranked.state.status === "saved",
  });
  const answer = answers[round];

  function choosePoint(point: GeoPoint, source = "map") {
    if (phaseRef.current !== "guessing" || !map.current) return;
    if (
      geoIsTimed(modeRef.current) &&
      deadlineRef.current !== null &&
      Date.now() >= deadlineRef.current
    ) {
      void submit(true);
      return;
    }
    journey.current?.step("map", { source });
    journey.current?.step("pin", { source });
    if (geoIsTimed(modeRef.current)) ranked.geoPin(round, point);
    guessRef.current = point;
    setGuess(point);
    setError("");
    guessMarker.current?.setPosition(point);
    guessMarker.current?.setMap(map.current);
  }
  // Google keeps the click listener for the life of the map, across rounds.
  const pointAction = useRef(choosePoint);
  pointAction.current = choosePoint;
  timeoutAction.current = () => void submit(true);
  useEffect(() => {
    if (phase !== "guessing" || !geoIsTimed(mode) || deadline === null) return;
    const tick = () => {
      const left = geoRemaining(deadline);
      setRemaining(left);
      if (left === 0 && phaseRef.current === "guessing")
        timeoutAction.current();
    };
    tick();
    const timer = window.setInterval(tick, 200);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [phase, mode, deadline]);
  function chooseMode(value: GeoMode) {
    setMode(value);
    modeRef.current = value;
    const stored = readGeoStats(value);
    statsRef.current = stored;
    setStats(stored);
  }
  useEffect(
    () =>
      onMapsAuthFailure(() => {
        if (phaseRef.current !== "loading" && phaseRef.current !== "guessing") return;
        operation.current++;
        loadController.current?.abort();
        busy.current = false;
        journey.current?.issue("failed", "sdk_auth", "sdk");
        setFailure("sdk_auth");
        setError(geoProblemText("sdk_auth"));
        setPhase("error");
      }),
    [],
  );
  useEffect(() => {
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (
          !panorama.current ||
          !panoNode.current?.clientWidth ||
          !panoNode.current.clientHeight
        )
          return;
        google.maps.event.trigger(panorama.current, "resize");
        if (!Number.isFinite(panorama.current.getZoom()))
          panorama.current.setZoom(activePlace.current?.zoom ?? 0);
      });
    });
    if (panoNode.current) observer.observe(panoNode.current);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  useEffect(() => {
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const view = map.current;
        if (
          !view ||
          !mapNode.current?.clientWidth ||
          !mapNode.current.clientHeight
        )
          return;
        const center = view.getCenter();
        google.maps.event.trigger(view, "resize");
        const revealed = answersRef.current[round];
        if (
          phaseRef.current === "reveal" &&
          revealed?.guess &&
          revealed.distance !== null &&
          revealed.distance >= 0.01
        )
          view.fitBounds(geoBounds(revealed.guess, revealed.actual), 55);
        else if (center) view.setCenter(center);
      });
    });
    if (mapNode.current) observer.observe(mapNode.current);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [round]);
  function closeMap() {
    setMapOpen(false);
    const control = window.matchMedia(
      "(max-width: 750px), (max-width: 1000px) and (max-height: 520px)",
    ).matches
      ? mapToggle.current
      : mapExpand.current;
    control?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!mapOpen || phase !== "guessing") return;
    const frame = requestAnimationFrame(() => {
      const control = window.matchMedia(
        "(max-width: 750px), (max-width: 1000px) and (max-height: 520px)",
      ).matches
        ? mapClose.current
        : mapExpand.current;
      control?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [mapOpen, phase]);
  useEffect(() => {
    if (phase === "reveal" || phase === "finished" || phase === "error")
      result.current?.focus({ preventScroll: true });
  }, [phase]);
  useEffect(
    () => () => {
      operation.current++;
      loadController.current?.abort();
      journey.current?.finish();
      if (panorama.current)
        google.maps.event.clearInstanceListeners(panorama.current);
      if (map.current) google.maps.event.clearInstanceListeners(map.current);
    },
    [],
  );

  function ensureMap() {
    if (map.current && guessMarker.current && actualMarker.current) return;
    map.current = new google.maps.Map(mapNode.current!, {
      center: { lat: 20, lng: 0 },
      zoom: 2,
      minZoom: 1,
      maxZoom: 18,
      streetViewControl: false,
      zoomControl: true,
      cameraControl: false,
      mapTypeControl: false,
      fullscreenControl: false,
      clickableIcons: false,
      gestureHandling: "greedy",
    });
    map.current.addListener("click", (event: google.maps.MapMouseEvent) => {
      if (event.latLng) pointAction.current(event.latLng.toJSON());
    });
    setupMarkers();
  }
  function ensureViews(reset: boolean) {
    ensureMap();
    map.current!.setCenter({ lat: 20, lng: 0 });
    map.current!.setZoom(2);
    if (panorama.current && !reset) return;
    if (panorama.current) {
      google.maps.event.clearInstanceListeners(panorama.current);
      panorama.current.setVisible(false);
      panorama.current = null;
    }
    allowedPano.current = "";
    const surface = document.createElement("div");
    surface.style.height = "100%";
    panoNode.current!.replaceChildren(surface);
    panorama.current = new google.maps.StreetViewPanorama(surface, {
      visible: true,
      pov: { heading: 0, pitch: 0 },
      zoom: 0,
      addressControl: false,
      linksControl: false,
      clickToGo: false,
      showRoadLabels: false,
      enableCloseButton: false,
      fullscreenControl: true,
      zoomControl: true,
      zoomControlOptions: { position: google.maps.ControlPosition.LEFT_BOTTOM },
      panControlOptions: { position: google.maps.ControlPosition.LEFT_BOTTOM },
      motionTracking: false,
      motionTrackingControl: false,
    });
    panorama.current.addListener("pano_changed", () => {
      const view = panorama.current;
      if (
        view &&
        allowedPano.current &&
        view.getPano() !== allowedPano.current &&
        (!geoCanMove(modeRef.current) || phaseRef.current !== "guessing")
      )
        view.setPano(allowedPano.current);
    });
    panorama.current.addListener("zoom_changed", () => {
      const view = panorama.current;
      if (view && !Number.isFinite(view.getZoom())) view.setZoom(0);
    });
  }
  function setupMarkers() {
    guessMarker.current = new google.maps.Marker({
      title: "Твой ответ",
      icon: {
        path: google.maps.SymbolPath.CIRCLE,
        scale: 9,
        fillColor: "#a188e3",
        fillOpacity: 1,
        strokeColor: "#ffffff",
        strokeWeight: 3,
      },
      zIndex: 2,
    });
    actualMarker.current = new google.maps.Marker({
      title: "Правильное место",
      icon: {
        path: google.maps.SymbolPath.CIRCLE,
        scale: 7,
        fillColor: "#147b69",
        fillOpacity: 1,
        strokeColor: "#ffffff",
        strokeWeight: 3,
      },
      zIndex: 3,
    });
  }
  async function loadRound(index: number, retry?: "manual" | "online" | "blank" | "context") {
    const current = run.current;
    if (busy.current || !current) return;
    busy.current = true;
    const token = ++operation.current;
    loadController.current?.abort();
    const controller = new AbortController();
    loadController.current = controller;
    const mode = modeRef.current;
    if (!retry || retry === "manual") recoveredContext.current = false;
    if (!retry || !journey.current) {
      journey.current?.finish(true);
      journey.current = geoFunnel(current.id, index, mode, player, current.resumed);
    } else if (retry === "online") {
      journey.current.issue("auto", "offline");
    } else if (retry === "blank") {
      journey.current.issue("manual", "manual_reload", "paint");
    } else if (retry === "context") {
      journey.current.issue("auto", "render_lost", "paint");
    } else {
      journey.current.manual();
    }
    const trace = journey.current;
    const keepPin = retry && guessRef.current;
    setRetrying(!!retry);
    setFailure(null);
    setPhase("loading");
    setMapOpen(false);
    if (!keepPin) {
      setGuess(null);
      guessRef.current = null;
    }
    setError("");
    setRound(index);
    deadlineRef.current = null;
    setDeadline(null);
    setRemaining(GEO_TIME_LIMIT_MS / 1000);
    try {
      panorama.current?.setOptions({ linksControl: false, clickToGo: false });
      guessMarker.current?.setMap(null);
      actualMarker.current?.setMap(null);
      line.current?.setMap(null);
      const ready = await openGeoRound({
        index, mode, challenge: current.challenge, places: rounds.current,
        registered: registeredPanoramas.current, signal: controller.signal, trace, ranked,
        retrying: () => setRetrying(true),
        prepare(reset) {
          ensureViews(reset || !!retry);
        },
        display(camera, onPaint) {
          allowedPano.current = camera.pano;
          return showGeoCamera(panorama.current!, panoNode.current!, camera, controller.signal, onPaint);
        },
      });
      if (token !== operation.current) return;
      startHeading.current = ready.heading;
      actual.current = ready.actual;
      activePlace.current = ready.place;
      if (ready.deadline !== null) {
        deadlineRef.current = ready.deadline;
        setDeadline(ready.deadline);
        setRemaining(geoRemaining(ready.deadline));
      }
      if (keepPin) {
        guessMarker.current?.setPosition(keepPin);
        guessMarker.current?.setMap(map.current);
      }
      panorama.current!.setOptions({ linksControl: geoCanMove(mode), clickToGo: geoCanMove(mode) });
      setPhase("guessing");
      trace.step("ready");
    } catch (e) {
      if (token !== operation.current || controller.signal.aborted) return;
      const reason = geoReason(e);
      trace.issue("failed", reason);
      setFailure(reason);
      setError(geoProblemText(reason));
      setPhase("error");
    } finally {
      if (token === operation.current) busy.current = false;
    }
  }
  useEffect(() => {
    if (phase !== "error" || failure !== "offline") return;
    const resume = () => {
      if (phaseRef.current === "error") void loadRound(round, "online");
    };
    if (navigator.onLine) { resume(); return; }
    window.addEventListener("online", resume);
    return () => window.removeEventListener("online", resume);
  }, [failure, phase, round]);

  useEffect(() => {
    const node = panoNode.current;
    if (phase !== "guessing" || !node) return;
    // Mobile browsers can discard the WebGL context of an already open view.
    // Rebuild it once, retaining the registered camera, deadline and guess.
    function lost() {
      if (phaseRef.current !== "guessing") return;
      if (!recoveredContext.current) {
        recoveredContext.current = true;
        void loadRound(round, "context");
        return;
      }
      journey.current?.issue("failed", "render_lost", "paint");
      setFailure("render_lost");
      setError(geoProblemText("render_lost"));
      setPhase("error");
    }
    node.addEventListener("webglcontextlost", lost, true);
    return () => node.removeEventListener("webglcontextlost", lost, true);
  }, [phase, round]);

  function noteMap(source: string) {
    if (phaseRef.current === "guessing") journey.current?.step("map", { source });
  }
  function noteLook() {
    if (phaseRef.current === "guessing") journey.current?.step("look");
  }
  async function start(replay = false) {
    if (busy.current) return;
    if (ranked.state.status === "loading") return;
    busy.current = true;
    modeRef.current = mode;
    const token = ++operation.current;
    const intent = replay ? "replay" : daily ? geoDailyAction(dailyStatus?.attempt) : access.resume ? "resume" : "start";
    const params = { ...startContext(mode, player), intent };
    starting.current = intent !== "open_result";
    if (starting.current) reachGoal(GEO_GOALS.startClick, params);
    const online = await ranked.begin(mode);
    starting.current = false;
    if (token !== operation.current) return;
    busy.current = false;
    if (!online) {
      if (ranked.beginIssue)
        reachGoal(GEO_GOALS.loadError, { ...params, stage: "start", reason: geoReason(ranked.beginIssue) });
      setError(
        "Не удалось загрузить партию. Проверь соединение и попробуй ещё раз.",
      );
      return;
    }
    const resumedMode = online.mode ?? mode;
    chooseMode(resumedMode);
    modeRef.current = resumedMode;
    setRouteDay(online.challenge.day);
    rounds.current = online.challenge.places;
    registeredPanoramas.current = online.challenge.panoramaIds ?? {};
    const recovered: GeoAnswer[] = (online.answers ?? []).map((a, i) => ({
      ...a,
      location: rounds.current[i],
    }));
    answersRef.current = recovered;
    setAnswers(recovered);
    resultOrigin.current = "played";
    if (resumedMode === "daily" && online.completed) {
      resultOrigin.current = "reopened";
      setPhase("finished");
      return;
    }
    const resumed = recovered.length > 0 || Object.keys(registeredPanoramas.current).length > 0 || intent === "resume";
    run.current = { id: online.id, challenge: params.challenge || !!online.challenge.comparison, resumed };
    reachGoal(replay ? GEO_GOALS.gameRestart : GEO_GOALS.gameStart, {
      ...startContext(resumedMode, player), resumed,
      ...(resumedMode === "daily" && online.challenge.day
        ? { route_day: online.challenge.day }
        : {}),
    });
    void loadRound(answersRef.current.length);
  }
  useEffect(() => {
    if (!access.ready || phase !== "welcome" || returnedToResult.current) return;
    const saved = new URLSearchParams(window.location.search).get("saved");
    if (!saved || !/^[0-9a-f-]{36}$/i.test(saved)) return;
    returnedToResult.current = true;
    const token = ++operation.current;
    void ranked.resume(saved).then((run) => {
      if (
        token !== operation.current ||
        !run?.completed ||
        !validGeoMode(run.mode)
      ) return;
      chooseMode(run.mode);
      setRouteDay(run.challenge.day);
      rounds.current = run.challenge.places;
      const recovered = (run.answers ?? []).map((answer, index) => ({
        ...answer,
        location: rounds.current[index],
      }));
      answersRef.current = recovered;
      setAnswers(recovered);
      resultOrigin.current = "restored";
      setPhase("finished");
    });
  }, [access.ready, phase]);
  async function submit(expired = false) {
    if (phaseRef.current !== "guessing") return;
    const timedOut =
      geoIsTimed(modeRef.current) &&
      (expired ||
        (deadlineRef.current !== null && Date.now() >= deadlineRef.current));
    if (!guessRef.current && !timedOut) {
      setMapOpen(true);
      mapNode.current?.scrollIntoView({
        block: "nearest",
        behavior: "instant",
      });
      setError("Сначала поставь точку на карте.");
      return;
    }
    if (!actual.current || !activePlace.current) return;
    const token = operation.current;
    const selected = guessRef.current;
    const place = activePlace.current;
    const correct = actual.current;
    setPhase("checking");
    journey.current?.step("submit", { timed_out: timedOut, has_pin: !!selected });
    panorama.current?.setOptions({ linksControl: false, clickToGo: false });
    if (timedOut) rules.current?.close();
    const verified = await ranked.geoAnswer(round, selected, timedOut);
    if (token !== operation.current) return;
    if (!verified) journey.current?.issue("pending", navigator.onLine === false ? "offline" : "pending", "submit");
    if (!verified && modeRef.current === "daily") {
      setPhase("guessing");
      setError("Не удалось подтвердить ответ. Проверь соединение и нажми «Ответить» ещё раз.");
      return;
    }
    const distance = selected ? distanceKm(selected, correct) : null;
    const result: GeoAnswer = {
      location: place,
      guess: selected,
      actual: correct,
      distance,
      score: distance === null ? 0 : geoScore(distance),
      timedOut,
      ...verified,
    };
    answersRef.current = [...answersRef.current, result];
    setAnswers(answersRef.current);
    setPhase("reveal");
    journey.current?.step("result");
    setMapOpen(true);
    setError("");
    actualMarker.current!.setPosition(result.actual);
    actualMarker.current!.setMap(map.current);
    if (result.guess) {
      guessMarker.current!.setPosition(result.guess);
      guessMarker.current!.setMap(map.current);
      line.current = new google.maps.Polyline({
        map: map.current,
        path: [result.guess, result.actual],
        geodesic: false,
        strokeColor: "#a188e3",
        strokeWeight: 3,
        strokeOpacity: 0.8,
      });
      if (result.distance !== null && result.distance < 0.01) {
        map.current!.setCenter(result.actual);
        map.current!.setZoom(15);
      } else map.current!.fitBounds(geoBounds(result.guess, result.actual), 55);
    } else {
      guessMarker.current?.setMap(null);
      map.current!.setCenter(result.actual);
      map.current!.setZoom(12);
    }
    reachGoal(GEO_GOALS.roundComplete, {
      ...startContext(modeRef.current, player),
      confirmed: !!verified,
      round: round + 1,
      score: result.score,
      distance_km: result.distance === null ? -1 : Math.round(result.distance),
      timed_out: !!result.timedOut,
      country: result.location.countryCode,
    });
    if (result.score === GEO_ROUND_POINTS)
      reachGoal(GEO_GOALS.perfectRound, { round: round + 1 });
    if (answersRef.current.length === 5) {
      journey.current?.finish();
      journey.current = null;
      const score =
        Math.round(
          answersRef.current.reduce((sum, item) => sum + item.score, 0) * 10,
        ) / 10;
      const nextStats = {
        best: Math.max(statsRef.current.best, score),
        played: statsRef.current.played + 1,
        recent: [
          ...statsRef.current.recent,
          ...answersRef.current.map((item) => item.location.id),
        ].slice(-30),
      };
      statsRef.current = nextStats;
      setStats(nextStats);
      saveGeoStats(nextStats, modeRef.current);
      reachGoal(GEO_GOALS.gameComplete, {
        score,
        mode: modeRef.current,
        ...(modeRef.current === "daily" && routeDay ? { route_day: routeDay } : {}),
      });
    }
  }
  function next() {
    if (phaseRef.current !== "reveal") return;
    if (round === 4) setPhase("finished");
    else void loadRound(round + 1);
  }
  const active = phase !== "welcome" && phase !== "finished";
  const welcomeAction = (
    <GameStartAction
      game="geo"
      onStart={() => void start()}
      loading={ranked.state.status === "loading"}
      error={error || undefined}
      caption="Бесплатно. У каждого режима свой рейтинг."
    />
  );
  return (
    <div className={`app geo-app ${active ? "geo-playing" : ""}`}>
      <a className="skip-link" href="#geo-main">
        Перейти к игре
      </a>
      <GameHeader>
        {active && (
          <button
            className="help-button geo-playing-help"
            aria-label="Как играть"
            onClick={() => {
              rules.current?.showModal();
              reachGoal(GEO_GOALS.rulesOpen);
            }}
          >
            <span className="question" aria-hidden="true">
              ?
            </span>
          </button>
        )}
      </GameHeader>
      <main
        id="geo-main"
        ref={playRegion}
        className={`geo-main${phase === "welcome" ? " game-start-main" : ""}`}
      >
        {active && <h1 className="sr-only">Где я?</h1>}
        {phase === "welcome" ? (
          <GameIntro
            title={daily ? "Маршрут дня" : "Где я"}
            punctuation={daily ? "." : "?"}
            eyebrow={daily ? "ГДЕ Я?" : geoIsLandmarks(mode) ? "ЗНАМЕНИТЫЕ МЕСТА" : "УГАДАЙ МЕСТО"}
            description={daily ? "Узнай пять достопримечательностей и отметь их на карте." : geoIsLandmarks(mode)
              ? "Узнай достопримечательность по панораме и найди её на карте."
              : "Угадай место по панораме и отметь его на карте."}
            record={daily ? undefined : {
              game: "geo", mode,
              value: stats.best,
              max: 500,
              modeLabel: "В этом режиме",
              hint: geoModeName(mode) + ". Лучший результат за всё время",
            }}
            onRules={() => {
              rules.current?.showModal();
              reachGoal(GEO_GOALS.rulesOpen);
            }}
          />
        ) : phase !== "finished" && (
          <div className="geo-heading">
            <div>
              <p className="eyebrow">УГАДАЙ МЕСТО</p>
              <h1>
                Где я<span className="brand-dot">?</span>
              </h1>
            </div>
            <button
              className="help-button"
              onClick={() => {
                rules.current?.showModal();
                reachGoal(GEO_GOALS.rulesOpen);
              }}
            >
              Как играть{" "}
              <span className="question" aria-hidden="true">
                ?
              </span>
            </button>
          </div>
        )}
        {phase === "welcome" && daily && (
          <section className="geo-welcome game-welcome">
            <div className="geo-welcome-copy game-welcome-copy">
              <p className="eyebrow">
                {dailyStatus ? geoDailyLabel(dailyStatus.day) + " · " : ""}
                5 МЕСТ · 500 ОЧКОВ
              </p>
              <h2 ref={dailyHeading}>Один маршрут для всех.</h2>
              <p>Одна попытка без входа. Новый маршрут в полночь по Москве.</p>
              {dailyStatus?.speedScoring && (
                <p>Чем ближе точка и быстрее ответ, тем больше очков. Скорость влияет на 10% очков.</p>
              )}
              <div className="daily-geo-actions daily-geo-entry">
                <button
                  className="primary"
                  disabled={ranked.state.status === "loading"}
                  onClick={() => {
                    trackDailyAction("daily_intro", geoDailyAction(dailyStatus?.attempt), dailyStatus?.day);
                    void start();
                  }}
                >
                  {dailyStatus?.attempt?.completed ? "Мой результат"
                    : dailyStatus?.attempt ? "Продолжить маршрут" : "Начать маршрут"}{" "}
                  <span aria-hidden="true">→</span>
                </button>
                <a
                  className="daily-geo-ranking"
                  href={geoDailyBoardUrl(dailyStatus?.day)}
                  onClick={() => trackDailyAction("daily_intro", "leaderboard", dailyStatus?.day)}
                >
                  Рейтинг дня
                </a>
              </div>
              {error && <p role="alert">{error}</p>}
              <a
                className="daily-geo-ranking"
                href="/geo/"
                onClick={() => trackDailyAction("daily_intro", "other_modes", dailyStatus?.day)}
              >
                Другие режимы «Где я?»
              </a>
            </div>
            <div className="geo-welcome-art game-welcome-art"><GeoPreview /></div>
          </section>
        )}
        {phase === "welcome" && !daily && (
          <section className="geo-welcome game-welcome">
            <div className="geo-welcome-copy game-welcome-copy">
              <p className="eyebrow">ПЯТЬ РАУНДОВ · 500 ОЧКОВ</p>
              <h2>
                {geoIsLandmarks(mode)
                  ? "Узнай и найди на карте."
                  : "Найди место на карте."}
              </h2>
              <p>
                {geoIsLandmarks(mode)
                  ? "Храмы, памятники и необычные места со всего мира. Найди на карте достопримечательность, которую видишь на панораме."
                  : "Осмотрись и отметь место на карте. Чем ближе точка, тем больше очков."}
              </p>
              {access.blocked && welcomeAction}
              {!access.blocked && (
                <div
                  className="geo-welcome-setup"
                >
                  <ModeChoice
                    className="geo-mode-choice geo-collection-choice"
                    legend="Места"
                    value={geoIsLandmarks(mode) ? "landmarks" : "world"}
                    disabled={
                      ranked.state.status === "loading" ||
                      access.resume ||
                      access.blocked
                    }
                    onChange={(collection) =>
                      chooseMode(
                        geoModeFor(
                          geoCanMove(mode),
                          geoIsTimed(mode),
                          collection === "landmarks",
                        ),
                      )
                    }
                    options={[
                      {
                        value: "world",
                        label: "Весь мир",
                        description: "Города, дороги и пейзажи",
                      },
                      {
                        value: "landmarks",
                        label: "Достопримечательности",
                        description:
                          "Узнай памятники, храмы и чудеса природы",
                      },
                    ]}
                  />
                  <details className="game-details geo-settings">
                    <summary>
                      Настроить игру
                      <span className="geo-settings-summary">{geoModeName(mode)}</span>
                    </summary>
                    {!geoIsLandmarks(mode) && (
                      <ModeChoice
                        className="geo-mode-choice"
                        legend="Перемещение"
                        value={geoCanMove(mode) ? "moving" : "stationary"}
                        disabled={
                          ranked.state.status === "loading" ||
                          access.resume ||
                          access.blocked
                        }
                        onChange={(movement) =>
                          chooseMode(
                            geoModeFor(movement === "moving", geoIsTimed(mode)),
                          )
                        }
                        options={[
                          {
                            value: "stationary",
                            label: "Без перемещения",
                            description: "Осмотрись из одной точки",
                          },
                          {
                            value: "moving",
                            label: "С перемещением",
                            description: "Пройди по улице и найди подсказки",
                          },
                        ]}
                      />
                    )}
                    <ModeChoice
                      className="geo-mode-choice"
                      legend="Время"
                      value={geoIsTimed(mode) ? "timed" : "untimed"}
                      disabled={
                        ranked.state.status === "loading" ||
                        access.resume ||
                        access.blocked
                      }
                      onChange={(time) =>
                        chooseMode(
                          geoModeFor(
                            geoCanMove(mode),
                            time === "timed",
                            geoIsLandmarks(mode),
                          ),
                        )
                      }
                      options={[
                        {
                          value: "untimed",
                          label: "Без таймера",
                          description: "Осматривайся в своём темпе",
                        },
                        {
                          value: "timed",
                          label: "На время",
                          description: "3 минуты на каждый раунд",
                        },
                      ]}
                    />
                  </details>
                  {welcomeAction}
                </div>
              )}
              <a
                className="daily-geo-ranking daily-geo-entry"
                href={GEO_DAILY_URL}
                onClick={() => trackDailyAction("geo_intro", "open_route")}
              >
                Маршрут дня →
              </a>
            </div>
            <div className="geo-welcome-art game-welcome-art">
              <GeoPreview />
              <span>
                {geoIsLandmarks(mode)
                  ? "Памятники, храмы и чудеса природы."
                  : "Города, побережья, горы и дороги."}
              </span>
            </div>
          </section>
        )}
        {active && (
          <div className="geo-status">
            <div className="geo-status-round">
              <span className="eyebrow">РАУНД {round + 1} ИЗ 5</span>
              <RoundDots
                current={round}
                completed={answers.length}
                className="geo-dots"
              />
            </div>
            <div className="geo-status-meta">
              <span className="geo-mode-label">{geoModeName(mode)}</span>
              {geoIsTimed(mode) && (
                <span
                  className={`geo-timer ${remaining <= 15 ? "geo-timer-urgent" : ""}`}
                  role="timer"
                  aria-label={`Осталось ${remaining} секунд`}
                  aria-live="off"
                >
                  {geoClock(remaining)}
                </span>
              )}
              <span
                className="geo-score"
                aria-label={`Очки: ${geoPoints(total)} из 500`}
              >
                <span className="geo-score-label">Очки</span>
                <strong>{geoPoints(total)}</strong>
                <span className="geo-score-max">/ 500</span>
              </span>
            </div>
          </div>
        )}
        <div
          className={`geo-stage ${active ? "" : "geo-stage-hidden"} ${mapOpen ? "geo-map-open" : ""} ${phase === "reveal" ? "geo-revealed" : ""}`}
          inert={!active}
        >
          <div
            className="geo-panorama"
            ref={panoNode}
            onPointerDownCapture={noteLook}
            onWheelCapture={noteLook}
            onKeyDownCapture={noteLook}
            inert={
              mapOpen ||
              phase === "loading" ||
              phase === "error" ||
              phase === "checking"
            }
            aria-label="Панорама: осмотрись и угадай место"
          />
          {phase === "guessing" && geoCanMove(mode) && (
            <button
              className="geo-return-start"
              onClick={() => {
                const view = panorama.current;
                if (!view || !allowedPano.current) return;
                view.setPano(allowedPano.current);
                view.setPov({
                  heading: startHeading.current,
                  pitch: activePlace.current?.pitch ?? 0,
                });
                view.setZoom(activePlace.current?.zoom ?? 0);
              }}
              aria-label="На старт — вернуться к начальной панораме"
            >
              ↶ На старт
            </button>
          )}
          <section
            className="geo-map-panel"
            onKeyDown={(event) => {
              if (event.key === "Escape" && mapOpen && phase === "guessing") {
                event.stopPropagation();
                closeMap();
              }
            }}
            inert={
              phase === "loading" || phase === "error" || phase === "checking"
            }
            aria-label="Карта для ответа"
          >
            <div className="geo-map-heading ui-panel-toolbar">
              <h2>
                {phase === "reveal"
                  ? answer?.guess
                    ? "Сравни точки"
                    : "Правильное место"
                  : "Где это?"}
              </h2>
              {phase !== "reveal" && (
                <button
                  ref={mapExpand}
                  className="geo-map-expand"
                  aria-label={mapOpen ? "Уменьшить карту" : "Увеличить карту"}
                  aria-expanded={mapOpen}
                  aria-controls="geo-answer-map"
                  onClick={() => { noteMap("expand"); setMapOpen(!mapOpen); }}
                >
                  {mapOpen ? "Уменьшить" : "Увеличить"}
                </button>
              )}
              {phase !== "reveal" && (
                <IconButton
                  ref={mapClose}
                  className="geo-map-close"
                  aria-label="Вернуться к панораме"
                  onClick={closeMap}
                >
                  ×
                </IconButton>
              )}
            </div>
            <div className="geo-map" id="geo-answer-map" ref={mapNode}
              onPointerDownCapture={() => noteMap("map")}
              onKeyDownCapture={() => noteMap("keyboard")}
              onWheelCapture={() => noteMap("zoom")} />
            <div className="geo-map-tools">
              {phase === "reveal" ? (
                <div className="geo-legend">
                  {answer?.guess && (
                    <span>
                      <i className="guess" /> Твой ответ
                    </span>
                  )}
                  <span>
                    <i className="actual" /> Правильное место
                  </span>
                </div>
              ) : (
                <>
                  <span className="geo-map-hint" id="geo-point-hint">
                    {guess
                      ? "Точку можно передвинуть"
                      : "Нажми на нужное место"}
                  </span>
                  <button
                    disabled={phase !== "guessing"}
                    onClick={() => {
                      const center = map.current?.getCenter();
                      if (center) choosePoint(center.toJSON(), "center");
                    }}
                  >
                    Выбрать центр карты
                  </button>
                  {error && (
                    <span className="geo-inline-error" role="status">
                      {error}
                    </span>
                  )}
                  <button
                    className="primary geo-map-answer"
                    disabled={phase !== "guessing" || !guess}
                    aria-describedby="geo-point-hint"
                    onClick={() => void submit()}
                  >
                    {guess ? "Ответить" : "Выбери точку на карте"} <span aria-hidden="true">→</span>
                  </button>
                </>
              )}
            </div>
          </section>
          {phase === "guessing" && (
            <button
              ref={mapToggle}
              className="geo-map-toggle"
              aria-expanded={mapOpen}
              aria-controls="geo-answer-map"
              onClick={() => {
                if (mapOpen) closeMap();
                else { noteMap("open"); setMapOpen(true); }
              }}
            >
              {mapOpen ? "Панорама" : guess ? "Карта · точка выбрана" : "Карта"}
            </button>
          )}
          {(phase === "loading" || phase === "checking") && (
            <div className="geo-loading" role="status">
              <span className="geo-loader" aria-hidden="true" />
              <strong>
                {phase === "checking"
                  ? "Проверяем ответ…"
                  : retrying ? "Открываем ещё раз…" : "Открываем новое место…"}
              </strong>
              <span>
                {phase === "checking"
                  ? "Сейчас покажем место и очки."
                  : retrying ? "Продолжаем тот же раунд."
                  : (geoIsTimed(mode) || daily) && !registeredPanoramas.current[round]
                    ? "Сначала загрузим панораму, потом начнём отсчёт."
                    : "Загружаем панораму и карту."}
              </span>
            </div>
          )}
          {phase === "error" && (
            <section className="geo-error" ref={result} tabIndex={-1}>
              <h2>Не получилось открыть место</h2>
              <p>{error}</p>
              {failure && ["expired", "conflict", "access", "sdk_auth"].includes(failure) ?
                <button className="primary" onClick={() => window.location.reload()}>Обновить страницу</button> :
                <button className="primary" onClick={() => void loadRound(round, "manual")}>
                  Попробовать ещё раз
                </button>}
            </section>
          )}
        </div>
        {phase === "reveal" && answer && (
          <section
            className="geo-result"
            ref={result}
            tabIndex={-1}
            aria-live="polite"
          >
            <div>
              <p className="eyebrow">{answer.location.country}</p>
              <h2>{answer.location.name}</h2>
              {answer.location.note && (
                <p className="geo-location-description">{answer.location.note}</p>
              )}
            </div>
            <div className="geo-round-result">
              {answer.timedOut && (
                <span className="geo-timeout-note" role="status">
                  Время вышло
                  {answer.guess ? " — принят последний ответ" : " — 0 очков"}
                </span>
              )}
              <strong>
                {geoPoints(answer.score)}
                <span> / 100</span>
              </strong>
              <span>
                {answer.distance === null ? (
                  "Точка не выбрана"
                ) : (
                  <>
                    До правильного места — <b>{geoDistance(answer.distance)}</b>
                  </>
                )}
              </span>
              {answer.elapsedMs !== undefined && (
                <span>Время ответа — <b>{geoDailyTime(answer.elapsedMs)}</b></span>
              )}
              <button className="primary" onClick={next}>
                {round === 4 ? "Мой результат" : "Следующее место"}{" "}
                <span aria-hidden="true">→</span>
              </button>
            </div>
            {answer.location.note && (
              <details className="geo-location-note" key={round}>
                <summary>О месте</summary>
                <p>{answer.location.note}</p>
              </details>
            )}
          </section>
        )}
        {phase === "finished" && (
          <section className="geo-summary" ref={result} tabIndex={-1} onClickCapture={resultAnalytics.trackResultClick}>
            <p className="eyebrow">
              {daily ? "Маршрут дня" : "Где я? · Результат"}
              {daily && routeDay ? " · " + geoDailyLabel(routeDay) : ""}
            </p>
            <h1 className="geo-final-score" ref={resultAnalytics.scoreRef}>
              {geoPoints(total)} <span>из 500</span>
            </h1>
            {daily && ["complete", "saving", "saved"].includes(ranked.state.status) && (
              <p className="geo-result-streak">Огненный день засчитан</p>
            )}
            {routeElapsed !== null && (
              <p className="geo-result-time">Время ответов — <strong>{geoDailyTime(routeElapsed)}</strong></p>
            )}
            <div aria-live="polite" ref={resultAnalytics.rankRef}>
              {rank && (
                <GeoResultRank
                  rank={rank}
                  mode={mode}
                  href={
                    !rank.projected && !daily
                      ? `/leaderboard/?game=geo&mode=${mode}&period=all`
                      : undefined
                  }
                />
              )}
            </div>
            {access.user && (
              daily ? (
                <a
                  className="primary"
                  href={geoDailyBoardUrl(routeDay)}
                  data-geo-result-action="leaderboard"
                  onClick={() => trackDailyAction("result", "leaderboard", routeDay)}
                >
                  Рейтинг маршрута
                </a>
              ) : (
                <button className="primary" data-geo-result-action="replay" onClick={() => void start(true)}>
                  Играть ещё
                </button>
              )
            )}
            <SaveResult run={ranked} game="geo" hideShare={daily} compact />
          </section>
        )}
        {phase === "welcome" && <GeoAbout />}
      </main>
      {phase !== "finished" && (
        <footer className="geo-footer">
          <span>Замечай детали. Находи своё место.</span>
          <a href="/">Все игры Playne ↗</a>
          <FooterLinks />
        </footer>
      )}
      <RulesDialog
        dialogRef={rules}
        className="geo-rules-dialog"
        title="Как играть в «Где я?»"
        titleId="geo-rules-title"
      >
        <Rules landmarks={geoIsLandmarks(mode)} />
        {phase === "guessing" && (
          <button type="button" className="secondary-button" onClick={() => {
            rules.current?.close();
            void loadRound(round, "blank");
          }}>Перезагрузить панораму</button>
        )}
      </RulesDialog>
    </div>
  );
}
