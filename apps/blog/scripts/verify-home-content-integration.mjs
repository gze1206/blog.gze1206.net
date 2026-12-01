const REQUIRED_FRAGMENTS = [
  ['getProfile', 'home must load profile through getProfile'],
  ['getVisibleExperiences', 'home must load visible experiences through getVisibleExperiences'],
  ['profile.data.headline', 'home must render the profile headline'],
  ['profile.data.introduction', 'home must render the profile introduction'],
  ['profile.data.skills', 'home must render profile skills'],
  ['career &&', 'home must hide the fact row when no experience is visible'],
];

/**
 * Check that the home page receives personal data through its public content boundaries.
 *
 * 홈 첫 화면은 `HomeHero.astro` 가 그리므로 호출하는 쪽에서 홈 페이지와 그 컴포넌트의 소스를 이어 붙여 넘긴다(NOR-260).
 *
 * @param {string} source home page source with the hero component source
 * @returns {string[]} content integration contract violations
 */
export function verifyHomeContentIntegration(source) {
  const missing = REQUIRED_FRAGMENTS.filter(([fragment]) => !source.includes(fragment)).map(
    ([, message]) => message,
  );

  if (source.includes("getCollection('experience')")) {
    missing.push('home must not read experience collections directly');
  }

  return missing;
}
