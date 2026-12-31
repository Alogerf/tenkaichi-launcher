declare module 'bun:test' {
  export function describe(name: string, fn: () => void | Promise<void>): void;
  export function test(name: string, fn: () => void | Promise<void>, timeoutMs?: number): void;
  export function afterEach(fn: () => void | Promise<void>): void;
  export function it(name: string, fn: () => void | Promise<void>): void;
  export function expect<T>(actual: T): {
    toBe(expected: T): void;
    toEqual(expected: T): void;
    toBeNull(): void;
    toBeTrue(): void;
    toBeFalse(): void;
    toHaveLength(len: number): void;
    toMatch(regex: RegExp): void;
    toContain(item: unknown): void;
    toBeGreaterThan(n: number): void;
    toBeInstanceOf(ctor: abstract new (...args: any[]) => unknown): void;
    toThrow(expected?: string | RegExp): void;
    rejects: {
      toThrow(expected?: string | RegExp): Promise<void>;
    };
    not: {
      toBeNull(): void;
      toBe(expected: T): void;
      toContain(item: unknown): void;
    };
  };
}
