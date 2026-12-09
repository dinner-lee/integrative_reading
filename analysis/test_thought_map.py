import numpy as np
import mining
from mining import Doc, thought_map


def test_map_and_fallback(monkeypatch):
    sentences = [f"자료 문장 번호 {i} 인공지능 기술과 책임을 자세히 설명합니다." for i in range(10)]
    monkeypatch.setattr(mining, "get_kiwi_sentences", lambda text: sentences if text == "a" else [])
    class Encoder:
        def encode(self, texts):
            return np.array([[1.0, (i % 3) / 10] for i in range(len(texts))])
    monkeypatch.setattr(mining, "get_embedding_model", lambda: Encoder())
    result = thought_map(["인공지능 책임은 무엇인가요?"], [Doc("1", "자료", "a")])
    assert len([n for n in result["nodes"] if n["type"] == "s"]) == 8
    assert len([l for l in result["links"] if l["source"] == "q0"]) == 4
    assert result["clusters"] and not result["fallback"]
    assert all(n.get("title") == "자료" for n in result["nodes"] if n["type"] == "s")
    def unavailable():
        raise RuntimeError("offline")
    monkeypatch.setattr(mining, "get_embedding_model", unavailable)
    assert thought_map(["인공지능 책임은 무엇인가요?"], [Doc("1", "자료", "a")])["fallback"]
    assert thought_map([], [Doc("1", "자료", "a")])["links"] == []
