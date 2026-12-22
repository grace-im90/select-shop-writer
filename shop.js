window.ShopDefaultNotice=`📌 구매 전 안내

셀렉상회는 인천 구월동에서 오프라인 매장과 온라인 스토어를 함께 운영하고 있습니다.

📍 오프라인 매장
1호점
인천광역시 남동구 구월로 343, 셀렉상회 1층
만수역에서 도보 5분 거리에 있습니다.

2호점
인천광역시 남동구 구월로 129, 셀렉상회
인천시청역 인근에 있습니다.

✔ 모든 상품은 중고·빈티지 의류 특성상 사용감이 있을 수 있습니다.
✔ 꼼꼼하게 검수 후 판매하지만 미처 발견하지 못한 미세한 이염, 작은 데미지, 사용감이 존재할 수 있습니다.
✔ 상품 상태에 민감하신 분은 신중한 구매를 부탁드립니다.
✔ 중고 상품 특성상 교환 및 환불은 불가합니다.
✔ 2개 이상 구매 시 배송비는 무료입니다.
✔ 배송 방법 및 배송비는 채팅으로 문의 부탁드립니다.
✔ 오프라인 매장에서도 동시에 판매되고 있어 품절될 수 있습니다.

셀렉상회는 사장이 직접 신중하게 셀렉한 빈티지 의류와 패션 아이템을 소개하고 있습니다.

📷 인스타그램
https://www.instagram.com/selectshop343/`;
// Account settings and private product covers. No service key in this client.
(() => {
  const root = new URL('.',document.currentScript.src);
  const cloud=()=>window.SelectCloud;
  let user,profile,loading;
  const key=k=>user ? k+':'+user : k;
  function guard(id){if(!id||cloud().user?.id!==id)throw Error('계정이 변경됐습니다. 다시 로그인하세요.')}
  async function rpc(action='read',args={}){
    const id=cloud().user?.id;
    guard(id);
    const {data,error}=await cloud().client.rpc('shop_account',{action,args});
    guard(id);
    if(error)throw error;
    return data;
  }
  function display(p){
    profile=p;
    if(!p)return;
    const name=p.shop;
    for(const el of document.querySelectorAll('header .brand,header .brandline,header h1')){
      for(const n of el.childNodes)if(n.nodeType===3)n.textContent=n.textContent.replace(/셀렉상회|SELECT SHOP 343/g,()=>name);
    }
    document.title=document.title.replace('셀렉상회',()=>name);
    const menu=document.querySelector('[data-account]');
    if(menu&&p.bytes>=p.quota*800000)menu.textContent='내 매장 · 용량 '+Math.floor(p.bytes/p.quota/10000)+'%';
  }
  function init(){
    if(loading)return loading;
    user=cloud().user?.id;
    loading=user&&cloud().client.rpc ? rpc().catch(e=>{
      if(e.code==='PGRST202'||e.code==='42883')return null;
      throw e;
    }).then(p=>{display(p);return p}) : Promise.resolve(null);
    return loading;
  }
  function pack(img,mini=false){
    for(const size of (mini?[180,128,92]:[840,720,560,400])){
      const canvas=document.createElement('canvas'),ratio=Math.min(1,size/Math.max(img.width,img.height));
      canvas.width=Math.max(1,Math.round(img.width*ratio));canvas.height=Math.max(1,Math.round(img.height*ratio));
      const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      for(const q of [.83,.72,.58,.43]){
        let src=canvas.toDataURL('image/webp',q);
        if(!src.startsWith('data:image/webp;'))src=canvas.toDataURL('image/jpeg',q);
        if(src.length<=(mini?26000:159900))return src;
      }
    }
    throw Error('사진을 압축하지 못했습니다. 다른 사진을 선택하세요.');
  }
  async function decode(src){
    const img=new Image();img.src=src;await img.decode();return img;
  }
  const bucket=()=>cloud().client.storage.from('shop-covers');
  async function read(path,mini=false){
    const id=cloud().user?.id;guard(id);
    if(!path.startsWith(id+'/')||!/^[-a-f0-9]+\/[a-f0-9]{64}$/.test(path))throw Error('사진 경로를 확인하세요.');
    const {data,error}=await bucket().download(path+(mini?'-mini':'-full'));
    guard(id);
    if(error)throw Error('사진을 읽지 못했습니다. 네트워크를 확인하고 다시 시도하세요.');
    const src=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(data)});
    guard(id);return mini?{src,previewPath:path}:{src};
  }
  async function upload(src,id){
    guard(id);
    const img=await decode(src);
    if(src.length>159900||!/^data:image\/(webp|jpeg);/.test(src))src=pack(img);
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(src));
    const path=id+'/'+Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
    const mini=pack(img,true);
    for(const [suffix,value] of [['-full',src],['-mini',mini]]){
      guard(id);
      const blob=await (await fetch(value)).blob();
      const {error}=await bucket().upload(path+suffix,blob,{contentType:blob.type,upsert:false});
      guard(id);
      if(error&&String(error.statusCode)!=='409'&&error.error!=='Duplicate'){
        const p=await rpc();
        throw Error(p.bytes+240000>p.quota*1000000?'사진 공간이 부족합니다. 새 사진을 빼면 장부는 저장할 수 있습니다.':'사진 업로드 실패. 내 매장에서 사용량과 연결 상태를 확인하세요.');
      }
    }
    return {path,src};
  }
  async function prepare(m,stored,id){
    const src=m.__productImage?.src;
    const previous=stored?.__productImage;
    if(!src?.startsWith('data:image/')||src===previous?.src&&!stored.__coverPath)return;
    if(!await init())return;
    guard(id);
    const item=src===previous?.src&&stored.__coverPath?{path:stored.__coverPath,src}:await upload(src,id);
    m.__productImage={path:item.path};
    if(m.__draft)m.__draft={...m.__draft,productImage:null};
    return {src:item.src};
  }
  function hydrate(m,photo){
    Object.defineProperty(m,'__coverPath',{value:m.__productImage.path,configurable:true});
    m.__productImage=photo;
  }
  const locationNames=()=>profile?.locations || ['1호점','2호점','창고'];
  function setLocations(select,value=select.value){
    const names=locationNames();
    const options=[new Option(select.options[0].text,'',true)];
    for(const name of names)options.push(new Option(name,name));
    if(value&&!names.includes(value))options.push(new Option(value+' (기존)',value));
    select.replaceChildren(...options);
    select.value=value||'';
  }
  window.ShopSpace={locationNames,setLocations,key,init,rpc,pack,prepare,hydrate,read,get profile(){return profile}};
  document.addEventListener('DOMContentLoaded',()=>{
    const link=document.querySelector('[data-account]');
    if(link)link.href=new URL('account/?app=45',root).href;
    cloud()?.ready().then(init).catch(e=>cloud().setStatus('매장 설정 확인 실패 · '+e.message));
  });
})();
