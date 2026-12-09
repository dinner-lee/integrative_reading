from mining import Doc
from phrases import phrase_map


def test_phrase_map_nodes_links_kwic():
    docs = [Doc(id="a", title="A", text="설계 책임이 불분명하다. 설계 책임은 여전히 불분명하다. 검증 소프트웨어로 다시 계산해야 한다."),
            Doc(id="b", title="B", text="검증 소프트웨어가 결과를 다시 계산했다. 설계 책임 기록이 필요하다.")]
    out = phrase_map(["설계 책임은 누구에게 있나?"], docs)
    nodes = {n["id"]: n for n in out["nodes"]}
    assert nodes["설계 책임"]["count"] == 3 and nodes["설계 책임"]["inQuestion"]
    assert nodes["불분명하다"]["kind"] == "predicate" and not nodes["불분명하다"]["inQuestion"]
    assert {(h["materialId"], h["sentenceNumber"]) for h in nodes["설계 책임"]["hits"]} == {("a", 1), ("a", 2), ("b", 2)}
    pairs = {(l["source"], l["target"]): l for l in out["links"]}
    assert pairs[("불분명하다", "설계 책임")]["count"] == 2
    assert all(0 < l["w"] <= 1 for l in out["links"])
