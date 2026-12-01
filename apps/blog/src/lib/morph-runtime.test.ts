import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { morphRuntimeSource } from './morph-runtime';

type Listener = (event: unknown) => void;

/** 가짜 요소: 속성(dataset)·자식 선택·스타일 기록만 흉내 낸다. */
class FakeElement {
  style = {
    names: new Map<string, string>(),
    setProperty(name: string, value: string) {
      this.names.set(name, value);
    },
    removeProperty(name: string) {
      this.names.delete(name);
    },
  };
  dataset: Record<string, string> = {};
  children: Record<string, FakeElement> = {};
  constructor(public label: string) {}
  querySelector(selector: string) {
    return this.children[selector] ?? null;
  }
  closest() {
    return null;
  }
  checkVisibility() {
    return true;
  }
}

const setup = (
  items: { href: string; title: FakeElement; image?: FakeElement }[],
  detail?: {
    title: FakeElement;
    image?: FakeElement;
  },
) => {
  const listeners = new Map<string, Listener[]>();
  const add = (type: string, listener: Listener) =>
    listeners.set(type, [...(listeners.get(type) ?? []), listener]);
  const elements = items.map((item) => {
    const element = new FakeElement(`item:${item.href}`);
    element.dataset['morphHref'] = item.href;
    element.children['[data-morph-title]'] = item.title;
    if (item.image) element.children['[data-morph-image]'] = item.image;
    return element;
  });
  const sandbox = {
    window: {
      addEventListener: add,
      matchMedia: () => ({ matches: false }),
      navigation: { activation: { from: { url: 'https://gze1206.net/portfolio' } } },
    },
    document: {
      addEventListener: () => undefined,
      querySelectorAll: (selector: string) =>
        selector === '[data-morph-href]'
          ? elements
          : elements.flatMap((element) => Object.values(element.children)),
      querySelector: (selector: string) =>
        selector.includes('data-morph-title')
          ? (detail?.title ?? null)
          : selector.includes('data-morph-image')
            ? (detail?.image ?? null)
            : null,
    },
    HTMLElement: FakeElement,
    Element: FakeElement,
    URL,
  };
  runInNewContext(morphRuntimeSource(), sandbox);
  const fire = (type: string, event: unknown) =>
    (listeners.get(type) ?? []).forEach((listener) => listener(event));
  return { fire, listeners };
};

describe('morphRuntimeSource', () => {
  it('NOR-267 AC-6: 주입된 스크립트는 밖의 이름 없이 격리된 환경에서 실행된다', () => {
    const { listeners } = setup([]);
    expect([...listeners.keys()].sort()).toEqual(['pagereveal', 'pageshow', 'pageswap']);
  });

  it('NOR-267 AC-6: 떠날 때 목적지와 같은 항목의 제목·이미지에만 이름이 붙는다', () => {
    const titleA = new FakeElement('titleA');
    const imageA = new FakeElement('imageA');
    const titleB = new FakeElement('titleB');
    const { fire } = setup([
      { href: '/portfolio/a', title: titleA, image: imageA },
      { href: '/portfolio/b', title: titleB },
    ]);
    fire('pageswap', {
      viewTransition: { finished: Promise.resolve() },
      activation: { entry: { url: 'https://gze1206.net/portfolio/a/' } },
    });
    expect(titleA.style.names.get('view-transition-name')).toBe('morph-title');
    expect(imageA.style.names.get('view-transition-name')).toBe('morph-image');
    expect(titleB.style.names.size).toBe(0);
  });

  it('NOR-267 AC-6: 맞는 항목이 없으면 상세 쪽 제목·이미지에 붙는다', () => {
    const detailTitle = new FakeElement('h1');
    const detailImage = new FakeElement('cover');
    const { fire } = setup([], { title: detailTitle, image: detailImage });
    fire('pageswap', {
      viewTransition: { finished: Promise.resolve() },
      activation: { entry: { url: 'https://gze1206.net/portfolio' } },
    });
    expect(detailTitle.style.names.get('view-transition-name')).toBe('morph-title');
    expect(detailImage.style.names.get('view-transition-name')).toBe('morph-image');
  });

  it('NOR-267 AC-6: 전환이 없거나 동작 줄이기이면 이름을 붙이지 않는다', () => {
    const title = new FakeElement('t');
    const { fire } = setup([{ href: '/portfolio/a', title }]);
    fire('pageswap', { viewTransition: null, activation: { entry: { url: '/portfolio/a' } } });
    expect(title.style.names.size).toBe(0);
  });

  it('NOR-267 AC-6: 도착하면 떠나온 주소와 같은 항목에 붙고 전환이 끝나면 지운다', async () => {
    const title = new FakeElement('t');
    const { fire } = setup([{ href: '/portfolio', title }]);
    let finish: () => void = () => undefined;
    fire('pagereveal', {
      viewTransition: { finished: new Promise<void>((resolve) => (finish = resolve)) },
    });
    expect(title.style.names.get('view-transition-name')).toBe('morph-title');
    finish();
    await Promise.resolve();
    await Promise.resolve();
    expect(title.style.names.size).toBe(0);
  });
});
