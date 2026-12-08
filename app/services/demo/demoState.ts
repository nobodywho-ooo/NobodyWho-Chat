// Demo mode's runtime flags, kept free of dependencies so UI code can import
// this file directly (tests mock the `services` barrel). Set by demoMode.ts.

export type DemoSceneName = 'chat' | 'models' | 'image' | 'web' | 'voice';
export type DemoRoute = 'models' | 'voice';

let scene: DemoSceneName | undefined;
let pendingRoute: DemoRoute | undefined;
let readyListener: (() => void) | undefined;

export const isDemoMode = (): boolean => scene !== undefined;

const routeOf = (name: DemoSceneName): DemoRoute | undefined =>
  name === 'models' || name === 'voice' ? name : undefined;

/** `route`: open the scene's screen once navigation is up (fresh seed only). */
export const setDemoState = (
  next: DemoSceneName | undefined,
  {
    openRoute = false,
    onReady,
  }: { openRoute?: boolean; onReady?: () => void } = {},
): void => {
  scene = next;
  pendingRoute = next && openRoute ? routeOf(next) : undefined;
  readyListener = onReady;
};

/**
 * The screen to open once navigation is up, for the models and voice scenes.
 * Handed out once: a later visit to the chat must not bounce away again.
 */
export const takeDemoInitialRoute = (): DemoRoute | undefined => {
  const route = pendingRoute;
  pendingRoute = undefined;
  return route;
};

/** The sidebar (iPad, iPhone Duo) starts closed, but on the Models screen. */
export const demoSidebarStartsOpen = (): boolean =>
  scene === undefined || scene === 'models';

/**
 * Tells the screenshot script the scene is on screen. `shown` is what just
 * appeared: a conversation (chat screen) or the models / voice screen.
 */
export const markDemoShown = (shown: 'conversation' | DemoRoute): void => {
  if (scene === undefined) {
    return;
  }
  const expected = routeOf(scene) ?? 'conversation';

  if (shown === expected) {
    readyListener?.();
  }
};
