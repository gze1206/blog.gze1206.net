/**
 * 캐러셀 본문이 비는 현상의 진단(NOR-271). 브라우저에서 읽은 값(`SlideSnapshot`)을 받아 문제 목록을
 * 돌려주는 순수 함수다. 진단 모드(`?debug=carousel`)와 단위 검증이 같은 규칙을 쓴다.
 */

export interface SlideSnapshot {
  inert: boolean;
  /** 슬라이드의 계산된 visibility. */
  visibility: string;
  /** 슬라이드의 계산된 opacity. */
  opacity: number;
  /** 본문(`.portfolio-hero__body`)의 계산된 visibility. 상속값이 갱신되지 않으면 여기서 드러난다. */
  bodyVisibility: string;
  bodyOpacity: number;
  bodyHeight: number;
  bodyText: string;
  /** 슬라이드와 그 자손에 걸려 있는 애니메이션 수. */
  animations: number;
  /** 슬라이드 요소의 `style` 속성 값. 없으면 null. */
  inlineStyle: string | null;
}

export interface CarouselSnapshot {
  slides: readonly SlideSnapshot[];
  /** 전환이 진행 중인가. 진행 중이면 일시적인 값은 문제로 세지 않는다. */
  transitioning: boolean;
}

/** 문제 코드를 `코드: 설명` 문자열로 돌려준다. 정상이면 빈 배열이다. */
export function diagnoseCarousel({ slides, transitioning }: CarouselSnapshot): string[] {
  if (transitioning) return [];
  const problems: string[] = [];
  const active = slides.filter((slide) => !slide.inert);
  if (active.length !== 1) {
    problems.push(`active-count: 보이는(비 inert) 슬라이드가 ${active.length}개다`);
  }
  for (const slide of active) {
    if (slide.visibility === 'hidden') problems.push('slide-visibility: 슬라이드가 hidden 이다');
    if (slide.opacity < 1) problems.push(`slide-opacity: 슬라이드 opacity ${slide.opacity}`);
    if (slide.bodyVisibility === 'hidden') {
      problems.push('body-visibility: 본문 visibility 가 hidden 이다(상속값 고착)');
    }
    if (slide.bodyOpacity < 1) problems.push(`body-opacity: 본문 opacity ${slide.bodyOpacity}`);
    if (slide.bodyHeight <= 0) problems.push('body-height: 본문 높이가 0 이다');
    if (slide.bodyText.trim() === '') problems.push('body-text: 본문에 글자가 없다');
    if (slide.animations > 0) {
      problems.push(`leftover-animation: 정지 상태에 애니메이션 ${slide.animations}개가 남았다`);
    }
    if (slide.inlineStyle?.trim()) {
      problems.push(`leftover-inline: 인라인 스타일이 남았다(${slide.inlineStyle.trim()})`);
    }
  }
  return problems;
}
