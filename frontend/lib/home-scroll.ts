// One passive scroll + resize listener for every homepage scroll scene, batched into a single
// requestAnimationFrame. Scenes subscribe in an effect and unsubscribe in its cleanup; the window
// listeners exist only while at least one scene is subscribed.
// A scene measures (reads) and may return a function that applies its changes (writes). All reads
// of a frame run before any write, so scenes never force each other to re-layout.
type Scene = () => void | (() => void);

const scenes = new Set<Scene>();
let frame = 0;
let listening = false;

function run() {
  frame = 0;
  const writes: Array<() => void> = [];
  scenes.forEach(scene => {
    const write = scene();
    if (write) writes.push(write);
  });
  writes.forEach(write => write());
}

export function requestHomeFrame() {
  if (!frame && typeof window !== "undefined") frame = window.requestAnimationFrame(run);
}

export function subscribeHomeScroll(scene: Scene): () => void {
  scenes.add(scene);
  if (!listening) {
    window.addEventListener("scroll", requestHomeFrame, { passive: true });
    window.addEventListener("resize", requestHomeFrame);
    listening = true;
  }
  requestHomeFrame();
  return () => {
    scenes.delete(scene);
    if (!scenes.size && listening) {
      window.removeEventListener("scroll", requestHomeFrame);
      window.removeEventListener("resize", requestHomeFrame);
      listening = false;
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
    }
  };
}

export function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
