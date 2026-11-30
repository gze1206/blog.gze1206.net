/** 항목 수록 여부만 정한다. 공개 저장소의 원본 데이터를 숨기는 기능은 아니다. */
export function selectProjects<
  T extends {
    readonly data: {
      readonly showInPortfolio?: boolean | undefined;
      readonly showInResume?: boolean | undefined;
    };
  },
>(entries: readonly T[], target: 'portfolio' | 'resume'): T[] {
  return entries.filter(({ data }) =>
    target === 'portfolio' ? (data.showInPortfolio ?? true) : (data.showInResume ?? true),
  );
}
