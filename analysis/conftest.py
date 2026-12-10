import os

# 시험은 캐시를 끄고 돌린다(가짜 모델·가짜 문장 나누기가 캐시에 섞이지 않게). 캐시 시험만 임시 파일로 켠다.
os.environ["ANALYSIS_CACHE"] = "off"
