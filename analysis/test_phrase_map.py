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
    assert "생성 모델을 개선" not in nodes and all(v["text"] != "생성 모델을 개선" for v in nodes["생성 모델"]["variants"])  # 「~을 개선(하다)」는 문장 조각이라 뺀다
    old = {n["id"]: n for n in phrase_map([], [Doc(id=str(i), title="", text=text if i == 0 else "빈 글이다.") for i in range(150)], settings={"longPhrase": 0})["nodes"]}
    assert {"text": "생성 모델을 개선", "count": 4} in old["생성 모델"]["variants"]  # 긴 구 보이기 0: 예전처럼 세고 「생성 모델」 아래로 접는다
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
    assert {"AI 교육", "AI 기술", "AI 시대"} <= set(on)  # 뜻이 달라지는 구는 셋까지 지도에 오른다
    assert on["AI"]["count"] == 5 and "인공지능" in on["AI"]["forms"]  # 3(인공지능 AI) + 2(AI 혼자)
    assert [x["text"] for x in phrase_map([], docs)["noise"]] == ["맞다", "본문"] or {x["text"] for x in phrase_map([], docs)["noise"]} == {"맞다", "본문"}


def test_table_statuses_and_top():
    """설정 화면 표: 후보마다 상태가 붙고, 지도에 올릴 개수(top)를 줄이면 넘친 말은 「순위 밖」이 된다."""
    text = " ".join(["생성 모델을 개선했다."] * 4 + ["생성이 늦다."] * 6 + ["회장이 왔다."] * 3 + ["본문 내용이다."] * 2 + ["AI 교육이다.", "AI 교육 계획이다.", "AI 기술이다.", "AI 기술 발전이다.", "AI 시대다.", "AI 시대 준비다.", "AI 평가다.", "AI 평가 기준이다."])
    docs = [Doc(id=str(i), title="", text=text if i == 0 else "빈 글이다.") for i in range(100)]
    out = phrase_map([], docs, settings={"exclude": ["생성"], "top": 10})
    st = {r["text"]: r for r in out["table"]}
    assert out["threshold"] == 4 and st["회장"]["status"] == "below" and st["생성"]["status"] == "excluded" and st["본문"]["status"] == "noise"
    assert st["AI 평가"]["status"] == "folded" and st["AI 평가"]["into"] in ("AI 교육", "AI 기술", "AI 시대")  # 같은 핵심 낱말의 넷째 구는 접힌다
    on_map = [r["text"] for r in out["table"] if r["status"] == "map"]
    assert on_map == [n["id"] for n in out["nodes"]] and len(on_map) <= 10
    wide = phrase_map([], docs, settings={"exclude": ["생성"], "top": 60})
    assert len(wide["nodes"]) >= len(out["nodes"]) and not [r for r in wide["table"] if r["status"] == "rank"]


def test_phrases_first():
    """구가 먼저: 「생성 모델」 10회·「생성」 단독 17회면 둘 다, 「생성」이 구 밖에서 기준 미만이면 구만 오르고 낱말은 구 아래로 접힌다."""
    both = " ".join(["생성 모델을 개선했다."] * 4 + ["생성모델은 빠르다."] * 6 + ["생성이 늦다."] * 17)
    out = phrase_map([], [Doc(id=str(i), title="", text=both if i == 0 else "빈 글이다.") for i in range(150)])  # 기준 5
    nodes = {n["id"]: n for n in out["nodes"]}
    assert nodes["생성 모델"]["count"] == 10 and nodes["생성"]["count"] == 17
    only = " ".join(["생성 모델을 개선했다."] * 4 + ["생성모델은 빠르다."] * 6 + ["생성이 늦다."] * 3)
    out = phrase_map([], [Doc(id=str(i), title="", text=only if i == 0 else "빈 글이다.") for i in range(150)])
    nodes = {n["id"]: n for n in out["nodes"]}
    st = {r["text"]: r for r in out["table"]}
    assert "생성 모델" in nodes and "생성" not in nodes and st["생성"]["status"] == "folded" and st["생성"]["into"] == "생성 모델"
    assert {"text": "생성", "count": 7} in nodes["생성 모델"]["variants"]
    # 구 우선 몫: 0이면 영향력 순 그대로, 1이면 자격 있는 구가 먼저 자리를 채운다. 길이 가산을 올리면 구의 영향력이 오른다.
    text = " ".join([f"낱말{i}이 있다." * 1 for i in range(1)] + ["가나 다라다."] * 2 + ["마바 사아다."] * 2 + [f"{w}가 크다." for w in "하늘 바다 구름 나무 바람 햇살 강물 들판 언덕 숲길 모래 파도".split() for _ in range(9)])
    docs = [Doc(id="a", title="", text=text)]
    phr = lambda s: [n["id"] for n in phrase_map([], docs, settings={"top": 10, **s})["nodes"] if " " in n["id"]]
    assert phr({"phraseShare": 0}) == [] and set(phr({"phraseShare": 1})) == {"가나 다라", "마바 사아"}
    inf = lambda b: {r["text"]: r["influence"] for r in phrase_map([], docs, settings={"phraseBoost": b})["table"]}["가나 다라"]
    assert inf(2.0) > inf(1.0)


def test_long_phrases_knob():
    """긴 구 보이기: 4묶음까지 세고, 조사가 달라도 같은 구로 합치고, 긴 구가 충분히 나오면 긴 구가 대표가 된다. 문장 조각은 뺀다."""
    text = " ".join(["생성 모델의 평가 기준이 나왔다."] * 3 + ["생성 모델 평가 기준을 고쳤다."] * 2 + ["생성 모델은 빠르다."] * 1 + ["디지털 건설기준을 활용했다."] * 3)
    docs = [Doc(id="a", title="", text=text)]
    def run(L):
        out = phrase_map([], docs, settings={"longPhrase": L})
        return {n["id"]: n for n in out["nodes"]}, {r["text"]: r for r in out["table"]}, out["phraseStages"]
    n0, t0, s0 = run(0)
    assert "생성 모델" in n0 and "생성 모델의 평가 기준" not in n0 and s0["longOnMap"] == 0 or all(r["words"] < 4 for r in t0.values())  # 0: 4묶음은 세지 않는다
    assert "디지털 건설기준을 활용" in t0  # 0: 문장 조각도 예전처럼 센다
    n1, t1, s1 = run(1)
    long = next(k for k in n1 if k.replace(" ", "").replace("의", "") == "생성모델평가기준")
    assert n1[long]["count"] == 5 and t1[long]["words"] == 4  # 「…의 평가 기준」3 + 「… 평가 기준」2 = 조사 달라도 한 구
    assert t1["생성 모델"]["status"] == "folded" and t1["생성 모델"]["into"] == long  # 긴 구가 대표, 짧은 구(밖에서 1번뿐)는 그 아래로
    assert "디지털 건설기준을 활용" not in t1 and "디지털 건설기준" in n1 and s1["longOnMap"] >= 1  # 문장 조각은 빼고 명사로 끝나는 구만
    both = " ".join(["생성 모델의 평가 기준이 나왔다."] * 3 + ["생성 모델은 빠르다."] * 4)
    nb = {n["id"] for n in phrase_map([], [Doc(id="a", title="", text=both)], settings={"longPhrase": 1})["nodes"]}
    assert {"생성 모델", "생성 모델의 평가 기준"} <= nb  # 짧은 구가 밖에서 따로 충분히 쓰이면 둘 다


def test_show_hide_override_top():
    """표에서 고른 강제 보이기는 순위 밖이어도 지도에, 숨기기는 분석엔 남고 지도에서만 빠진다(다음 순위가 올라온다)."""
    fruits = "사과 포도 딸기 수박 참외 자두 앵두 복숭아 바나나 귤 레몬 키위 망고 배 감 밤 호두 땅콩 고구마 감자 양파 마늘 당근 오이 호박".split()
    text = " ".join(f"{w}가 맛있다." for i, w in enumerate(fruits) for _ in range(3 + i % 4))
    docs = [Doc(id=str(i), title="", text=text if i == 0 else "빈 글이다.") for i in range(30)]
    base = phrase_map([], docs, settings={"top": 10})
    out_rank = [r["text"] for r in base["table"] if r["status"] == "rank"]
    on = [n["id"] for n in base["nodes"]]
    assert out_rank and len(on) == 10
    pin, hid = out_rank[-1], on[0]
    out = phrase_map([], docs, settings={"top": 10, "show": [pin], "hide": [hid]})
    ids = [n["id"] for n in out["nodes"]]
    st = {r["text"]: r["status"] for r in out["table"]}
    assert pin in ids and st[pin] == "map" and hid not in ids and st[hid] == "hidden" and len(ids) == 11
    assert [r["text"] for r in out["table"] if r["status"] == "map"] == ids
    both = phrase_map([], docs, settings={"top": 10, "show": [hid], "hide": [hid]})  # 둘 다면 숨기기가 이긴다
    assert hid not in [n["id"] for n in both["nodes"]]
