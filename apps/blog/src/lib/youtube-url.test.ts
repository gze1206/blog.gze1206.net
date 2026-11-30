import { expect, it } from 'vitest';
import { youtubeId } from './youtube-url';

it('YouTube 영상 URL만 안전하게 ID로 변환한다', () => {
  expect(youtubeId('https://youtu.be/EXVeyw90joc')).toBe('EXVeyw90joc');
  expect(youtubeId('https://www.youtube.com/watch?v=EXVeyw90joc')).toBe('EXVeyw90joc');
  expect(youtubeId('https://youtube.com/shorts/EXVeyw90joc')).toBe('EXVeyw90joc');
  expect(youtubeId('https://youtube.com.evil.test/watch?v=EXVeyw90joc')).toBeNull();
  expect(youtubeId('https://youtu.be/invalid')).toBeNull();
});
