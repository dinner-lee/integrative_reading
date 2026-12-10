"""모둠 자료 묶기: TF-IDF → k-평균, LDA (scikit-learn 표준 구현).

두 방법 모두 같은 모양의 결과를 돌려주어 화면에서 나란히 비교할 수 있게 한다.
결과에는 노트북에서 pandas·matplotlib으로 그려 볼 법한 자료를 함께 담는다.
- 문서-낱말 행렬(TF-IDF 또는 낱말 빈도), 자료별 상위 낱말과 TF·IDF·가중치, 자료 사이 코사인 유사도
- k-평균: 묶음 수별 관성(엘보)·실루엣, PCA 2차원 좌표와 설명 분산, 묶음 중심의 투영
- LDA: 주제 수별 혼란도, 자료별 주제 비중, 주제 사이 거리 지도(Jensen-Shannon 거리 + PCoA)
"""

from __future__ import annotations

import math
from collections import Counter
from dataclasses import dataclass

import numpy as np
from sklearn.cluster import KMeans
from sklearn.decomposition import PCA, LatentDirichletAllocation
from sklearn.feature_extraction.text import CountVectorizer, TfidfVectorizer
from sklearn.metrics import silhouette_score
from sklearn.metrics.pairwise import cosine_similarity

import cache
from preprocess import PreprocessOptions, tokenize


@dataclass
class Doc:
    id: str
    title: str
    text: str


@dataclass
class MiningOptions:
    k: int | None = None  # None이면 실루엣 점수로 추천
    min_df: int = 1  # 낱말이 최소 몇 개 자료에 나와야 하는지
    max_df: float = 1.0  # 너무 흔한 낱말 제외 비율(1.0이면 제외 안 함)
    ngram: int = 1  # 1: 낱말 하나, 2: 이웃한 두 낱말까지
    max_features: int = 2000
    seed: int = 42


MATRIX_TERMS = 15  # 화면에 보여 줄 문서-낱말 행렬의 열 수(평균 값이 큰 낱말부터)


def _identity(x):
    return x


def _ngrams(tokens: list[str], n: int) -> list[str]:
    if n <= 1:
        return tokens
    out = list(tokens)
    for i in range(len(tokens) - 1):
        out.append(f"{tokens[i]} {tokens[i + 1]}")
    return out


def _round(x: float, d: int = 4) -> float:
    if x is None or (isinstance(x, float) and (math.isnan(x) or math.isinf(x))):
        return 0.0
    return round(float(x), d)


def _pca_2d(dense: np.ndarray, extra: np.ndarray | None = None):
    """PCA 2차원 좌표. extra(묶음 중심 등)도 같은 축에 투영한다.

    돌려주는 값: (자료 좌표, extra 좌표, 축 이름 두 개).
    좌표는 -1~1로 맞추되 자료와 extra를 같은 비율로 줄여 위치 관계를 지킨다.
    """
    n = dense.shape[0]
    if n < 3 or dense.shape[1] < 2:
        pts = np.array([[float(i), 0.0] for i in range(n)])
        ext = np.zeros((0 if extra is None else extra.shape[0], 2))
        axes = ["PC1", "PC2"]
    else:
        pca = PCA(n_components=2, random_state=0)
        pts = pca.fit_transform(dense)
        ext = pca.transform(extra) if extra is not None else np.zeros((0, 2))
        ratio = pca.explained_variance_ratio_
        axes = [f"PC1 ({ratio[0] * 100:.1f}%)", f"PC2 ({ratio[1] * 100:.1f}%)"]
    both = np.vstack([pts, ext]) if len(ext) else pts
    span = np.abs(both).max(axis=0)
    span[span == 0] = 1
    to = lambda a: [[_round(x, 3), _round(y, 3)] for x, y in (a / span)]  # noqa: E731
    return to(pts), to(ext) if len(ext) else [], axes


def _matrix(dense: np.ndarray, vocab, kind: str, d: int) -> dict:
    """문서-낱말 행렬의 앞부분(평균 값이 큰 낱말 MATRIX_TERMS개)"""
    order = np.argsort(-dense.mean(axis=0))[:MATRIX_TERMS]
    return {
        "kind": kind,
        "terms": [str(vocab[j]) for j in order],
        "values": [[_round(dense[i, j], d) for j in order] for i in range(dense.shape[0])],
        "shape": [int(dense.shape[0]), int(dense.shape[1])],
    }


def kmeans_candidates(matrix, k_max: int = 8, seed: int = 42) -> list[dict]:
    """묶음 수 k마다 관성(엘보 그림)과 실루엣 점수"""
    n = matrix.shape[0]
    out = []
    for k in range(2, min(k_max, n - 1) + 1):
        km = KMeans(n_clusters=k, n_init=10, random_state=seed).fit(matrix)
        if len(set(km.labels_)) < 2:
            continue
        out.append(
            {
                "k": k,
                "inertia": _round(km.inertia_, 4),
                "silhouette": _round(silhouette_score(matrix, km.labels_, metric="cosine")),
            }
        )
    return out


def _prepare(docs: list[Doc], pre: PreprocessOptions, opts: MiningOptions):
    pre_results = [tokenize(d.text, pre) for d in docs]
    token_lists = [_ngrams(r["tokens"], opts.ngram) for r in pre_results]
    warnings: list[str] = []
    empty = [d.title for d, t in zip(docs, token_lists) if not t]
    if empty:
        warnings.append(f"분석할 낱말이 하나도 남지 않은 자료가 있어요: {', '.join(empty)}")
    if len(docs) < 4:
        warnings.append("자료가 4개보다 적으면 묶음 결과가 불안정해요. 자료를 더 모아 보세요.")
    preprocessing = [
        {
            "id": d.id,
            "title": d.title,
            "stats": r["stats"],
            "removed": r["removed"],
            "morphemes": r["morphemes"],
            "tokensPreview": r["tokens"][:80],
        }
        for d, r in zip(docs, pre_results)
    ]
    return token_lists, preprocessing, warnings


def _effective_min_df(opts: MiningOptions, n_docs: int) -> int:
    return max(1, min(opts.min_df, n_docs))


def run_tfidf_kmeans(docs: list[Doc], pre: PreprocessOptions, opts: MiningOptions) -> dict:
    """TF-IDF로 자료를 벡터로 바꾼 뒤 k-평균으로 묶는다"""
    token_lists, preprocessing, warnings = _prepare(docs, pre, opts)
    n = len(docs)
    vec = TfidfVectorizer(
        analyzer=_identity,
        min_df=_effective_min_df(opts, n),
        max_df=opts.max_df if opts.max_df < 1 else 1.0,
        max_features=opts.max_features,
        sublinear_tf=False,
        norm="l2",
    )
    try:
        X = vec.fit_transform(token_lists)
    except ValueError:
        raise ValueError("조건에 맞는 낱말이 없어요. 불용어나 최소 등장 자료 수를 줄여 보세요.")
    vocab = vec.get_feature_names_out()
    idf = vec.idf_
    dense = X.toarray()

    # 엘보·실루엣은 묶음 수를 직접 정해도 늘 계산해 그림으로 보여 준다
    candidates = kmeans_candidates(X, seed=opts.seed) if n >= 4 else []
    if opts.k:
        k = opts.k
    elif candidates:
        k = max(candidates, key=lambda c: c["silhouette"])["k"]
    else:
        k = min(2, n)
    if k > n:
        warnings.append(f"묶음 수({k})가 자료 수({n})보다 많아서 {n}개로 줄였어요.")
        k = n
    k = max(1, k)

    km = KMeans(n_clusters=k, n_init=10, random_state=opts.seed).fit(X)
    labels = km.labels_
    centroids = km.cluster_centers_
    sim_to_centroid = cosine_similarity(dense, centroids)
    sim = cosine_similarity(dense)

    docs_out = []
    for i, d in enumerate(docs):
        row = dense[i]
        counts = Counter(token_lists[i])
        top_idx = np.argsort(-row)[:10]
        docs_out.append(
            {
                "id": d.id,
                "title": d.title,
                "cluster": int(labels[i]),
                "fit": _round(sim_to_centroid[i, labels[i]]),
                "tokenCount": len(token_lists[i]),
                "topTerms": [
                    {"term": str(vocab[j]), "tf": counts.get(vocab[j], 0), "idf": _round(idf[j], 3), "weight": _round(row[j])}
                    for j in top_idx
                    if row[j] > 0
                ],
            }
        )

    coords, center_coords, axes = _pca_2d(dense, centroids)
    for d, c in zip(docs_out, coords):
        d["coords"] = c

    clusters = []
    for c in range(k):
        center = centroids[c]
        idx = np.argsort(-center)[:12]
        clusters.append(
            {
                "id": c,
                "size": int((labels == c).sum()),
                "terms": [{"term": str(vocab[j]), "weight": _round(center[j])} for j in idx if center[j] > 0],
                "docIds": [docs[i].id for i in range(n) if labels[i] == c],
                "center": center_coords[c] if center_coords else None,
            }
        )

    metrics = {"inertia": _round(km.inertia_, 4)}
    if 2 <= k < n:
        metrics["silhouette"] = _round(silhouette_score(X, labels, metric="cosine"))

    return attach_phrases({
        "method": "tfidf_kmeans",
        "k": k,
        "vocabSize": len(vocab),
        "docs": docs_out,
        "clusters": clusters,
        "similarity": [[_round(v, 3) for v in r] for r in sim],
        "metrics": metrics,
        "kCandidates": candidates,
        "matrix": _matrix(dense, vocab, "tfidf", 3),
        "axes": axes,
        "preprocessing": preprocessing,
        "warnings": warnings,
    }, docs, pre.stopwords)


def _js_distance(p: np.ndarray, q: np.ndarray) -> float:
    m = (p + q) / 2
    kl = lambda a, b: float(np.sum(np.where(a > 0, a * np.log2(np.where(a > 0, a, 1) / np.where(b > 0, b, 1)), 0)))  # noqa: E731
    return math.sqrt(max(0.0, (kl(p, m) + kl(q, m)) / 2))


def _pcoa(dist: np.ndarray) -> np.ndarray:
    """고전적 다차원 척도법(PCoA). pyLDAvis가 주제 거리 지도에 쓰는 기본 방법과 같다."""
    k = dist.shape[0]
    j = np.eye(k) - np.ones((k, k)) / k
    b = -0.5 * j @ (dist**2) @ j
    vals, vecs = np.linalg.eigh(b)
    order = np.argsort(vals)[::-1][:2]
    return vecs[:, order] * np.sqrt(np.clip(vals[order], 0, None))


def _topic_map(phi: np.ndarray, prevalence: np.ndarray, seed: int) -> list[dict]:
    """주제 사이 거리 지도(pyLDAvis와 같은 방식): 주제별 낱말 분포의 Jensen-Shannon 거리를 PCoA로 2차원에"""
    k = phi.shape[0]
    if k == 1:
        pts = np.zeros((1, 2))
    elif k == 2:
        d = _js_distance(phi[0], phi[1])
        pts = np.array([[-d / 2, 0.0], [d / 2, 0.0]])
    else:
        dist = np.array([[_js_distance(phi[a], phi[b]) for b in range(k)] for a in range(k)])
        pts = _pcoa(dist)
    span = np.abs(pts).max() or 1
    pts = pts / span
    return [{"id": t, "x": _round(pts[t, 0], 3), "y": _round(pts[t, 1], 3), "size": _round(prevalence[t], 4)} for t in range(k)]


def run_lda(docs: list[Doc], pre: PreprocessOptions, opts: MiningOptions) -> dict:
    """낱말 빈도 행렬에 LDA 주제 모형을 맞춘다"""
    token_lists, preprocessing, warnings = _prepare(docs, pre, opts)
    n = len(docs)
    vec = CountVectorizer(
        analyzer=_identity,
        min_df=_effective_min_df(opts, n),
        max_df=opts.max_df if opts.max_df < 1 else 1.0,
        max_features=opts.max_features,
    )
    try:
        X = vec.fit_transform(token_lists)
    except ValueError:
        raise ValueError("조건에 맞는 낱말이 없어요. 불용어나 최소 등장 자료 수를 줄여 보세요.")
    vocab = vec.get_feature_names_out()

    def fit(k: int, iters: int = 100):
        return LatentDirichletAllocation(n_components=k, random_state=opts.seed, learning_method="batch", max_iter=iters).fit(X)

    # 주제 수별 혼란도(낮을수록 자료를 잘 설명) — 주제 수를 고르는 그림
    candidates = []
    if n >= 3:
        for kk in range(2, min(6, n) + 1):
            candidates.append({"k": kk, "perplexity": _round(fit(kk, 50).perplexity(X), 2)})

    k = opts.k or min(3, n)
    k = max(1, min(k, n))
    lda = fit(k)
    theta = lda.transform(X)  # 문서별 주제 비중
    phi = lda.components_ / lda.components_.sum(axis=1, keepdims=True)  # 주제별 낱말 확률

    dominant = theta.argmax(axis=1)
    docs_out = []
    for i, d in enumerate(docs):
        counts = Counter(token_lists[i])
        docs_out.append(
            {
                "id": d.id,
                "title": d.title,
                "cluster": int(dominant[i]),
                "fit": _round(theta[i, dominant[i]]),
                "tokenCount": len(token_lists[i]),
                "topicDist": [_round(v, 3) for v in theta[i]],
                "topTerms": [{"term": w, "tf": c, "idf": 0, "weight": c} for w, c in counts.most_common(10)],
            }
        )
    coords, _, axes = _pca_2d(theta if k > 2 else X.toarray().astype(float))
    for d, c in zip(docs_out, coords):
        d["coords"] = c

    clusters = []
    for t in range(k):
        idx = np.argsort(-phi[t])[:12]
        clusters.append(
            {
                "id": t,
                "size": int((dominant == t).sum()),
                "terms": [{"term": str(vocab[j]), "weight": _round(phi[t, j])} for j in idx],
                "docIds": [docs[i].id for i in range(n) if dominant[i] == t],
            }
        )

    mixed = [docs_out[i]["title"] for i in range(n) if theta[i].max() < 0.6]
    if mixed:
        warnings.append("한 주제가 60%를 넘지 않는 자료가 있어요(여러 주제가 섞여 있음): " + ", ".join(mixed))

    prevalence = theta.mean(axis=0)
    return attach_phrases({
        "method": "lda",
        "k": k,
        "vocabSize": len(vocab),
        "docs": docs_out,
        "clusters": clusters,
        "similarity": [[_round(v, 3) for v in r] for r in cosine_similarity(theta)],
        "metrics": {"perplexity": _round(lda.perplexity(X), 2)},
        "kCandidates": candidates,
        "matrix": _matrix(X.toarray(), vocab, "count", 0),
        "axes": axes,
        "topicMap": _topic_map(phi, prevalence / (prevalence.sum() or 1), opts.seed),
        "preprocessing": preprocessing,
        "warnings": warnings,
    }, docs, pre.stopwords)


def attach_phrases(result: dict, docs: list[Doc], stopwords: list[str]) -> dict:
    from phrases import attach

    return attach(result, docs, stopwords)


METHODS = {
    "tfidf_kmeans": run_tfidf_kmeans,
    "lda": run_lda,
}


_embedding_model = None


def get_embedding_model():
    global _embedding_model
    if _embedding_model is None:
        from sentence_transformers import SentenceTransformer
        _embedding_model = SentenceTransformer("snunlp/KR-SBERT-V40K-klueNLI-augSTS", local_files_only=True)
    return _embedding_model


def _texts_tokens_vectors(questions: list[str], docs: list[Doc], want_vectors: bool):
    """질문·자료의 문장, 내용어 토큰, 뜻 벡터를 캐시에서 꺼내고 없는 것만 계산한다.
    자료는 글 내용, 질문은 질문 글의 해시가 키 → 자료 하나를 넣으면 그 자료만, 질문을 고치면 그 질문만 새로 계산.
    돌려주는 값: (문장 목록[(doc, 번호, 문장)], 토큰 목록(질문 먼저), 벡터 행렬 또는 None). 벡터 계산이 실패하면 예외를 그대로 낸다."""
    content = PreprocessOptions(pos="content")
    q_tokens = [cache.cached("q-tokens", q, lambda q=q: tokenize(q, content)["tokens"]) or [] for q in questions]

    def parts(text):
        sents = get_kiwi_sentences(text)
        return {"sents": sents, "tokens": [tokenize(s, content)["tokens"] for s in sents]}

    doc_parts = [cache.cached("doc-parts", d.text, lambda d=d: parts(d.text)) for d in docs]
    sentences = [(d, number, s) for d, p in zip(docs, doc_parts) for number, s in enumerate(p["sents"], 1)]
    tokens = q_tokens + [t for p in doc_parts for t in p["tokens"]]
    if not want_vectors:
        return sentences, tokens, None
    keys = [("q-emb", q) for q in questions] + [("doc-emb", d.text) for d, p in zip(docs, doc_parts) if p["sents"]]
    groups = [[q] for q in questions] + [p["sents"] for p in doc_parts if p["sents"]]
    found = [cache.get(ns, key) for ns, key in keys]
    need = [t for g, v in zip(groups, found) if v is None for t in g]
    if need:  # 없는 것만 한 번에 모아 모델에 넣는다
        new = np.asarray(get_embedding_model().encode(need))
        at = 0
        for i, (g, v) in enumerate(zip(groups, found)):
            if v is None:
                found[i] = cache.put(*keys[i], new[at : at + len(g)])
                at += len(g)
    return sentences, tokens, np.vstack(found) if found else np.zeros((0, 1))


def match_questions(questions: list[str], docs: list[Doc], mode: str = "tfidf", top: int = 3) -> dict:
    """질문과 문장의 낱말 및 선택한 임베딩 유사도를 비교한다."""
    want = mode in ("emb", "hybrid") and bool(questions)
    vectors, fallback = None, False
    try:
        found, tokens, vectors = _texts_tokens_vectors(questions, docs, want)
    except Exception:  # 뜻 모델을 못 쓰면 낱말 비교만
        found, tokens, _ = _texts_tokens_vectors(questions, docs, False)
        fallback = True
    sentences = [(doc.id, number, sentence) for doc, number, sentence in found]
    tfidf = np.zeros((len(questions), len(sentences)))
    if any(tokens) and sentences and questions:
        matrix = TfidfVectorizer(analyzer=_identity).fit_transform(tokens)
        tfidf = cosine_similarity(matrix[:len(questions)], matrix[len(questions):])
    embedding = None
    if vectors is not None and sentences:
        embedding = np.clip(cosine_similarity(vectors[:len(questions)], vectors[len(questions):]), 0, 1)
    scores = tfidf if embedding is None else embedding if mode == "emb" else (tfidf + embedding) / 2
    results = []
    for q, row in enumerate(scores):
        ranked = sorted(range(len(sentences)), key=lambda i: -row[i])
        def hit(i):
            shared = set(tokens[len(questions) + i])
            words = list(dict.fromkeys(word for word in tokens[q] if word in shared))[:5]
            return {"materialId": sentences[i][0], "sentenceNumber": sentences[i][1],
                    "sentence": sentences[i][2], "score": float(row[i]), "sharedWords": words,
                    "tfidfScore": float(tfidf[q, i]),
                    "embeddingScore": float(embedding[q, i]) if embedding is not None else None}
        best_hits = [hit(i) for i in ranked[:top]]
        best = {}
        for i in ranked:
            if sentences[i][0] not in best:
                best[sentences[i][0]] = hit(i)
        results.append({"top": best_hits, "materials": best})
    return {"results": results, "fallback": fallback}


def get_kiwi_sentences(text: str) -> list[str]:
    from preprocess import get_kiwi
    split = lambda: [s.text for s in get_kiwi().split_into_sents(text) if s.text.strip()]
    # 자료 한 편처럼 긴 글만 캐시(짧은 글은 계산이 캐시 조회보다 빠르다)
    return cache.cached("sents", text, split) if len(text) >= 200 else split()


def evidence_candidates(clusters: list[dict]) -> dict:
    """대표 낱말의 문장별 TF-IDF 합으로 후보를 정렬한다."""
    results = []
    for cluster in clusters:
        sentences = [(doc.id, number, sentence) for doc in cluster["docs"]
                     for number, sentence in enumerate(get_kiwi_sentences(doc.text), 1)]
        words = set(cluster["keywords"])
        tokens = [tokenize(s[2], PreprocessOptions(pos="content"))["tokens"] for s in sentences]
        scores = np.zeros(len(sentences))
        if words and any(tokens):
            vectorizer = TfidfVectorizer(analyzer=_identity)
            matrix = vectorizer.fit_transform(tokens)
            columns = [i for i, term in enumerate(vectorizer.get_feature_names_out()) if term in words]
            if columns:
                scores = np.asarray(matrix[:, columns].sum(axis=1)).ravel()
        ranked = sorted(range(len(sentences)), key=lambda i: (-scores[i], i))
        counts, seen, hits = {}, set(), []
        for i in ranked:
            doc_id, number, sentence = sentences[i]
            normalized = " ".join(sentence.split())
            if scores[i] <= 0 or normalized in seen or counts.get(doc_id, 0) >= 2:
                continue
            seen.add(normalized)
            counts[doc_id] = counts.get(doc_id, 0) + 1
            hits.append({"materialId": doc_id, "sentenceNo": number, "sentence": sentence, "score": float(scores[i])})
            if len(hits) == 5:
                break
        refs = {(r["materialId"], r["sentenceNo"]) for r in cluster.get("refs", [])}
        resolved = [{"materialId": doc_id, "sentenceNo": number, "sentence": sentence} for doc_id, number, sentence in sentences if (doc_id, number) in refs]
        results.append({"id": cluster["id"], "sentences": hits, "resolved": resolved})
    return {"clusters": results}


def thought_map(questions: list[str], docs: list[Doc], k: int | None = None) -> dict:
    """질문에 가까운 문장을 모아 의미와 낱말로 연결한다."""

    nodes = [{"id": f"q{i}", "type": "q", "text": q} for i, q in enumerate(questions)]
    fallback = False
    try:
        found, tokens, vectors = _texts_tokens_vectors(questions, docs, bool(questions))
    except Exception:
        found, tokens, vectors = *_texts_tokens_vectors(questions, docs, False)[:2], None
        fallback = True
    nq = len(questions)
    keep = [i for i, (_, _, s) in enumerate(found) if 15 <= len(s.strip()) <= 220]
    sentences = [(found[i][0], found[i][1], found[i][2].strip()) for i in keep]
    if not questions or not sentences:
        return {"nodes": nodes, "links": [], "clusters": [], "fallback": False}
    texts = questions + [s for _, _, s in sentences]
    content = tokens[:nq] + [tokens[nq + i] for i in keep]
    if vectors is not None:
        vectors = vectors[list(range(nq)) + [nq + i for i in keep]]
        sim = cosine_similarity(vectors)
    else:
        if any(content):
            vectors = TfidfVectorizer(analyzer=_identity).fit_transform(content)
            sim = cosine_similarity(vectors)
        else:
            vectors = np.zeros((len(texts), 1))
            sim = np.zeros((len(texts), len(texts)))
    selected = sorted({int(j) for row in sim[:nq, nq:] for j in np.argsort(-row, kind="stable")[:8]})
    n = len(selected)
    # KMeans also accepts sparse TF-IDF vectors; identical vectors can yield fewer labels.
    count = min(n, max(1, k if k is not None else min(6, max(2, n // 6))))
    selected_vectors = vectors[[nq + j for j in selected]] if any(content) or not fallback else np.zeros((n, 1))
    labels = KMeans(n_clusters=count, n_init=10, random_state=0).fit_predict(selected_vectors) if n > 1 else np.zeros(n, dtype=int)
    # 묶음 이름: 명사 낱말 대신 의미 있는 구(c-TF-IDF + 뜻 임베딩, phrases.py)
    from phrases import default_encoder, rank

    groups = sorted(set(int(x) for x in labels))
    names, _ = rank([[sentences[j][2] for j, label in zip(selected, labels) if label == c] for c in groups], top=3, encode=None if fallback else default_encoder())
    clusters = [{"id": c, "name": " · ".join(p["term"] for p in ph) or "이름 없는 묶음"} for c, ph in zip(groups, names)]
    for j, label in zip(selected, labels):
        doc, number, sentence = sentences[j]
        nodes.append({"id": f"s{j}", "type": "s", "text": sentence, "materialId": doc.id, "title": doc.title, "sentenceNumber": number, "cluster": int(label)})
    links = []
    for i in range(nq):
        for j in sorted(selected, key=lambda j: -sim[i, nq + j])[:4]:
            words = list(dict.fromkeys(w for w in content[i] if w in set(content[nq + j])))[:5]
            links.append({"source": f"q{i}", "target": f"s{j}", "w": _round(sim[i, nq + j], 3), "words": words})
    pairs = set()
    for a in selected:
        for b in sorted((j for j in selected if j != a), key=lambda j: -sim[nq + a, nq + j])[:2]:
            pair = tuple(sorted((a, b)))
            if pair not in pairs:
                pairs.add(pair)
                links.append({"source": f"s{pair[0]}", "target": f"s{pair[1]}", "w": _round(sim[nq + a, nq + b], 3), "words": []})
    return {"nodes": nodes, "links": links, "clusters": clusters, "fallback": fallback}
