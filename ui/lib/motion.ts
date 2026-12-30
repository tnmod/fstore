export const EASE_OUT_EXPO = [0.22, 1, 0.36, 1] as const;

export const DURATION_FAST = 0.14;
export const DURATION_BASE = 0.18;

export const SPRING_TAB = {
  type: "spring" as const,
  stiffness: 520,
  damping: 38,
  mass: 0.7,
};

export const TRANSITION_FAST = {
  duration: DURATION_FAST,
  ease: EASE_OUT_EXPO,
};

export const TRANSITION_BASE = {
  duration: DURATION_BASE,
  ease: EASE_OUT_EXPO,
};
