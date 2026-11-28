/**
 * Phone/tablet page behaviour: no scrolling, zooming or long-press menus, and fullscreen
 * (plus a landscape lock where supported) on the first tap.
 */
export function setUpMobilePage(): void {
  // iOS Safari ignores user-scalable=no; these stop pinch and double-tap zoom there
  for (const type of ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu']) {
    document.addEventListener(type, (e) => e.preventDefault());
  }
  // ...except inside elements that are meant to scroll (the menu panel on short screens)
  document.addEventListener(
    'touchmove',
    (e) => {
      if (!(e.target instanceof Element && e.target.closest('[data-scrollable]'))) e.preventDefault();
    },
    { passive: false },
  );

  // Fullscreen needs a user gesture; pointerup/touchend count for touch input
  const onFirstTouch = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') return;
    document.removeEventListener('pointerup', onFirstTouch);
    void enterFullscreen();
  };
  document.addEventListener('pointerup', onFirstTouch);
}

type FullscreenElement = HTMLElement & { webkitRequestFullscreen?: () => void };
type LockableOrientation = ScreenOrientation & { lock?: (o: string) => Promise<void> };

async function enterFullscreen(): Promise<void> {
  const el = document.documentElement as FullscreenElement;
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else el.webkitRequestFullscreen?.(); // iPad Safari; iPhone has no element fullscreen
    await (screen.orientation as LockableOrientation | undefined)?.lock?.('landscape');
  } catch {
    // Not supported or refused: the game still works in a normal browser window
  }
}
