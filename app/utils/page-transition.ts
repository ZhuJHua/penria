const supersededNavigations = new WeakSet<object>();

export function markSupersededNavigation(route: object) {
  supersededNavigations.add(route);
}

export function isSupersededNavigation(route: object): boolean {
  return supersededNavigations.has(route);
}

let latestToken = 0;
let idlePromise: Promise<void> | null = null;
let resolveIdle: (() => void) | null = null;

/** Marks a page transition as running and returns the token that ends it. */
export function beginPageTransition(): number {
  idlePromise ??= new Promise<void>((resolve) => {
    resolveIdle = resolve;
  });
  return ++latestToken;
}

/** Ends the transition, unless a newer one has already taken over. */
export function endPageTransition(token: number) {
  if (token !== latestToken) return;
  resolveIdle?.();
  idlePromise = null;
  resolveIdle = null;
}

export function isPageTransitionActive(): boolean {
  return idlePromise !== null;
}

export async function whenPageTransitionIdle(): Promise<void> {
  while (idlePromise) await idlePromise;
}

/** Runs `task` right away, or once the running page transition settles. */
export function afterPageTransition(task: () => void) {
  if (idlePromise) void whenPageTransitionIdle().then(task);
  else task();
}
