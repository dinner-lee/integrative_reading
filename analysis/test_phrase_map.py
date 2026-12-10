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


def test_units_spacing_josa_and_subtraction():
    """사장님 예: 띄어쓰기 묶음으로 세고, 끝 조사는 떼고, 「생성 모델」=「생성모델」, 긴 말에 든 횟수는 한 낱말에서 뺀다."""
    from phrases import units

    got = [u[2] for u in units("생성 모델을 개선하는 방법, 생성모델이 위험하다.", set())]
    assert {"생성", "생성 모델", "생성 모델을 개선", "생성모델", "방법"} <= set(got) and "방법 생성모델" not in got, got
    text = " ".join(["생성 모델을 개선했다."] * 4 + ["생성모델이 위험하다."] * 3 + ["생성 모델은 빠르다."] * 3 + ["생성이 늦다."] * 5 + ["회장이 왔다."] * 4)
    out = phrase_map([], [Doc(id=str(i), title="", text=text if i == 0 else "빈 글이다.") for i in range(150)])
    nodes = {n["id"]: n for n in out["nodes"]}
    assert out["threshold"] == 5  # 150편 × 1/30
    assert nodes["생성 모델"]["count"] == 10 and set(nodes["생성 모델"]["forms"]) == {"생성 모델", "생성모델"}
    assert nodes["생성"]["count"] == 5 and nodes["생성"]["total"] == 12  # 12문장 중 「생성 모델」 속 7문장은 뺀다
    assert nodes["생성 모델을 개선"]["count"] == 4
    assert "회장" not in nodes and {"text": "회장", "count": 4} in out["dropped"]  # 4회 < 기준 5 → 탈락
    assert "회장" in {n["id"] for n in phrase_map([], [Doc(id="0", title="", text=text)])["nodes"]}  # 글 1편이면 기준 2
    assert "생성 모델" not in {n["id"] for n in phrase_map([], [Doc(id="0", title="", text=text)], settings={"exclude": ["생성모델"]})["nodes"]}


def test_threshold_and_influence():
    from phrases import influence, threshold

    assert [threshold(n) for n in (10, 30, 60, 61, 100, 300)] == [2, 2, 2, 3, 4, 10]
    assert threshold(300, 1 / 100) == 3 and threshold(10, 1 / 30, 5) == 5
    assert influence(10, 10, 1.0) == 1.0 and influence(10, 10, 0.0) == 0.6 and influence(1, 100, 0.0, 1, 0) < 0.2
    assert influence(5, 10, 0.9, 0.2, 0.8) > influence(10, 10, 0.1, 0.2, 0.8)  # 계수에 따라 개성이 이긴다


def test_common_words_lose_distinctiveness():
    docs = [Doc(id="a", title="", text="공식 사업 설명회가 열렸다. 철근 배근 검토가 끝났다. 공식 사업 일정이 나왔다. 철근 배근 도면이다.")]
    nodes = {n["id"]: n for n in phrase_map([], docs)["nodes"]}
    assert nodes["공식 사업"]["distinctiveness"] < 0.5 < nodes["철근 배근"]["distinctiveness"]
    assert not nodes["공식 사업"]["distinctive"] and nodes["철근 배근"]["influence"] > nodes["공식 사업"]["influence"]


def test_merge_overlapping_and_noise():
    """「인공지능 AI」는 「AI」로 합치고, 「AI ○○」 묶음은 2개만 남기고 나머지는 variants 로. 잡음(본문·맞다)은 뺀다. 끄면 그대로."""
    text = " ".join(["인공지능 AI다."] * 3 + ["AI 교육 계획이다.", "AI 교육 자료다.", "AI 교육이다.", "AI 기술 발전이다.", "AI 기술이다.", "AI 시대 준비다.", "AI 시대다.",
                     "인공지능 교육 계획이다.", "본문 내용이 맞다.", "본문 요약이 맞다.", "AI가 왔다.", "AI는 빠르다."])
    docs = [Doc(id="a", title="", text=text)]
    on = {n["id"]: n for n in phrase_map([], docs)["nodes"]}
    off = {n["id"]: n for n in phrase_map([], docs, settings={"merge": False, "noise": False})["nodes"]}
    assert {"인공지능 AI", "AI 교육", "AI 기술", "AI 시대", "본문", "맞다"} <= set(off) and off["AI 교육"]["count"] == 3
    assert "인공지능 AI" not in on and "본문" not in on and "맞다" not in on
    assert on["AI 교육"]["count"] == 4 and {"text": "인공지능 교육", "count": 1} in on["AI 교육"]["variants"]  # 「인공지능 교육」도 같은 말
    assert len([k for k in on if k.startswith("AI ")]) == 2 and "AI 시대" in {v["text"] for v in on["AI"]["variants"]}
    assert on["AI"]["count"] == 5 and "인공지능" in on["AI"]["forms"]  # 3(인공지능 AI) + 2(AI 혼자)
    assert [x["text"] for x in phrase_map([], docs)["noise"]] == ["맞다", "본문"] or {x["text"] for x in phrase_map([], docs)["noise"]} == {"맞다", "본문"}


def test_table_statuses_and_top():
    """설정 화면 표: 후보마다 상태가 붙고, 지도에 올릴 개수(top)를 줄이면 넘친 말은 「순위 밖」이 된다."""
    text = " ".join(["생성 모델을 개선했다."] * 4 + ["생성이 늦다."] * 6 + ["회장이 왔다."] * 3 + ["본문 내용이다."] * 2 + ["AI 교육이다.", "AI 교육 계획이다.", "AI 기술이다.", "AI 기술 발전이다.", "AI 시대다.", "AI 시대 준비다."])
    docs = [Doc(id=str(i), title="", text=text if i == 0 else "빈 글이다.") for i in range(100)]
    out = phrase_map([], docs, settings={"exclude": ["생성"], "top": 10})
    st = {r["text"]: r for r in out["table"]}
    assert out["threshold"] == 4 and st["회장"]["status"] == "below" and st["생성"]["status"] == "excluded" and st["본문"]["status"] == "noise"
    assert st["AI 시대"]["status"] == "folded" and st["AI 시대"]["into"] in ("AI", "AI 교육", "AI 기술")
    on_map = [r["text"] for r in out["table"] if r["status"] == "map"]
    assert on_map == [n["id"] for n in out["nodes"]] and len(on_map) <= 10
    wide = phrase_map([], docs, settings={"exclude": ["생성"], "top": 60})
    assert len(wide["nodes"]) >= len(out["nodes"]) and not [r for r in wide["table"] if r["status"] == "rank"]
