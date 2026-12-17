/** 한국어 조사·어미 떼기(추천 검색어 거르기·뉴스 검색 낱말 나누기가 함께 씀). 화면·서버 어디서나 쓰는 순수 함수만. */
export const PARTICLE = /(에서는|에게서|으로서|으로써|으로|에서|에게|께서|까지|부터|처럼|보다|하는|한|은|는|이|가|을|를|의|와|과|로|도|만|께|에|들)$/;

/**
 * 낱말 끝의 흔한 조사·어미를 한 번 뗀다(회사의→회사, 회사가→회사, 제약사에서→제약사). 떼고 남는 게 2글자 미만이면 그대로(회의, 나라).
 * ponytail: 받침 규칙 없이 글자로만 보므로 어린이→어린, 고양이→고양, 고속도로→고속도처럼 원래 낱말 끝을 떼기도 한다(검사에 적어 둠). 잦으면 예외 목록을 둔다.
 */
export function stripParticle(word: string) {
  const w = word.trim();
  const m = w.match(PARTICLE);
  return m && w.length - m[0].length >= 2 ? w.slice(0, -m[0].length) : w;
}

/** 낱말 칩용: 조사에 더해 물음·서술 어미까지 떼어 검색에 쓸 말머리만(일자리가→일자리, 영향을→영향, 공정한가→공정, 사용하는지→사용). 두 번까지 뗀다 */
const ENDING = /(이라는|이라고|에게는|으로는|에서도|하는가|하는지|되는가|되는지|이란|라는|라고|에는|에도|로는|인가|일까|할까|까요|는가|은가|인지|는지|이다|한다|된다|했다|하다|되다|하는|되는|하게|되게|이며|하며|하고|해서|하여|했을|할|될|된|까)$/;
export function stemWord(word: string) {
  const w = word.trim().replace(/[?!.,「」"'()~…]/g, "");
  const m = w.match(ENDING);
  if (m && w.length - m[0].length >= 2) return w.slice(0, -m[0].length); // 어미는 한 번만(줄어들까→줄어들)
  const p = stripParticle(w);
  return p === w ? w : stripParticle(p); // 조사는 두 번까지(학생들의→학생)
}
