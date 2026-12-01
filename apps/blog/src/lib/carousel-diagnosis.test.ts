import { describe, expect, it } from 'vitest';
import { diagnoseCarousel, type SlideSnapshot } from './carousel-diagnosis';

const slide = (patch: Partial<SlideSnapshot> = {}): SlideSnapshot => ({
  inert: false,
  visibility: 'visible',
  opacity: 1,
  bodyVisibility: 'visible',
  bodyOpacity: 1,
  bodyHeight: 120,
  bodyText: '제목',
  animations: 0,
  inlineStyle: null,
  ...patch,
});
const hidden = () => slide({ inert: true, opacity: 0 });

describe('diagnoseCarousel', () => {
  it('NOR-271 AC-2: 정상 정지 상태는 문제가 없다', () => {
    expect(
      diagnoseCarousel({ slides: [slide(), hidden(), hidden()], transitioning: false }),
    ).toEqual([]);
  });

  it('NOR-271 AC-2: 보이는 슬라이드가 하나가 아니면 알린다', () => {
    const none = diagnoseCarousel({ slides: [hidden(), hidden()], transitioning: false });
    const two = diagnoseCarousel({ slides: [slide(), slide()], transitioning: false });
    expect(none.join()).toContain('active-count');
    expect(two.join()).toContain('active-count');
  });

  it('NOR-271 AC-2: 슬라이드는 보이는데 본문 visibility 가 hidden 이면 알린다(상속 고착)', () => {
    const problems = diagnoseCarousel({
      slides: [slide({ bodyVisibility: 'hidden' }), hidden()],
      transitioning: false,
    });
    expect(problems.join()).toContain('body-visibility');
  });

  it('NOR-271 AC-2: 본문이 투명하거나 높이가 없거나 텍스트가 없으면 알린다', () => {
    const problems = diagnoseCarousel({
      slides: [slide({ bodyOpacity: 0.2, bodyHeight: 0, bodyText: '' }), hidden()],
      transitioning: false,
    });
    expect(problems.join()).toContain('body-opacity');
    expect(problems.join()).toContain('body-height');
    expect(problems.join()).toContain('body-text');
  });

  it('NOR-271 AC-2: 정지 상태에 남은 애니메이션과 인라인 스타일을 알린다', () => {
    const problems = diagnoseCarousel({
      slides: [slide({ animations: 2, inlineStyle: 'opacity: 1;' }), hidden()],
      transitioning: false,
    });
    expect(problems.join()).toContain('leftover-animation');
    expect(problems.join()).toContain('leftover-inline');
  });

  it('NOR-271 AC-2: 전환 중의 일시적 값은 문제로 세지 않는다', () => {
    expect(
      diagnoseCarousel({
        slides: [
          slide({ animations: 2, inlineStyle: 'opacity: 1;', bodyOpacity: 0.3 }),
          slide({ inert: true, animations: 1, inlineStyle: 'opacity: 1;', opacity: 1 }),
        ],
        transitioning: true,
      }),
    ).toEqual([]);
  });
});
