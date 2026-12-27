export function observeImpression(node: HTMLElement, onView: () => void) {
  if (typeof IntersectionObserver === "undefined") return;
  let visible = false;
  function stop() {
    observer.disconnect();
    document.removeEventListener("visibilitychange", report);
  }
  function report() {
    if (!visible || document.hidden) return;
    onView();
    stop();
  }
  const observer = new IntersectionObserver(
    ([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= 0.5;
      report();
    },
    { threshold: 0.5 },
  );
  document.addEventListener("visibilitychange", report);
  observer.observe(node);
  return stop;
}
