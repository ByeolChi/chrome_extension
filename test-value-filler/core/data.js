/* 테스트 값 채우기 — 가상 인물 자료 목록 (설계서 9.7)
 *
 * 성씨와 이름은 한글과 로마자를 짝으로 둔다(아이디·이메일을 이름에서 만들기 위해).
 * 주소는 공개된 관공서(시청·도청·청사)의 도로명주소와 우편번호를 짝으로 둔다. 우편번호와 주소가 서로 맞아야
 * 주소 검증이 있는 화면을 통과하기 때문이다. 회사명은 지어낸 이름이다(실제 회사와 겹칠 수 있으나 테스트 값이므로 허용).
 * globalThis.TvfData 하나만 만든다.
 */
(() => {
  'use strict';
  const pair = (ko, roman) => Object.freeze({ ko, roman });

  const SURNAMES = Object.freeze([
    pair('김', 'kim'), pair('이', 'lee'), pair('박', 'park'), pair('최', 'choi'), pair('정', 'jung'),
    pair('강', 'kang'), pair('조', 'cho'), pair('윤', 'yoon'), pair('장', 'jang'), pair('임', 'lim'),
    pair('한', 'han'), pair('오', 'oh'), pair('서', 'seo'), pair('신', 'shin'), pair('권', 'kwon'),
    pair('황', 'hwang'), pair('안', 'ahn'), pair('송', 'song'), pair('류', 'ryu'), pair('홍', 'hong')
  ]);

  const GIVEN_NAMES = Object.freeze([
    pair('서연', 'seoyeon'), pair('민준', 'minjun'), pair('지우', 'jiwoo'), pair('도윤', 'doyun'), pair('하은', 'haeun'),
    pair('예준', 'yejun'), pair('수아', 'sua'), pair('시우', 'siwoo'), pair('지민', 'jimin'), pair('현우', 'hyunwoo'),
    pair('유나', 'yuna'), pair('건우', 'gunwoo'), pair('서준', 'seojun'), pair('하윤', 'hayoon'), pair('주원', 'juwon'),
    pair('지호', 'jiho'), pair('서윤', 'seoyoon'), pair('지안', 'jian'), pair('지유', 'jiyu'), pair('은우', 'eunwoo'),
    pair('채원', 'chaewon'), pair('우진', 'woojin'), pair('다은', 'daeun'), pair('선우', 'sunwoo'), pair('수빈', 'subin'),
    pair('준서', 'junseo'), pair('예린', 'yerin'), pair('연우', 'yeonwoo'), pair('소윤', 'soyoon'), pair('유준', 'yujun'),
    pair('지원', 'jiwon'), pair('민서', 'minseo'), pair('서진', 'seojin'), pair('하린', 'harin'), pair('태윤', 'taeyoon'),
    pair('윤서', 'yoonseo'), pair('정우', 'jungwoo'), pair('가은', 'gaeun'), pair('승현', 'seunghyun'), pair('나은', 'naeun')
  ]);

  const addr = (postalCode, address) => Object.freeze({ postalCode, address });
  const ADDRESSES = Object.freeze([
    addr('04524', '서울특별시 중구 세종대로 110'),
    addr('03171', '서울특별시 종로구 세종대로 209'),
    addr('07233', '서울특별시 영등포구 의사당대로 1'),
    addr('47545', '부산광역시 연제구 중앙대로 1001'),
    addr('41911', '대구광역시 중구 공평로 88'),
    addr('21554', '인천광역시 남동구 정각로 29'),
    addr('61945', '광주광역시 서구 내방로 111'),
    addr('35242', '대전광역시 서구 둔산로 100'),
    addr('35208', '대전광역시 서구 청사로 189'),
    addr('44675', '울산광역시 남구 중앙로 201'),
    addr('30151', '세종특별자치시 한누리대로 2130'),
    addr('16508', '경기도 수원시 영통구 도청로 30'),
    addr('24266', '강원특별자치도 춘천시 중앙로 1'),
    addr('28515', '충청북도 청주시 상당구 상당로 82'),
    addr('32255', '충청남도 홍성군 홍북읍 충남대로 21'),
    addr('54968', '전북특별자치도 전주시 완산구 효자로 225'),
    addr('58564', '전라남도 무안군 삼향읍 오룡길 1'),
    addr('36759', '경상북도 안동시 풍천면 도청대로 455'),
    addr('51154', '경상남도 창원시 의창구 중앙대로 300'),
    addr('63122', '제주특별자치도 제주시 문연로 6')
  ]);

  const COMPANIES = Object.freeze([
    '(주)한빛상사', '새벽물산(주)', '다온테크', '푸른솔유통', '(주)가람정보',
    '누리소프트', '(주)바른식품', '하늘빛건설(주)', '청솔무역', '(주)솔빛에너지',
    '미르물류', '(주)새봄디자인', '온새미로', '해오름전자(주)', '(주)다솜출판',
    '별하나여행', '늘봄제약(주)', '(주)마루건축', '이음네트웍스', '단비농산'
  ]);

  globalThis.TvfData = Object.freeze({ SURNAMES, GIVEN_NAMES, ADDRESSES, COMPANIES });
})();
