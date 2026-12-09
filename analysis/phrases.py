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
EXTRA_STOP = {"최근", "당해", "경우", "관련", "때문", "이번", "가지", "부분", "내용", "문제", "생각", "사람들", "일부", "예전", "현재", "대부분"}


def candidates(text: str, stopwords: set[str] | None = None, max_words: int = 3) -> Counter:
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
            c.update(candidates(t, stop))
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
    print("phrases ok", groups)


def attach(result: dict, docs, stopwords: list[str]) -> dict:
    """분석 결과에 자료별 topPhrases, 묶음별 phrases(묶음 이름 후보)를 붙인다."""
    enc = default_encoder()
    by_id = {d.id: d.text for d in docs}
    doc_ph, how = rank([[by_id[d["id"]]] for d in result["docs"]], encode=enc, stopwords=stopwords)
    for d, ph in zip(result["docs"], doc_ph):
        d["topPhrases"] = ph
    cl_ph, _ = rank([[by_id[i] for i in c["docIds"]] or [""] for c in result["clusters"]], encode=enc, stopwords=stopwords)
    for c, ph in zip(result["clusters"], cl_ph):
        c["phrases"] = ph
    result["phraseMethod"] = how
    return result
