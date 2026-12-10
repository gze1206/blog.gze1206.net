import type { BookLookupResponse } from './api.js';

export interface BookLookupNotice {
  /** `info` 는 채웠거나 없는 것이 확인된 경우, `warning` 은 물어보지 못한 경우다. */
  readonly tone: 'info' | 'warning';
  readonly text: string;
}

const FAILURE_TEXT = {
  network: '서지 제공처에 연결하지 못했습니다.',
  timeout: '서지 제공처가 제때 응답하지 않았습니다.',
  http: '서지 제공처가 오류를 돌려주었습니다.',
  auth: '서지 제공처가 인증키를 받아들이지 않았습니다. 인증키를 확인하세요.',
  quota: '서지 제공처의 호출 한도에 걸렸습니다.',
  parse: '서지 제공처의 응답을 읽지 못했습니다.',
  provider: '서지 제공처에서 오류가 발생했습니다.',
} as const;

/**
 * 조회 결과를 사용자에게 보일 문구로 바꾼다.
 *
 * "없음"과 "못 물어봄"은 다음에 할 일이 다르다. 없으면 직접 적는 것이 맞고, 못 물어봤다면 잠시 뒤
 * 다시 눌러 볼 수도 있다. 어느 경우에도 직접 입력으로 등록할 수 있다고 알린다.
 */
export function bookLookupNotice(result: BookLookupResponse): BookLookupNotice {
  switch (result.status) {
    case 'found':
      return {
        tone: 'info',
        text: `${result.metadata?.source ?? '서지 제공처'}에서 채웠습니다. 틀린 곳은 고치세요.`,
      };
    case 'not_found':
      return {
        tone: 'info',
        text: '서지 제공처에 이 ISBN 이 없습니다. 제목과 저자를 직접 적어 넣으세요.',
      };
    case 'not_found_partial':
      return {
        tone: 'warning',
        text: '국립중앙도서관에는 이 ISBN 이 없고, 보조 제공처 일부는 조회하지 못했습니다. 잠시 뒤 다시 조회하거나 직접 적어 등록하세요.',
      };
    case 'unconfigured':
      return {
        tone: 'warning',
        text: '서지 조회 인증키가 설정되어 있지 않습니다. 제목과 저자를 직접 적어 등록하세요.',
      };
    case 'failed':
      return {
        tone: 'warning',
        text: `${FAILURE_TEXT[result.reason ?? 'provider']} 잠시 뒤 다시 조회하거나 직접 적어 등록하세요.`,
      };
  }
}
