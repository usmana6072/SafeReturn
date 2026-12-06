export type MotionVariant = "up" | "fade" | "scale" | "left" | "right";

export type MotionOptions = {
  delay?: number;
  duration?: number;
  once?: boolean;
};

export function motionProps(variant: MotionVariant, options: MotionOptions = {}) {
  return {
    "data-motion": variant,
    ...(options.delay ? { "data-motion-delay": options.delay } : {}),
    ...(options.duration ? { "data-motion-duration": options.duration } : {}),
    ...(options.once === false ? { "data-motion-once": "false" } : {}),
  };
}

export function motionGroup(stagger?: number) {
  return { "data-motion-stagger": stagger === undefined ? "default" : stagger };
}

export function motionItem() {
  return { "data-motion-item": "" };
}
