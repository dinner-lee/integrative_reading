from pdftext import clean_pages, meta_from_lines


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


def test_front_matter_and_abstracts():
    # 서론 앞(제목·저자·소속)과 영어 초록·각주는 빼고, 국문 초록은 따로 돌려준다
    ko = "본 연구는 생성형 인공지능이 만든 글쓰기 평가 기준을 사람이 만든 기준과 견주어 공통점과 차이점을 살펴보았다. 그 결과 내용 범주를 가장 중요하게 보았다."
    en = "This study explores how generative AI builds writing rubrics and compares them with human ones. " * 3
    body = "생성형 인공지능을 평가에 쓰려는 연구가 늘고 있다. 이 연구는 평가 기준을 견주어 본다고 밝히고 그 까닭을 차례로 적는다. 선진국 대부"
    r = clean_pages([
        f"시험 논문 제목\n\n김하늘1, 이바다2*\n\n[ 요  약 ]\n\n{ko}\n\n주제어: 평가, 인공지능\n\n[ Abstract ]\n\n{en}\n\nKey Words: rubric, AI\n\nI. 서 론\n\n{body}\n\n*** 이 논문은 지원을 받아 수행된 연구임(NRF-1) 산\n\n학협력단 전임연구원\n\n분은 지침을 냈다.\n\n인공지\n능교육\n\nFigure 1. Evaluation results for Item 1\n\n*Corresponding Author\n\nE-mail: a@b.kr\n\n논문접수일 2024년 1월 2일",
        "둘째 쪽 본문이다.",
    ])
    assert r["abstract"] == ko
    assert r["text"].startswith("I. 서 론\n\n생성형") and "선진국 대부분은 지침을 냈다." in r["text"]
    assert "인공지능교육" in r["text"]  # 좁은 표 칸에서 끊긴 낱말
    for gone in ("시험 논문 제목", "김하늘", "This study", "Key Words", "주제어", "NRF", "Figure 1", "전임연구원", "a@b.kr", "논문접수일"):
        assert gone not in r["text"], gone
    assert r["eng_chars"] >= len(en.strip())


def test_meta_from_lines():
    m = meta_from_lines([
        (0, 740, 9.9, "시험산업정보학회  논문지  제19권  제4호-2023년  12월"),
        (0, 725, 9.9, "http://dx.doi.org/10.17662/ksdim.2023.19.4.029"),
        (0, 690, 16.0, "인공지능윤리교육의  국내  연구  동향  분석*"),
        (0, 660, 12.5, "김  경  주**"),
        (0, 625, 13.6, "Analysis of Domestic Research Trends"),
        *[(0, 500 - 14 * i, 9.5, "본문 줄은 작은 글자로 길게 이어진다") for i in range(8)],
    ])
    assert m == {"title": "인공지능윤리교육의 국내 연구 동향 분석", "authors": "김경주", "journal": "시험산업정보학회 논문지", "year": "2023", "doi": "10.17662/ksdim.2023.19.4.029"}
    m = meta_from_lines([
        (0, 720, 10.0, "J. Pract. Eng. Educ. 16(5), 663-676, 2024"),
        (0, 660, 16.0, "대학 글쓰기 평가에서 인공지능 도구의 활용:"),
        (0, 640, 16.0, "인간과 생성형 AI 비교"),
        (0, 615, 18.0, "Exploring the Potential of AI Tools"),
        (0, 540, 10.3, "박소영1, 이병윤2*"),
        (0, 520, 8.5, "1숙명여자대학교 교육학부"),
        *[(0, 400 - 14 * i, 9.2, "본문 줄은 작은 글자로 길게 이어진다") for i in range(8)],
    ])
    assert (m["title"], m["authors"], m["journal"], m["year"]) == ("대학 글쓰기 평가에서 인공지능 도구의 활용: 인간과 생성형 AI 비교", "박소영, 이병윤", "", "2024")
    # 글자 크기가 다 같으면(제목을 못 가리면) 지어내지 않는다
    assert meta_from_lines([(0, 700 - 14 * i, 10.0, "모두 같은 크기의 줄입니다") for i in range(9)])["title"] == ""
