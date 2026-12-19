import { describe, expect, it } from 'vitest';
import {
  INITIAL_CAMERA,
  INITIAL_SHAKE,
  SHAKE_STRENGTH,
  cameraShakeOffset,
  clampFocus,
  focusWithShake,
  kickShake,
  stepCamera,
  type CameraShake,
  type CameraState,
} from './cameraRig';

const fresh = (): CameraShake => ({ ...INITIAL_SHAKE });

describe('camera framing', () => {
  const input = (over: Partial<Parameters<typeof stepCamera>[1]> = {}) => ({
    dt: 10,
    ballFlight: null,
    carrier: null,
    los: 50,
    isPassPlay: false,
    ...over,
  });

  it('starts and settles at a wider 1.8 run zoom with no carrier', () => {
    expect(INITIAL_CAMERA.zoom).toBe(1.8);
    expect(stepCamera(INITIAL_CAMERA, input()).zoom).toBeCloseTo(1.8);
  });

  it('widens further for pass plays and ball flight', () => {
    const carrier = { x: 50, y: 25 };
    expect(stepCamera(INITIAL_CAMERA, input({ carrier })).zoom).toBeCloseTo(1.8);
    expect(stepCamera(INITIAL_CAMERA, input({ carrier, isPassPlay: true })).zoom).toBeCloseTo(1.45);
    expect(
      stepCamera(
        INITIAL_CAMERA,
        input({
          ballFlight: { fromX: 40, fromY: 25, toX: 60, toY: 30 },
        }),
      ).zoom,
    ).toBeCloseTo(1.3);
  });

  it('biases the live focus toward the near sideline so full formations fit', () => {
    const carrier = { x: 50, y: 0 };
    const stepped = stepCamera(INITIAL_CAMERA, input({ carrier }));
    const projectedY = ((26.5 + 0) / 53) * 360; // fieldY = 26.5 + liveY
    expect(stepped.y).toBeGreaterThan(projectedY + 15);
  });

  it('never pans onto the VOID_BLACK surround at the wider zoom', () => {
    const halfW = 640 / (2 * INITIAL_CAMERA.zoom);
    const halfH = 360 / (2 * INITIAL_CAMERA.zoom);
    expect(clampFocus({ x: -100, y: -100, zoom: 1.8 })).toEqual({ x: halfW, y: halfH });
    expect(clampFocus({ x: 1000, y: 1000, zoom: 1.8 })).toEqual({
      x: 640 - halfW,
      y: 360 - halfH,
    });
  });
});

describe('camera shake', () => {
  it('offset is zero before any hit', () => {
    expect(cameraShakeOffset(fresh(), 1 / 60, false)).toEqual({ x: 0, y: 0 });
  });

  it('a tackle produces a bounded offset that decays to an exact zero', () => {
    const shake = fresh();
    kickShake(shake, 'TACKLE');
    const first = cameraShakeOffset(shake, 1 / 60, false);
    expect(Math.hypot(first.x, first.y)).toBeGreaterThan(0);
    expect(Math.abs(first.x)).toBeLessThanOrEqual(SHAKE_STRENGTH.TACKLE);
    for (let i = 0; i < 30; i++) cameraShakeOffset(shake, 1 / 60, false);
    expect(cameraShakeOffset(shake, 1 / 60, false)).toEqual({ x: 0, y: 0 });
    expect(shake.amplitude).toBe(0);
  });

  it('a casualty hits harder than a tackle', () => {
    const tackle = fresh();
    const casualty = fresh();
    kickShake(tackle, 'TACKLE');
    kickShake(casualty, 'CASUALTY');
    expect(SHAKE_STRENGTH.CASUALTY).toBeGreaterThan(SHAKE_STRENGTH.TACKLE);
    expect(casualty.amplitude).toBeGreaterThan(tackle.amplitude);
  });

  it('a stronger hit supersedes a weaker one still ringing out', () => {
    const shake = fresh();
    kickShake(shake, 'TACKLE');
    kickShake(shake, 'CASUALTY');
    expect(shake.amplitude).toBe(SHAKE_STRENGTH.CASUALTY);
  });

  it('reduced motion yields no offset and clears the pending shake', () => {
    const shake = fresh();
    kickShake(shake, 'CASUALTY');
    expect(cameraShakeOffset(shake, 1 / 60, true)).toEqual({ x: 0, y: 0 });
    expect(shake.amplitude).toBe(0);
    expect(cameraShakeOffset(shake, 1 / 60, false)).toEqual({ x: 0, y: 0 });
  });
});

describe('shaken camera focus', () => {
  it('clamps after adding shake so an edge impact cannot reveal the surround', () => {
    const zoom = 1.8;
    const halfW = 640 / (2 * zoom);
    const atLeftEdge: CameraState = { x: halfW, y: 180, zoom };

    expect(focusWithShake(atLeftEdge, { x: -20, y: 12 })).toEqual({ x: halfW, y: 192 });
    expect(focusWithShake({ x: 320, y: 180, zoom }, { x: 5, y: -7 })).toEqual({
      x: 325,
      y: 173,
    });
  });
});
