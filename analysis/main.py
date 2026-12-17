"""텍스트 마이닝 분석 서버 (FastAPI).

Next.js 서버만 호출하도록 ANALYSIS_SECRET 헤더로 보호한다.
실행: uvicorn main:app --port 8000
"""

from __future__ import annotations

import io
import os
import tempfile
from typing import Literal

from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile
from pydantic import BaseModel, Field

import cache
from mining import METHODS, Doc, MiningOptions, match_questions, evidence_candidates, get_kiwi_sentences, thought_map
from preprocess import DEFAULT_STOPWORDS, POS_PRESETS, PreprocessOptions, tokenize

app = FastAPI(title="integrative-writing-lab analysis")

SECRET = os.environ.get("ANALYSIS_SECRET", "")
MAX_PDF_BYTES = 20 * 1024 * 1024


def check_secret(x_analysis_secret: str = Header(default="")):
    if SECRET and x_analysis_secret != SECRET:
        raise HTTPException(status_code=401, detail="unauthorized")


class DocIn(BaseModel):
    id: str
    title: str
    text: str


class PreprocessIn(BaseModel):
    pos: str = "nouns"
    stopwords: list[str] | None = None
    minLength: int = 1
    useLemma: bool = True

    def to_options(self) -> PreprocessOptions:
        return PreprocessOptions(
            pos=self.pos if self.pos in POS_PRESETS else "nouns",
            stopwords=self.stopwords if self.stopwords is not None else list(DEFAULT_STOPWORDS),
            min_length=max(1, self.minLength),
            use_lemma=self.useLemma,
        )


class MiningIn(BaseModel):
    k: int | None = Field(default=None, ge=1, le=12)
    minDf: int = Field(default=1, ge=1, le=20)
    maxDf: float = Field(default=1.0, gt=0, le=1.0)
    ngram: int = Field(default=1, ge=1, le=2)
    seed: int = 42


class AnalyzeIn(BaseModel):
    method: str
    docs: list[DocIn]
    preprocess: PreprocessIn = PreprocessIn()
    mining: MiningIn = MiningIn()


class MatchIn(BaseModel):
    mode: Literal["tfidf", "emb", "hybrid"] = "tfidf"
    questions: list[str] = Field(max_length=100)
    docs: list[DocIn] = Field(max_length=200)
    top: int = Field(default=3, ge=1, le=30)


class ThoughtMapIn(BaseModel):
    questions: list[str] = Field(max_length=100)
    docs: list[DocIn] = Field(max_length=200)
    k: int | None = Field(default=None, ge=1, le=12)


class EvidenceRefIn(BaseModel):
    materialId: str
    sentenceNo: int = Field(ge=1)


class EvidenceClusterIn(BaseModel):
    id: str
    keywords: list[str] = Field(max_length=40)
    refs: list[EvidenceRefIn] = Field(default=[], max_length=500)
    docs: list[DocIn] = Field(max_length=200)


class EvidenceIn(BaseModel):
    clusters: list[EvidenceClusterIn] = Field(max_length=100)


class FacetIn(BaseModel):
    name: str = Field(max_length=100)
    words: list[str] = Field(max_length=40)


class FacetsIn(BaseModel):
    facets: list[FacetIn] = Field(max_length=20)
    docs: list[DocIn] = Field(max_length=200)


class PreviewIn(BaseModel):
    text: str
    preprocess: PreprocessIn = PreprocessIn()


def remember(name: str, body: BaseModel, fn, extra=None):
    """같은 요청(내용 해시가 같음)이면 저장해 둔 결과를 돌려준다. 자료·질문·설정이 하나라도 바뀌면 키가 달라진다."""
    return cache.cached("res:" + name, [body.model_dump(), extra], fn)


@app.get("/cache", dependencies=[Depends(check_secret)])
def cache_stats():
    return {"enabled": cache.enabled(), "stats": dict(cache.stats)}


@app.get("/health")
def health():
    return {"ok": True, "methods": list(METHODS)}


@app.get("/defaults", dependencies=[Depends(check_secret)])
def defaults():
    return {
        "stopwords": DEFAULT_STOPWORDS,
        "posPresets": {k: list(v) for k, v in POS_PRESETS.items()},
        "methods": list(METHODS),
    }


@app.post("/preprocess", dependencies=[Depends(check_secret)])
def preprocess(body: PreviewIn):
    return tokenize(body.text, body.preprocess.to_options())


@app.post("/analyze", dependencies=[Depends(check_secret)])
def analyze(body: AnalyzeIn):
    fn = METHODS.get(body.method)
    if fn is None:
        raise HTTPException(400, f"알 수 없는 방법: {body.method}")
    docs = [Doc(id=d.id, title=d.title, text=d.text) for d in body.docs if d.text.strip()]
    if len(docs) < 2:
        raise HTTPException(400, "내용이 있는 자료가 2개 이상 있어야 분석할 수 있어요.")
    m = body.mining
    opts = MiningOptions(k=m.k, min_df=m.minDf, max_df=m.maxDf, ngram=m.ngram, seed=m.seed)
    try:
        return remember("analyze", body, lambda: fn(docs, body.preprocess.to_options(), opts))
    except (ValueError, RuntimeError) as e:
        raise HTTPException(422, str(e))


@app.post("/match", dependencies=[Depends(check_secret)])
def match(body: MatchIn):
    return remember("match", body, lambda: match_questions(body.questions, [Doc(id=d.id, title=d.title, text=d.text) for d in body.docs], body.mode, body.top))


@app.post("/thought-map", dependencies=[Depends(check_secret)])
def map_thoughts(body: ThoughtMapIn):
    return remember("thought-map", body, lambda: thought_map(body.questions, [Doc(id=d.id, title=d.title, text=d.text) for d in body.docs], body.k))


class MiningSettingsIn(BaseModel):
    """텍스트 마이닝 설정(모둠별). method 는 지금 실제로 되는 것만 받는다."""
    method: Literal["tfidf", "lda", "deep"] = "tfidf"
    ratio: float = Field(default=1 / 30, gt=0, le=1)  # 기준 횟수 = 글 수 × ratio (올림)
    min: int = Field(default=2, ge=1, le=50)
    a: float = Field(default=0.6, ge=0, le=5)  # 영향력 = a×횟수 + b×낱말 개성
    b: float = Field(default=0.4, ge=0, le=5)
    exclude: list[str] = Field(default=[], max_length=300)
    show: list[str] = Field(default=[], max_length=100)  # 강제 보이기(순위 밖이어도 지도에)
    hide: list[str] = Field(default=[], max_length=300)  # 숨기기(분석엔 남기고 지도에만 안 보임)
    merge: bool = True  # 같은 뜻·같은 핵심 낱말 묶음 접기
    noise: bool = True  # 기사 틀 말·뜻 넓은 서술어 빼기
    top: int = Field(default=30, ge=10, le=60)  # 지도에 올릴 낱말 수
    phraseShare: float = Field(default=0.5, ge=0, le=1)  # 지도 자리 중 구(2묶음 이상)가 먼저 차지하는 몫
    phraseBoost: float = Field(default=1.3, ge=1, le=2)  # 구의 횟수 가산(2묶음 기준)
    topics: int = Field(default=0, ge=0, le=8)  # LDA 주제 수(0 = 자료 양에 맞춰 3~6)
    seed: int = 42  # LDA 난수 씨앗(고정해야 돌릴 때마다 같다)
    ldaAlpha: float = Field(default=1.0, ge=0.01, le=5)  # LDA 한 글에 주제가 섞이는 정도(α). 작을수록 한 글이 한 주제로 모인다
    ldaEta: float = Field(default=1.0, ge=0.01, le=5)  # LDA 주제마다 낱말이 몰리는 정도(β). 작을수록 주제마다 쓰는 낱말이 뚜렷이 갈린다
    ldaMinDf: int = Field(default=1, ge=1, le=10)  # LDA 최소 출현: 글 묶음 이 수 미만에만 나온 낱말은 주제 모형에서 뺀다
    ldaLambda: float = Field(default=1.0, ge=0, le=1)  # LDA 낱말 개성 = λ×주제 쏠림 + (1−λ)×주제 다른 글과 비교한 개성
    byQuestion: bool = True  # 딥러닝: 내 질문과 뜻이 가까운 말 우선(질문이 없으면 자료 전체 기준)
    longPhrase: float = Field(default=0.3, ge=0, le=1)  # 긴 구(3묶음 넘는 말) 보이기: 4묶음까지 세기·조사 달라도 합치기·긴 구를 대표로·가산·자리 몫을 한 번에


class PhraseMapIn(BaseModel):
    questions: list[str] = Field(max_length=100)
    docs: list[DocIn] = Field(max_length=200)
    settings: MiningSettingsIn = MiningSettingsIn()


@app.post("/phrase-map", dependencies=[Depends(check_secret)])
def map_phrases(body: PhraseMapIn):
    from phrases import phrase_map

    # 낱말 개성은 배경 글 수에 따라 달라지므로 그 수도 키에 넣는다(다른 모둠 글이 쌓이면 다시 계산)
    run = lambda: phrase_map(body.questions, [Doc(id=d.id, title=d.title, text=d.text) for d in body.docs], settings=body.settings.model_dump())
    hit = cache.get("res:phrase-map", [body.model_dump(), cache.bg_count()])
    if hit is not None:
        return hit
    result = run()  # 처음 보는 글이면 여기서 배경 글 수가 늘어난다 → 늘어난 수로 저장
    return cache.put("res:phrase-map", [body.model_dump(), cache.bg_count()], result)


@app.post("/evidence", dependencies=[Depends(check_secret)])
def evidence(body: EvidenceIn):
    return remember("evidence", body, lambda: evidence_candidates([{ "id": c.id, "keywords": c.keywords, "refs": [r.model_dump() for r in c.refs], "docs": [Doc(id=d.id, title=d.title, text=d.text) for d in c.docs] } for c in body.clusters]))


@app.post("/facets", dependencies=[Depends(check_secret)])
def facets(body: FacetsIn):
    return remember("facets", body, lambda: _facets(body))


def _facets(body: FacetsIn):
    opts = PreprocessOptions(pos="content", stopwords=[])
    rows = [{"name": f.name, "materials": {}} for f in body.facets]
    keywords = [[tokenize(word, opts)["tokens"] for word in facet.words] for facet in body.facets]
    for doc in body.docs:
        matches = [[] for _ in body.facets]
        for number, sentence in enumerate(get_kiwi_sentences(doc.text), 1):
            tokens = tokenize(sentence, opts)["tokens"]
            for i, phrases in enumerate(keywords):
                if any(phrase and any(tokens[j:j + len(phrase)] == phrase for j in range(len(tokens) - len(phrase) + 1)) for phrase in phrases):
                    matches[i].append({"sentenceNumber": number, "sentence": sentence})
        for i, hits in enumerate(matches):
            rows[i]["materials"][doc.id] = hits
    return {"rows": rows}


@app.post("/extract", dependencies=[Depends(check_secret)])
async def extract(file: UploadFile = File(...)):
    """PDF 등 문서 파일을 markitdown으로 텍스트(마크다운)로 바꾼다."""
    data = await file.read()
    if len(data) > MAX_PDF_BYTES:
        raise HTTPException(413, "파일이 너무 커요(최대 20MB).")
    from markitdown import MarkItDown

    suffix = os.path.splitext(file.filename or "")[1] or ".pdf"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=True) as tmp:
        tmp.write(data)
        tmp.flush()
        try:
            if suffix.lower() == ".pdf":  # markitdown 은 2단 논문의 좌우 단을 섞는다 → pdftext(pdfminer)
                from pdftext import pdf_meta, pdf_text

                pdf = pdf_text(tmp.name)
                try:  # 제목·저자·학술지·연도·DOI 는 못 뽑아도 글은 돌려준다
                    meta = pdf_meta(tmp.name)
                except Exception:
                    meta = {}
                return {
                    "text": pdf["text"],
                    "chars": len(pdf["text"]),
                    "title": meta.get("title") or None,
                    "meta": meta,
                    "abstract": pdf["abstract"],
                    "pages": pdf["pages"],
                    "refsChars": pdf["refs_chars"],
                    "engChars": pdf["eng_chars"],
                    "warning": None if pdf["text"].strip() else "글자를 찾지 못했어요. 스캔한 이미지 PDF일 수 있어요.",
                }
            result = MarkItDown().convert(tmp.name)
        except Exception as e:  # markitdown은 형식별로 다양한 예외를 던진다
            raise HTTPException(422, f"텍스트로 바꾸지 못했어요: {e}")
    text = result.text_content or ""
    return {
        "text": text,
        "chars": len(text),
        "title": getattr(result, "title", None),
        "warning": None if text.strip() else "글자를 찾지 못했어요. 스캔한 이미지 PDF일 수 있어요.",
    }
