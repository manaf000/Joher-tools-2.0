import React, { forwardRef, type ComponentProps } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion, type HTMLMotionProps } from 'motion/react';

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];
const HOVER_SPRING = { type: 'spring' as const, stiffness: 360, damping: 24 };

export function useCardMotionProps(delay = 0, hover = true) {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return {
      initial: false as const,
      animate: { opacity: 1, y: 0 },
      transition: { duration: 0 },
    };
  }

  return {
    initial: { opacity: 0, y: 12 },
    animate: { opacity: 1, y: 0 },
    whileHover: hover ? { y: -5, transition: HOVER_SPRING } : undefined,
    transition: { duration: 0.28, delay, ease: EASE_OUT_EXPO },
  };
}

interface ExtraMotionProps {
  delay?: number;
  hover?: boolean;
}

export const MotionSection = forwardRef<HTMLElement, HTMLMotionProps<'section'> & ExtraMotionProps>(
  function MotionSection({ delay = 0, hover = true, ...rest }, ref) {
    const motionProps = useCardMotionProps(delay, hover);
    return <motion.section ref={ref} {...motionProps} {...rest} />;
  }
);

export const MotionDiv = forwardRef<HTMLDivElement, HTMLMotionProps<'div'> & ExtraMotionProps>(
  function MotionDiv({ delay = 0, hover = true, ...rest }, ref) {
    const motionProps = useCardMotionProps(delay, hover);
    return <motion.div ref={ref} {...motionProps} {...rest} />;
  }
);

export const MotionArticle = forwardRef<
  HTMLElement,
  HTMLMotionProps<'article'> & ExtraMotionProps
>(function MotionArticle({ delay = 0, hover = false, ...rest }, ref) {
  const motionProps = useCardMotionProps(delay, hover);
  return <motion.article ref={ref} {...motionProps} {...rest} />;
});

const BaseMotionLink = motion.create(Link);

export const MotionLink = forwardRef<
  HTMLAnchorElement,
  ComponentProps<typeof BaseMotionLink> & ExtraMotionProps
>(function MotionLink({ delay = 0, hover = true, ...rest }, ref) {
  const motionProps = useCardMotionProps(delay, hover);
  return <BaseMotionLink ref={ref} {...motionProps} {...rest} />;
});
