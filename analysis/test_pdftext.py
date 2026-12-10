from pdftext import clean_pages


def page(n, body):
    return f"한국시험학회지 제{n}권\n\n{body}\n\n{n}\n"


def test_clean_pages():
    pages = [
        page(1, "시험 논문 제목\n이바다\n\n생성형 인공지능을 과제에 쓰는 학생이 빠르게 늘\n고 있다. 평가 기준은 아직 정해지지 않았 \n다고 한다.\n\nThis study exam-\nines the use of\nAI tools."),
        page(2, "교사는 학생 답안의 채점 결과를 ChatGPT\n와 비교하였다."),
        page(3, "이 연구는 서울과 경기 지역에 있는 여러 학교의 교사와 학생을 대상으로 한 학기 동안 수업을 관찰하고 면담한 자료를 종합\n\n하여 정리하였다.\n\n연구 방법\n\n결론은 다음과 같다."),
        page(4, "참고문헌\n\n[1] 김하늘, 인공지능과 평가, 2024.\n\nAbstract"),
    ]
    r = clean_pages(pages)
    assert r["pages"] == 4
    t = r["text"]
    assert "한국시험학회지" not in t  # 머리글
    assert "\n1\n" not in f"\n{t}\n"  # 쪽번호
    assert "학생이 빠르게 늘고 있다. 평가 기준은 아직 정해지지 않았 다고 한다." in t  # 낱말 가운데 끊긴 줄은 붙이고, 빈칸으로 끝난 줄은 띄운다
    assert "시험 논문 제목 이바다" in t  # 짧은 줄(제목·이름)은 붙이지 않는다
    assert "This study examines the use of AI tools." in t
    assert "ChatGPT와 비교하였다." in t
    assert "자료를 종합하여 정리하였다." in t and "연구 방법\n\n결론은" in t  # 단이 바뀌며 갈라진 문단은 잇고, 제목은 그대로
    assert "김하늘" not in t and "참고문헌" not in t and r["refs_chars"] > 20
    assert t.endswith("결론은 다음과 같다.")


def test_short_text_keeps_everything():
    # 쪽이 적으면 되풀이 줄을 머리글로 보지 않고, 글 앞쪽의 '참고문헌' 낱말로 자르지 않는다
    r = clean_pages(["참고문헌\n\n본문 한 줄\n\n본문 두 줄\n\n본문 세 줄\n\n본문 네 줄"])
    assert r["refs_chars"] == 0 and "본문 네 줄" in r["text"]
