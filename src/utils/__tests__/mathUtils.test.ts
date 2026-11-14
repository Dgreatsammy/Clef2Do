import { describe, it, expect } from 'vitest';
import { clamp, gcd, lcm } from '../mathUtils.ts';

describe('gcd', () => {
  it('computes the greatest common divisor', () => {
    expect(gcd(12, 18)).toBe(6);
    expect(gcd(7, 13)).toBe(1);
    expect(gcd(960, 480)).toBe(480);
  });
  it('handles zero and negative inputs', () => {
    expect(gcd(0, 5)).toBe(5);
    expect(gcd(5, 0)).toBe(5);
    expect(gcd(0, 0)).toBe(0);
    expect(gcd(-12, 18)).toBe(6);
  });
});

describe('lcm', () => {
  it('computes the least common multiple', () => {
    expect(lcm(4, 6)).toBe(12);
    expect(lcm(3, 5)).toBe(15);
    expect(lcm(0, 5)).toBe(0);
  });
});

describe('clamp', () => {
  it('limits a value to the range', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
  });
});
