import { matchMorphItem, pathKey } from './motion';

/**
 * 목록 ↔ 상세 공유 요소 모핑의 브라우저 쪽 동작(NOR-267).
 *
 * `pagereveal` 은 첫 렌더 직전에 한 번만 오므로 지연 실행되는 모듈 스크립트에서는 놓친다. 그래서
 * 이 함수는 `<head>` 의 렌더 차단 인라인 스크립트로 주입된다(`MorphRuntime.astro`). 주입은
 * `Function.prototype.toString` 으로 하므로 **밖의 값을 참조하지 말고** 받은 인자만 써야 하고,
 * 본문에는 주석을 두지 않는다(모든 페이지의 HTML 에 그대로 실린다).
 *
 * 이름은 목록 항목(`data-morph-href`)의 제목·이미지와 상세의 제목·이미지(`data-morph-title`,
 * `data-morph-image`)에 한 쌍만 붙는다. 마지막으로 누른 항목을 우선하고, 같은 목적지가 둘이면
 * 보이는 쪽을 고른다. 맞는 항목이 없으면 상세 쪽 제목·이미지에 붙인다.
 */
export function installMorph(
  pathKey: (input: string) => string,
  matchMorphItem: <T extends { href: string }>(
    items: readonly T[],
    target: string,
    keyOf: (href: string) => string,
  ) => T | null,
): void {
  const TITLE = 'morph-title';
  const IMAGE = 'morph-image';
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let lastItem: HTMLElement | null = null;
  document.addEventListener(
    'click',
    (event) => {
      lastItem =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>('[data-morph-href]')
          : null;
    },
    true,
  );

  const itemsOf = () =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-morph-href]')).map((element) => ({
      href: element.dataset['morphHref'] ?? '',
      element,
    }));

  const isVisible = (element: HTMLElement) =>
    typeof element.checkVisibility === 'function'
      ? element.checkVisibility({ visibilityProperty: true, opacityProperty: true })
      : true;

  const name = (element: Element | null, value: string) => {
    if (element instanceof HTMLElement) element.style.setProperty('view-transition-name', value);
  };

  const nameParts = (root: ParentNode) => {
    name(root.querySelector('[data-morph-title]'), TITLE);
    name(root.querySelector('[data-morph-image]'), IMAGE);
  };

  const nameDetail = () => {
    name(document.querySelector('[data-morph-title]:not([data-morph-href] *)'), TITLE);
    name(document.querySelector('[data-morph-image]:not([data-morph-href] *)'), IMAGE);
  };

  const clear = () => {
    for (const element of Array.from(
      document.querySelectorAll<HTMLElement>('[data-morph-title], [data-morph-image]'),
    )) {
      element.style.removeProperty('view-transition-name');
    }
  };

  const apply = (counterpart: string | undefined) => {
    const target = counterpart ?? '';
    const matches = itemsOf().filter((item) => matchMorphItem([item], target, pathKey));
    const chosen =
      matches.find((item) => item.element === lastItem) ??
      matches.find((item) => isVisible(item.element)) ??
      matches[0];
    if (chosen) nameParts(chosen.element);
    else nameDetail();
  };

  interface TransitionEvent extends Event {
    viewTransition?: { finished: Promise<void> } | null;
    activation?: { entry?: { url?: string } };
  }
  window.addEventListener('pageswap', (raw) => {
    const event = raw as TransitionEvent;
    if (!event.viewTransition || reduced()) return;
    apply(event.activation?.entry?.url);
  });
  window.addEventListener('pagereveal', (raw) => {
    const event = raw as TransitionEvent;
    if (!event.viewTransition || reduced()) return;
    const navigation = (
      window as unknown as { navigation?: { activation?: { from?: { url?: string } } } }
    ).navigation;
    apply(navigation?.activation?.from?.url);
    void event.viewTransition.finished.then(clear, clear);
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) clear();
  });
}

/** `<head>` 에 넣을 인라인 스크립트 본문. 빌드 때 한 번 만들어 모든 페이지가 같은 해시를 쓴다. */
export function morphRuntimeSource(): string {
  return `(() => {const pathKey = ${pathKey.toString()};const matchMorphItem = ${matchMorphItem.toString()};(${installMorph.toString()})(pathKey, matchMorphItem);})();`;
}
