// 처음 실행할 때 서버에 넣는 기본 메뉴 (기존 rodem-cafe VER 5.0 menu.js 와 같음)
// 이후 메뉴는 관리자 앱 "편집" 탭에서 바꾸고, 서버(app:menu)에 저장됩니다.
const cat = (name, items) => ({ cat: name, items });
const P = (id) => '/assets/menu/' + id + '.webp';

module.exports = {
  categories: [
    cat('COFFEE', [
      { id: 'americano', name: '아메리카노', en: 'Americano', hot: 1500, ice: 2000, photo: P('americano'), ing: [] },
      { id: 'cafelatte', name: '카페라떼', en: 'Cafe Latte', hot: 2000, ice: 2500, photo: P('cafelatte'), ing: ['우유'] },
      { id: 'vanilla', name: '바닐라라떼', en: 'Vanilla Latte', hot: 2500, ice: 3000, photo: P('vanilla'), ing: ['우유'] },
      { id: 'caramel', name: '카라멜 마끼야또', en: 'Caramel Macchiato', hot: 2500, ice: 3000, photo: P('caramel'), ing: ['우유'] },
      { id: 'dolce', name: '돌체라떼', en: 'Dolce Latte', hot: 2500, ice: 3000, photo: P('dolce'), ing: ['우유'] },
      { id: 'coldbrew', name: '콜드브루', en: 'Cold Brew', ice: 2500, photo: P('coldbrew'), ing: [] }
    ]),
    cat('NON COFFEE', [
      { id: 'javachip', name: '자바칩 초코라떼', en: 'Java Chip Chocolate Latte', hot: 2000, ice: 2500, photo: P('javachip'), ing: ['우유'] },
      { id: 'greentea', name: '녹차라떼', en: 'Green Tea Latte', hot: 2500, ice: 3000, photo: P('greentea'), ing: ['우유'] },
      { id: 'mintchoco', name: '민트초코라떼', en: 'Mint Chocolate Latte', hot: 2500, ice: 3000, photo: P('mintchoco'), ing: ['우유'] },
      { id: 'cookiecream', name: '쿠앤크라떼', en: 'Cookie & Cream Latte', hot: 2500, ice: 3000, photo: P('cookiecream'), ing: ['우유'] },
      { id: 'toffeenut', name: '토피넛라떼', en: 'Toffee Nut Latte', hot: 2500, ice: 3000, photo: P('toffeenut'), ing: ['우유'] },
      { id: 'peachtea', name: '복숭아 아이스티', en: 'Peach Iced Tea', ice: 1500, photo: P('peachtea'), ing: [] }
    ]),
    cat('TEA', [
      { id: 'hibiscus', name: '히비스커스', en: 'Hibiscus', hot: 1500, ice: 2000, photo: P('hibiscus'), ing: [] },
      { id: 'earlgray', name: '얼그레이', en: 'Earl Gray', hot: 1500, ice: 2000, photo: P('earlgray'), ing: [] },
      { id: 'peppermint', name: '페퍼민트', en: 'Peppermint', hot: 1500, ice: 2000, photo: P('peppermint'), ing: [] }
    ]),
    cat('ADE', [
      { id: 'greengrape', name: '청포도 에이드', en: 'Green Grape Ade', single: 2500, photo: P('greengrape'), ing: ['사이다'] },
      { id: 'lemonade', name: '레몬 에이드', en: 'Lemon Ade', single: 2500, photo: P('lemonade'), ing: ['사이다'] },
      { id: 'grapefruit', name: '자몽 에이드', en: 'Grapefruit Ade', single: 2500, photo: P('grapefruit'), ing: ['사이다'] },
      { id: 'cherryade', name: '체리 에이드', en: 'Cherry Ade', single: 2500, photo: P('cherryade'), ing: ['사이다'] },
      { id: 'cherrycoke', name: '체리콕', en: 'Cherry Coke', single: 2500, photo: P('cherrycoke'), ing: [] },
      { id: 'eolbaksa', name: '얼박사', en: 'Iced Bacchus & Sprite', single: 2500, photo: P('eolbaksa'), ing: ['사이다'] }
    ]),
    cat('DESSERT', [
      { id: 'croffle', name: '크로플', en: 'Croffle', single: 1500, photo: P('croffle'), ing: [] },
      { id: 'donut', name: '크리스피 도넛', en: 'Crispy Doughnut', single: 2000, photo: P('donut'), ing: [] },
      { id: 'saltbread', name: '소금빵', en: 'Salted Butter Roll', single: 2500, photo: P('saltbread'), ing: [] },
      { id: 'egg', name: '구운 달걀(2개입)', en: 'Baked Egg (2ea)', single: 1000, photo: P('egg'), ing: [] }
    ])
  ],
  // 품절 빠른 스위치에 나오는 재료 목록 (편집 탭에서 메뉴마다 연결)
  ingredients: ['우유', '사이다'],
  shotPrice: 500,
  shotCats: ['COFFEE', 'NON COFFEE', 'TEA'],
  bellMax: 10,
  doneReturnSec: 20,
  account: { bank: '카카오뱅크', number: '3333-35-7486430', holder: '김소연' },
  qr: '/assets/qr.webp'
};
