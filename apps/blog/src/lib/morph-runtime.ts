/**
 * 목록 ↔ 상세 공유 요소 모핑의 브라우저 쪽 동작(NOR-267).
 *
 * `pagereveal` 은 첫 렌더 직전에 한 번만 오므로 지연 실행되는 모듈 스크립트에서는 놓친다. 그래서
 * 이 함수는 `<head>` 의 렌더 차단 인라인 스크립트로 주입된다(`MorphRuntime.astro`). 주입은
 * `Function.prototype.toString` 으로 하므로 **밖의 값을 참조하지 말고** 받은 인자만 써야 한다.
 */
export function installMorph(
  pathKey: (input: string) => string,
  matchMorphItem: <T extends { href: string }>(items: readonly T[], target: string) => T | null,
): void {
  const TITLE = 'morph-title';
  const IMAGE = 'morph-image';
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** 마지막으로 누른 목록 항목. 같은 목적지가 둘(캐러셀과 카드)이면 누른 쪽을 고른다. */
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
      ? element.checkVisibility({ visibilityProperty: true })
      : true;

  const name = (element: Element | null, value: string) => {
    if (element instanceof HTMLElement) element.style.setProperty('view-transition-name', value);
  };

  const nameParts = (root: ParentNode) => {
    name(root.querySelector('[data-morph-title]'), TITLE);
    name(root.querySelector('[data-morph-image]'), IMAGE);
  };

  /** 목록 항목 밖에 있는 상세 쪽 제목·이미지에 이름을 붙인다. */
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
    const matches = counterpart
      ? itemsOf().filter((item) => matchMorphItem([item], counterpart))
      : [];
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
  // 뒤로 가기 캐시에서 돌아온 문서에 지난 이름이 남지 않게 한다.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) clear();
  });
  // pathKey 는 matchMorphItem 이 쓰므로 주입 쪽에서 함께 정의된다.
  void pathKey;
}
