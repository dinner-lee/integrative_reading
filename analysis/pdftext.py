"""PDF → 분석에 쓸 글.

markitdown(pdfplumber)은 2단 편집 논문에서 왼쪽 단과 오른쪽 단을 한 줄로 섞고 표 기호(| --- |)를 잔뜩 넣는다.
그래서 PDF 는 pdfminer 로 직접 읽고(line_margin 을 넓혀 단마다 한 덩어리로), 논문에서 분석을 흐리는 것만 덜어 낸다:
쪽마다 되풀이되는 머리글·쪽번호, 줄 끝에서 끊긴 낱말, 참고문헌 뒤.
"""
import re
from collections import Counter

_REFS = re.compile(r"^\W*(참\s*고\s*문\s*헌|인\s*용\s*문\s*헌|references?|bibliography)\W*$", re.I)
_PAGE_NO = re.compile(r"^\W*\d{1,4}\W*$")
_HANGUL = re.compile(r"[가-힣]")


def _key(line: str) -> str:
    """머리글 비교용: 숫자(쪽번호·권호)와 빈칸 차이를 지운다."""
    return re.sub(r"\s+", "", re.sub(r"\d+", "#", line))


def _join(lines: list[str]) -> str:
    """한 문단 안의 줄을 잇는다. 한글 줄은 낱말 가운데서 끊기므로(줄 끝에 빈칸이 없다) 붙이고, 영어 줄은 띄운다."""
    out = lines[0]
    width = lambda l: len(l) + len(_HANGUL.findall(l))  # 한글은 두 칸
    full = max(18, 0.7 * max(width(l) for l in lines))  # 이보다 좁은 줄은 꽉 찬 줄이 아니다(제목·표 칸) → 띄운다
    for prev, nxt in zip(lines, lines[1:]):
        a, b = out[-1:], nxt.lstrip()[:1]
        if out.endswith(" ") or a in ".?!,:;":
            out = out.rstrip() + " "
        elif a == "-" and re.search(r"[A-Za-z]-$", out) and b.islower():
            out = out[:-1]  # 영어 낱말 줄 끝 하이픈
        elif not _HANGUL.match(b) or width(prev) < full:  # 꽉 찬 줄 뒤에 한글로 시작하는 줄만 붙인다(낱말 가운데·조사)
            out += " "
        out += nxt.lstrip()
    return re.sub(r"[ \t]+", " ", out).strip()


def clean_pages(pages: list[str]) -> dict:
    """쪽별 글 → {"text": 다듬은 본문, "pages": 쪽수, "refs_chars": 뺀 참고문헌 글자 수}."""
    pages = [p for p in pages if p.strip()]
    split = [[l.rstrip("\n") for l in p.split("\n")] for p in pages]
    # 세 쪽 넘게 되풀이되는 짧은 줄 = 머리글·꼬리글
    seen = Counter(k for lines in split for k in {_key(l) for l in lines if l.strip() and len(_key(l)) <= 120})
    repeated = {k for k, n in seen.items() if n >= 3 and len(pages) >= 4}
    paras: list[str] = []
    for lines in split:
        buf: list[str] = []
        for l in lines + [""]:
            if l.strip() and _key(l) not in repeated and not _PAGE_NO.match(l):
                buf.append(l)
            elif not l.strip() and buf:
                paras.append(_join(buf))
                buf = []
    # 단·쪽이 바뀌며 문장 가운데서 갈라진 문단을 잇는다(앞이 문장부호 없이 끝나고 뒤가 한글로 시작)
    # ponytail: 띄어쓰기 자리였는지는 알 수 없어 붙인다 — 형태소 분석은 붙은 글에 강하다. 60자 안 되는 줄(제목)은 건드리지 않는다
    merged: list[str] = []
    for p in paras:
        if merged and len(merged[-1]) >= 60 and re.search(r"[가-힣A-Za-z0-9,]$", merged[-1]) and _HANGUL.match(p):
            merged[-1] += p
        else:
            merged.append(p)
    paras = merged
    # 참고문헌 머리(글 뒤쪽 절반에 있는 마지막 것) 뒤는 뺀다
    cut = next((i for i in range(len(paras) - 1, len(paras) // 2, -1) if _REFS.match(paras[i])), None)
    body = paras if cut is None else paras[:cut]
    return {"text": "\n\n".join(body), "pages": len(pages), "refs_chars": sum(len(p) for p in paras) - sum(len(p) for p in body)}


def pdf_text(path: str) -> dict:
    from pdfminer.high_level import extract_text
    from pdfminer.layout import LAParams

    # line_margin 기본값(0.5)은 줄 간격 넓은 2단 논문에서 줄마다 따로 떨어져 좌우 단이 섞인다
    return clean_pages(extract_text(path, laparams=LAParams(line_margin=0.8)).split("\f"))
