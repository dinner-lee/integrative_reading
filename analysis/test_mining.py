"""간단한 동작 확인: .venv/bin/python test_mining.py"""

import json

from mining import Doc, MiningOptions, run_lda, run_tfidf_kmeans
from preprocess import PreprocessOptions

SAMPLES = {
    "a": "자전거 통학은 학생의 건강을 지키고 체력을 높인다. 매일 자전거를 타면 심폐 기능이 좋아진다.",
    "b": "자전거 통학로에는 차도와 분리된 자전거 도로가 필요하다. 안전모 착용과 교통 안전 교육이 중요하다.",
    "c": "신상 자전거 할인 행사! 가벼운 알루미늄 자전거를 지금 구매하세요. 자전거 자전거 최저가.",
    "d": "학교 앞 교통사고를 줄이려면 통학로 안전 시설을 늘려야 한다. 횡단보도와 신호등 설치가 필요하다.",
    "e": "자전거 이용은 탄소 배출을 줄여 환경을 보호한다. 기후 변화 대응에 도움이 된다.",
    "f": "규칙적인 운동은 청소년 건강과 체력 향상에 효과적이다. 자전거 타기는 좋은 유산소 운동이다.",
}


def check_predicates():
    from phrases import predicates, relations

    p = dict(predicates("구조 계산 결과를 다시 계산해야 한다. 설계 책임이 불분명하다. 개발사가 책임을 져야 한다."))
    assert {"다시 계산하다", "책임을 지다", "불분명하다"} <= set(p), p
    rel, forms = relations(
        ["설계 책임이 불분명하다. 설계 책임은 여전히 불분명하다. 검증 소프트웨어로 결과를 다시 계산해야 한다. 검증 소프트웨어가 결과를 다시 계산했다."],
        ["설계 책임", "검증 소프트웨어", "결과"],
    )
    got = {(x["a"], x["b"]): x for x in rel}
    assert got[("설계 책임", "불분명하다")]["count"] == 2 and got[("검증 소프트웨어", "다시 계산하다")]["count"] == 2, rel
    assert ("검증 소프트웨어", "결과") in got or ("결과", "검증 소프트웨어") in got, "구끼리 짝이 없음"
    assert rel[0]["count"] >= rel[-1]["count"] and "다시 계산해" in forms["다시 계산하다"]
    print("predicates/relations ok", [(x["a"], x["b"], x["count"], x["pmi"]) for x in rel])


def main():
    check_predicates()
    docs = [Doc(k, k, v) for k, v in SAMPLES.items()]
    r = run_tfidf_kmeans(docs, PreprocessOptions(), MiningOptions())
    print("tfidf k=", r["k"], r["kCandidates"], r["metrics"])
    for c in r["clusters"]:
        print(" ", c["docIds"], [t["term"] for t in c["terms"][:5]])
    print("  top terms a:", r["docs"][0]["topTerms"][:3])
    assert sum(c["size"] for c in r["clusters"]) == len(docs)
    assert r["matrix"]["kind"] == "tfidf" and len(r["matrix"]["values"]) == len(docs)
    assert all("inertia" in c for c in r["kCandidates"]) and r["axes"][0].startswith("PC1")
    assert all(c["center"] is not None for c in r["clusters"])
    assert all("phrases" in c for c in r["clusters"]) and all("topPhrases" in d for d in r["docs"])
    assert any(" " in p["term"] for c in r["clusters"] for p in c["phrases"]), "구(여러 어절)가 하나도 없음"
    # 서술어·동시출현(연결 관계): 묶음마다 relations, 서술어 원문 모양 forms
    assert all("relations" in c for c in r["clusters"]) and isinstance(r["forms"], dict)
    rels = [x for c in r["clusters"] for x in c["relations"]]
    assert rels and all(x["count"] >= 1 and "pmi" in x for x in rels), rels
    assert any(x["kind"] == "predicate" for x in rels), "서술어 짝이 하나도 없음"
    assert all(x["b"] in r["forms"] for x in rels if x["kind"] == "predicate")
    print("  relations", [(x["a"], x["b"], x["count"]) for x in rels[:5]])
    print("  matrix", r["matrix"]["shape"], r["matrix"]["terms"][:5], "axes", r["axes"])

    r = run_lda(docs, PreprocessOptions(), MiningOptions(k=3))
    print("lda", r["metrics"], "perplexity by k", r["kCandidates"])
    assert r["matrix"]["kind"] == "count" and len(r["topicMap"]) == 3
    print("  topic map", r["topicMap"])
    for c in r["clusters"]:
        print(" ", c["docIds"], [t["term"] for t in c["terms"][:5]])
    print("  warnings:", r["warnings"])
    print("  payload bytes:", len(json.dumps(r, ensure_ascii=False)))


if __name__ == "__main__":
    main()
