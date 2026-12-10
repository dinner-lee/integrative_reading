"""계산 결과 캐시 + 배경 문서 빈도 (sqlite 파일 하나, 표준 라이브러리만).

키 = sha256(이름 + 입력 내용 + 분석 코드 해시). 자료 글·질문·설정이 바뀌면 키가 달라져 그 부분만 다시 계산하고,
분석 코드(*.py)를 고치면 코드 해시가 달라져 옛 결과를 쓰지 않는다 → 낡은 값이 나올 길이 없다.
ANALYSIS_CACHE=off 면 끈다(시험용). 다른 값이면 그 경로의 파일을 쓴다. 30일 안 쓴 것은 서버가 뜰 때 지운다.
"""

from __future__ import annotations

import glob
import hashlib
import json
import os
import pickle
import sqlite3
import threading
import time
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
_lock = threading.Lock()
_db: sqlite3.Connection | None = None
_db_path = ""
stats: Counter = Counter()  # "hit:이름" / "miss:이름"


def _salt() -> str:
    h = hashlib.sha256()
    for p in sorted(glob.glob(os.path.join(HERE, "*.py"))):
        if not os.path.basename(p).startswith(("test_", "conftest")):
            h.update(open(p, "rb").read())
    return h.hexdigest()[:16]


SALT = _salt()


def _path() -> str:
    return os.environ.get("ANALYSIS_CACHE") or os.path.join(HERE, ".cache", "cache.sqlite")


def enabled() -> bool:
    return _path() != "off"


def _conn() -> sqlite3.Connection:
    """_lock 을 잡은 채로 부른다."""
    global _db, _db_path
    if _db is None or _db_path != _path():
        _db_path = _path()
        os.makedirs(os.path.dirname(_db_path), exist_ok=True)
        _db = sqlite3.connect(_db_path, check_same_thread=False, isolation_level=None)
        _db.execute("pragma journal_mode=wal")
        _db.execute("create table if not exists kv (k text primary key, v blob, at real)")
        _db.execute("create table if not exists bg_doc (h text primary key)")
        _db.execute("create table if not exists bg_term (term text, h text, primary key (term, h)) without rowid")
        _db.execute("delete from kv where at < ?", (time.time() - 30 * 86400,))
    return _db


def digest(*parts) -> str:
    return hashlib.sha256(json.dumps(parts, ensure_ascii=False, sort_keys=True, default=str).encode()).hexdigest()


def get(ns: str, parts):
    """없으면 None. (None 은 저장하지 않는다)"""
    if not enabled():
        return None
    k = digest(ns, SALT, parts)
    with _lock:
        row = _conn().execute("select v from kv where k = ?", (k,)).fetchone()
        if row:
            _conn().execute("update kv set at = ? where k = ?", (time.time(), k))
    stats[("hit:" if row else "miss:") + ns] += 1
    return pickle.loads(row[0]) if row else None


def put(ns: str, parts, value):
    if enabled() and value is not None:
        with _lock:
            _conn().execute("insert or replace into kv values (?, ?, ?)", (digest(ns, SALT, parts), pickle.dumps(value), time.time()))
    return value


def cached(ns: str, parts, fn):
    v = get(ns, parts)
    return v if v is not None else put(ns, parts, fn())


# ── 배경 글: 분석 서버가 지금까지 본 모든 글(모둠 상관없이)과 그 글에 나온 낱말 ──
# ponytail: 글마다 낱말 줄을 그대로 쌓는다. 글이 수만 편을 넘으면 낱말별 합계 표로 바꿀 것.
SAME_TOPIC = 0.3  # 지금 자료의 대표 낱말 중 이 비율 넘게 든 글은 「같은 주제」로 보고 배경에서 뺀다(조절 손잡이)


def bg_add(doc_hash: str, terms: set[str]) -> None:
    if not enabled():
        return
    with _lock:
        c = _conn()
        if c.execute("insert or ignore into bg_doc values (?)", (doc_hash,)).rowcount:
            c.executemany("insert or ignore into bg_term values (?, ?)", [(t, doc_hash) for t in terms])


def bg_count() -> int:
    if not enabled():
        return 0
    with _lock:
        return _conn().execute("select count(*) from bg_doc").fetchone()[0]


def bg_lookup(terms, signature: list[str], skip: set[str]) -> tuple[int, dict[str, int]]:
    """주제가 다른 배경 글만 골라 (그 글 수, 낱말별 나온 글 수)를 돌려준다.
    skip = 지금 자료의 글 해시. signature = 지금 자료의 대표 낱말 — 이것을 많이 품은 글은 같은 주제라 뺀다
    (같은 주제 글만 쌓였을 때 「AI」「설계」 같은 주제어가 흔한 말로 깎이지 않게)."""
    if not enabled():
        return 0, {}
    marks = lambda xs: ",".join("?" * len(xs))
    terms = list(terms)
    with _lock:
        c = _conn()
        docs = {h for (h,) in c.execute("select h from bg_doc")} - skip
        if signature:
            limit = max(1, len(signature) * SAME_TOPIC)
            docs -= {h for h, n in c.execute(f"select h, count(*) from bg_term where term in ({marks(signature)}) group by h", signature) if n >= limit}
        out: dict[str, int] = {}
        for i in range(0, len(terms), 500):
            part = terms[i : i + 500]
            for term, h in c.execute(f"select term, h from bg_term where term in ({marks(part)})", part):
                if h in docs:
                    out[term] = out.get(term, 0) + 1
    return len(docs), out
