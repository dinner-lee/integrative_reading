from main import FacetsIn, facets


def test_facets_count_sentences_and_empty_cells():
    result = facets(FacetsIn(facets=[{"name": "개인정보", "words": ["개인정보", "보호"]}, {"name": "저작권", "words": ["저작권"]}], docs=[
        {"id": "a", "title": "자료", "text": "개인정보를 보호한다. 개인정보가 유출됐다. 다른 이야기다."},
        {"id": "b", "title": "빈 자료", "text": "사과를 먹는다."},
    ]))["rows"]
    assert [x["sentenceNumber"] for x in result[0]["materials"]["a"]] == [1, 2]
    assert result[0]["materials"]["b"] == []
    assert result[1]["materials"]["a"] == []
