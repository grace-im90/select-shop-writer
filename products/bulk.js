(function(){
  "use strict";
  const fields={
    name:["상품명","제품명","메뉴명_한국어","메뉴명","관리메뉴명","이름"],
    price:["판매예정가","판매가","판매가격","가격","판매단가","정상판매가"],
    brand:["브랜드","브랜드명"],type:["상품종류","종류","상품유형"],size:["사이즈","표기사이즈"],
    cost:["매입가","매입가격","매입단가","원가"],date:["매입일","매입일자","구매일"],
    vendor:["매입처","공급처"],location:["보관위치","보관장소","위치"],
    barcode:["바코드","바코드번호","barcode"],code:["품번","상품코드","sku","메뉴코드"],
    condition:["컨디션","상품상태"],description:["상품설명","설명","상세설명"],note:["매입메모","메모"]
  };
  const types=["상의","하의","아우터","원피스","신발"];
  const grades=["S 미사용급","A 매우 좋은 상태","B+ 좋은 상태","B 자연스러운 사용감","C 사용감·하자 있음"];
  const clean=v=>String(v??"").normalize("NFC").trim();
  const norm=v=>clean(v).toLowerCase().replace(/\s+/g,"");
  const header=v=>norm(v).replace(/[＊*]/g,"").replace(/\(원\)$/,"");
  function money(v,label){
    if(!v&&label==="매입가")return null;
    const s=v.replace(/^[₩￦]\s*/,"").replace(/\s*원$/,"");
    if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s)||Number(s.replaceAll(",",""))>2147483647)throw Error(label+"를 0 이상의 정수로 입력하세요");
    return Number(s.replaceAll(",",""));
  }
  function date(v){
    if(!v)return "";
    const m=v.match(/^(\d{4})[-./]?(\d{1,2})[-./]?(\d{1,2})\.?$/);
    if(m){
      const key=m.slice(1).map(x=>x.padStart(2,"0")).join("-");
      const d=new Date(key+"T00:00:00Z");
      if(!isNaN(d)&&d.toISOString().slice(0,10)===key&&key<=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul"}).format(new Date()))return key;
    }
    throw Error("매입일은 오늘까지의 날짜로 입력하세요 (YYYY-MM-DD)");
  }
  function parse(rows){
    const start=rows.findIndex(r=>r.some(c=>fields.name.includes(header(c))));
    if(start<0)throw Error("첫 시트에서 상품명 열을 찾지 못했습니다. 양식을 확인하세요.");
    const h=rows[start].map(header),cols={};
    for(const [key,aliases] of Object.entries(fields)){
      cols[key]=aliases.map(a=>h.indexOf(a)).find(i=>i>=0)??-1;
      if(cols[key]>=0&&h.lastIndexOf(h[cols[key]])!==cols[key])throw Error(h[cols[key]]+" 열이 두 개입니다.");
    }
    if(cols.price<0)throw Error("판매예정가 또는 판매가 열이 필요합니다.");
    if(h.includes("실매출")||h.includes("판매수량"))throw Error("매출 내역은 등록할 수 없습니다. 판매할 상품 목록을 선택하세요.");
    const result=[];
    rows.slice(start+1).forEach((r,i)=>{
      if(!r.some(c=>clean(c)))return;
      const v=Object.fromEntries(Object.entries(cols).map(([k,j])=>[k,clean(r[j])]));
      const row={line:start+i+2,v};
      try{
        if(!v.name||["합계","총계","소계"].includes(v.name))throw Error("상품명을 확인하세요");
        if(Object.entries(v).some(([k,x])=>x.length>(k==="description"?5000:k==="note"?1000:200)||x.includes("\0")))throw Error("너무 긴 값 또는 잘못된 문자가 있습니다");
        v.price=money(v.price,"판매예정가");v.cost=money(v.cost,"매입가");v.date=date(v.date);
        if(v.type&&!types.includes(v.type))throw Error("종류는 "+types.join(", ")+" 중 선택하세요");
        v.type||="상의";v.size||="표기 없음";
        if(v.condition){
          const grade=grades.find(g=>g===v.condition||g.split(" ")[0]===v.condition.toUpperCase());
          if(!grade)throw Error("컨디션은 S, A, B+, B, C 중 선택하세요");
          v.condition=grade;
        }
        if([v.code,v.barcode].some(x=>/^[\d.]+e[+-]?\d+$/i.test(x)||x.length>64))throw Error("품번과 바코드는 텍스트 형식으로 입력하세요");
        if(/^S\d+$/i.test(v.code)&&Number(v.code.slice(1))>999999999)throw Error("S로 시작하는 품번 숫자가 너무 큽니다");
        if(v.location.length>30)throw Error("보관 위치는 30자 이내로 입력하세요");
      }catch(e){row.error=e.message}
      result.push(row);
    });
    if(!result.length)throw Error("등록할 상품이 없습니다.");
    if(result.length>500)throw Error("한 번에 500행까지 등록할 수 있습니다. 파일을 나누어 주세요.");
    return result;
  }
  function check(rows,existing){
    const codes=new Map(),bars=new Map(),names=new Map(),anonymous=new Map();
    const nameKey=v=>JSON.stringify([v.brand,v.name,v.size||"표기 없음"].map(norm));
    function add(v,source){
      if(v.code)codes.set(norm(v.code),source);
      if(v.barcode)bars.set(norm(v.barcode),source);
      names.set(nameKey(v),source);
      if(!v.barcode)anonymous.set(nameKey(v),source);
    }
    for(const p of existing){
      const m=p.measurements||{};
      if(m.__kind==="expense")continue;
      add({...p,code:m.__productCode,barcode:m.__barcode||m.__orderqueen?.barcode},m.__deletedAt?"휴지통":m.__soldAt?"판매완료":m.__kind==="purchase"?"매입 장부":"등록 상품");
    }
    return rows.map(r=>{
      if(r.error)return {...r,reason:r.error};
      const v=r.v,code=codes.get(norm(v.code)),bar=bars.get(norm(v.barcode));
      const same=(!v.code&&!v.barcode?names:!v.code?anonymous:null)?.get(nameKey(v));
      const reason=code?code+" · 품번 중복":bar?bar+" · 바코드 중복":same?same+" · 동일 상품명·브랜드·사이즈 (별도 상품은 품번 지정)":"";
      if(!reason)add(v,r.line+"행");
      return {...r,reason};
    });
  }
  function payload(rows,existing,user){
    const codes=existing.map(p=>p.measurements?.__productCode||"").concat(rows.map(r=>r.v.code));
    let next=Number(SelectCloud.nextProductCode(codes).slice(1));
    return rows.map(({v})=>{
      const code=v.code||"S"+String(next++).padStart(3,"0");
      const m={__kind:"product",__productCode:code,__barcode:v.barcode,__storageLocation:v.location,
        __finance:{planned:v.price,cost:v.cost,purchaseDate:v.date,vendor:v.vendor,purchaseNote:v.note},
        __revision:1,__importKey:"excel:"+crypto.randomUUID()};
      const p={name:v.name,brand:v.brand,price:v.price,measurements:m};
      m.__history=ShopLedger.history(null,p,"엑셀 일괄등록");
      return {...p,user_id:user,size:v.size,product_type:v.type,condition:v.condition,description:v.description};
    });
  }
  function template(X){
    const book=X.utils.book_new(),head=Object.values(fields).map(a=>a[0]);
    const sheet=X.utils.aoa_to_sheet([head]);
    sheet["!cols"]=head.map((h,i)=>({wch:i===0||i>=12?32:i===9?23:16}));
    for(let i=2;i<=501;i++){
      for(const col of ["J","K"])sheet[col+i]={t:"s",v:"",z:"@"};
      sheet["G"+i]={t:"s",v:"",z:"yyyy-mm-dd"};
    }
    sheet["!ref"]="A1:N501";
    sheet["!autofilter"]={ref:"A1:N501"};
    X.utils.book_append_sheet(book,sheet,"상품등록");
    const guide=X.utils.aoa_to_sheet([head,["코튼 셔츠",35000,"예시 브랜드","상의","M",12000,"2026-01-01","도매시장","창고","0012345678912","A-01","A","면 100%","첫 매입"],[],["첫 시트에 상품명과 판매예정가를 입력하세요. 나머지는 선택입니다."],["품번을 비우면 자동 발급됩니다. 바코드는 텍스트 형식으로 입력하세요."],["종류는 상의, 하의, 아우터, 원피스, 신발 중 하나이며 기본값은 상의입니다."],["컨디션은 S, A, B+, B, C 중 하나로 입력하세요."]]);
    guide["!cols"]=sheet["!cols"];X.utils.book_append_sheet(book,guide,"예시 및 안내");
    return book;
  }
  function workbook(X,data){
    const book=X.read(data,{type:"array",sheets:0,cellNF:true,sheetRows:550});
    const sheet=book.Sheets[book.SheetNames[0]];
    if(!sheet||!sheet["!ref"])throw Error("첫 시트가 비어 있습니다.");
    const range=X.utils.decode_range(sheet["!fullref"]||sheet["!ref"]);
    if(range.e.r>=550||range.e.c>=100)throw Error("첫 시트가 너무 큽니다. 빈 영역을 지우고 500개씩 나눠 주세요.");
    const rows=[];
    for(let i=0;i<=range.e.r;i++){
      const row=[];
      for(let j=0;j<=range.e.c;j++){
        const c=sheet[X.utils.encode_cell({r:i,c:j})];
        if(c?.f||c?.t==="e")throw Error((i+1)+"행의 수식이나 오류를 값으로 바꿔 주세요.");
        let v=c?.v??"";
        if(c?.t==="n"&&X.SSF.is_date(c.z||""))v=X.SSF.format("yyyy-mm-dd",v,{date1904:!!book.Workbook?.WBProps?.date1904});
        else if(c?.t==="n"&&/^0{2,}$/.test(c.z||""))v=c.w;
        row.push(v);
      }
      rows.push(row);
    }
    return parse(rows);
  }
  window.ProductBulk={parse,check,payload,template,workbook};
})();
