from main import EvidenceIn, evidence


def test_candidates_are_ranked_deduplicated_and_limited_per_material():
    result = evidence(EvidenceIn(clusters=[{"id": "c", "keywords": ["기후", "변화"], "docs": [
        {"id": "a", "title": "A", "text": "기후 변화가 심하다. 기후 변화가 심하다. 기후가 덥다. 변화가 빠르다."},
        {"id": "b", "title": "B", "text": "기후 변화가 문제다. 사과를 먹는다."},
    ]}]))["clusters"][0]["sentences"]
    assert result and all(hit["score"] > 0 for hit in result)
    assert sum(hit["materialId"] == "a" for hit in result) <= 2
    assert len({hit["sentence"] for hit in result}) == len(result)
    assert result == sorted(result, key=lambda hit: -hit["score"])
    assert evidence(EvidenceIn(clusters=[{"id": "empty", "keywords": [], "docs": []}]))["clusters"][0]["sentences"] == []


def test_resolves_selected_reference_without_changing_candidates():
    cluster = {"id": "c", "keywords": [], "refs": [{"materialId": "a", "sentenceNo": 2}], "docs": [{"id": "a", "title": "A", "text": "첫 문장이다. 둘째 문장이다."}]}
    result = evidence(EvidenceIn(clusters=[cluster]))["clusters"][0]
    assert result["sentences"] == []
    assert result["resolved"] == [{"materialId": "a", "sentenceNo": 2, "sentence": "둘째 문장이다."}]
