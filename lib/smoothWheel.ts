// A sideways row that a mouse wheel scrolls (docs/design.md, Rows that
// scroll sideways). A trackpad already sends many small steps, which are
// applied as they come. A wheel sends a few large ones (about 100px a notch),
// which would jump; those are eased in over a few frames instead, and further
// notches add to where the row is heading, so a fast spin stays smooth.
const NOTCH = 40; // steps at least this large come from a wheel
const EASE = 0.22; // share of the way left covered each frame

type Glide = { target: number; raf: number };
const glides = new WeakMap<HTMLElement, Glide>();

export function stopWheelGlide(el: HTMLElement) {
  const g = glides.get(el);
  if (g) { cancelAnimationFrame(g.raf); glides.delete(el); }
}

// Scrolls `el` sideways by `delta`. Returns false when it is already at that
// end, so the caller can leave the event alone (or show its edge effect).
export function wheelScroll(el: HTMLElement, delta: number): boolean {
  const max = el.scrollWidth - el.clientWidth;
  if (max <= 0) return false;
  const g = glides.get(el);
  const from = g ? g.target : el.scrollLeft;
  const target = Math.max(0, Math.min(max, from + delta));
  if (target === from && !g) return false;
  if (Math.abs(delta) < NOTCH && !g) {
    el.scrollLeft = target;
    return true;
  }
  if (g) { g.target = target; return true; }
  const glide: Glide = { target, raf: 0 };
  const step = () => {
    const before = el.scrollLeft;
    const left = glide.target - before;
    // Near the end, or when the step is too small for the browser to move the
    // row at all (it rounds to device pixels), finish exactly on the target.
    if (Math.abs(left) < 1) { el.scrollLeft = glide.target; glides.delete(el); return; }
    el.scrollLeft = before + left * EASE;
    if (el.scrollLeft === before) { el.scrollLeft = glide.target; glides.delete(el); return; }
    glide.raf = requestAnimationFrame(step);
  };
  glides.set(el, glide);
  glide.raf = requestAnimationFrame(step);
  return true;
}
