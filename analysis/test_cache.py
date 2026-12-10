"""캐시: 같은 입력은 다시 계산하지 않고, 자료·질문·설정이 바뀌면 바뀐 결과가 나온다(낡은 값 금지)."""
import cache
import phrases
from main import PhraseMapIn, map_phrases


def test_cache_hits_and_never_stale(tmp_path, monkeypatch):
    monkeypatch.setenv("ANALYSIS_CACHE", str(tmp_path / "c.sqlite"))
    calls = []
    real = phrases.units
    monkeypatch.setattr(phrases, "units", lambda s, stop, *a, **kw: calls.append(s) or real(s, stop, *a, **kw))
    a = {"id": "a", "title": "", "text": "철근 배근 검토가 끝났다. 철근 배근 도면이다."}
    b = {"id": "b", "title": "", "text": "구조 계산 결과다. 구조 계산 검증이다."}
    ids = lambda r: {n["id"] for n in r["nodes"]}
    first = map_phrases(PhraseMapIn(questions=[], docs=[a]))
    assert "철근 배근" in ids(first) and len(calls) == 2
    assert map_phrases(PhraseMapIn(questions=[], docs=[a])) == first and len(calls) == 2  # 새로고침: 다시 세지 않음
    both = map_phrases(PhraseMapIn(questions=[], docs=[a, b]))
    assert {"철근 배근", "구조 계산"} <= ids(both) and len(calls) == 4  # 자료 추가: 새 자료 2문장만 셈
    assert ids(map_phrases(PhraseMapIn(questions=[], docs=[b]))) == {"구조 계산"} and len(calls) == 4  # 자료 삭제: 결과는 바뀌고 다시 세지는 않음
    edited = {**a, "text": "철근 배근 검토가 끝났다. 거푸집 설치다. 거푸집 설치가 늦다."}
    assert "거푸집 설치" in ids(map_phrases(PhraseMapIn(questions=[], docs=[edited]))) and len(calls) == 7  # 자료 수정: 낡은 값 아님
    assert ids(map_phrases(PhraseMapIn(questions=[], docs=[a, b], settings={"exclude": ["구조계산"]}))) == {"철근 배근"} and len(calls) == 7  # 설정 변경: 다시 세지 않음
    assert "맞다" in ids(map_phrases(PhraseMapIn(questions=[], docs=[{"id": "n", "title": "", "text": "답이 맞다. 식이 맞다."}], settings={"noise": False})))
    assert "맞다" not in ids(map_phrases(PhraseMapIn(questions=[], docs=[{"id": "n", "title": "", "text": "답이 맞다. 식이 맞다."}])))  # 새 설정도 키에 들어간다
    q = map_phrases(PhraseMapIn(questions=["철근 배근은 누가 검토하나?"], docs=[a]))
    assert [n["inQuestion"] for n in q["nodes"] if n["id"] == "철근 배근"] == [True] and len(calls) == 9  # 질문 수정
    assert cache.stats["hit:res:phrase-map"] >= 1 and cache.bg_count() == 4  # 배경: 글 a, b, 고친 a, n


def test_background_lowers_common_words_but_not_topic_words(tmp_path, monkeypatch):
    """주제가 다른 글에도 나오는 말은 개성이 내려가고, 같은 주제 글만 쌓였을 때 주제어는 깎이지 않는다."""
    monkeypatch.setenv("ANALYSIS_CACHE", str(tmp_path / "c.sqlite"))
    doc = lambda i, t: {"id": str(i), "title": "", "text": t}
    for i in range(12):  # 다른 주제(요리) 글 12편: 「단계」는 여기에도 나온다
        map_phrases(PhraseMapIn(questions=[], docs=[doc(i, f"김치찌개 {i}번 끓이기 단계를 적었다. 양념 단계가 먼저다. 두부 손질 단계다.")]))
    for i in range(12):  # 같은 주제(철근) 글 12편
        map_phrases(PhraseMapIn(questions=[], docs=[doc(i, f"철근 배근 {i}차 검토 단계다. 철근 간격 확인 단계가 남았다. 거푸집 해체 단계다.")]))
    out = map_phrases(PhraseMapIn(questions=[], docs=[doc(0, "철근 배근 검토 단계다. 철근 간격 단계다. 철근 단계가 길다. 도면 단계다. 도면 철근이다.")]))
    d = {n["id"]: n["distinctiveness"] for n in out["nodes"]}
    assert out["backgroundDocs"] == 12, out["backgroundDocs"]  # 같은 주제 12편은 배경에서 빠짐
    assert d["단계"] < 0.5 < d["철근"], d
