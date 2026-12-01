/**
 * 캐러셀 진단 패널(NOR-271). 주소에 `?debug=carousel` 이 있을 때만 `PortfolioHero` 가 동적으로
 * 불러온다. 본문이 비어 보이는 순간에 이 패널을 읽거나 복사해 보내면 원인을 가릴 수 있다.
 */
import { diagnoseCarousel, type SlideSnapshot } from './carousel-diagnosis';

const PANEL = 'data-carousel-debug';

const readSlide = (slide: HTMLElement): SlideSnapshot => {
  const body = slide.querySelector<HTMLElement>('.portfolio-hero__body');
  const slideStyle = getComputedStyle(slide);
  const bodyStyle = body ? getComputedStyle(body) : undefined;
  return {
    inert: slide.inert,
    visibility: slideStyle.visibility,
    opacity: Number(slideStyle.opacity),
    bodyVisibility: bodyStyle?.visibility ?? 'missing',
    bodyOpacity: bodyStyle ? Number(bodyStyle.opacity) : 0,
    bodyHeight: body?.getBoundingClientRect().height ?? 0,
    bodyText: body?.textContent ?? '',
    animations: slide.getAnimations({ subtree: true }).length,
    inlineStyle: slide.getAttribute('style'),
  };
};

/** 화면에 띄울 진단 문장을 만든다. 캐러셀마다 한 덩어리다. */
export function describeCarousels(): string {
  const heroes = [...document.querySelectorAll<HTMLElement>('[data-portfolio-hero]')];
  const lines = [
    `UA: ${navigator.userAgent}`,
    `viewport: ${window.innerWidth}x${window.innerHeight}  hidden=${document.hidden}  reducedMotion=${window.matchMedia('(prefers-reduced-motion: reduce)').matches}`,
    `heroes: ${heroes.length}`,
  ];
  heroes.forEach((hero, h) => {
    const slides = [...hero.querySelectorAll<HTMLElement>('[data-slide]')];
    const snaps = slides.map(readSlide);
    const transitioning = snaps.some((snap) => snap.animations > 0);
    const status = hero.querySelector('[data-status]')?.textContent ?? '-';
    const problems = diagnoseCarousel({ slides: snaps, transitioning });
    lines.push('', `[hero ${h}] status=${status} transitioning=${transitioning}`);
    snaps.forEach((snap, i) => {
      lines.push(
        `  #${i + 1} ${snap.inert ? 'inert ' : 'ACTIVE'} slide vis=${snap.visibility} op=${snap.opacity}` +
          ` | body vis=${snap.bodyVisibility} op=${snap.bodyOpacity} h=${Math.round(snap.bodyHeight)}` +
          ` text=${snap.bodyText.trim().length}자 | anim=${snap.animations} style=${JSON.stringify(snap.inlineStyle)}`,
      );
    });
    lines.push(problems.length > 0 ? `  문제: ${problems.join(' / ')}` : '  문제: 없음');
  });
  return lines.join('\n');
}

/** 패널을 한 번만 붙이고 0.5초마다 갱신한다. 이미 있으면 아무것도 하지 않는다. */
export function mountCarouselDebug(): void {
  if (document.querySelector(`[${PANEL}]`)) return;
  const panel = document.createElement('aside');
  panel.setAttribute(PANEL, '');
  panel.setAttribute('aria-label', '캐러셀 진단');
  Object.assign(panel.style, {
    position: 'fixed',
    left: '8px',
    bottom: '8px',
    zIndex: '2147483647',
    maxWidth: 'min(96vw, 44rem)',
    maxHeight: '60vh',
    overflow: 'auto',
    padding: '8px',
    background: 'rgba(0,0,0,0.88)',
    color: '#9fe870',
    font: '11px/1.4 ui-monospace, monospace',
    borderRadius: '6px',
  });
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.textContent = '복사';
  copy.style.cssText = 'float:right;margin-left:8px;color:#000;background:#9fe870;padding:2px 8px;';
  const text = document.createElement('pre');
  text.style.cssText = 'margin:0;white-space:pre-wrap;word-break:break-all;';
  panel.append(copy, text);
  document.body.append(panel);
  const refresh = () => {
    if (!panel.isConnected) {
      clearInterval(timer);
      return;
    }
    text.textContent = describeCarousels();
  };
  copy.addEventListener('click', () => {
    void navigator.clipboard?.writeText(text.textContent ?? '').catch(() => undefined);
  });
  const timer = setInterval(refresh, 500);
  refresh();
}
