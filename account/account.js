(()=>{
 const $=id=>document.getElementById(id),rpc=ShopSpace.rpc;
 const node=(tag,text,cls='')=>{const e=document.createElement(tag);e.className=cls;e.textContent=text;return e};
 const mb=n=>(n/1000000).toLocaleString('ko-KR',{maximumFractionDigits:2})+' MB';
 const show=(text,error=false)=>{const el=$('msg');el.hidden=false;el.textContent=text;el.className=error?'error':''};
 let busy=false;
 async function run(action){
   if(busy)return;
   busy=true;document.querySelectorAll('#dashboard button:not(dialog button)').forEach(b=>b.disabled=true);
   try{await action()}catch(e){show(e.message||'처리하지 못했습니다. 다시 시도하세요.',true)}
   finally{busy=false;document.querySelectorAll('#dashboard button:not(dialog button)').forEach(b=>b.disabled=b.dataset.lock==='yes')}
 }
 function button(text,action){
   const e=node('button',text,'light');e.type='button';e.onclick=()=>run(action);return e;
 }
 function meter(n,max,title){
   const box=node('div',''),bar=node('progress','');bar.max=max;bar.value=n;
   bar.setAttribute('aria-label',title);if(n>=max*.8)bar.className='warn';
   box.append(node('strong',mb(n)+' / '+mb(max)),bar,node('p',title+' · '+Math.floor(100*n/max)+'% 사용'));return box;
 }
 async function update(action,args,msg){
   await rpc(action,args);await render(false);show(msg);
 }
 async function confirmRemoval(member){
   const dialog=$('removeDialog');
   $('removeShop').textContent=member.shop;
   $('removeEmail').textContent=member.email;
   dialog.returnValue='cancel';
   const closed=new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}));
   dialog.showModal();
   await closed;
   if(dialog.returnValue==='remove')await update('remove',{id:member.id,email:member.email},'사용자를 삭제했습니다. 삭제한 사용자에서 복구할 수 있습니다.');
 }
 function counts(m){
   return '장부 '+m.records+'건 · 재고 '+m.inventory+'건 · 사진 파일 '+m.files+'개 ('+mb(m.bytes)+')';
 }
 async function purge(m){
   const dialog=$('purgeDialog'),input=$('purgeConfirm'),submit=$('purgeSubmit');
   $('purgeShop').textContent=m.shop;
   $('purgeEmail').textContent=m.email;
   $('purgeCounts').textContent=counts(m);
   input.value='';submit.disabled=true;dialog.returnValue='cancel';
   input.oninput=()=>{submit.disabled=!input.value.trim()||input.value.trim()!==m.email};
   $('purgeCancel').onclick=()=>dialog.close('cancel');
   const closed=new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}));
   dialog.showModal();
   await closed;
   if(dialog.returnValue!=='purge'||!input.value.trim()||input.value.trim()!==m.email)return;
   const args={id:m.id,email:input.value.trim(),removed_at:m.removed_at};
   input.value='';
   let previous='',deleted=0;
   try{
     while(true){
       show('영구 삭제 중 · 사진 파일 '+deleted+'개 처리');
       const result=await rpc('purge',args);
       if(result.done===true)break;
       const paths=result.paths;
       if(!Array.isArray(paths)||!paths.length||paths[0]===previous||
         paths.some(path=>!path.startsWith(m.id+'/')||path.split('/').length!==2)){
         throw Error('사진 삭제 결과를 확인할 수 없습니다.');
       }
       previous=paths[0];
       const {error}=await SelectCloud.client.storage.from('shop-covers').remove(paths);
       if(error)throw error;
       deleted+=paths.length;
     }
   }catch(e){
     await render(false).catch(()=>{});
     throw Error('삭제 완료를 확인하지 못했습니다. 새로고침 후 삭제 상태를 확인하세요. '+e.message);
   }
   await render(false);
   show('매장 데이터를 영구 삭제했습니다. 로그인 계정은 유지됩니다.');
 }
 async function copy(value){
   await navigator.clipboard.writeText(value);show('복사했습니다.');
 }
 async function render(first=true){
   const p=await rpc('usage');
   $('dashboard').hidden=false;
   if(first){
     $('name').value=p.shop;$('insta').value=p.instagram;
     $('notice').value=p.notice??(p.manager?window.ShopDefaultNotice:'');
   }
   $('plan').textContent=p.plan==='free'?'무료':p.plan;
   $('total').replaceChildren(meter(p.bytes,p.quota*1000000,'개인 사진 저장소'));
   $('warning').textContent=p.bytes+240000>p.quota*1000000?'새 사진을 저장할 공간이 부족합니다.':p.bytes>=p.quota*800000?'사진 용량의 80% 이상을 사용했습니다.':'';
   $('count').textContent=p.records+'건';$('files').textContent=p.files+'장';$('old').textContent=p.legacy+'건';
   $('admin').hidden=!p.manager;if(!p.manager)return;
   $('seats').textContent=p.members.length+' / 4명 · 초대 중 '+p.invites.length+'명';
   const removed=p.removed||[];
   const used=p.members.concat(removed).reduce((n,m)=>n+m.bytes,0),assigned=p.allocated!=null?Math.ceil(p.allocated/1000000):p.members.reduce((n,m)=>n+m.quota,0)+p.invites.length*200;
   $('meters').replaceChildren(meter(used,1000000000,'새 사진 저장소 · '+assigned+'MB 배정·보관'),meter(p.db,500000000,'데이터베이스'));
   $('members').replaceChildren();$('invites').replaceChildren();
   for(const member of p.members){
     const row=node('div','','row'),desc=node('div',''),input=node('input','');
     desc.append(node('strong',member.shop),node('p',member.email+' · '+mb(member.bytes)+' 사용'));
     input.type='number';input.min=1;input.max=800;input.value=member.quota;input.setAttribute('aria-label',member.email+' 용량 MB');
     row.append(desc,input,node('span','MB'),button('적용',()=>{
       if(!input.value||!input.reportValidity())throw Error('1~800 사이의 정수를 입력하세요.');
       return update('quota',{id:member.id,mb:Number(input.value)},'사진 한도를 변경했습니다.');
     }));
     if(p.removed && member.id!==p.id){
       const del=button('사용자 삭제',()=>confirmRemoval(member));
       del.className='danger light';row.append(del);
     }
     $('members').append(row);
   }
   $('removedPanel').hidden=!removed.length;
   $('removedTitle').textContent='삭제한 사용자 ('+removed.length+'명)';
   $('removedList').replaceChildren();
   for(const m of removed){
     const row=node('div','','row'),desc=node('div','');
     desc.append(node('strong',m.shop),node('p',m.email+' · '+new Date(m.removed_at).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'})+' 삭제'),
       node('p','사진 '+mb(m.bytes)+' 보관 · 복구 시 '+m.quota+' MB 배정'));
     row.append(desc);
     if(m.purged_at)desc.append(node('p','데이터 삭제 완료 · 복구 시 빈 매장'));
     else if(m.purging)desc.append(node('p','삭제 진행 중 · 완료 전에는 복구할 수 없습니다.'));
     if(!m.purging)row.append(button('복구',()=>{
       if(confirm(m.email+(m.purged_at?' 계정을 빈 매장으로 복구할까요?':' 계정의 매장 접근 권한을 복구할까요?')))return update('restore',{id:m.id},'사용자를 복구했습니다.');
     }));
     if(!m.purged_at && typeof m.purging==='boolean' && m.id!==p.id){
       const clear=button(m.purging?'삭제 이어하기':'데이터 영구 삭제',()=>purge(m));
       clear.className='danger light';row.append(clear);
     }
     $('removedList').append(row);
   }
   const locked=p.members.length+p.invites.length>=4||assigned>600;
   $('issue').dataset.lock=locked?'yes':'no';$('issue').disabled=locked;
   for(const i of p.invites){
     const row=node('div','','row'),desc=node('div','');
     desc.append(node('code',i.code),node('p',new Date(i.expires).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' 만료 (한국 시간)'));
     row.append(desc,button('복사',()=>copy(i.code)),button('회수',()=>update('revoke',{code:i.code},'초대를 회수했습니다.')));
     $('invites').append(row);
   }
 }
 $('clean').onclick=()=>run(async()=>{
   const list=await rpc('unused');
   if(!list.length)return show('정리할 사진 파일이 없습니다.');
   if(!confirm('연결되지 않은 파일 '+list.length+'개를 영구 삭제할까요? 이 작업은 되돌릴 수 없습니다.'))return;
   for(let i=0;i<list.length;i+=50){
     const {error}=await SelectCloud.client.storage.from('shop-covers').remove(list.slice(i,i+50));
     if(error)throw error;
   }
   await render(false);show('정리 후 용량을 다시 확인했습니다.');
 });
 $('copyLink').onclick=()=>run(()=>copy(new URL('../signup/?app=39',location.href).href));
 $('issue').onclick=()=>run(()=>update('invite',{},'초대코드를 발급했습니다. 아래에서 복사하세요.'));
 $('settings').onsubmit=e=>{e.preventDefault();run(async()=>{
   const instagram=$('insta').value.trim().replace(/^@/,'');
   if(!/^[a-zA-Z0-9_.]{0,30}$/.test(instagram))throw Error('인스타그램 아이디만 입력하세요.');
   const shop=$('name').value.trim();if(!shop)throw Error('상호명을 입력하세요.');
   await update('save',{shop,instagram,notice:$('notice').value.trim()},'저장했습니다. 새 판매글에 적용됩니다.');
   document.querySelector('.brand').lastChild.textContent=shop;
 })};
 $('reload').onclick=()=>location.reload();
 SelectCloud.bindAuth(async user=>{
   $('shopHeading').hidden=!user;$('guest').hidden=!!user;if(!user)return;
   SelectCloud.setStatus(user.email+' · 로그인됨');
   try{
     if(!await ShopSpace.init()){$('setup').hidden=false;return}
     await render();
   }catch(e){show(e.message,true)}
 });
})();
