"""PDF → 분석에 쓸 글.

markitdown(pdfplumber)은 2단 편집 논문에서 왼쪽 단과 오른쪽 단을 한 줄로 섞고 표 기호(| --- |)를 잔뜩 넣는다.
그래서 PDF 는 pdfminer 로 직접 읽고(line_margin 을 넓혀 단마다 한 덩어리로), 논문에서 분석을 흐리는 것만 덜어 낸다:
쪽마다 되풀이되는 머리글·쪽번호, 줄 끝에서 끊긴 낱말, 참고문헌 뒤, 서론 앞(제목·저자·소속·초록), 영어 초록, 각주(접수일·교신저자).
국문 초록은 따로 떼어 돌려준다. 첫 쪽 글자 크기로 제목·저자·학술지·연도·DOI 도 뽑는다(pdf_meta).
"""
import re
from collections import Counter

_REFS = re.compile(r"^\W*(참\s*고\s*문\s*헌|인\s*용\s*문\s*헌|references?|bibliography)\W*$", re.I)
_PAGE_NO = re.compile(r"^\W*\d{1,4}\W*$")
_HANGUL = re.compile(r"[가-힣]")
_ABS_KO = re.compile(r"^\W*(국문\s*)?(초\s*록|요\s*약)\W*$")
_ABS_EN = re.compile(r"^\W*A\s*B\s*S\s*T\s*R\s*A\s*C\s*T\W*$", re.I)
_KEYS = re.compile(r"^\W*(key\s*-?\s*words?|주\s*제\s*어|핵\s*심\s*어|주\s*요\s*어|키워드)", re.I)
_INTRO = re.compile(r"^\W*(?:[ⅠI1]\W*)?(서\s*론|머리말|들어가[는며]\s*[말글]?|introduction)\W*$", re.I)
# 본문 사이에 끼는 첫 쪽 각주: 접수일·교신저자·전자우편·사사(* 로 시작)·저작권 안내
_FOOT = re.compile(r"논문\s*접수|게재\s*확정|심사\s*완료|교신\s*저자|corresponding author|^\W*(received|accepted|revised)\b|^\*+\s*\S|[\w.-]+@[\w-]+\.\w+|creative commons|copyright ©|^https?://\S+$", re.I)
_CAPTION = re.compile(r"^(figure|fig\.?|table)\s*\d+", re.I)  # 영어로만 적힌 그림·표 이름
_DOI = re.compile(r"10\.\d{4,9}/[^\s\"'<>]+")
_YEAR = re.compile(r"(?<!\d)(?:19|20)\d\d(?!\d)")
_MARKS = r"[*†‡]+|\d+\)|(?<=[가-힣])\d+"  # 각주 표시(*, 1), 이름 뒤 숫자)


def _key(line: str) -> str:
    """머리글 비교용: 숫자(쪽번호·권호)와 빈칸 차이를 지운다."""
    return re.sub(r"\s+", "", re.sub(r"\d+", "#", line))


def _join(lines: list[str]) -> str:
    """한 문단 안의 줄을 잇는다. 한글 줄은 낱말 가운데서 끊기므로(줄 끝에 빈칸이 없다) 붙이고, 영어 줄은 띄운다."""
    if len(lines) > 1 and all(re.fullmatch(r"[가-힣]{1,6}", l.strip()) for l in lines):
        return "".join(l.strip() for l in lines)  # 좁은 표 칸에서 끊긴 낱말(「인공지/능교육」). ponytail: 칸 속 두 낱말(도덕/교육)도 붙는다 — 낱말 지도는 띄어쓰기를 지워 세므로 같다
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
    # 각주(접수일·교신저자·사사…)는 문장 사이에 끼어들므로 잇기 전에 뺀다. 각주가 빈 줄로 갈라져 남긴 짧은 꼬리도 같이
    kept: list[str] = []
    foot = False
    for p in paras:
        tail = foot and len(p) < 60 and not re.search(r"[.?!]$", p)  # * 각주의 남은 꼬리
        hit = len(p) < 300 and bool(_FOOT.search(p) or (_CAPTION.match(p) and not _HANGUL.search(p)))
        foot = tail or (hit and p.startswith("*"))
        if not (hit or tail):
            kept.append(p)
    paras = kept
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
    refs_chars = sum(len(p) for p in paras) - sum(len(p) for p in body)
    ko = lambda p: len(_HANGUL.findall(p)) >= 0.3 * len(p)

    # 국문 초록(앞쪽이나 맨 뒤에 있는 것): 머리 다음부터 주제어 줄까지를 떼어 낸다
    abstract = ""
    i = next((i for i, p in enumerate(body) if _ABS_KO.match(p) and (i < 30 or i >= len(body) - 15)), None)
    if i is not None:
        j = i + 1
        while j < min(len(body), i + 6) and ko(body[j]) and len(body[j]) >= 60 and not _KEYS.match(body[j]):
            j += 1
        if j > i + 1:
            abstract = "\n".join(body[i + 1 : j])
            body = body[:i] + body[j + (j < len(body) and bool(_KEYS.match(body[j]))) :]
    # 영어 초록: 머리(Abstract)부터 Key Words 줄까지. Key Words 가 안 보이면 한글 없는 문단이 이어지는 데까지
    eng = 0
    i = next((i for i, p in enumerate(body) if _ABS_EN.match(p)), None)
    if i is not None:
        k = next((k for k in range(i + 1, min(len(body), i + 10)) if _KEYS.match(body[k])), None)
        j = k + 1 if k is not None else next((j for j in range(i + 1, len(body)) if ko(body[j])), len(body))
        eng += sum(len(p) for p in body[i:j])
        body = body[:i] + body[j:]
    # 서론 머리 앞(제목·저자·소속·남은 영어 초록)은 본문이 아니다
    # ponytail: 「서론」 머리가 없는 논문은 앞머리를 그대로 둔다 — 그런 논문이 많으면 pdf_meta 의 제목 줄을 기준으로 자른다
    i = next((i for i, p in enumerate(body[: max(8, min(60, len(body) // 3))]) if _INTRO.match(p)), None)
    if i:
        eng += sum(len(p) for p in body[:i] if not ko(p) and len(p) >= 200)
        body = body[i:]
    return {"text": "\n\n".join(body), "pages": len(pages), "refs_chars": refs_chars, "abstract": abstract, "eng_chars": eng}


def meta_from_lines(lines: list[tuple[int, float, float, str]]) -> dict:
    """(쪽, 위에서의 높이 y, 글자 크기, 글) 줄들 → 제목·저자·학술지·연도·DOI. 못 찾은 칸은 빈 글자."""
    sq = lambda t: re.sub(r"\s+", " ", t).strip()
    lines = [(pg, y, sz, sq(t)) for pg, y, sz, t in lines if sq(t)]
    p1 = sorted((l for l in lines if l[0] == 0), key=lambda l: -l[1])
    out = {"title": "", "authors": "", "journal": "", "year": "", "doi": ""}
    if not p1:
        return out
    m = _DOI.search(" ".join(l[3] for l in p1))
    out["doi"] = m[0].rstrip(".,;)]") if m else ""
    # 제목 = 첫 쪽에서 가장 큰 글자의 한글 줄(한글 줄이 없으면 아무 줄). 본문 글자보다 뚜렷이 클 때만 믿는다
    cand = [l for l in p1 if len(_HANGUL.findall(l[3])) >= 4 and len(l[3]) <= 120] or [l for l in p1 if len(l[3]) <= 120]
    sizes = sorted(l[2] for l in p1)
    big = max(l[2] for l in cand)
    tl = [l for l in cand if l[2] >= big - 0.5]
    if big < sizes[len(sizes) // 2] + 1.5 or len(tl) > 4:
        return out
    out["title"] = sq(re.sub(_MARKS, "", " ".join(l[3] for l in tl)))
    top, bottom = tl[0][1], tl[-1][1]
    # 저자 = 제목 아래 첫 「한글 이름들」 줄 (괄호 속 영어 이름·각주 표시는 뺀다, 「김 경 주」는 붙인다)
    for l in [l for l in p1 if l[1] < bottom][:8]:
        t = sq(re.sub(_MARKS, "", re.sub(r"\(.*?\)", "", l[3])))
        names = [t.replace(" ", "")] if re.fullmatch(r"[가-힣]( [가-힣]){1,3}", t) else [n for n in re.split(r"[,·ㆍ・\s]+", t) if n]
        if names and len(names) <= 10 and all(re.fullmatch(r"[가-힣]{2,4}", n) for n in names):
            out["authors"] = ", ".join(names)
            break
    # 학술지 = 머리글·꼬리글에서 「이름 제N권」 / 「Journal of …, N(M)」 꼴
    by_page: dict[int, list] = {}
    for l in lines:
        by_page.setdefault(l[0], []).append(l)
    heads = [l for l in p1 if l[1] > top] + p1[-3:]
    for pg in sorted(by_page):
        ls = sorted(by_page[pg], key=lambda l: -l[1])
        heads += ls[:2] + ls[-2:] if pg else []
    jl = None
    for pat in (r"^([가-힣][가-힣A-Za-z ·]*?[가-힣])\s*,?\s*(?:제\s*\d+\s*권|\d+\s*권|\d+\s*\(\d+\))", r"^([A-Z][A-Za-z ,&:-]{9,80}?)[,.]?\s*(?:Vol\.?\s*)?\d+\s*\(\d+\)"):
        jl = next(((l, m[1]) for l in heads if (m := re.match(pat, l[3])) and 3 <= len(m[1]) <= 80), None)
        if jl:
            out["journal"] = jl[1].strip(" ,")
            break
    # 연도 = 학술지 줄 → 제목 위 줄(주소·DOI 줄은 빼고) → 접수·게재일 줄
    ys = ([jl[0][3]] if jl else []) + [l[3] for l in p1 if l[1] > top and not re.search(r"https?:|doi", l[3], re.I)] + [l[3] for l in p1 if re.search(r"접수|게재|발행|received|accepted|published", l[3], re.I)]
    out["year"] = next((m[0] for t in ys if (m := _YEAR.search(t))), "")
    return out


def pdf_meta(path: str) -> dict:
    from pdfminer.high_level import extract_pages
    from pdfminer.layout import LAParams, LTChar, LTTextContainer, LTTextLine

    lines = []
    for pg, page in enumerate(extract_pages(path, laparams=LAParams(line_margin=0.8), maxpages=4)):
        for box in page:
            for line in box if isinstance(box, LTTextContainer) else []:
                sz = Counter(round(c.size, 1) for c in line if isinstance(c, LTChar)).most_common(1) if isinstance(line, LTTextLine) else []
                if sz:
                    lines.append((pg, line.y1, sz[0][0], line.get_text()))
    return meta_from_lines(lines)


def pdf_text(path: str) -> dict:
    from pdfminer.high_level import extract_text
    from pdfminer.layout import LAParams

    # line_margin 기본값(0.5)은 줄 간격 넓은 2단 논문에서 줄마다 따로 떨어져 좌우 단이 섞인다
    return clean_pages(extract_text(path, laparams=LAParams(line_margin=0.8)).split("\f"))
