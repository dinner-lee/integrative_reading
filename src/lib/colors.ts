/**
 * 묶음 색 (분석 결과·보드·첫 화면 미리보기 공통). 서버·클라이언트 어디서나 쓸 수 있다.
 * matplotlib 기본 팔레트(tab10)와 같아서, 노트북식 그림의 색과 자료 표·묶음 판의 색이 맞는다.
 */
export const CLUSTER_COLORS = ["#1f77b4", "#ff7f0e", "#2ca02c", "#d62728", "#9467bd", "#8c564b", "#e377c2", "#7f7f7f", "#bcbd22", "#17becf"];

export function clusterColor(i: number) {
  return CLUSTER_COLORS[((i % CLUSTER_COLORS.length) + CLUSTER_COLORS.length) % CLUSTER_COLORS.length];
}

/** 교사 대시보드: 단계별 색 (Tableau 10에서 단계 순서대로) */
export const STAGE_COLORS: Record<string, string> = {
  presurvey: "#6b8e80",
  postsurvey: "#b07aa1",
  plan: "#4e79a7",
  collect: "#f28e2b",
  analyze: "#e15759",
  prep: "#edc948",
  organize: "#76b7b2",
  write: "#59a14f",
  reflect: "#b07aa1",
  peer: "#9c755f",
  none: "#bab0ac",
};
