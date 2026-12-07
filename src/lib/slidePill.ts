import gsap from 'gsap';

export interface Edges {
  l: number;
  t: number;
  r: number;
  b: number;
}

interface PillHost extends HTMLElement {
  _st?: Edges;
}

const clip = ({ t, r, b, l }: Edges) =>
  `inset(${t}px ${r}px ${b}px ${l}px round 999px)`;

export function slidePill(pill: HTMLElement, target: HTMLElement, immediate = false) {
  const box = pill.parentElement as PillHost | null;
  if (!box) return;

  const W = box.offsetWidth;
  const H = box.offsetHeight;
  if (W === 0 || H === 0 || target.offsetWidth === 0 || target.offsetHeight === 0) {
    return;
  }

  const to: Edges = {
    l: target.offsetLeft,
    t: target.offsetTop,
    r: Math.max(0, W - (target.offsetLeft + target.offsetWidth)),
    b: Math.max(0, H - (target.offsetTop + target.offsetHeight)),
  };

  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const prev = box._st;
  if (!prev || immediate || prefersReduced) {
    const st: Edges = { ...to };
    box._st = st;
    gsap.killTweensOf(st);
    gsap.set(pill, { clipPath: clip(st), opacity: 1 });
    return;
  }

  const st = prev;
  const dx = Math.abs(to.l - st.l);
  const dy = Math.abs(to.t - st.t);

  if (dx < 0.5 && dy < 0.5 && Math.abs(to.r - st.r) < 0.5 && Math.abs(to.b - st.b) < 0.5) {
    return;
  }

  gsap.killTweensOf(st);
  const paint = () => gsap.set(pill, { clipPath: clip(st), opacity: 1 });

  if (dy > dx) {
    const fwd = to.t > st.t;
    const [lead, trail] = fwd ? (['b', 't'] as const) : (['t', 'b'] as const);
    st.l = to.l;
    st.r = to.r;
    gsap.to(st, { [lead]: to[lead], duration: 0.36, ease: 'power3.out', onUpdate: paint });
    gsap.to(st, { [trail]: to[trail], duration: 0.55, ease: 'power3.inOut', onUpdate: paint });
  } else {
    const fwd = to.l >= st.l;
    const [lead, trail] = fwd ? (['r', 'l'] as const) : (['l', 'r'] as const);
    st.t = to.t;
    st.b = to.b;
    gsap.to(st, { [lead]: to[lead], duration: 0.36, ease: 'power3.out', onUpdate: paint });
    gsap.to(st, { [trail]: to[trail], duration: 0.55, ease: 'power3.inOut', onUpdate: paint });
  }
}
