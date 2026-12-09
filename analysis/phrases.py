"""핵심 구(phrase) 뽑기: 형태소 낱말 대신 「검증 소프트웨어」「설계 책임」 같은 명사구.

1) Kiwi로 형태소를 나눈 뒤 이어진 명사(+접사)를 어절 단위로 묶어 1~3어절 후보를 만든다.
2) 묶음(또는 자료)마다 후보 빈도로 c-TF-IDF(BERTopic 방식)를 매긴다.
3) 뜻 임베딩(KR-SBERT)을 쓸 수 있으면 묶음 문장 평균과 후보의 코사인 유사도를 더하고(KeyBERT 방식),
   MMR로 서로 비슷한 구를 덜어 내 다양하게 고른다. 임베딩이 없으면 c-TF-IDF만 쓴다.
"""

from __future__ import annotations

import math
from collections import Counter

import numpy as np

from preprocess import DEFAULT_STOPWORDS, clean_text, get_kiwi

NOUN = {"NNG", "NNP", "SL", "SH"}
GLUE = {"XSN", "XPN"}  # 투명+성, 윤리+적 처럼 명사에 붙는 접사
# 서술어(동사·형용사). 「하다·되다·있다」처럼 뜻이 너무 넓은 것은 목적어가 붙을 때만 쓴다(「역할을 하다」)
VERB = {"VV", "VA"}
LIGHT = {"하", "되", "있", "없", "같", "이", "아니", "않", "보", "주", "나", "오", "가"}
SUFFIX_VERB = {"XSV", "XSA"}
# 정도·이음 부사는 붙이지 않는다(「여전히 불분명하다」→「불분명하다」). 「다시·직접·제대로」처럼 뜻을 바꾸는 부사만 붙는다.
WEAK_ADV = {"여전히", "매우", "너무", "아주", "더", "가장", "잘", "또", "또한", "특히", "정말", "많이", "좀", "이미", "아직", "모두", "함께", "바로", "곧", "항상", "거의", "꼭", "반드시", "그리고", "그러나", "하지만", "즉", "또는", "및", "왜", "어떻게", "이렇게", "그렇게", "다", "훨씬", "점점", "결국", "먼저", "보다", "그냥", "다만", "따라서", "그래서"}  # 계산+하다, 중요+하다
EXTRA_STOP = {"최근", "당해", "경우", "관련", "때문", "이번", "가지", "부분", "내용", "문제", "생각", "사람들", "일부", "예전", "현재", "대부분"}


def predicates(text: str, stopwords: set[str] | None = None) -> list[tuple[str, str]]:
    """문장 속 서술어를 (기본형, 원문 모양)으로 돌려준다.
    「다시 계산해야」→ (다시 계산하다, 다시 계산해), 「책임을 져야」→ (책임을 지다, 책임을 져), 「불분명하다」→ (불분명하다, 불분명하)
    앞에 부사(MAG)가 있으면 붙이고, 없고 바로 앞이 「명사+을/를」이면 목적어를 붙인다."""
    stop = (set(DEFAULT_STOPWORDS) | EXTRA_STOP) if stopwords is None else stopwords
    text = clean_text(text)
    toks = get_kiwi().tokenize(text)
    tag = lambda i: toks[i].tag.split("-")[0] if 0 <= i < len(toks) else ""
    out = []
    for i, t in enumerate(toks):
        k = tag(i)
        if k in VERB:
            head, start, lemma = i, i, t.form + "다"
            light = t.form in LIGHT
        elif k in SUFFIX_VERB and tag(i - 1) in NOUN | {"XR", "MAG"}:
            n = toks[i - 1]
            if n.form in stop:
                continue
            head, start, lemma, light = i, i - 1, n.form + t.form + "다", False
            if tag(i - 2) == "XPN":  # 불+분명+하다 처럼 접두사가 따로 나뉜 경우
                lemma, start = toks[i - 2].form + lemma, i - 2
        else:
            continue
        if tag(start - 1) == "MAG" and toks[start - 1].form not in WEAK_ADV:
            lemma, start = toks[start - 1].form + " " + lemma, start - 1
        elif tag(start - 1) == "JKO" and tag(start - 2) in NOUN and toks[start - 2].form not in stop:
            lemma, start = f"{toks[start - 2].form}{toks[start - 1].form} {lemma}", start - 2
        elif light:
            continue
        end = toks[head].start + toks[head].len
        out.append((lemma, text[toks[start].start : end]))
    return out


def candidates(text: str, stopwords: set[str] | None = None, max_words: int = 3, with_predicates: bool = False) -> Counter:
    """명사가 이어진 구간을 어절로 나눠 1~max_words 어절 구를 센다. 원문 띄어쓰기를 그대로 쓴다."""
    stop = (set(DEFAULT_STOPWORDS) | EXTRA_STOP) if stopwords is None else stopwords
    text = clean_text(text)
    out: Counter = Counter()
    run: list[tuple[int, int]] = []  # 어절(시작, 끝) — 띄어쓰기 없이 붙은 명사·접사는 한 어절

    def flush():
        for n in range(1, max_words + 1):
            for i in range(len(run) - n + 1):
                words = [text[a:b] for a, b in run[i : i + n]]
                if words[0] in stop or words[-1] in stop or len(set(words)) < n:
                    continue
                phrase = " ".join(words)
                if n == 1 and (len(phrase) < 2 or phrase.isdigit()):
                    continue
                out[phrase] += 1
        run.clear()

    for t in get_kiwi().tokenize(text):
        tag = t.tag.split("-")[0]
        if tag in NOUN or (tag in GLUE and run):
            if run and run[-1][1] == t.start:
                run[-1] = (run[-1][0], t.start + t.len)
            else:
                run.append((t.start, t.start + t.len))
        else:
            flush()
    flush()
    if with_predicates:  # 명사구 옆에 서술어도 후보로(「책임을 지다」「불분명하다」)
        out.update(lemma for lemma, _ in predicates(text, stop))
    return out


def _ctfidf(groups: list[Counter], vocab: list[str]) -> np.ndarray:
    """c-TF-IDF (BERTopic): tf(구, 묶음) × log(1 + 묶음당 평균 구 수 / 전체 빈도)"""
    tf = np.array([[g.get(p, 0) for p in vocab] for g in groups], dtype=float)
    tf = tf / np.maximum(tf.sum(axis=1, keepdims=True), 1)
    total = np.array([sum(g.get(p, 0) for g in groups) for p in vocab], dtype=float)
    avg = np.mean([sum(g.values()) for g in groups]) or 1
    return tf * np.log1p(avg / np.maximum(total, 1))


def _unit(v: np.ndarray) -> np.ndarray:
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def rank(groups: list[list[str]], top: int = 8, encode=None, diversity: float = 0.4, stopwords: list[str] | None = None) -> tuple[list[list[dict]], str]:
    """groups[i] = 그 묶음(자료)의 글 목록. 묶음마다 대표 구 top개를 {term, weight}로 돌려준다."""
    from mining import get_kiwi_sentences

    stop = set(stopwords if stopwords is not None else DEFAULT_STOPWORDS) | EXTRA_STOP
    counts = []
    for texts in groups:
        c: Counter = Counter()
        for t in texts:
            c.update(candidates(t, stop, with_predicates=True))
        counts.append(c)
    vocab = sorted({p for c in counts for p in c})
    if not vocab:
        return [[] for _ in groups], "none"
    ct = _ctfidf(counts, vocab)
    ct = ct / np.maximum(ct.max(axis=1, keepdims=True), 1e-9)
    method = "ctfidf"
    rel = None
    cand_vec = None
    if encode is not None:
        try:
            sents = [[s for t in texts for s in get_kiwi_sentences(t)] or texts for texts in groups]
            flat = [s for ss in sents for s in ss]
            vecs = _unit(np.asarray(encode(flat + vocab)))
            sent_vec, cand_vec = vecs[: len(flat)], vecs[len(flat) :]
            bounds = np.cumsum([0] + [len(ss) for ss in sents])
            group_vec = _unit(np.stack([sent_vec[a:b].mean(axis=0) for a, b in zip(bounds[:-1], bounds[1:])]))
            rel = np.clip(group_vec @ cand_vec.T, 0, 1)
            method = "keybert"
        except Exception:
            rel = None
            cand_vec = None
    out = []
    for g, c in enumerate(counts):
        # 더 긴 구 안에서만 나오는 짧은 구(「구조」⊂「구조 계산」)는 뺀다
        idx = [j for j, p in enumerate(vocab) if c.get(p) and not any(len(q) > len(p) and f" {p} " in f" {q} " and c[q] >= c[p] for q in c)]
        # 낱말 하나보다 여러 어절 구를 앞세운다 (뜻이 덜 단편적): 1어절 ×0.75, 2어절 ×1.1, 3어절 ×1.2
        score = {j: ((0.5 * ct[g, j] + 0.5 * rel[g, j]) if rel is not None else ct[g, j]) * (0.75, 1.1, 1.2)[min(vocab[j].count(" "), 2)] for j in idx}
        chosen: list[int] = []
        while idx and len(chosen) < top:
            def mmr(j):
                if not chosen:
                    return score[j]
                if cand_vec is not None:
                    dup = max(float(cand_vec[j] @ cand_vec[k]) for k in chosen)
                else:  # 임베딩 없이: 낱말이 겹치면 비슷한 구로 본다
                    w = set(vocab[j].split())
                    dup = max(len(w & set(vocab[k].split())) / len(w | set(vocab[k].split())) for k in chosen)
                return (1 - diversity) * score[j] - diversity * dup
            best = max(idx, key=lambda j: (mmr(j), -j))
            chosen.append(best)
            idx.remove(best)
        chosen.sort(key=lambda j: -score[j])  # MMR로 고른 뒤 점수 순으로 보여 준다
        out.append([{"term": vocab[j], "weight": round(float(score[j]), 4), "count": int(c[vocab[j]])} for j in chosen])
    return out, method


def relations(texts: list[str], keys: list[str], top: int = 12, stopwords: list[str] | None = None) -> tuple[list[dict], dict[str, list[str]]]:
    """같은 문장 안에 함께 나온 「핵심 구 ↔ 서술어」, 「핵심 구 ↔ 다른 핵심 구」 짝을 센다(동시출현 네트워크).
    keys = 이 묶음의 핵심 구. 짝마다 함께 나온 문장 수(count)와 PMI(log2 p(a,b)/(p(a)p(b)))를 주고,
    count가 큰 순(같으면 PMI 큰 순)으로 top개. forms = 서술어 기본형 → 원문 모양(원문 찾기 형광용)."""
    from mining import get_kiwi_sentences

    stop = set(stopwords if stopwords is not None else DEFAULT_STOPWORDS) | EXTRA_STOP
    keyset = [k for k in dict.fromkeys(keys) if k]
    sents = [s for t in texts for s in get_kiwi_sentences(t)]
    seen: Counter = Counter()
    pair: Counter = Counter()
    forms: dict[str, list[str]] = {}
    for s in sents:
        phrases = set(candidates(s, stop))
        ks = [k for k in keyset if k in phrases]
        preds = {}
        for lemma, surface in predicates(s, stop):
            preds.setdefault(lemma, surface)
            f = forms.setdefault(lemma, [])
            if surface not in f and len(f) < 6:
                f.append(surface)
        items = set(ks) | set(preds)
        seen.update(items)
        for a in ks:
            for b in items:
                # 구끼리는 한 번만(a<b), 겹치는 말(「책임」⊂「책임을 지다」)은 짝으로 보지 않는다
                if b == a or (b in keyset and b < a) or a in b or b in a:
                    continue
                pair[(a, b)] += 1
    n = max(len(sents), 1)
    out = []
    for (a, b), c in pair.items():
        pmi = math.log2(c * n / (seen[a] * seen[b]))
        out.append({"a": a, "b": b, "kind": "predicate" if b in forms else "phrase", "count": c, "pmi": round(pmi, 3)})
    out.sort(key=lambda r: (-r["count"], -r["pmi"], r["a"], r["b"]))
    out = out[:top]
    used = {r["b"] for r in out} | {r["a"] for r in out}
    return out, {k: v for k, v in forms.items() if k in used}


def phrase_map(questions: list[str], docs, top: int = 30, kwic: int = 20, stopwords: list[str] | None = None) -> dict:
    """낱말 지도: 점 = 자료에 자주 나온 구(1~3어절 명사구)·서술어, 선 = 같은 문장에 함께 나온 짝.
    점마다 문장 수(count)와 그 말이 든 실제 문장(최대 kwic개), 선마다 함께 나온 문장 수와 PMI.
    inQuestion = 내 질문에 든 낱말과 겹치는 점."""
    from mining import get_kiwi_sentences

    stop = set(stopwords if stopwords is not None else DEFAULT_STOPWORDS) | EXTRA_STOP
    sents: list[tuple[str, int, str, set[str]]] = []
    df: Counter = Counter()
    forms: dict[str, list[str]] = {}
    kind: dict[str, str] = {}
    for d in docs:
        for no, s in enumerate(get_kiwi_sentences(d.text), 1):
            items = set(candidates(s, stop))
            for p in items:
                kind.setdefault(p, "phrase")
            for lemma, surface in predicates(s, stop):
                items.add(lemma)
                kind[lemma] = "predicate"
                f = forms.setdefault(lemma, [])
                if surface not in f and len(f) < 6:
                    f.append(surface)
            df.update(items)
            sents.append((d.id, no, s, items))
    # 더 긴 구 안에서만 나오는 짧은 구(「구조」⊂「구조 계산」)는 뺀다. 여러 어절 구를 조금 앞세운다.
    terms = [t for t, c in df.items() if c >= 2 and not any(len(o) > len(t) and f" {t} " in f" {o} " and df[o] >= c for o in df)]
    terms.sort(key=lambda t: (-df[t] * (0.75, 1.1, 1.2)[min(t.count(" "), 2)], t))
    chosen = terms[:top]
    keep = set(chosen)
    pair: Counter = Counter()
    hits: dict[str, list[dict]] = {t: [] for t in chosen}
    for mid, no, s, items in sents:
        here = sorted(items & keep)
        for t in here:
            if len(hits[t]) < kwic:
                hits[t].append({"materialId": mid, "sentenceNumber": no, "sentence": s})
        for i, a in enumerate(here):
            for b in here[i + 1 :]:
                if a not in b and b not in a:
                    pair[(a, b)] += 1
    n = max(len(sents), 1)
    floor = 2 if sum(1 for c in pair.values() if c >= 2) >= 10 else 1
    links = [{"source": a, "target": b, "count": c, "pmi": round(math.log2(c * n / (df[a] * df[b])), 3)} for (a, b), c in pair.items() if c >= floor]
    links.sort(key=lambda r: (-r["count"], -r["pmi"], r["source"], r["target"]))
    links = links[: top * 2]
    most = max((r["count"] for r in links), default=1)
    for r in links:
        r["w"] = round(r["count"] / most, 3)
        r["words"] = []
    qwords = {w for q in questions for w in candidates(q, stop)} | {lemma for q in questions for lemma, _ in predicates(q, stop)}
    qwords = {w for w in qwords if len(w) >= 2}
    nodes = [{"id": t, "type": "s", "kind": kind[t], "text": t, "count": df[t], "cluster": 1 if kind[t] == "predicate" else 0,
              "inQuestion": any(w in t or t in w for w in qwords), "forms": forms.get(t, [t]), "hits": hits[t]} for t in chosen]
    return {"nodes": nodes, "links": links, "sentences": len(sents)}


def default_encoder():
    """뜻 임베딩 함수. 모델을 못 불러오면 None (c-TF-IDF만 사용)."""
    try:
        from mining import get_embedding_model

        model = get_embedding_model()
        return lambda texts: model.encode(texts)
    except Exception:
        return None


if __name__ == "__main__":
    c = candidates("AI 설계 프로그램이 그린 도면. 검증 소프트웨어의 설계 책임과 구조 계산 투명성, 인공지능 윤리적 판단")
    assert "검증 소프트웨어" in c and "설계 책임" in c and "구조 계산 투명성" in c and "인공지능" in c, c
    assert "윤리적 판단" in c and "것" not in c
    groups, how = rank([["건물 균열 책임은 설계 프로그램 개발사와 건축사 중 누구에게 있나. 설계 책임 기록이 필요하다."], ["구조 계산 결과를 사람이 다시 검토해야 한다. 구조 계산 검증이 중요하다."]], top=3)
    assert how == "ctfidf" and groups[1][0]["term"] == "구조 계산", groups
    preds = dict(predicates("결과를 다시 계산해야 한다. 설계 책임이 불분명하다. 개발사가 책임을 져야 한다. 기록이 필요하다."))
    assert preds.get("다시 계산하다") == "다시 계산해" and preds.get("책임을 지다") == "책임을 져", preds
    assert "불분명하다" in preds and "필요하다" in preds and "하다" not in preds, preds
    rel, forms = relations(["설계 책임이 불분명하다. 설계 책임은 여전히 불분명하다. 검증 소프트웨어로 다시 계산해야 한다. 검증 소프트웨어가 결과를 다시 계산했다."], ["설계 책임", "검증 소프트웨어"])
    pairs = {(r["a"], r["b"]): r for r in rel}
    assert pairs[("설계 책임", "불분명하다")]["count"] == 2 and pairs[("검증 소프트웨어", "다시 계산하다")]["count"] == 2, rel
    assert set(forms["다시 계산하다"]) == {"다시 계산해", "다시 계산했"}, forms
    print("phrases ok", groups, rel[:3])


def attach(result: dict, docs, stopwords: list[str]) -> dict:
    """분석 결과에 자료별 topPhrases, 묶음별 phrases(묶음 이름 후보)를 붙인다."""
    enc = default_encoder()
    by_id = {d.id: d.text for d in docs}
    doc_ph, how = rank([[by_id[d["id"]]] for d in result["docs"]], encode=enc, stopwords=stopwords)
    for d, ph in zip(result["docs"], doc_ph):
        d["topPhrases"] = ph
    cl_ph, _ = rank([[by_id[i] for i in c["docIds"]] or [""] for c in result["clusters"]], encode=enc, stopwords=stopwords)
    forms: dict[str, list[str]] = {}
    for c, ph in zip(result["clusters"], cl_ph):
        c["phrases"] = ph
        # 묶음 안 문장에서 핵심 구가 무엇과 함께 쓰였는지(연결 관계)
        keys, _ = rank([[by_id[i] for i in c["docIds"]] or [""]], top=12, stopwords=stopwords)
        c["relations"], f = relations([by_id[i] for i in c["docIds"]], [p["term"] for p in ph] + [p["term"] for p in keys[0]], stopwords=stopwords)
        forms.update(f)
    result["forms"] = forms
    result["phraseMethod"] = how
    return result
