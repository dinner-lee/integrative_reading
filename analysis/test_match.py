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
