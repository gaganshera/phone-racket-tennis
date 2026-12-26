type Child = Node | string | number | null | undefined | false;

/** Makes an element. Properties are set as they are; `class` and `data-*` as attributes. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, properties: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(properties)) {
    if (name === 'class' || name.includes('-')) element.setAttribute(name, String(value));
    else (element as unknown as Record<string, unknown>)[name] = value;
  }
  element.append(...children.filter((c): c is Node | string | number => c !== null && c !== undefined && c !== false).map((c) => (typeof c === 'number' ? String(c) : c)));
  return element;
}
export const find = <T extends Element = HTMLElement>(selector: string, within: ParentNode = document): T => {
  const found = within.querySelector<T>(selector);
  if (!found) throw new Error(`Nothing matches ${selector}`);
  return found;
};
export const NAMES = { 1: 'Red', 2: 'Blue' } as const;
/** How far off a swing was, in words. */
export const offBy = (ms: number) => `${Math.round(Math.abs(ms))} ms ${ms < 0 ? 'early' : 'late'}`;
export const milliseconds = (value: number | null) => (value === null || !Number.isFinite(value) ? '–' : `${value.toFixed(1)} ms`);
