/* Korean shop captions. Deliberately accepts only public listing fields.
   No photos, purchase fields, seller notes, prices or network requests. */
(function (root) {
  "use strict";
  const clean = s => String(s ?? "").normalize("NFC").trim().replace(/\s+/g," ");
  const privateLine = /매입|원가|마진|거래처|공급처|사입|보관\s*위치|창고|관리용|도매가|정산|택배비|배송비|판매가|가격|계좌|입금|(?:\d[\d,.]*\s*(?:만|천)?\s*원)|[₩￦]|https?:|010[\s-]?\d{3,4}[\s-]?\d{4}/i;
  const issue = /오염|이염|얼룩|변색|물빠짐|하자|손상|사용감|헤짐|뜯김|데미지|보풀|스크래치|수선|찢|구멍|마모|바램|바랬|흠집|긁힘|갈라짐|늘어남|고장|분실|빠짐|불량|누락|없음|없어|없습|아니|아님|않[은는아습]|제외|없는|탈락/;
  const negative = /없|않|아니|아님|제외|빠진|미포함|손상|고장|불량|누락|분실|뜯|찢|떨어|안\s*됨/;
  const detail = /자수|와펜|패치|카라|칼라|코듀로이|골덴|단추|버튼|포켓|주머니|지퍼|집업|배색|스티치|프린트|그래픽|로고|워싱|체크|스트라이프|줄무늬|플리츠|주름|패턴|디테일|기장|실루엣|핏|원단|소재|혼방|코튼|울\s*\d|린넨|니트|캐시미어|데님|가죽|퀼팅|시보리|스트링|소매|안감|트임|플리스|후드|리버시블|양면|투웨이|2way|벨트|스웨이드|밑창|버클|스웨이드|가먼트|텍스처|짜임|단추|컬러|색감|절개|단면|나일론|다운|탈부착/i;
  const tagged = s => clean(s).replace(/[^\p{L}\p{N}_]/gu,"").slice(0,25);
  const hasFinal = s => {
    const n=s.charCodeAt(s.length-1)-0xac00;
    return n>=0&&n<11172&&n%28!==0;
  };
  const lines = s => String(s||"").split(/\r?\n|(?<=[!?.。])\s+/)
    .map(x=>clean(x).replace(/^[\s*•·✔✓\-–—▶]+/,"").replace(/^(?:특징|상품 설명|포인트|디테일|제품 설명)\s*[:：]\s*/,""))
    .filter(x=>x&&!privateLine.test(x)&&!/[#@<>]|(?:문의|구매|배송|교환|환불|판매\s*완료|연락처|품절|한정|희소|마지막|정품|레어|최저가|예약|DM|디엠|클릭)/i.test(x)&&!(/^(브랜드|사이즈|표기|실측|컨디션|SIZE|총장|가슴단면|어깨단면|상태)\s*[:：]/i.test(x)&&!issue.test(x)));
  const finish = value => {
    const s=value.replace(/\.$/,"").replace(/^(왼쪽 가슴|오른쪽 가슴|가슴|소매|등판)에 (작은 |큼직한 |큰 )?([^.,]{1,18}(?:자수|자수 로고|와펜|프린트|패치))$/,"$1의 $2$3");
    if(/[.!?。…~]$/.test(s))return s;
    if(/가능$/.test(s)){
      if(/스트링/.test(s)&&/조절/.test(s)&&/후드/.test(s)&&/탈부착/.test(s))return "후드를 떼어 입거나 스트링으로 핏을 조절해 그날의 코디에 맞춰 보세요.";
      if(/스트링/.test(s)&&/조절/.test(s))return s.replace(/조절\s*가능$/,"조절이 가능해요.");
      if(/후드\s*탈부착\s*가능$/.test(s))return "후드를 떼거나 붙여서 두 가지 분위기로 입을 수 있어요.";
      return s+"해요.";
    }
    if(/(습니다|니다|세요|어요|예요|에요|해요|져요|있죠|입니다|보여요|좋아요|드려요|있다|된다|합니다|입니다)$/.test(s))return s+".";
    if(/있음$/.test(s))return s.slice(0,-2)+"있어요.";
    if(/(자수|패턴|와펜|배색|짜임|핏|실루엣|로고|디테일|포켓|스티치|워싱|그래픽|프린트|컬러|스트링|카라|칼라|버튼|단추|주름|트임|안감|시보리|패치|지퍼|라인|색감|원단|소재|자수 로고|프린팅|마감|짜임새|패턴)$/.test(s))
      return s+(hasFinal(s)?"이":"가")+" 눈에 들어와요.";
    return value;
  };
  const items=[
    [/원피스|드레스/,"원피스"],[/스커트|치마/,"스커트"],[/반바지|쇼츠/,"쇼츠"],[/청바지|데님\s*(?:팬츠|진)|진팬츠/,"데님팬츠"],
    [/팬츠|바지|슬랙스|카고팬츠|치노/,"팬츠"],[/로퍼/,"로퍼"],[/부츠/,"부츠"],[/러닝화|스니커즈|운동화|슈즈|샌들/,"신발"],
    [/조끼|베스트/,"베스트"],[/가디건|카디건/,"가디건"],[/트랙\s*탑|트랙\s*톱|져지|저지\s*재킷/,"트랙탑"],[/블루종/,"블루종"],[/바람막이|윈드브레이커/,"바람막이"],[/코트/,"코트"],
    [/다운\s*(점퍼|재킷|자켓)|패딩/,"패딩"],[/자켓|재킷|점퍼|블레이저|야상/,"재킷"],[/후드\s*집업/,"후드집업"],[/후드/,"후디"],
    [/맨투맨|스웨트셔츠|스웻셔츠/,"맨투맨"],[/니트|스웨터/,"니트"],[/폴로셔츠|카라티|피케셔츠/,"카라티"],[/티셔츠|반팔티|긴팔티|반팔\s*티/,"티셔츠"],[/셔츠|남방|블라우스/,"셔츠"]
  ];
  function styling(kind,text,variant){
    const denim=/데님|청바지|청재킷|청자켓/.test(text);
    const pattern=/체크|패턴|스트라이프|줄무늬|그래픽|프린[팅트]|배색|꽃무늬/.test(text);
    const tone=text.match(/아이보리|오프화이트|화이트|크림|흰색|연베이지|네이비|남색|블랙|검정|차콜|딥그린|먹색|곤색|브라운|카멜|베이지|카키|올리브/)?.[0]||"";
    const light=/아이보리|화이트|크림|흰색|연베이지/.test(tone);
    const dark=/네이비|남색|블랙|검정|차콜|딥그린|먹색|곤색/.test(tone);
    const warm=/브라운|카멜|베이지|갈색|카키|올리브/.test(text);
    const bottom=denim?"크림색 치노 팬츠":dark?"연청 데님":light?"진청 데님":warm?"짙은 인디고 데님":"워싱 데님";
    const inner=light?"차콜 티셔츠":warm?"아이보리 티셔츠":"흰 티셔츠";
    const pick=(a,b)=>variant?b:a;
    if(kind==="원피스")return pick(pattern?"단색 가디건을 어깨에 살짝 걸치고, 신발도 한 톤으로 맞춰 보세요.":"낮은 플랫 슈즈와 작은 숄더백을 더해 주말 나들이 룩으로 입어 보세요.","흰 양말에 로퍼를 신어 보세요. 가벼운 외출에도 제법 차려입은 느낌이 나요.");
    if(kind==="스커트")return pick("셔츠 자락을 허리에 살짝 넣고 발목이 보이는 로퍼를 매치해 보세요.","짧은 니트에 스니커즈를 더하면 스커트를 한결 편하게 즐길 수 있어요.");
    if(kind==="쇼츠")return pick("넉넉한 셔츠에 긴 양말과 스니커즈를 더해 보세요.","얇은 맨투맨에 캔버스화를 신으면 주말 산책 차림으로도 좋아요.");
    if(["팬츠","데님팬츠","하의"].includes(kind)){
      if(/와이드|벌룬|배기/.test(text))return pick("상의는 허리선에 닿는 짧은 길이로 골라 보세요. 바지의 넉넉한 실루엣이 더 잘 보여요.","티셔츠 앞자락만 살짝 넣어 입으면 넓은 바지통과 허리선이 자연스럽게 대비돼요.");
      if(denim)return pick("흰 티셔츠 한 장에 가죽 벨트만 더해 보세요. 데님 특유의 색이 더 또렷해져요.","옥스퍼드 셔츠에 로퍼를 매치해 보세요. 데님도 한결 단정하게 입을 수 있어요.");
      return pick(`${inner}에 짧은 재킷을 걸치고 스니커즈로 마무리해 보세요.`,"셔츠를 안으로 넣고 가죽 벨트를 더해 보세요. 허리부터 밑단까지 떨어지는 선이 잘 보여요.");
    }
    if(["신발","로퍼","부츠"].includes(kind))return pick("바지 밑단을 살짝 걷어 신발 옆선이 보이게 연출해 보세요.","데님에 양말 색을 바꿔 매치해 보세요. 발끝에 시선이 가는 포인트가 생겨요.");
    if(kind==="베스트")return pick("품이 조금 넉넉한 흰 셔츠 위에 겹쳐 입고, 셔츠 밑단을 살짝 내어 보세요.","무지 긴팔 티 위에 겹쳐 입고 치노 팬츠를 더해 보세요.");
    if(kind==="가디건")return pick(`${inner}와 ${bottom} 위에 가볍게 걸쳐 보세요.`,"얇은 셔츠 위에 겹쳐 입고 소매 끝만 살짝 보여 주세요.");
    if(kind==="트랙탑")return pick(`${inner} 위에 가볍게 걸치고 ${bottom}에 매치해 보세요. 스포티한 트랙탑이 한결 편안한 일상복이 돼요.`,"슬랙스와 로퍼에 트랙탑을 걸쳐 보세요. 운동복과 단정한 옷을 섞는 재미가 있어요.");
    if(kind==="코트")return pick("이너와 바지를 같은 톤으로 맞춰 입으면 코트의 실루엣이 더 또렷해져요.","후디에 데님, 스니커즈를 더해 평일과는 다른 분위기로 입어 보세요.");
    if(["블루종","재킷","바람막이","아우터","패딩","후드집업"].includes(kind)){
      if(denim)return pick("크림색 치노 팬츠에 흰 티셔츠를 맞춰 보세요. 데님의 색이 한층 선명해져요.","톤이 다른 데님 팬츠와 함께 입고 벨트로 경계를 잡아 보세요.");
      if(kind==="바람막이")return pick("회색 스웨트 팬츠에 러닝화를 더해 가볍게 산책 나갈 때 걸쳐 보세요.",`${bottom}에 볼캡을 더해 도심에서도 편하게 입어 보세요.`);
      return pick(`${inner}와 ${bottom} 위에 툭 걸쳐 보세요.`+(dark?" 밝은 이너와 대비돼 색감이 더 또렷해져요.":""),"얇은 셔츠에 치노 팬츠를 입고, 그 위에 걸쳐 보세요. 운동화 대신 로퍼를 신으면 더 단정해요.");
    }
    if(kind==="셔츠")return pick(pattern?`${inner} 위에 단추를 열어 입어 보세요. 패턴이 자연스럽게 포인트가 돼요.`:`${bottom}에 앞자락만 살짝 넣어 입어 보세요.`,"니트 베스트와 겹쳐 입고 칼라와 소매 끝을 살짝 내어 보세요.");
    if(kind==="니트"&&/터틀넥|폴라|목폴라|하이넥/.test(text))return pick("목선이 보이도록 코트를 열어 입고, 하의는 담백한 데님으로 마무리해 보세요.","넉넉한 재킷 안에 입고 소매 끝에 니트가 살짝 보이도록 연출해 보세요.");
    if(kind==="니트")return pick(`${bottom}에 매치하고 안에 입은 흰 티셔츠 밑단을 살짝 보여 주세요.`,"옥스퍼드 셔츠 위에 겹쳐 입고 셔츠 칼라만 살짝 꺼내 보세요.");
    if(kind==="카라티")return pick(`${bottom}에 넣어 입고 가죽 벨트를 더하면 깔끔한 주말 차림이 돼요.`,"코튼 쇼츠에 로퍼를 더해 가볍게 입어 보세요.");
    if(pattern)return pick(`하의는 단색으로 골라 보세요. ${bottom} 한 벌이면 상의의 포인트가 더 잘 보여요.`,"무지 재킷 안에 입고 앞을 열어 디테일이 살짝 보이게 연출해 보세요.");
    return pick(`${bottom}에 스니커즈를 더해 편안한 주말 차림으로 입어 보세요.`,"치노 팬츠와 로퍼를 함께 매치해 평소보다 조금 더 단정하게 입어 보세요.");
  }
  function feature(text) {
    const features=[
      [/삼선|3선|쓰리\s*스트라이프/,"세 줄이 나란히 이어지는 디테일만으로도 스포티한 느낌이 또렷해요."],
      [/트렌치\s*코트/,"아침에 뭘 입을지 고민될 때, 셔츠부터 후디까지 두루 어울리는 트렌치코트예요."],
      [/포니\s*자수/,"작은 포니 자수가 주는 단정한 분위기를 좋아하신다면 눈여겨보세요."],
      [/악어\s*자수/,"가까이에서 더 잘 보이는 악어 자수가 포인트예요."],
      [/투\s*웨이\s*(?:지퍼|집업)|2\s*way\s*(?:지퍼|집업)|양방향\s*지퍼/i,"투웨이 지퍼는 아래쪽만 살짝 열어 보세요. 이너가 살짝 보이면서 밑단 모양도 달라져요."],
      [/리버시블|양면\s*착용/,"어느 쪽을 겉으로 입을지, 그날의 코디에 맞춰 바꿔 보는 재미가 있어요."],
      [/밑단\s*(?:조임\s*)?스트링/,"밑단 스트링을 조이거나 풀어서 원하는 실루엣을 만들어 보세요."],
      [/가슴.{0,12}자수/,"가슴에 자리한 자수가 가까이서 볼수록 눈에 들어와요."],
      [/코듀로이\s*(?:카라|칼라)|골덴\s*(?:카라|칼라)/,"얼굴 가까이 보이는 코듀로이 칼라의 잔잔한 골이 매력적이에요."],
      [/케이블\s*(?:니트|짜임)|꽈배기/,"입체적인 꽈배기 짜임이 돋보여서 코디는 담백하게 해도 좋아요."],
      [/플리츠/,"걸을 때마다 주름 사이로 달라지는 실루엣을 눈여겨보세요."],
      [/래글런|라글란|나그랑/,"목선에서 소매 쪽으로 비스듬히 이어지는 라글란 라인이 포인트예요."],
      [/등판.{0,10}(?:프린트|프린팅|그래픽)|백\s*프린[팅트]/,"뒤돌았을 때 보이는 등판 그래픽이 이 옷의 매력이에요."],
      [/배색/,"서로 다른 색이 맞닿는 배색을 눈여겨보세요."],
      [/체크/,"체크에 들어간 색 중 한 가지를 양말이나 가방에 한 번 더 써 보세요."],
      [/자수/,"가까이에서 보이는 자수의 결까지 눈여겨보세요."],
      [/스티치/,"봉제선을 따라 이어지는 스티치가 이 옷의 포인트예요."],
      [/워싱/,"빛을 받는 각도에 따라 달리 보이는 워싱의 농담을 눈여겨보세요."],
      [/스트라이프|줄무늬/,"줄무늬 하나만으로도 단색 옷과 입었을 때 포인트가 돼요."],
      [/와이드\s*핏/,"넉넉하게 떨어지는 와이드 핏을 좋아하신다면 눈여겨보세요."]
    ];
    return features.find(([re])=>re.test(text))?.[1]||"";
  }
  function build(data, mode="feature"){
    const brand=clean(data.brand),size=clean(data.size);
    let name=clean(data.name);
    if(!name||privateLine.test(name)||privateLine.test(brand))return "";
    if(brand&&name.toLowerCase().startsWith(brand.toLowerCase()+" "))name=name.slice(brand.length).trim();
    if(size&&name.endsWith("("+size+")"))name=name.slice(0,-size.length-2).trim();
    const title=[brand,name].filter(Boolean).join(" ");
    const kind=items.find(([re])=>re.test(name))?.[1]||data.productType||"상의";
    const desc=lines(data.description),extra=lines(data.original).filter(s=>s!==title&&s!==name&&!s.startsWith(title+" (")&&s.length>=6);
    const condition=clean(data.condition);
    const cautions=[...new Set([...desc,...extra].filter(x=>issue.test(x)&&!/(?:착용|입어)\s*보세요/.test(x)).map(x=>x.replace(/^확인 사항 · /,"")))];
    const review=/(?:미세|흠집|하자|오염|이염|보풀|데미지|헤짐|뜯김|변색|불량|갈라짐|고장)/.test([data.description,data.original].join(" "))&&!cautions.length;
    const facts=desc.filter(s=>s!==title&&s!==name&&!issue.test(s)&&s.length<156&&s.length>1);
    const concrete=facts.find(x=>detail.test(x))||extra.find(x=>!issue.test(x)&&detail.test(x)&&!/(?:보세요|추천|코디|매치|입으면|DM|사이즈|가슴 단면|허리 단면)/.test(x)&&x.length<120);
    const details=[name,...facts].filter(x=>!negative.test(x)).join(" ");
    const description=concrete?finish(concrete):feature(details)||finish(facts[0]||"");
    const supporting=facts.find(x=>x!==concrete&&x.length<78&&detail.test(x)&&!/(?:추천|매치|입어 보세요)/.test(x)&&!negative.test(x));
    const hook=mode==="feature"&&supporting&&concrete&&description.length<64&&!finish(supporting).endsWith("눈에 들어와요.")?description+" "+finish(supporting):description;
    const style=styling(kind,details,mode==="style");
    const compact=mode==="short";
    const body=compact?[description||style]:mode==="style"?[style,description]:[hook,style];
    const m=data.measurements||{};
    const fields=kind==="신발"||data.productType==="신발"?[]:kind==="원피스"?[["chest","가슴 단면"],["waist","허리 단면"],["length","총장"]]:
      (["하의","스커트","팬츠","데님팬츠","쇼츠"].includes(kind)?[["waist","허리 단면"],["length","총장"],["hem","밑단 단면"]]:[["chest","가슴 단면"],["length","총장"],["shoulder","어깨"]]);
    const specs=[];
    if(size&&!/표기\s*없음|확인\s*필요/.test(size)&&!privateLine.test(size))specs.push("사이즈 "+size);
    if(!compact)for(const [key,label] of fields)if(Number(m[key])>0&&/^\d+(?:\.\d+)?$/.test(String(m[key])))specs.push(label+" "+m[key]+"cm");
    const conditionLine=condition&&!privateLine.test(condition)&&/^(?:B|C)(?:\s|\+)/.test(condition)?"상태 · "+condition:"";
    const caution=cautions.join(" ").length>520?"구매 전 상품 설명의 상태와 하자 안내를 꼭 확인해 주세요.":cautions.length?"확인 사항 · "+cautions.join(" "):review?"구매 전 상품 설명의 상태 안내를 꼭 확인해 주세요.":"";
    const tags=[...new Set([tagged(window.ShopSpace?.profile?.shop||"셀렉상회"),tagged(brand),tagged(kind),window.ShopSpace?.profile&&!window.ShopSpace.profile.manager?"빈티지":"구월동빈티지"].filter(Boolean))].map(tag=>"#"+tag).join(" ");
    const inquiry=fields.length&&specs.some(x=>/cm$/.test(x))?"평소 잘 맞는 옷과 실측을 비교해 보세요. 구매를 원하시면 이 게시물을 DM으로 보내 주세요.":
      ["신발","부츠","로퍼"].includes(kind)?"사이즈나 밑창 상태가 더 궁금하신가요? 이 게시물을 DM으로 보내 주시면 구매 전 확인을 도와드릴게요.":
      "마음에 드셨다면 이 게시물을 DM으로 보내 주세요. 재고 확인 후 구매 방법을 안내해 드릴게요.";
    const contact=mode==="short"?"구매를 원하시면 이 게시물을 DM으로 보내 주세요.":mode==="style"?
      "코디나 사이즈가 궁금하시면 이 게시물을 DM으로 보내 주세요. 구매 가능 여부도 함께 안내해 드릴게요.":inquiry;
    return [title,body.filter(Boolean).join("\n"),[specs.join(" · "),conditionLine,caution].filter(Boolean).join("\n"),contact,tags].filter(Boolean).join("\n\n");
  }
  function bind({field, read, onChange=()=>{}, auto=true}){
    const box=document.createElement("div");
    box.className="caption-tools";
    box.innerHTML=`<div class="caption-choices" role="group" aria-label="인스타그램 소개글 추천">
      <button type="button" data-caption="feature">특징 강조</button>
      <button type="button" data-caption="style">코디 제안</button>
      <button type="button" data-caption="short">짧게</button>
      <button type="button" data-caption="undo" hidden>원문 복원</button>
      </div><p class="caption-tip"></p>`;
    const sample=document.createElement("aside");
    sample.className="caption-sample";
    sample.innerHTML='<strong>추천 소개글</strong><p></p><button type="button" data-caption="feature">이 글 적용</button>';
    sample.hidden=true;
    box.append(sample);field.before(box);
    const tip=box.querySelector(".caption-tip"),restore=box.querySelector('[data-caption="undo"]');
    const choices=[...box.querySelectorAll(".caption-choices button")];
    let mode, original, last, knownSize, lastInput, fromImport, useOriginal;
    const get=()=>{const data=read();return {...data,original:mode?(useOriginal?original||"":""):field.value,size:knownSize?data.size:""}};
    function paint(){
      for(const b of choices)b.setAttribute("aria-pressed",String(b.dataset.caption===mode));
      restore.hidden=original===null;
      const message=!mode?fromImport?"불러온 원문입니다. 위에서 원하는 스타일을 고르면 새 소개글을 볼 수 있어요.":"직접 쓴 글은 유지됩니다. 위에서 스타일을 선택하면 새로 작성해요.":
        last?"입력한 상품 정보로 만든 초안입니다. 직접 수정하면 자동 작성이 멈춥니다.":"상품명과 설명을 입력하면 특징과 코디를 담은 소개글이 만들어집니다.";
      if(tip.textContent!==message)tip.textContent=message;
      if(mode||!fromImport)sample.hidden=true;
    }
    function suggest(){
      if(mode||!fromImport){sample.hidden=true;return}
      const data=get(),signature=JSON.stringify(data);
      if(lastInput===signature)return;
      lastInput=signature;
      const example=build(data,"feature");
      sample.querySelector("p").textContent=example;
      sample.hidden=!example||example===field.value;
    }
    function sync(){
      if(!mode){suggest();return}
      // Keep any direct edits, including clearing the field, across later renders.
      if(field.value!==last){manual();return}
      const data=get(),signature=JSON.stringify([mode,data]);
      if(signature===lastInput)return;
      lastInput=signature;
      const next=build(data,mode);
      if(next!==last){field.value=last=next;paint()}
    }
    function manual(){
      fromImport=false;
      mode="";last=field.value;lastInput=null;
      paint();
    }
    function reset(opts={}){
      original=opts.original??null;useOriginal=!!opts.useOriginal;sample.hidden=true;
      knownSize=!!opts.knownSize;
      fromImport=opts.fromImport??(!!field.value&&opts.mode==null);
      mode=opts.mode??(!field.value&&auto&&!opts.saved?"feature":"");
      last=field.value;lastInput=null;paint();
    }
    field.addEventListener("input",()=>{if(field.value!==last)manual()});
    box.addEventListener("click",e=>{
      const key=e.target.closest("[data-caption]")?.dataset.caption;
      if(!key)return;
      if(key==="undo"){
        if(original===null)return;
        field.value=original;
        reset({knownSize,mode:""});
        tip.textContent="원문으로 복원했습니다.";
      }else{
        const result=build(get(),key);
        if(!result){tip.textContent="상품명을 먼저 입력해 주세요. 가격이나 매입 정보는 별도 칸에 적어 주세요.";return}
        if(!mode || (original===null&&field.value!==result)){original=field.value;useOriginal=!mode}
        mode=key;lastInput=null;last=field.value=result;
        paint();
      }
      onChange();
    });
    function sizeEntered(){knownSize=true;sync()}
    reset();
    return {reset,sync,sizeEntered,state:()=>({mode,original,knownSize,fromImport,useOriginal})};
  }
  root.ShopCaption={build,bind};
})(window);
