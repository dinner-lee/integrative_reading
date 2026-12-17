"""핵심 구(phrase) 뽑기: 형태소 낱말 대신 「검증 소프트웨어」「설계 책임」 같은 명사구.

1) Kiwi로 형태소를 나눈 뒤 이어진 명사(+접사)를 어절 단위로 묶어 1~3어절 후보를 만든다.
2) 묶음(또는 자료)마다 후보 빈도로 c-TF-IDF(BERTopic 방식)를 매긴다.
3) 뜻 임베딩(KR-SBERT)을 쓸 수 있으면 묶음 문장 평균과 후보의 코사인 유사도를 더하고(KeyBERT 방식),
   MMR로 서로 비슷한 구를 덜어 내 다양하게 고른다. 임베딩이 없으면 c-TF-IDF만 쓴다.
"""

from __future__ import annotations

import math
import re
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


# ── 낱말 지도 2.0: 띄어쓰기 묶음 세기 ─────────────────────────────────────────────
# 흔한 뉴스 말(어느 기사에나 나오는 말). 배경 글이 아직 적을 때의 출발값으로만 쓰고, 글이 쌓이면 실제 배경 문서 빈도가 이긴다.
GENERIC = set("""공식 사업 관계자 계획 예정 발표 진행 추진 지원 확대 강화 마련 제공 운영 방침 올해 지난해 내년 이날 오전 오후 기자 뉴스 사진 대표 회장
대상 이후 이상 이하 가운데 확인 활용 기존 분야 공개 변경 방식 방안 결과 과정 필요 가능 예상 전망 설명 강조 계속 최대 최소 전체 다양 주요 중심 기반 도입 적용
개선 구축 실시 시행 참여 협력 논의 검토 결정 계기 상황 수준 규모 차원 측면 입장 의견 지적 평가 기대 우려 목표 역할 의미 이유 사실 정도 시간 기간 단계 시작
마지막 처음 이용 사용 포함 제외 증가 감소 유지 변화 영향 대응 해결 노력 준비 완료 선정 체결 개최 참석 방문 소개 전달 요청 제안 관심 주목 조사 분석 자료 정보 내용
밝히다 말하다 전하다 설명하다 강조하다 덧붙이다 확인하다 진행하다 추진하다 지원하다 제공하다 마련하다 발표하다 예정이다 계획이다 통하다 위하다 대하다 따르다 관하다
활용하다 필요하다 가능하다 다양하다 나타나다 나오다 받다 만들다 되다 하다 있다 없다""".split())
BG_PRIOR_DOCS = 10  # 주제가 다른 배경 글이 이만큼 쌓이면 출발값(GENERIC)과 실제 빈도가 반반
COMMON_RATE = 0.3  # 지금 자료에서 드문 말(글 10편 중 3편 아래)은 이 비율을 기준으로 견준다
DEFAULT_SETTINGS = {"method": "tfidf", "ratio": 1 / 30, "min": 2, "a": 0.6, "b": 0.4, "exclude": [], "merge": True, "noise": True, "top": 30, "phraseShare": 0.5, "phraseBoost": 1.3, "topics": 0, "seed": 42, "ldaAlpha": 1.0, "ldaEta": 1.0, "ldaMinDf": 1, "ldaLambda": 1.0, "byQuestion": True, "longPhrase": 0.3}
# 같은 뜻을 다르게 쓴 말(왼쪽 → 오른쪽으로 합침). ponytail: 손으로 적은 작은 표. 더 필요해지면 모둠 설정에서 받게 할 것.
ALIASES = {"인공지능": "AI", "에이아이": "AI", "챗지피티": "챗GPT", "ChatGPT": "챗GPT"}
MAX_PER_CORE = 3  # 같은 핵심 낱말을 품은 구는 지도에 이만큼만, 나머지는 대표 점의 variants 로 접는다
# 낱말 지도에서 기본으로 빼는 잡음: 기사 틀 말 + 뜻이 너무 넓은 한 낱말 서술어. 설정 noise=False 면 빼지 않는다.
# 「뉴스·영상·기사·사진·클릭·공유·편집」처럼 미디어 주제에서는 주제어가 되는 말은 일부러 넣지 않았다.
NOISE = set("""본문 원문 링크 바로가기 기자 제공 저작권 무단 전재 재배포 출처 캡처 속보 앵커 특파원 제보 연합뉴스 뉴시스 뉴스1 포토 자막 홈페이지
맞다 지나다 새롭다 크다 작다 많다 적다 높다 낮다 좋다 같다 다르다 보다 가다 오다 들다 나다 주다 알다 쓰다 열다 이르다 이루다 갖다 가지다 넘다 늘다 보이다 생기다 어렵다 쉽다 이어지다 따르다 대하다 위하다 통하다 관하다 밝히다 말하다 전하다 덧붙이다 나오다 나타나다 받다 만들다 되다 하다 있다 없다""".split())
JOIN_JOSA = {"JKO", "JKG"}  # 묶음 안쪽에 남겨도 되는 조사: 을·를·의 (「생성 모델을 개선」「모델의 위험」)


def threshold(n_docs: int, ratio: float = 1 / 30, minimum: int = 2) -> int:
    """낱말 지도에 한 낱말(1구)이 보이려면 넘어야 하는 횟수 = 글 수 × 비율(소수점 올림), 최소 minimum."""
    return max(int(minimum), math.ceil(n_docs * ratio - 1e-9))


def influence(count: int, most: int, distinct: float, a: float = 0.6, b: float = 0.4) -> float:
    """영향력 = a×(정규화한 횟수) + b×(낱말 개성), 0~1. 횟수는 log로 눌러 가장 많은 낱말 대비 0~1."""
    norm = math.log1p(count) / math.log1p(max(most, 1))
    return round((a * norm + b * distinct) / ((a + b) or 1), 3)


METHOD_TEXT = {
    "tfidf": "띄어쓰기 묶음 빈도(n-gram) + 배경 문서 빈도로 낱말 개성(IDF 계열) · 선은 같은 문장 동시 출현(PMI)",
    "lda": "LDA 주제 모형(scikit-learn, 문장 3개씩 묶어 한 문서로, 영향력 위 150개 낱말로, 9번 돌려 서로 가장 닮은 결과를 고름) — 주제마다 대표 낱말을 고루 뽑음. 영향력 = 주제 안 비중×주제 크기, 낱말 개성 = 한 주제에 쏠린 정도 · 선은 같은 문장 동시 출현",
    "deep": "딥러닝 뜻 임베딩(KR-SBERT) — 낱말·구가 자료 전체(또는 내 질문)와 뜻이 가까운 정도로 점수(KeyBERT 방식), 비슷한 말은 덜어 냄(MMR). 영향력 = 뜻 가까움×횟수 보정 · 선은 같은 문장 동시 출현 + 뜻이 가까운 말",
}
# LDA 를 고를 수 있는 가장 적은 문장 수(이 숫자 한 곳만 고치면 서버·화면이 같이 바뀐다). 이보다 적으면 TF-IDF 계열로 대신하고 알린다.
# 2026-12-10 측정(공개 뉴스 58건·1,058문장, 뉴스 조합 3가지 × 씨앗 6개, 두 벌): 잣대 = 씨앗만 바꿨을 때 주제 상위 낱말 10개 겹침(1 = 늘 같음).
# - 고치기 전(낱말 전부·한 번 돌림): 문장 150~900 에서 0.18~0.27.
# - 지금 설정(아래 LDA_* 손잡이): 문장 90~480 에서 두 벌 모두 0.63~0.80, 900 에서 0.57~0.63. 문장 45·60 은 0.58~0.66 으로 한 벌이 0.6 밑.
# → 두 벌 모두 0.6 을 넘기 시작해 유지되는 첫 지점 = 문장 90개(문장 3개 묶음 30개, 뉴스 전문 약 4건). 가장 안 맞는 씨앗 짝은 여전히 0.3~0.45 → 「시험판」 유지.
LDA_MIN_SENTENCES = 90
NEWS_SENTENCES = 25  # 뉴스 전문 한 건의 문장 수(측정 자료의 가운데값) — 안내 글에서 「뉴스 약 몇 건」으로 바꿔 말할 때만 쓴다


def lda_gate(n_sentences: int) -> str | None:
    """LDA 를 못 쓰는 양이면 그 까닭(화면에 그대로 보여 줄 한 줄), 쓸 수 있으면 None."""
    if n_sentences >= LDA_MIN_SENTENCES:
        return None
    return f"LDA 는 문장 {LDA_MIN_SENTENCES}개(뉴스 약 {math.ceil(LDA_MIN_SENTENCES / NEWS_SENTENCES)}건)부터 쓸 수 있어요 — 지금 문장 {n_sentences}개"


# LDA 손잡이(한 곳). 측정으로 정한 값만 바꾼다 — 측정 스크립트·결과는 백업_기록/20261210_LDA최소글수_후/측정
LDA_MAX_VOCAB = 150  # 주제 모형에 넣을 낱말 수 상한(영향력 순 앞에서부터). 0 = 전부. 전부 넣으면 자료가 늘수록 낱말도 늘어 표가 성겨진다
LDA_CHUNK = 3  # 문장 몇 개를 한 문서로 묶나. 0 = 자료 한 건이 한 문서
LDA_MAX_K = 6  # 주제 수 「자동」의 상한
# (이 기본값 셋은 DEFAULT_SETTINGS 에도 같은 숫자로 적혀 있다 — 함께 고칠 것)
LDA_ALPHA = 1.0  # 문서-주제 사전분포(None = 1/주제 수). 1.0 = 한 문서에 주제가 고루 섞여도 된다고 보는 값 — 짧은 문서에서 덜 흔들렸다
LDA_ETA = 1.0  # 주제-낱말 사전분포(None = 1/주제 수)
LDA_MIN_DF = 1  # 이 수보다 적은 문서에만 나온 낱말은 주제 모형에서 뺀다
LDA_RUNS = 9  # 씨앗을 바꿔 이만큼 돌려, 다른 결과들과 가장 닮은 하나를 고른다(1 = 한 번만). 문장 900개에 4초쯤(결과는 캐시)
LDA_DEBUG: dict | None = None  # 측정용: dict 를 넣어 두면 문서별 주제 번호·혼란도를 적어 준다


def _lda_fit(x, k: int, seed: int, alpha: float = LDA_ALPHA, eta: float = LDA_ETA):
    from sklearn.decomposition import LatentDirichletAllocation

    model = LatentDirichletAllocation(n_components=k, random_state=seed, learning_method="batch", max_iter=40, doc_topic_prior=alpha, topic_word_prior=eta)
    theta = model.fit_transform(x)
    return model, theta, model.components_ / model.components_.sum(axis=1, keepdims=True)


def _lda_pick(fits):
    """여러 번 돌린 것 가운데 다른 결과들과 주제 상위 낱말 10개가 가장 많이 겹치는 하나(주제는 최적 짝짓기로 맞춘다)."""
    from scipy.optimize import linear_sum_assignment

    tops = [[set(np.argsort(-row)[:10].tolist()) for row in phi] for _, _, phi in fits]

    def overlap(a, b):
        m = np.array([[len(x & y) / len(x | y) for y in b] for x in a])
        r, c = linear_sum_assignment(-m)
        return m[r, c].mean()

    total = [sum(overlap(a, b) for j, b in enumerate(tops) if j != i) for i, a in enumerate(tops)]
    return fits[int(np.argmax(total))]  # 같으면 앞의 것(씨앗이 작은 쪽) → 늘 같은 결과


def lda_scores(sents, terms: list[str], shape: dict, k: int, seed: int, alpha: float = LDA_ALPHA, eta: float = LDA_ETA, min_df: int = LDA_MIN_DF, lam: float = 1.0, base: dict | None = None, extra: list[str] | None = None):
    """문장 LDA_CHUNK 개씩을 한 문서로 보고 낱말 빈도 행렬에 LDA 를 맞춘다. 자료가 적으면 None.
    돌려주는 값: (낱말별 (개성, 영향력), 낱말 순서(주제마다 돌아가며), 낱말별 주제 번호, 주제 목록). 난수 씨앗을 고정해 돌릴 때마다 같다.
    낱말 개성 = 그 낱말이 한 주제에 몰린 정도. 모형에 못 든 낱말(영향력 150위 밖)도 같은 식으로 매겨 점수 눈금을 맞춘다(영향력은 (개성, None) — 부르는 쪽이 채운다).
    lam < 1 이면 개성 = lam × 주제 쏠림 + (1 − lam) × base(주제가 다른 글과 비교한 개성)."""
    if len(sents) < LDA_MIN_SENTENCES or len(terms) < 8:
        return None
    every = list(terms) + [t for t in (extra or []) if t not in set(terms)]  # extra: 접힌 말 등 지도 후보 밖 낱말도 같은 눈금으로 매긴다
    terms = terms[:LDA_MAX_VOCAB] if LDA_MAX_VOCAB else terms
    index = {t: i for i, t in enumerate(terms)}
    all_index = {t: i for i, t in enumerate(every)}
    chunks: list[dict] = []
    for mid, no, s, items in sents:
        if not chunks or chunks[-1]["materialId"] != mid or (LDA_CHUNK and len(chunks[-1]["parts"]) >= LDA_CHUNK):
            chunks.append({"materialId": mid, "sentenceNumber": no, "parts": [], "count": Counter(), "all": Counter()})
        chunks[-1]["parts"].append(s)
        chunks[-1]["count"].update(i for i in items if i in index)
        chunks[-1]["all"].update(i for i in items if i in all_index)
    if min_df > 1:  # 드문 낱말 빼기: 문서(문장 묶음) min_df 개 미만에만 나온 낱말은 모형에서 뺀다
        seen = Counter(t for c in chunks for t in c["count"])
        terms = [t for t in terms if seen[t] >= min_df]
        index = {t: i for i, t in enumerate(terms)}
        for c in chunks:
            c["count"] = Counter({t: n for t, n in c["count"].items() if t in index})
    chunks = [c for c in chunks if c["count"]]
    k = k or min(LDA_MAX_K, 3 if len(chunks) < 60 else 4 if len(chunks) < 150 else 5 if len(chunks) < 300 else 6)
    if len(chunks) < k * 3 or len(terms) < 8:
        return None
    x = np.zeros((len(chunks), len(terms)))
    for r, c in enumerate(chunks):
        for t, n in c["count"].items():
            x[r, index[t]] = n
    def fit():
        fits = [_lda_fit(x, k, seed if i == 0 else (seed * 1009 + 7919 * i) % 2**32, alpha, eta) for i in range(max(1, LDA_RUNS))]  # 씨앗마다 서로 다른 묶음(이웃 씨앗과 겹치지 않게)
        return fits[0] if len(fits) == 1 else _lda_pick(fits)

    if LDA_DEBUG is not None:
        model, theta, phi = fit()
        LDA_DEBUG.update(labels=theta.argmax(axis=1), perplexity=float(model.perplexity(x)), chunks=len(chunks), vocab=len(terms), k=k)
    else:
        # 주제 모형 맞추기(가장 느린 부분)는 낱말 빈도 행렬 자체로 캐시한다. 질문·배경 글 수·지도 설정이 달라 응답 캐시가 빗나가도
        # 행렬이 같으면 바로 나온다 → 4단계에 들어올 때 미리 돌려 두면(백그라운드) LDA 로 바꿀 때 기다리지 않는다
        import hashlib

        import cache

        key = [hashlib.sha256(np.ascontiguousarray(x).tobytes()).hexdigest(), list(x.shape), k, seed, LDA_RUNS, alpha, eta]
        theta, phi = cache.cached("lda-fit", key, lambda: fit()[1:])
    size = theta.sum(axis=0) / theta.sum()
    joint = phi * size[:, None]  # 주제 크기 × 주제 안 비중
    post = joint / joint.sum(axis=0, keepdims=True)
    topic = joint.argmax(axis=0)
    strength = np.sqrt(joint.max(axis=0) / joint.max())
    # 낱말 개성(주제 쏠림): 이 낱말이 나온 자리를 글마다의 주제 비중으로 나눠 주제별 횟수를 세고, 가짜 1번(주제 크기대로 나눔)을 더해 한두 번 나온 말이 우연히 100%가 되지 않게 한다.
    # 예전에는 모형의 낱말 확률(사전분포 eta 가 섞인 값)에서 쏠림을 쟀는데, 드문 말(특히 구)은 사전분포에 눌려 늘 「고루」로 나오고 자주 나온 흔한 말만 쏠려 보였다.
    full = np.zeros((len(chunks), len(every)))
    for r, c in enumerate(chunks):
        for t, n in c["all"].items():
            full[r, all_index[t]] = n
    per_topic = theta.T @ full  # 주제 × 낱말: 주제별 기대 횟수
    mix = (per_topic + size[:, None]) / (per_topic.sum(axis=0, keepdims=True) + 1.0)
    focus = (mix.max(axis=0) - 1 / k) / (1 - 1 / k)
    focus = focus / max(float(focus.max()), 0.2)  # 가장 한 주제에 몰린 말 = 1 로 눈금을 맞춘다(0~1). 글 묶음이 여러 주제를 섞고 있어 날 값은 1 에 못 닿는다
    lam = min(1.0, max(0.0, lam))
    scores = {}
    for t, i in all_index.items():
        d = float(focus[i]) if lam >= 1 or not base or t not in base else lam * float(focus[i]) + (1 - lam) * base[t]
        scores[t] = (round(d, 3), round(float(strength[index[t]]), 3) if t in index else None)
    extra_topic = {t: int(mix[:, i].argmax()) for t, i in all_index.items() if t not in index}
    by_size = [int(j) for j in np.argsort(-size)]
    lists = {j: [terms[i] for i in np.argsort(-phi[j], kind="stable") if topic[i] == j] for j in by_size}
    order = [lists[j][r] for r in range(max(map(len, lists.values()), default=0)) for j in by_size if r < len(lists[j])]
    topics = []
    for n, j in enumerate(by_size):
        best = [int(r) for r in np.argsort(-theta[:, j], kind="stable")[:2]]
        topics.append({"id": n, "name": " · ".join(shape[t] for t in lists[j][:3]) or "이름 없는 주제", "size": round(float(size[j]), 3),
                       "words": [{"text": shape[t], "weight": round(float(phi[j, index[t]]), 4)} for t in lists[j][:10]],
                       "sentences": [{"materialId": chunks[r]["materialId"], "sentenceNumber": chunks[r]["sentenceNumber"], "sentence": " ".join(chunks[r]["parts"])[:300]} for r in best]})
    number = {j: n for n, j in enumerate(by_size)}
    return scores, order, {**{t: number[j] for t, j in extra_topic.items()}, **{t: number[int(topic[i])] for t, i in index.items()}}, topics


def deep_scores(questions: list[str], docs, terms: list[str], shape: dict, df, distinct_of, by_question: bool, limit: int = 150, diversity: float = 0.3):
    """뜻 임베딩으로 낱말·구를 고른다(KeyBERT 방식 + MMR). 모델을 못 쓰면 예외를 낸다.
    돌려주는 값: (낱말별 (개성, 영향력), 낱말 순서, 낱말별 벡터). 영향력 = 뜻 가까움(0~1로 맞춤) × (0.5 + 0.5×횟수 0~1)."""
    import cache
    from mining import _texts_tokens_vectors, get_embedding_model

    use_q = [q for q in questions if q.strip()] if by_question else []
    _, _, vectors = _texts_tokens_vectors(use_q, docs, True)  # 질문·자료 문장 벡터는 캐시에서(없는 것만 계산)
    target = _unit(vectors[: len(use_q)].mean(axis=0) if use_q else vectors.mean(axis=0))
    pool = terms[:limit]
    found = [cache.get("emb-term", shape[t]) for t in pool]
    need = [shape[t] for t, v in zip(pool, found) if v is None]
    if need:
        new = iter(np.asarray(get_embedding_model().encode(need)))
        found = [cache.put("emb-term", shape[t], next(new)) if v is None else v for t, v in zip(pool, found)]
    mat = _unit(np.asarray(found))
    sim = mat @ target
    rel = (sim - sim.min()) / max(float(sim.max() - sim.min()), 1e-9)
    most = max(df[t] for t in pool)
    power = rel * (0.5 + 0.5 * np.array([math.log1p(df[t]) / math.log1p(most) for t in pool]))
    scores = {t: (distinct_of(t), round(float(power[i]), 3)) for i, t in enumerate(pool)}
    chosen: list[int] = []
    left = list(range(len(pool)))
    while left:  # MMR: 점수는 높고, 이미 고른 말과는 덜 비슷한 것부터
        gain = [power[i] * (1 - diversity) - diversity * (max(float(mat[i] @ mat[j]) for j in chosen) if chosen else 0) for i in left]
        chosen.append(left.pop(int(np.argmax(gain))))
    return scores, [pool[i] for i in chosen] + terms[limit:], {t: mat[i] for i, t in enumerate(pool)}


def units(sentence: str, stop: set[str], max_words: int = 3) -> list[tuple[int, int, str, tuple[str, ...], bool]]:
    """문장을 띄어쓰기 단위(어절)로 놓고, 이름 말 어절이 이어진 1~max_words 어절 묶음을 모두 돌려준다.
    (시작 어절, 끝 어절, 겉모양, 묶음 속 낱말들, 문장 조각인가). 문장 조각 = 「건설기준을 활용(하다)」처럼 조사 뒤 ~하다 줄기로 끝나는 묶음. 묶음 끝 어절의 조사(을·이·은·에서, ~이다)는 떼고,
    안쪽 어절은 조사가 없거나 을·를·의일 때만 잇는다. 쉼표·따옴표를 넘어서는 잇지 않는다."""
    text = clean_text(sentence)
    toks = get_kiwi().tokenize(text)
    words = []  # (낱말, 안쪽 겉모양, 앞과 이을 수 있나, 뒤와 이을 수 있나) 또는 None
    at = 0
    for m in re.finditer(r"\S+", text):
        mine = []
        while at < len(toks) and toks[at].start < m.end():
            mine.append(toks[at])
            at += 1
        tag = lambda t: t.tag.split("-")[0]
        punct = lambda t: tag(t)[0] == "S" and tag(t) not in ("SL", "SH", "SN")
        lead = 0
        while lead < len(mine) and punct(mine[lead]):
            lead += 1
        core = lead
        while core < len(mine) and (tag(mine[core]) in NOUN or (tag(mine[core]) in GLUE and core > lead)):
            core += 1
        rest = mine[core:]
        tail = [tag(t) for t in rest if not punct(t)]
        # 끝 어절로 쓸 수 있는 모양: 이름 말 + (조사 | ~이다 | ~하다·되다)  예) 모델을, 모델이다, 개선하는 → 모델, 모델, 개선
        ok = core > lead and (not tail or tail[0] in SUFFIX_VERB or all(k[0] == "J" or k == "VCP" or (k[0] == "E" and "VCP" in tail) for k in tail))
        word = text[mine[lead].start : mine[core - 1].start + mine[core - 1].len] if ok else ""
        if not ok or (tail and tail[0] in SUFFIX_VERB and len(word) < 2):  # 「말했다」의 「말」 같은 한 글자 줄기는 뺀다
            words.append(None)
            continue
        joins = len(tail) == len(rest) and all(k in JOIN_JOSA for k in tail)  # 뒤 어절과 이어도 되나(쉼표·따옴표 없음, 조사는 을·를·의만)
        words.append((word, text[mine[lead].start : m.end()], lead == 0, joins, bool(tail) and tail[0] in SUFFIX_VERB))
    out = []
    for i, w in enumerate(words):
        if not w or w[0] in stop:
            continue
        for j in range(i, min(i + max_words, len(words))):
            last = words[j]
            if not last or (j > i and not (words[j - 1][3] and last[2])):
                break
            if last[0] in stop:
                continue
            parts = tuple(x[0] for x in words[i : j + 1])
            if len(set(parts)) < len(parts) or (j == i and (len(w[0]) < 2 or w[0].isdigit())):
                continue
            out.append((i, j, " ".join([x[1] for x in words[i:j]] + [last[0]]), parts, j > i and last[4] and words[j - 1][1] != words[j - 1][0]))
    return out


def doc_units(text: str, stop: set[str]) -> list[dict]:
    """자료 한 편의 문장별 묶음·서술어. 자료 글 해시로 캐시한다(자료를 넣거나 빼도 다른 자료는 다시 세지 않는다).
    처음 보는 글이면 그 글에 나온 낱말을 배경 문서 빈도에 더한다."""
    import cache
    from mining import get_kiwi_sentences

    def make():
        rows = [{"s": s, "units": units(s, stop, 4), "preds": predicates(s, stop)} for s in get_kiwi_sentences(text)]
        cache.bg_add(cache.digest(text), {w for r in rows for u in r["units"] for w in u[3]} | {lemma for r in rows for lemma, _ in r["preds"]})
        return rows

    return cache.cached("doc-units", [text, sorted(stop)], make)


def phrase_map(questions: list[str], docs, top: int = 30, kwic: int = 20, stopwords: list[str] | None = None, settings: dict | None = None) -> dict:
    """낱말 지도: 점 = 자료에 자주 나온 말(띄어쓰기 1~3묶음)·서술어, 선 = 같은 문장에 함께 나온 짝.
    세는 법(형태소로 쪼개기 전에 띄어쓰기 단위로):
    - 「생성 모델」과 「생성모델」은 띄어쓰기를 지운 같은 열쇠로 합친다. 보여 주는 모양은 더 자주 쓰인 쪽.
    - 2묶음 넘는 말은 문장 2개 이상에 나오면 남긴다(더 긴 말 안에서만 나오면 긴 말만 남긴다).
    - 한 낱말(1구)은 남은 긴 말 안에 든 자리(「생성 모델」 속 「생성」)를 빼고 센 횟수(count)가 기준(threshold) 이상일 때만 보인다. 빼기 전 횟수는 total.
    점마다 count(문장 수), distinctiveness(낱말 개성 0~1), influence(영향력 0~1), 그 말이 든 문장(최대 kwic개)."""
    import cache

    cfg = {**DEFAULT_SETTINGS, **(settings or {})}
    stop = set(stopwords if stopwords is not None else DEFAULT_STOPWORDS) | EXTRA_STOP
    alias = (lambda w: ALIASES.get(w, w)) if cfg["merge"] else (lambda w: w)

    def key(phrase: str) -> str:
        """띄어쓰기를 지운 열쇠. 합치기를 켜면 같은 뜻 낱말을 하나로 바꾸고 겹친 것은 한 번만(「인공지능 AI」→「AI」)."""
        ws = [alias(w) for w in phrase.split(" ")]
        return "".join(w for i, w in enumerate(ws) if i == 0 or w != ws[i - 1])

    excluded = {key(w) for w in cfg["exclude"]}
    # 학생이 표에서 고른 강제 보이기(순위 밖이어도 지도에) · 숨기기(분석엔 남기고 지도에만 안 보임). 숨기기가 이긴다.
    hide = {key(w) for w in cfg.get("hide", [])}
    show = {key(w) for w in cfg.get("show", [])} - hide
    per_doc = [doc_units(d.text, stop) for d in docs]
    # 긴 구 보이기(L): 0이면 3묶음까지·조사까지 같아야 같은 구. 0보다 크면 4묶음까지 세고, 조사가 달라도 같은 구로 합치고(「생성 모델을 개선」=「생성 모델의 개선」),
    # 「건설기준을 활용(하다)」 같은 문장 조각은 뺀다.
    L = float(cfg["longPhrase"])
    keyed = lambda r: [(i, j, surface, ws, key(" ".join(ws)) if L > 0 and j > i else key(surface)) for i, j, surface, ws, frag in r["units"] if j - i < (4 if L > 0 else 3) and not (frag and L > 0)]
    rows = [(d.id, no, {**r, "units": keyed(r)}) for d, rs in zip(docs, per_doc) for no, r in enumerate(rs, 1)]
    # 1) 전체 횟수와 겉모양
    total: Counter = Counter()
    shapes: dict[str, Counter] = {}
    parts: dict[str, tuple[str, ...]] = {}
    inside: dict[str, Counter] = {}  # 짧은 말 → 그 말을 품은 긴 말별 문장 수
    for _, _, r in rows:
        seen = set()
        for i, j, surface, ws, k in r["units"]:
            shapes.setdefault(k, Counter())[surface] += 1
            parts.setdefault(k, tuple(dict.fromkeys(alias(w) for w in ws)))
            seen.add(k)
        total.update(seen)
        for a, b in {(u[4], v[4]) for u in r["units"] for v in r["units"] if v[0] <= u[0] and u[1] <= v[1] and v[1] - v[0] > u[1] - u[0]}:
            inside.setdefault(a, Counter())[b] += 1
    # 보여 주는 모양: 띄어 쓴 모양이 있으면 그것(「생성 모델」), 없으면 가장 자주 쓰인 모양. 같은 뜻 합치기로 들어온 모양(「인공지능 AI」→AI)은 후보에서 뺀다.
    shape = {k: max([f for f in c if f.replace(" ", "") == k] or c, key=lambda f: (" " in f, c[f])) for k, c in shapes.items()}
    multi = lambda k: " " in shape[k]
    long_kept = {k for k in total if multi(k) and total[k] >= 2 and not any(total[o] >= 2 and n >= total[k] for o, n in inside.get(k, {}).items())}
    # 2) 한 낱말은 남은 긴 말에 덮이지 않은 자리만 센다
    need = threshold(len(docs), cfg["ratio"], cfg["min"])
    sents: list[tuple[str, int, str, set[str]]] = []
    df: Counter = Counter()
    forms: dict[str, list[str]] = {}
    kind: dict[str, str] = {}
    for mid, no, r in rows:
        long_here = [(i, j) for i, j, _, _, k in r["units"] if j > i and k in long_kept]
        items = set()
        for i, j, surface, _, k in r["units"]:
            # 「빼기」한 긴 말도 자리는 차지한다(빼면 그 속 낱말이 대신 튀어나오지 않게)
            if k in long_kept or (not multi(k) and j == i and not any(a <= i <= b for a, b in long_here)):
                items.add(k)
                f = forms.setdefault(k, [])
                if surface not in f and len(f) < 6:
                    f.append(surface)
        for lemma, surface in r["preds"]:
            items.add(lemma)
            kind[lemma] = "predicate"
            shape.setdefault(lemma, lemma)
            parts.setdefault(lemma, (lemma,))
            f = forms.setdefault(lemma, [])
            if surface not in f and len(f) < 6:
                f.append(surface)
        df.update(items)
        sents.append((mid, no, r["s"], items))
    passes = lambda k: k not in excluded and df[k] >= (2 if kind.get(k) == "predicate" or multi(k) else need)
    terms = [k for k in df if passes(k)]
    noise = sorted((k for k in terms if all(w in NOISE for w in parts[k])), key=lambda k: -df[k]) if cfg["noise"] else []
    terms = [k for k in terms if k not in set(noise)]
    dropped = sorted((k for k in df if k not in excluded and kind.get(k) != "predicate" and not multi(k) and 2 <= df[k] < need), key=lambda k: -df[k])[:20]
    # 3) 낱말 개성: 주제가 다른 글(배경)에 얼마나 흔한가. 여러 낱말 묶음은 가장 개성 있는 낱말을 따른다.
    # 구 안에서만 주로 쓰인 한 낱말(전체로는 기준을 넘지만 구 밖 횟수는 기준 미달) → 지도에는 구가 오르고 낱말은 그 구 아래로 접는다
    absorbed = [k for k in total if k not in excluded and kind.get(k) != "predicate" and not multi(k) and total[k] >= need and df[k] < need]
    cands = list(dict.fromkeys([k for k in df if df[k] >= 2] + absorbed))  # 표에 보여 줄 후보 전부(지도에 못 오른 말도 이유와 함께)
    words = {w for k in cands for w in parts[k]}
    here: Counter = Counter()  # 지금 자료에서 낱말이 나온 글 수
    for rs in per_doc:
        here.update({w for r in rs for u in r["units"] for w in u[3]} | {lemma for r in rs for lemma, _ in r["preds"]})
    signature = [w for w, _ in sorted(here.items(), key=lambda x: (-x[1], x[0]))[:20]]
    outside, bg = cache.bg_lookup(words, signature, {cache.digest(d.text) for d in docs})

    def distinct(k: str) -> float:
        """1 − (주제가 다른 글에서 나온 비율 ÷ 지금 자료에서 나온 비율). 지금 자료에만 유난히 많으면 1, 어디에나 비슷하게 나오면 0."""
        def one(w):
            rate = (bg.get(w, 0) + BG_PRIOR_DOCS * (0.9 if w in GENERIC else 0.02)) / (outside + BG_PRIOR_DOCS)
            return max(0.0, 1 - rate / max(here[w] / max(len(docs), 1), COMMON_RATE))
        return round(max(one(w) for w in parts[k]), 3)

    most = max((df[k] for k in terms), default=1)
    # 구는 한 낱말보다 횟수가 적게 마련이라 횟수에 길이 가산을 준다(2묶음 ×phraseBoost, 3묶음은 그 가산의 5/3배: 1.3 → 1.5)
    n_words = lambda k: len(parts[k]) if kind.get(k) != "predicate" and multi(k) else 1
    # 2묶음 ×phraseBoost, 3묶음은 그 가산의 5/3배(1.3 → 1.5), 긴 구 보이기 L 만큼 3묶음 +0.5L · 4묶음 +1.0L 을 더 준다
    boost = lambda k: 1 if n_words(k) < 2 else cfg["phraseBoost"] if n_words(k) == 2 else 1 + (cfg["phraseBoost"] - 1) * 5 / 3 + L * 0.5 * (n_words(k) - 2)
    score = {k: (distinct(k), influence(min(df[k] * boost(k), most), most, distinct(k), cfg["a"], cfg["b"])) for k in cands}
    terms.sort(key=lambda k: (-score[k][1], -df[k], k))
    # 겹치는 말 접기: 구의 핵심 낱말 = 그 속에서 가장 자주 나온 낱말. 핵심 낱말마다 영향력 순으로 구 MAX_PER_CORE 개를 지도 후보로 남기고
    # 넘치는 구는 남은 첫 구의 variants 로 접는다(구가 대표). 한 낱말은 구 밖에서 따로 쓰인 횟수가 기준을 넘을 때만 따로 오른다.
    is_phrase = lambda k: kind.get(k) != "predicate" and multi(k)
    stages = {"all": sum(1 for k in total if multi(k)), "twoPlus": sum(1 for k in total if multi(k) and total[k] >= 2), "kept": len(long_kept),
              "afterNoise": sum(1 for k in terms if is_phrase(k)),  # 구(2묶음 이상)가 단계마다 몇 개 남는지. long* = 3묶음 넘는 구
              "longAll": sum(1 for k in total if multi(k) and len(parts[k]) >= 3), "longTwoPlus": sum(1 for k in total if multi(k) and len(parts[k]) >= 3 and total[k] >= 2),
              "longAfterNoise": sum(1 for k in terms if n_words(k) >= 3)}
    variants: dict[str, list[dict]] = {k: [{"text": f, "count": n} for f, n in shapes.get(k, {}).items() if f.replace(" ", "") != shape[k].replace(" ", "")] for k in terms}
    into: dict[str, str] = {}
    if cfg["merge"]:
        kept, folded = {}, set()

        def fold(k, home):
            folded.add(k)
            into[k] = home
            variants[home].append({"text": shape[k], "count": df[k]})

        # 짧은 구부터(2묶음 → 3 → 4), 같은 길이면 영향력 순. 이미 남긴 구를 품은 더 긴 구가 나오면:
        # - 긴 구 횟수가 짧은 구 횟수의 (1−L) 이상이면 긴 구가 대표(짧은 구가 긴 구 밖에서 2문장 넘게 따로 쓰이면 둘 다, 아니면 짧은 구를 긴 구 아래로)
        # - 아니면 지금처럼 긴 구를 짧은 구 아래로 접는다.
        for k in sorted((k for k in terms if is_phrase(k)), key=n_words):
            core = max(parts[k], key=lambda w: (total.get(w, 0), w))
            mine = kept.setdefault(core, [])
            inner = next((p for p in mine if p in k), None)
            if inner and L > 0 and df[k] >= max(2, math.ceil(df[inner] * (1 - L) - 1e-9)):
                if df[inner] - df[k] >= 2:
                    mine.append(k)
                else:
                    mine[mine.index(inner)] = k
                    for o, h in list(into.items()):
                        if h == inner:
                            into[o] = k
                    variants[k].extend(variants[inner])
                    variants[inner] = []
                    fold(inner, k)
            elif inner or len(mine) >= MAX_PER_CORE:
                fold(k, inner or mine[0])
            else:
                mine.append(k)
        terms = [k for k in terms if k not in folded]
    # 방식: tfidf 는 위 순서 그대로(접기까지 끝난 뒤의 후보에 적용). lda·deep 은 지도 후보의 점수와 순서를 바꾼다(못 쓰는 상황이면 이유를 알리고 tfidf 로).
    used, notice, topic_of, topics, vec_of = cfg["method"], None, {}, [], {}
    if used == "lda":
        # 흔한 말(낱말 개성 0.5 미만: 확인·공개·사업…)은 주제를 흐리므로 주제 모형에는 넣지 않고 뒤에 둔다
        vocab = [k for k in terms if score[k][0] >= 0.5]
        res = lda_scores(sents, vocab, shape, int(cfg["topics"]), int(cfg["seed"]), float(cfg["ldaAlpha"]), float(cfg["ldaEta"]), int(cfg["ldaMinDf"]), float(cfg["ldaLambda"]), {k: score[k][0] for k in score}, [k for k in cands if k not in set(vocab) and score[k][0] >= 0.5])
        if res is None:
            used, notice = "tfidf", f"{lda_gate(len(sents)) or '주제로 묶을 낱말이 모자라요'}. TF-IDF 계열로 대신 뽑았어요."
        else:
            for k, (d, power) in res[0].items():  # 모형 밖 낱말은 영향력을 새 개성으로 다시 셈
                score[k] = (d, power if power is not None else influence(min(df[k] * boost(k), most), most, d, cfg["a"], cfg["b"]))
            inside = set(res[1])
            terms, topic_of, topics = res[1] + sorted((k for k in terms if k not in inside), key=lambda k: (-score[k][1], -df[k], k)), res[2], res[3]
    elif used == "deep":
        try:
            res = deep_scores(questions, docs, terms, shape, df, lambda k: score[k][0], bool(cfg["byQuestion"]))
            score.update(res[0])
            terms, vec_of = res[1], res[2]
        except Exception as e:  # 모델 파일이 없거나 메모리가 모자랄 때
            used, notice = "tfidf", f"뜻 모델을 쓸 수 없어 TF-IDF 계열로 대신 뽑았어요. ({type(e).__name__})"
    # 구 안에서만 쓰인 한 낱말은 그 낱말을 품은 구(영향력 가장 큰 것) 아래로
    for k in absorbed:
        home = next((t for t in terms if is_phrase(t) and parts[k][0] in parts[t]), None)
        if home:
            into[k] = home
            variants[home].append({"text": shape[k], "count": total[k]})
    # 지도 자리 나누기: 「구 우선」 몫만큼은 구가 먼저 차지하고(자격 있는 구가 모자라면 있는 만큼), 나머지는 영향력 순
    top = int(cfg["top"])
    slots = round(top * cfg["phraseShare"])
    vis = [k for k in terms if k not in hide]  # 숨긴 말은 자리를 차지하지 않는다(다음 순위가 올라온다)
    long_first = [k for k in vis if n_words(k) >= 3][: round(slots * L)]  # 구 몫 가운데 L 만큼은 3묶음 넘는 구가 먼저(자격 있는 만큼)
    first = long_first + [k for k in vis if is_phrase(k) and k not in set(long_first)][: slots - len(long_first)]
    picked = set(first) | set([k for k in vis if k not in set(first)][: top - len(first)])
    terms = [k for k in terms if k in picked] + [k for k in terms if k not in picked]
    # 강제 보이기: 순위 밖(지도 후보 terms 안)이면 top 과 상관없이 더 올린다. ponytail: 기준 미달·접힌 말은 후보가 아니라 안 올린다
    chosen = [k for k in terms if k in picked] + [k for k in terms if k in show and k not in picked]
    on_map = set(chosen)
    stages.update(afterFold=sum(1 for k in terms if is_phrase(k)), onMap=sum(1 for k in chosen if is_phrase(k)),
                  longAfterFold=sum(1 for k in terms if n_words(k) >= 3), longOnMap=sum(1 for k in chosen if n_words(k) >= 3))
    # 설정 화면의 표: 후보마다 왜 지도에 있는지/없는지. map=지도에 보임, rank=순위 밖, below=기준 미달, excluded=뺀 낱말, folded=접힌 말, noise=잡음
    def why(k):
        if k in excluded:
            return "excluded"
        if cfg["noise"] and all(w in NOISE for w in parts[k]):
            return "noise"
        if k in into:
            return "folded"
        if k in hide and k in rank_of:
            return "hidden"
        return "map" if k in on_map else "below" if k not in rank_of else "rank"  # below: 한 낱말이 기준 횟수 미달
    rank_of = {k: i for i, k in enumerate(terms, 1)}
    rest = sorted((k for k in cands if k not in rank_of), key=lambda k: (k not in excluded, -score[k][1], -df[k], k))  # 뺀 낱말은 되살릴 수 있게 늘 넣는다
    table = [{"text": shape[k], "kind": kind.get(k, "phrase"), "count": df[k], "total": total.get(k, df[k]), "distinctiveness": score[k][0], "influence": score[k][1],
              "status": why(k), "rank": rank_of.get(k), "into": shape[into[k]] if k in into else None, "topic": topic_of.get(k), "words": n_words(k)} for k in list(dict.fromkeys(terms[:150] + [k for k in terms if k in show or k in hide])) + rest[:150]]
    keep = set(chosen)
    pair: Counter = Counter()
    hits: dict[str, list[dict]] = {t: [] for t in chosen}
    for mid, no, s, items in sents:
        here_ = sorted(items & keep)
        for t in here_:
            if len(hits[t]) < kwic:
                hits[t].append({"materialId": mid, "sentenceNumber": no, "sentence": s})
        for i, a in enumerate(here_):
            for b in here_[i + 1 :]:
                if a not in b and b not in a:
                    pair[(a, b)] += 1
    n = max(len(sents), 1)
    floor = 2 if sum(1 for c in pair.values() if c >= 2) >= 10 else 1
    links = [{"source": shape[a], "target": shape[b], "count": c, "pmi": round(math.log2(c * n / (df[a] * df[b])), 3)} for (a, b), c in pair.items() if c >= floor]
    links.sort(key=lambda r: (-r["count"], -r["pmi"], r["source"], r["target"]))
    links = links[: max(top, len(chosen)) * 2]
    if vec_of:  # 딥러닝: 같은 문장에 안 나와도 뜻이 가까운 말끼리 잇는다(말마다 가장 가까운 2개, 코사인 0.6 이상)
        have = {(r["source"], r["target"]) for r in links} | {(r["target"], r["source"]) for r in links}
        on = [t for t in chosen if t in vec_of]
        for a in on:
            near = sorted(((float(vec_of[a] @ vec_of[b]), b) for b in on if b != a and a not in b and b not in a), reverse=True)[:2]
            for w, b in near:
                if w >= 0.6 and (shape[a], shape[b]) not in have:
                    have |= {(shape[a], shape[b]), (shape[b], shape[a])}
                    links.append({"source": shape[a], "target": shape[b], "count": 0, "pmi": 0, "semantic": True, "similarity": round(w, 3)})
    top_count = max((r["count"] for r in links), default=1) or 1
    for r in links:
        r["w"] = round(max(r["similarity"] - 0.5, 0.05), 3) if r.get("semantic") else round(r["count"] / top_count, 3)
        r["words"] = []
    qwords = {key(w) for q in questions for w in candidates(q, stop)} | {lemma for q in questions for lemma, _ in predicates(q, stop)}
    qwords = {w for w in qwords if len(w) >= 2}
    nodes = [{"id": shape[t], "type": "s", "kind": kind.get(t, "phrase"), "text": shape[t], "count": df[t], "total": total.get(t, df[t]),
              "distinctiveness": score[t][0], "influence": score[t][1], "distinctive": score[t][0] >= 0.5,
              "cluster": 1 if kind.get(t) == "predicate" else 0, "topic": topic_of.get(t),
              "inQuestion": any(w in t or t in w for w in qwords), "forms": forms.get(t, [shape[t]]), "hits": hits[t],
              "variants": sorted(variants[t], key=lambda v: -v["count"])[:12]} for t in chosen]
    return {"nodes": nodes, "links": links, "sentences": len(sents), "docs": len(docs), "threshold": need,
            "dropped": [{"text": shape[k], "count": df[k]} for k in dropped], "backgroundDocs": outside,
            "noise": [{"text": shape[k], "count": df[k]} for k in noise[:20]], "table": table, "top": top, "pins": True, "phraseStages": stages,
            "method": METHOD_TEXT[used], "methodUsed": used, "notice": notice, "ldaMinSentences": LDA_MIN_SENTENCES, "ldaBlocked": lda_gate(len(sents)), "topics": topics, "settings": cfg}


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
