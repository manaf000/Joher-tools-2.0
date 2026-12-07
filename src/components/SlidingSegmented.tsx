import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { slidePill } from '../lib/slidePill';

interface SlidingSegmentedProps extends React.HTMLAttributes<HTMLDivElement> {
  activeKey: string | number;
  children: React.ReactNode;
}

export function SlidingSegmented({
  activeKey,
  className = '',
  children,
  ...rest
}: SlidingSegmentedProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const pill = pillRef.current;
    if (!container || !pill) return;
    const target = container.querySelector<HTMLElement>('.is-active');
    if (!target) {
      pill.style.opacity = '0';
      return;
    }
    slidePill(pill, target);
  }, [activeKey, children]);

  useEffect(() => {
    const container = containerRef.current;
    const pill = pillRef.current;
    if (!container || !pill || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const target = container.querySelector<HTMLElement>('.is-active');
      if (target) slidePill(pill, target, true);
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, []);

  return (
    <div
      ref={containerRef}
      className={`segmented has-sliding-pill ${className}`.trim()}
      {...rest}
    >
      <span ref={pillRef} className="nav-sliding-pill" aria-hidden="true" />
      {children}
    </div>
  );
}
