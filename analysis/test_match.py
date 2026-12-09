from main import MatchIn, match


def test_match_and_empty_vocabulary():
    result = match(MatchIn(questions=["기후 변화는 무엇인가요?", "!!!"], docs=[
        {"id": "a", "title": "기후", "text": "기후 변화가 심해졌다. 바다가 높아진다."},
        {"id": "b", "title": "음식", "text": "사과를 먹는다."},
    ]))["results"]
    assert result[0]["materials"]["a"]["score"] > result[0]["materials"]["b"]["score"]
    assert result[0]["top"][0]["sentenceNumber"] == 1
    assert all(hit["score"] == 0 for hit in result[1]["top"])
    assert match(MatchIn(questions=["!!!"], docs=[]))["results"][0]["top"] == []


def test_modes_and_fallback(monkeypatch):
    import numpy as np
    import mining

    class Encoder:
        def encode(self, texts):
            return np.array([[1., 0.], [0., 1.], [1., 0.]])

    monkeypatch.setattr(mining, "get_embedding_model", lambda: Encoder())
    monkeypatch.setattr(mining, "get_kiwi_sentences", lambda text: text.split("|"))
    docs = [mining.Doc("a", "자료", "사과|바나나")]
    tf = mining.match_questions(["사과"], docs, "tfidf")
    emb = mining.match_questions(["사과"], docs, "emb")
    hybrid = mining.match_questions(["사과"], docs, "hybrid")
    assert tf["results"][0]["top"][0]["sharedWords"] == ["사과"]
    assert emb["results"][0]["top"][0]["sentence"] == "바나나"
    hit = next(h for h in hybrid["results"][0]["top"] if h["sentence"] == "사과")
    assert abs(hit["score"] - (hit["tfidfScore"] + hit["embeddingScore"]) / 2) < 1e-9
    def fail():
        raise OSError("model unavailable")
    monkeypatch.setattr(mining, "get_embedding_model", fail)
    for mode in ("emb", "hybrid"):
        result = mining.match_questions(["사과"], docs, mode)
        assert result["fallback"] and result["results"] == tf["results"]


def test_top_count():
    docs = [{"id": "a", "title": "기후", "text": "기후가 바뀐다. 바다가 높아진다. 비가 많이 온다. 눈이 적게 온다."}]
    assert len(match(MatchIn(questions=["기후"], docs=docs))["results"][0]["top"]) == 3
    assert len(match(MatchIn(questions=["기후"], docs=docs, top=4))["results"][0]["top"]) == 4
