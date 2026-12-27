import { afterEach, describe, expect, it, vi } from 'vitest';
import { safeStorage } from './storage';

describe('safeStorage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('is localStorage when that works', () => {
    expect(safeStorage.getItem('k')).toBeNull();
    safeStorage.setItem('k', 'v');
    expect(window.localStorage.getItem('k')).toBe('v');
    expect(safeStorage.getItem('k')).toBe('v');
    safeStorage.removeItem('k');
    expect(window.localStorage.getItem('k')).toBeNull();
  });

  it('survives a browser that throws as soon as localStorage is named', () => {
    const denied = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });
    expect(safeStorage.getItem('k')).toBeNull();
    expect(() => safeStorage.setItem('k', 'v')).not.toThrow();
    expect(() => safeStorage.removeItem('k')).not.toThrow();
    expect(denied).toHaveBeenCalledTimes(3);
  });

  it('survives a full or read-only store', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    expect(() => safeStorage.setItem('k', 'v')).not.toThrow();
    expect(safeStorage.getItem('k')).toBeNull();
  });
});
