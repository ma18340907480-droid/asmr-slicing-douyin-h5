import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__audioProbe = { starts: 0, stops: 0, closes: 0, suspends: 0, resumes: 0 };
    window.__rafProbe = { pending: new Set() };
    const nativeRaf = window.requestAnimationFrame.bind(window);
    const nativeCancelRaf = window.cancelAnimationFrame.bind(window);
    window.requestAnimationFrame = callback => {
      let id;
      id = nativeRaf(time => { window.__rafProbe.pending.delete(id); callback(time); });
      window.__rafProbe.pending.add(id);
      return id;
    };
    window.cancelAnimationFrame = id => {
      window.__rafProbe.pending.delete(id);
      return nativeCancelRaf(id);
    };
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const original = Ctx.prototype.createBufferSource;
    const originalClose = Ctx.prototype.close;
    const originalSuspend = Ctx.prototype.suspend;
    const originalResume = Ctx.prototype.resume;
    Ctx.prototype.suspend = function (...args) {
      window.__audioProbe.suspends++;
      return originalSuspend.apply(this, args);
    };
    Ctx.prototype.resume = function (...args) {
      window.__audioProbe.resumes++;
      return originalResume.apply(this, args);
    };
    Ctx.prototype.close = function (...args) {
      window.__audioProbe.closes++;
      return originalClose.apply(this, args);
    };
    Ctx.prototype.createBufferSource = function () {
      const node = original.call(this);
      const start = node.start.bind(node);
      const stop = node.stop.bind(node);
      node.start = (...args) => { window.__audioProbe.starts++; return start(...args); };
      node.stop = (...args) => { window.__audioProbe.stops++; return stop(...args); };
      return node;
    };
  });
});

test('mobile portrait loads a live WebGL scene without runtime errors', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const canvas = page.locator('#canvasHost canvas');
  await expect(canvas).toBeVisible();
  await expect(page.locator('#levelLabel')).toHaveText('LEVEL 01');
  const webgl = await canvas.evaluate(el => {
    const gl = el.getContext('webgl2') || el.getContext('webgl');
    return !!gl && el.width > 0 && el.height > 0;
  });
  expect(webgl).toBeTruthy();
  const dimensions = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    height: document.documentElement.clientHeight,
    gameWidth: document.querySelector('#game').getBoundingClientRect().width,
    gameHeight: document.querySelector('#game').getBoundingClientRect().height
  }));
  expect(dimensions.gameWidth).toBeLessThanOrEqual(dimensions.width);
  expect(dimensions.gameHeight).toBeGreaterThanOrEqual(560);
  expect(pageErrors).toEqual([]);
});

test('real pointer swipe cuts a fragment and starts/stops continuous swipe audio', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const canvas = page.locator('#canvasHost canvas');
  await expect(canvas).toBeVisible();

  const rect = await canvas.boundingBox();
  expect(rect).not.toBeNull();
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x - 76, y);
  await page.mouse.down();
  await page.waitForTimeout(80);
  await page.mouse.move(x + 76, y, { steps: 12 });
  await page.waitForTimeout(80);

  const audioDuringSwipe = await page.evaluate(() => ({
    state: window.__audioProbe,
    context: window.__audioContextState || null
  }));
  expect(audioDuringSwipe.state.starts).toBeGreaterThan(0);

  await page.mouse.up();
  const sliceFailure = await canvas.getAttribute('data-slice-failure');
  await expect(page.locator('#progressText'), `slice failure: ${sliceFailure || 'none'}`).toHaveText('1 / 3', { timeout: 5000 });
  await expect(page.locator('#toast')).toContainText('切开');
  await expect.poll(() => page.evaluate(() => window.__audioProbe.stops)).toBeGreaterThan(0);
  expect(pageErrors).toEqual([]);
});

test('reset restores the initial level state after a completed cut', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const canvas = page.locator('#canvasHost canvas');
  const rect = await canvas.boundingBox();
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x - 76, y);
  await page.mouse.down();
  await page.mouse.move(x + 76, y, { steps: 10 });
  await page.mouse.up();
  const sliceFailure = await canvas.getAttribute('data-slice-failure');
  await expect(page.locator('#progressText'), `slice failure: ${sliceFailure || 'none'}`).toHaveText('1 / 3', { timeout: 5000 });
  await page.locator('#resetBtn').click();
  await expect(page.locator('#progressText')).toHaveText('0 / 3');
  await expect(page.locator('#levelLabel')).toHaveText('LEVEL 01');
});

test('reset cancels an in-progress swipe and stops its continuous audio', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const canvas = page.locator('#canvasHost canvas');
  await expect(canvas).toBeVisible();
  const rect = await canvas.boundingBox();
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect.poll(() => page.evaluate(() => window.__audioProbe.starts)).toBeGreaterThan(0);
  await page.locator('#resetBtn').evaluate(button => button.click());
  await expect.poll(() => page.evaluate(() => window.__audioProbe.stops)).toBeGreaterThan(0);
  await page.mouse.up();
  await expect(page.locator('#progressText')).toHaveText('0 / 3');
  await expect(page.locator('#toast')).toContainText('物体已重置');
});


test('page exit stops the render loop, releases WebGL, and closes active audio', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const canvas = page.locator('#canvasHost canvas');
  await expect(canvas).toBeVisible();
  const rect = await canvas.boundingBox();
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.down();
  await expect.poll(() => page.evaluate(() => window.__audioProbe.starts)).toBeGreaterThan(0);

  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));

  await expect.poll(() => page.evaluate(() => window.__audioProbe.stops)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => window.__audioProbe.closes)).toBeGreaterThan(0);
  const lifecycle = await page.evaluate(() => {
    const gl = document.querySelector('#canvasHost canvas').getContext('webgl2') ||
      document.querySelector('#canvasHost canvas').getContext('webgl');
    return { pendingFrames: window.__rafProbe.pending.size, contextLost: gl.isContextLost() };
  });
  expect(lifecycle.pendingFrames).toBe(0);
  expect(lifecycle.contextLost).toBeTruthy();
});


test('repeated cut-reset cycles remain stable without runtime errors', async ({ page }) => {
  test.setTimeout(90_000); // 10 real WebGL cycles exceed the 30s default under SwiftShader
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const canvas = page.locator('#canvasHost canvas');
  await expect(canvas).toBeVisible();

  for (let cycle = 0; cycle < 10; cycle++) {
    const rect = await canvas.boundingBox();
    expect(rect).not.toBeNull();
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    await page.mouse.move(x - 76, y);
    await page.mouse.down();
    await page.mouse.move(x + 76, y, { steps: 12 });
    await page.mouse.up();

    const failure = await canvas.getAttribute('data-slice-failure');
    await expect(page.locator('#progressText'), `cycle ${cycle + 1} slice failure: ${failure || 'none'}`)
      .toHaveText('1 / 3', { timeout: 5000 });
    await page.locator('#resetBtn').click();
    await expect(page.locator('#progressText')).toHaveText('0 / 3');
  }

  expect(pageErrors).toEqual([]);
  const finalState = await page.evaluate(() => ({
    canvasCount: document.querySelectorAll('#canvasHost canvas').length,
    webglAlive: !!(document.querySelector('#canvasHost canvas').getContext('webgl2') ||
      document.querySelector('#canvasHost canvas').getContext('webgl'))
  }));
  expect(finalState.canvasCount).toBe(1);
  expect(finalState.webglAlive).toBeTruthy();
});


test('GPU geometry resources plateau across repeated cut-reset cycles', async ({ page }) => {
  // Fifteen real WebGL cut/reset cycles can exceed Playwright's 30s default under CI GPU contention.
  // Keep all resource assertions intact; only give this stress test a realistic execution budget.
  test.setTimeout(60_000);
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?test=1');
  const canvas = page.locator('#canvasHost canvas');
  await expect(canvas).toBeVisible();
  await expect.poll(() => page.evaluate(() => typeof window.__gameDiagnostics)).toBe('function');
  await page.waitForTimeout(250);
  const baseline = await page.evaluate(() => window.__gameDiagnostics());
  for (let cycle = 0; cycle < 15; cycle++) {
    const rect = await canvas.boundingBox();
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    await page.mouse.move(x - 76, y);
    await page.mouse.down();
    await page.mouse.move(x + 76, y, { steps: 12 });
    await page.mouse.up();
    await expect(page.locator('#progressText'), 'resource cycle ' + (cycle + 1)).toHaveText('1 / 3', { timeout: 5000 });
    await page.locator('#resetBtn').click();
    await expect(page.locator('#progressText')).toHaveText('0 / 3');
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(250);
  const final = await page.evaluate(() => window.__gameDiagnostics());
  expect(final.geometries).toBeLessThanOrEqual(baseline.geometries + 1);
  expect(final.textures).toBeLessThanOrEqual(baseline.textures);
  expect(final.fragments).toHaveLength(1);
  expect(final.disposed).toBeFalsy();
  expect(pageErrors).toEqual([]);
});

test('browser fragment physics remains finite, moves, and respects the floor', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?test=1');
  const canvas = page.locator('#canvasHost canvas');
  await expect(canvas).toBeVisible();
  const rect = await canvas.boundingBox();
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x - 76, y);
  await page.mouse.down();
  await page.mouse.move(x + 76, y, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator('#progressText')).toHaveText('1 / 3', { timeout: 5000 });
  const initial = await page.evaluate(() => window.__gameDiagnostics().fragments);
  expect(initial).toHaveLength(2);
  await page.waitForTimeout(350);
  const moving = await page.evaluate(() => window.__gameDiagnostics().fragments);
  expect(moving).toHaveLength(2);
  expect(moving.every(fragment => fragment.position.every(Number.isFinite) && fragment.velocity.every(Number.isFinite))).toBeTruthy();
  expect(moving.some((fragment, index) => Math.hypot(...fragment.position.map((value, axis) => value - initial[index].position[axis])) > .01)).toBeTruthy();
  await page.waitForTimeout(2200);
  const settled = await page.evaluate(() => window.__gameDiagnostics().fragments);
  expect(settled).toHaveLength(2);
  expect(settled.every(fragment => fragment.position.every(Number.isFinite) && fragment.velocity.every(Number.isFinite) && Number.isFinite(fragment.bottom))).toBeTruthy();
  expect(settled.every(fragment => fragment.bottom >= -1.235)).toBeTruthy();
  expect(pageErrors).toEqual([]);
});


test('100 real cut-reset cycles keep GPU resources bounded and the scene responsive', async ({ page }) => {
  // This is a sustained real-WebGL interaction test, not a mocked geometry loop.
  // Keep the full 100 cuts and every resource assertion; allow for slower CI SwiftShader.
  test.setTimeout(360_000);
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?test=1');
  const canvas = page.locator('#canvasHost canvas');
  await expect(canvas).toBeVisible();
  await expect.poll(() => page.evaluate(() => typeof window.__gameDiagnostics)).toBe('function');
  await page.waitForTimeout(300);
  const baseline = await page.evaluate(() => window.__gameDiagnostics());
  const checkpoints = [];
  const rect = await canvas.boundingBox(); // canvas layout is static; per-cycle boundingBox forced layout+CDP roundtrip
  expect(rect, 'canvas missing').not.toBeNull();
  const startedAt = Date.now();
  for (let cycle = 0; cycle < 100; cycle++) {
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    await page.mouse.move(x - 76, y);
    await page.mouse.down();
    await page.mouse.move(x + 76, y, { steps: 12 });
    await page.mouse.up();
    const failure = await canvas.getAttribute('data-slice-failure');
    await expect(page.locator('#progressText'), `cycle ${cycle + 1}; slice failure: ${failure || 'none'}`)
      .toHaveText('1 / 3', { timeout: 5000 });
    await page.locator('#resetBtn').click();
    await expect(page.locator('#progressText')).toHaveText('0 / 3');
    if ((cycle + 1) % 10 === 0) {
      const state = await page.evaluate(() => ({ ...window.__gameDiagnostics(), heapMB: performance.memory ? performance.memory.usedJSHeapSize/1048576 : null, sceneObjects: window.__gameDiagnostics().sceneObjects }));
      checkpoints.push({ cycle: cycle + 1, elapsedMs: Date.now()-startedAt, heapMB: state.heapMB, geometries: state.geometries, textures: state.textures, fragments: state.fragments.length, sceneObjects: state.sceneObjects });
      console.log('CHECKPOINT', JSON.stringify(checkpoints[checkpoints.length-1]));
      expect(state.geometries, `geometry leak at cycle ${cycle + 1}`).toBeLessThanOrEqual(baseline.geometries + 1);
      expect(state.textures, `texture leak at cycle ${cycle + 1}`).toBeLessThanOrEqual(baseline.textures);
      expect(state.fragments, `fragment leak at cycle ${cycle + 1}`).toHaveLength(1);
      await expect(canvas).toBeVisible();
    }
  }

  const final = await page.evaluate(() => window.__gameDiagnostics());
  expect(final.geometries).toBeLessThanOrEqual(baseline.geometries + 1);
  expect(final.textures).toBeLessThanOrEqual(baseline.textures);
  expect(final.fragments).toHaveLength(1);
  expect(final.disposed).toBeFalsy();
  expect(pageErrors).toEqual([]);
  expect(checkpoints).toHaveLength(10);
});

test('10-minute sustained WebGL session stays responsive with bounded GPU resources', async ({ page }) => {
  // Exercise the real render loop and real cut/reset input throughout a ten-minute session.
  // One interaction is performed every ten seconds; resource and lifecycle checks run each minute.
  test.setTimeout(720_000);
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?test=1');
  const canvas = page.locator('#canvasHost canvas');
  await expect(canvas).toBeVisible();
  await expect.poll(() => page.evaluate(() => typeof window.__gameDiagnostics)).toBe('function');
  await page.waitForTimeout(300);

  const baseline = await page.evaluate(() => window.__gameDiagnostics());
  const startedAt = Date.now();
  const durationMs = 10 * 60 * 1000;
  const intervalMs = 10 * 1000;
  const checkpoints = [];
  let cycles = 0;

  while (Date.now() - startedAt < durationMs) {
    const cycleStartedAt = Date.now();
    const rect = await canvas.boundingBox();
    expect(rect, `canvas missing at sustained cycle ${cycles + 1}`).not.toBeNull();
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    await page.mouse.move(x - 76, y);
    await page.mouse.down();
    await page.mouse.move(x + 76, y, { steps: 12 });
    await page.mouse.up();
    const failure = await canvas.getAttribute('data-slice-failure');
    await expect(page.locator('#progressText'), `sustained cycle ${cycles + 1}; slice failure: ${failure || 'none'}`)
      .toHaveText('1 / 3', { timeout: 5000 });
    await page.locator('#resetBtn').click();
    await expect(page.locator('#progressText')).toHaveText('0 / 3');
    cycles++;

    const elapsed = Date.now() - startedAt;
    if (elapsed >= checkpoints.length * 60_000 + 60_000) {
      const state = await page.evaluate(() => ({
        ...window.__gameDiagnostics(),
        canvasVisible: !!document.querySelector('#canvasHost canvas') &&
          document.querySelector('#canvasHost canvas').getBoundingClientRect().width > 0,
        pageVisible: document.visibilityState === 'visible'
      }));
      checkpoints.push({
        minute: checkpoints.length + 1,
        cycles,
        geometries: state.geometries,
        textures: state.textures,
        fragments: state.fragments.length
      });
      expect(state.geometries, `geometry leak at minute ${checkpoints.length}`).toBeLessThanOrEqual(baseline.geometries + 1);
      expect(state.textures, `texture leak at minute ${checkpoints.length}`).toBeLessThanOrEqual(baseline.textures);
      expect(state.fragments, `fragment leak at minute ${checkpoints.length}`).toHaveLength(1);
      expect(state.animationFramePending, `render loop stopped at minute ${checkpoints.length}`).toBeTruthy();
      expect(state.disposed).toBeFalsy();
      expect(state.canvasVisible).toBeTruthy();
      expect(state.pageVisible).toBeTruthy();
      expect(pageErrors).toEqual([]);
    }

    const waitMs = Math.max(0, intervalMs - (Date.now() - cycleStartedAt));
    if (waitMs) await page.waitForTimeout(waitMs);
  }

  const final = await page.evaluate(() => ({
    ...window.__gameDiagnostics(),
    canvasVisible: !!document.querySelector('#canvasHost canvas') &&
      document.querySelector('#canvasHost canvas').getBoundingClientRect().width > 0,
    pageVisible: document.visibilityState === 'visible'
  }));
  checkpoints.push({
    minute: 10,
    cycles,
    geometries: final.geometries,
    textures: final.textures,
    fragments: final.fragments.length
  });
  expect(cycles).toBeGreaterThanOrEqual(55);
  expect(checkpoints).toHaveLength(10);
  expect(final.geometries).toBeLessThanOrEqual(baseline.geometries + 1);
  expect(final.textures).toBeLessThanOrEqual(baseline.textures);
  expect(final.fragments).toHaveLength(1);
  expect(final.animationFramePending).toBeTruthy();
  expect(final.disposed).toBeFalsy();
  expect(final.canvasVisible).toBeTruthy();
  expect(final.pageVisible).toBeTruthy();
  expect(pageErrors).toEqual([]);
});



test('second simultaneous touch cannot steal or finish the active cutting pointer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const canvas = page.locator('#canvasHost canvas');
  await expect(canvas).toBeVisible();
  const rect = await canvas.boundingBox();
  expect(rect).not.toBeNull();
  const startX = rect.x + rect.width / 2 - 76;
  const endX = rect.x + rect.width / 2 + 76;
  const y = rect.y + rect.height / 2;
  const pointerEvents = [];
  await canvas.evaluate(el => {
    window.__pointerEvents = [];
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
      el.addEventListener(type, event => window.__pointerEvents.push({
        type: event.type, pointerId: event.pointerId, pointerType: event.pointerType,
        isPrimary: event.isPrimary, buttons: event.buttons
      }), true);
    }
  });
  const cdp = await page.context().newCDPSession(page);

  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ id: 11, x: startX, y }]
  });
  await expect.poll(() => page.evaluate(() => window.__audioProbe.starts)).toBeGreaterThan(0);

  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      { id: 11, x: startX, y },
      { id: 22, x: startX, y: y + 8 }
    ]
  });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [
      { id: 11, x: startX, y },
      { id: 22, x: endX, y: y + 8 }
    ]
  });
  // CDP touchEnd lists the points being RELEASED (not the remaining points),
  // so releasing the second finger must name id 22, not id 11.
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [{ id: 22, x: endX, y: y + 8 }]
  });

  await expect(page.locator('#progressText')).toHaveText('0 / 3');
  const afterSecondaryTouch = await page.evaluate(() => ({
    events: window.__pointerEvents,
    stops: window.__audioProbe.stops
  }));
  const firstPointerId = afterSecondaryTouch.events.find(event => event.type === 'pointerdown')?.pointerId;
  const firstPointerTerminations = afterSecondaryTouch.events.filter(event =>
    event.pointerId === firstPointerId && ['pointerup', 'pointercancel'].includes(event.type)
  );
  expect(firstPointerTerminations, JSON.stringify(afterSecondaryTouch)).toEqual([]);
  expect(afterSecondaryTouch.stops, JSON.stringify(afterSecondaryTouch)).toBe(0);

  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ id: 11, x: endX, y }]
  });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [{ id: 11, x: endX, y }]
  });
  await expect(page.locator('#progressText')).toHaveText('1 / 3', { timeout: 5000 });
  await cdp.detach();
});

test('backgrounding suspends audio and cancels an active swipe; foreground resumes audio', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const canvas = page.locator('#canvasHost canvas');
  await expect(canvas).toBeVisible();
  const rect = await canvas.boundingBox();
  expect(rect).not.toBeNull();
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect.poll(() => page.evaluate(() => window.__audioProbe.starts)).toBeGreaterThan(0);
  const before = await page.evaluate(() => ({
    suspends: window.__audioProbe.suspends,
    resumes: window.__audioProbe.resumes
  }));

  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(() => page.evaluate(() => window.__audioProbe.suspends)).toBeGreaterThan(before.suspends);
  await expect.poll(() => page.evaluate(() => window.__audioProbe.stops)).toBeGreaterThan(0);

  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(() => page.evaluate(() => window.__audioProbe.resumes)).toBeGreaterThan(before.resumes);
  await page.mouse.up();
  await expect(page.locator('#progressText')).toHaveText('0 / 3');
});

test('primary pointer cancel clears swipe and stops audio', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const canvas = page.locator('#canvasHost canvas');
  await expect(canvas).toBeVisible();
  const rect = await canvas.boundingBox();
  const x = rect.x + rect.width / 2 - 60;
  const y = rect.y + rect.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 31, x, y }] });
  await expect.poll(() => page.evaluate(() => window.__audioProbe.starts)).toBeGreaterThan(0);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await expect.poll(() => page.evaluate(() => window.__audioProbe.stops)).toBeGreaterThan(0);
  await expect(page.locator('#progressText')).toHaveText('0 / 3');
  await cdp.detach();
});
