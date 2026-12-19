import { describe, expect, it } from 'vitest';
import { headerProblems } from './verify-deployment.mjs';

const good = {
  'x-frame-options': 'SAMEORIGIN',
  'content-security-policy': "default-src 'self'; frame-ancestors 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
};

const headers = (overrides = {}) => ({ ...good, ...overrides });

describe('headerProblems', () => {
  it('accepts the hub framing contract, case-insensitively', () => {
    expect(
      headerProblems(
        headers({
          'x-frame-options': 'sameorigin',
          'content-security-policy': "default-src 'self'; FRAME-ANCESTORS 'SELF'; img-src *",
        }),
      ),
    ).toEqual([]);
    expect(headerProblems(new Headers(Object.entries(good)))).toEqual([]);
  });

  it.each([undefined, 'DENY', 'ALLOWALL', 'SAMEORIGIN https://elsewhere.example'])(
    'rejects x-frame-options %s',
    (value) => {
      expect(headerProblems(headers({ 'x-frame-options': value }))).toEqual(
        expect.arrayContaining([expect.stringContaining('x-frame-options')]),
      );
    },
  );

  it('rejects a missing or weakened frame-ancestors directive', () => {
    expect(headerProblems(headers({ 'content-security-policy': "default-src 'self'" }))).toEqual(
      expect.arrayContaining([expect.stringContaining('frame-ancestors')]),
    );
    expect(headerProblems(headers({ 'content-security-policy': 'frame-ancestors *' }))).toEqual(
      expect.arrayContaining([expect.stringContaining('frame-ancestors')]),
    );
    expect(headerProblems({ 'x-frame-options': 'SAMEORIGIN' })).toHaveLength(3);
  });

  it('rejects missing nosniff or referrer-policy, and a wrong referrer value', () => {
    const nosniff = { ...good };
    delete nosniff['x-content-type-options'];
    expect(headerProblems(nosniff)).toEqual(
      expect.arrayContaining([expect.stringContaining('x-content-type-options')]),
    );
    const referrer = { ...good };
    delete referrer['referrer-policy'];
    expect(headerProblems(referrer)).toEqual(
      expect.arrayContaining([expect.stringContaining('referrer-policy')]),
    );
    expect(headerProblems(headers({ 'referrer-policy': 'no-referrer' }))).toEqual(
      expect.arrayContaining([expect.stringContaining('referrer-policy')]),
    );
  });
});
