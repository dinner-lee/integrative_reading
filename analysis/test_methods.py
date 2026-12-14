"""낱말 뽑는 방식 3가지(tfidf·lda·deep): 응답 모양이 같고, LDA 는 씨앗을 고정하면 재현되고, 자료가 적으면 TF-IDF 로 대신한다."""
import numpy as np

import mining
from mining import Doc
from phrases import phrase_map

A = ["철근 배근 검토가 끝났다.", "철근 간격 확인이 남았다.", "거푸집 해체 순서를 정했다.", "철근 배근 도면을 고쳤다.", "콘크리트 타설 일정을 잡았다.", "거푸집 해체 뒤 철근 간격을 쟀다."]
B = ["김치찌개 양념을 만들었다.", "두부 손질을 먼저 했다.", "김치찌개 양념이 짰다.", "두부 손질 뒤 육수를 냈다.", "육수 맛을 봤다.", "김치찌개 육수가 진했다."]
DOCS = [Doc(id="a", title="", text=" ".join(A * 4)), Doc(id="b", title="", text=" ".join(B * 4))]
SHAPE = {"count", "distinctiveness", "influence", "variants", "hits", "forms", "topic"}


def test_lda_reproducible_topics_and_fallback(monkeypatch):
    import phrases

    monkeypatch.setattr(phrases, "LDA_MIN_SENTENCES", 30)  # 이 시험 자료는 문장 48개
    one = phrase_map([], DOCS, settings={"method": "lda", "topics": 2})
    two = phrase_map([], DOCS, settings={"method": "lda", "topics": 2})
    assert one["methodUsed"] == "lda" and one == two  # 씨앗 고정 → 같은 결과
    assert all(SHAPE <= set(n) and 0 <= n["influence"] <= 1 and 0 <= n["distinctiveness"] <= 1 for n in one["nodes"]) and one["table"]
    topic = {n["id"]: n["topic"] for n in one["nodes"]}
    assert topic["철근 배근"] == topic["거푸집 해체"] != topic["두부 손질"] == topic["김치찌개 육수"]  # 공사 말과 요리 말이 다른 주제
    assert phrase_map([], DOCS, settings={"method": "lda", "topics": 2, "seed": 7}) == phrase_map([], DOCS, settings={"method": "lda", "topics": 2, "seed": 7})  # 다른 씨앗도 같은 입력이면 같은 결과
    assert len(one["topics"]) == 2 and all(len(t["sentences"]) == 2 and t["name"] for t in one["topics"])
    assert phrase_map([], DOCS, settings={"method": "lda", "topics": 2, "seed": 7})["methodUsed"] == "lda"
    small = phrase_map([], [Doc(id="a", title="", text=" ".join(A))], settings={"method": "lda"})
    assert small["methodUsed"] == "tfidf" and "지금 문장 6개" in small["notice"] and small["nodes"]  # 문장 6개 → 대신 TF-IDF
    monkeypatch.undo()  # 실제 기준(90문장): 48문장 자료는 LDA 를 못 고른다 — 까닭과 모자란 양을 함께 돌려준다
    real = phrase_map([], DOCS, settings={"method": "lda", "topics": 2})
    assert real["methodUsed"] == "tfidf" and real["ldaMinSentences"] == 90 and "문장 90개(뉴스 약 4건)" in real["ldaBlocked"] and real["ldaBlocked"] in real["notice"]
    assert phrase_map([], DOCS)["ldaBlocked"] == real["ldaBlocked"]  # 다른 방식일 때도 알려 준다(화면이 LDA 를 미리 막는 데 쓴다)


def test_lda_fit_cached_across_questions_and_map_settings(tmp_path, monkeypatch):
    """미리 돌린 LDA(4단계 들어올 때)가 질문·지도 설정이 다른 요청에서도 그대로 쓰인다 → LDA 로 바꿀 때 기다리지 않음."""
    import cache
    import phrases

    monkeypatch.setenv("ANALYSIS_CACHE", str(tmp_path / "c.sqlite"))
    monkeypatch.setattr(phrases, "LDA_MIN_SENTENCES", 30)
    fits = []
    real = phrases._lda_fit
    monkeypatch.setattr(phrases, "_lda_fit", lambda *a: fits.append(1) or real(*a))
    pre = phrase_map([], DOCS, settings={"method": "lda", "topics": 2})
    n = len(fits)
    later = phrase_map(["철근 배근은 누가 검토하나?"], DOCS, settings={"method": "lda", "topics": 2, "top": 20})
    assert n > 0 and len(fits) == n and later["methodUsed"] == "lda" and later["topics"] == pre["topics"]
    assert cache.stats["hit:lda-fit"] >= 1


def test_deep_ranks_by_meaning_and_falls_back(monkeypatch):
    class Encoder:  # 「철근·거푸집·콘크리트」가 든 글은 [1,0], 나머지는 [0,1] 쪽을 가리키는 가짜 모델
        def encode(self, texts):
            return np.array([[1.0, 0.05 * (len(t) % 3)] if any(w in t for w in ("철근", "거푸집", "콘크리트")) else [0.05 * (len(t) % 3), 1.0] for t in texts])

    monkeypatch.setattr(mining, "get_embedding_model", lambda: Encoder())
    out = phrase_map(["철근 배근은 누가 검토하나?"], DOCS, settings={"method": "deep"})
    assert out["methodUsed"] == "deep" and all(SHAPE <= set(n) and 0 <= n["influence"] <= 1 for n in out["nodes"]) and out["table"]
    inf = {n["id"]: n["influence"] for n in out["nodes"]}
    assert inf["철근 배근"] > inf["김치찌개 양념"]  # 질문과 뜻이 가까운 말이 위
    assert any(l.get("semantic") for l in out["links"]) and all(0 < l["w"] <= 1 for l in out["links"])
    whole = phrase_map(["철근 배근은 누가 검토하나?"], DOCS, settings={"method": "deep", "byQuestion": False})
    assert {n["id"]: n["influence"] for n in whole["nodes"]} != inf  # 질문 우선을 끄면 자료 전체 기준
    monkeypatch.setattr(mining, "get_embedding_model", lambda: (_ for _ in ()).throw(OSError("모델 없음")))
    bad = phrase_map([], DOCS, settings={"method": "deep"})
    assert bad["methodUsed"] == "tfidf" and "뜻 모델" in bad["notice"] and bad["nodes"]


def test_lda_params_and_distinctiveness_scale(monkeypatch):
    import phrases

    monkeypatch.setattr(phrases, "LDA_MIN_SENTENCES", 30)
    base = {"method": "lda", "topics": 2}
    a = phrase_map([], DOCS, settings=base)
    d = {n["id"]: n["distinctiveness"] for n in a["nodes"]}
    assert d["철근 배근"] > 0.6 and d["김치찌개 육수"] > 0.6  # 한 주제에만 나오는 말은 높다(주제 쏠림, 0~1 눈금)
    assert phrase_map([], DOCS, settings={**base, "ldaLambda": 1.0}) == a  # 기본값 = 예전 호출과 같다
    low = phrase_map([], DOCS, settings={**base, "ldaLambda": 0.0})  # 0 = 주제가 다른 글과 비교한 개성(TF-IDF 와 같은 눈금)
    assert {n["id"]: n["distinctiveness"] for n in low["nodes"]} != d
    for extra in ({"ldaAlpha": 0.3}, {"ldaEta": 0.3}, {"ldaMinDf": 2}):  # 손잡이마다 지도·주제가 정상으로 나온다
        r = phrase_map([], DOCS, settings={**base, **extra})
        assert r["methodUsed"] == "lda" and r["nodes"] and all(0 <= n["distinctiveness"] <= 1 for n in r["nodes"])
