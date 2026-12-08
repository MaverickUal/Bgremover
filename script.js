let lib=null;
async function getLib(){
  if(!lib)lib=await Promise.race([
    import("https://esm.sh/@imgly/background-removal@1.4.5"),
    new Promise((_,r)=>setTimeout(()=>r(new Error('The AI engine took too long to load. Check your internet connection and reload the page.')),60000))
  ]);
  return lib.removeBackground||lib.default;
}
const $=id=>document.getElementById(id);
let quality='fast';
const cfgFor=q=>({publicPath:'https://staticimgly.com/@imgly/background-removal-data/1.4.5/dist/',model:q==='best'?'medium':'small',output:{format:'image/png'}});
function shrink(file,max=1280){
  return new Promise(res=>{
    const u=URL.createObjectURL(file),i=new Image();
    i.onload=()=>{
      const k=Math.min(1,max/Math.max(i.width,i.height));
      if(k===1){URL.revokeObjectURL(u);return res(file)}
      const c=document.createElement('canvas');c.width=Math.round(i.width*k);c.height=Math.round(i.height*k);
      c.getContext('2d').drawImage(i,0,0,c.width,c.height);
      URL.revokeObjectURL(u);c.toBlob(b=>res(b||file),'image/png');
    };
    i.onerror=()=>res(file);i.src=u;
  });
}
async function cleanBlob(blob){
  const bmp=await createImageBitmap(blob),W=bmp.width,H=bmp.height,n=W*H;
  const c=document.createElement('canvas');c.width=W;c.height=H;
  const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(bmp,0,0);
  const im=g.getImageData(0,0,W,H),d=im.data,a=new Uint8Array(n);
  // 1. sharpen alpha: kill faint ghosting, solidify the subject
  for(let i=0;i<n;i++){const t=Math.min(1,Math.max(0,(d[i*4+3]-35)/190));a[i]=t*t*(3-2*t)*255}
  // 2. drop small stray blobs that are not part of the main subject
  const lab=new Int32Array(n),st=new Int32Array(n),sizes=[0];let id=0,big=0;
  for(let s0=0;s0<n;s0++){
    if(a[s0]<128||lab[s0])continue;
    id++;let sp=0,cnt=0;st[sp++]=s0;lab[s0]=id;
    while(sp){
      const i=st[--sp];cnt++;const x=i%W;
      if(x>0&&!lab[i-1]&&a[i-1]>=128){lab[i-1]=id;st[sp++]=i-1}
      if(x<W-1&&!lab[i+1]&&a[i+1]>=128){lab[i+1]=id;st[sp++]=i+1}
      if(i>=W&&!lab[i-W]&&a[i-W]>=128){lab[i-W]=id;st[sp++]=i-W}
      if(i<n-W&&!lab[i+W]&&a[i+W]>=128){lab[i+W]=id;st[sp++]=i+W}
    }
    sizes[id]=cnt;if(cnt>big)big=cnt;
  }
  for(let i=0;i<n;i++){const l=lab[i];if(l&&sizes[l]<big*0.04)a[i]=0}
  // 3. trim the light fringe around the edge by one pixel
  const b=a.slice();
  for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){
    const i=y*W+x;
    if(a[i]>0&&(a[i-1]<25||a[i+1]<25||a[i-W]<25||a[i+W]<25))b[i]=a[i]*0.55;
  }
  for(let i=0;i<n;i++)d[i*4+3]=b[i];
  g.putImageData(im,0,0);
  return new Promise(r=>c.toBlob(r,'image/png'));
}
async function cutout(file,prog){
  if(prog)prog('engine',0,0);
  const rb=await getLib(),input=await shrink(file);
  const blob=await rb(input,{...cfgFor(quality),device:'cpu',progress:prog});
  if(prog)prog('clean',0,0);
  return cleanBlob(blob);
}
getLib().then(l=>l.preload&&l.preload({...cfgFor('fast'),device:'cpu'})).catch(()=>{});
let bgMode='transparent',cutUrl=null,cutImg=null,busy=false,mode='single';

function setMode(m){
  mode=m;$('m-single').classList.toggle('on',m==='single');$('m-bulk').classList.toggle('on',m==='bulk');
  $('file').multiple=m==='bulk';$('pick').textContent=m==='bulk'?'Upload images':'Upload image';
  $('work').hidden=true;$('start').hidden=false;
}
$('m-single').onclick=()=>setMode('single');$('m-bulk').onclick=()=>setMode('bulk');

const open=()=>$('file').click();
$('pick').onclick=e=>{e.stopPropagation();open()};$('drop').onclick=open;
$('file').onchange=e=>{handle(e.target.files);e.target.value=''};
const d=$('drop');
d.ondragover=e=>{e.preventDefault();d.classList.add('over')};
d.ondragleave=()=>d.classList.remove('over');
d.ondrop=e=>{d.classList.remove('over')};
$('again').onclick=()=>{$('work').hidden=true;$('start').hidden=false};
function handle(list){
  const f=[...list].filter(x=>x.type.startsWith('image/'));
  if(!f.length)return;
  mode==='bulk'?runBulk(f):runOne(f[0]);
}

async function runOne(file){
  if(busy)return;busy=true;$('err').textContent='';
  $('start').hidden=true;$('work').hidden=false;
  $('png').disabled=$('jpg').disabled=$('copy').disabled=true;$('busy').hidden=false;
  $('bmsg').textContent='Loading AI engine…';$('bfill').style.width='0';
  $('orig').src=URL.createObjectURL(file);{const c=$('cutc');c.width=c.height=1;c.getContext('2d').clearRect(0,0,1,1)}setTool('cmp');
  try{
    const blob=await cutout(file,(key,cur,tot)=>{
      const pct=tot?Math.round(cur/tot*100):0;
      $('bmsg').textContent=key==='engine'?'Loading AI engine…':key==='clean'?'Cleaning edges…':key.startsWith('fetch')?`Downloading AI model… ${pct}% (first time only)`:'Removing background…';
      if(tot)$('bfill').style.width=Math.round(cur/tot*100)+'%';
    });
    if(cutUrl)URL.revokeObjectURL(cutUrl);
    cutUrl=URL.createObjectURL(blob);
    await new Promise(r=>{cutImg=new Image();cutImg.onload=r;cutImg.src=cutUrl});
    await $('orig').decode().catch(()=>{});setupCanvas();$('png').disabled=$('jpg').disabled=$('copy').disabled=false;
    $('cmp').value=0;slide();setTimeout(()=>{$('cmp').value=50;slide()},50);
  }catch(e){
    console.error(e);
    $('err').textContent='Could not remove the background: '+(e&&e.message?e.message:e)+'. Check your internet connection and open this page through a web server.';
  }
  $('busy').hidden=true;busy=false;
}

async function runBulk(files){
  if(busy)return;busy=true;$('bulk').hidden=false;
  for(const f of files){
    const el=document.createElement('div');el.className='it';
    el.innerHTML='<div class="th">Waiting…</div><div class="n"></div><span class="fine" style="margin:0"></span>';
    el.querySelector('.n').textContent=f.name;$('bulk').prepend(el);
    const th=el.querySelector('.th');th.textContent='Removing…';
    try{
      const blob=await cutout(f);const u=URL.createObjectURL(blob);
      th.textContent='';const im=new Image();im.src=u;th.append(im);
      const a=document.createElement('a');a.className='btn main';a.textContent='Download PNG';a.href=u;
      a.download=f.name.replace(/\.[^.]+$/,'')+'-no-bg.png';el.querySelector('span').replaceWith(a);
    }catch(e){th.textContent='Failed'}
  }
  busy=false;
}

const oc=document.createElement('canvas');let tool='cmp',last=null;
function setupCanvas(){
  hist.length=0;
  const c=$('cutc'),W=cutImg.naturalWidth,H=cutImg.naturalHeight;
  c.width=oc.width=W;c.height=oc.height=H;
  c.getContext('2d').drawImage(cutImg,0,0);
  oc.getContext('2d').drawImage($('orig'),0,0,W,H);
}
const hints={cmp:'Drag the slider to compare. Use Erase to brush away leftover background, and Restore to bring back anything removed by mistake.',erase:'Drag over the leftover background to erase it.',restore:'Drag over areas you want to bring back.'};
function setTool(t){
  tool=t;['cmp','erase','restore'].forEach(k=>$('t-'+k).classList.toggle('on',k===t));
  $('thint').textContent=hints[t];
  $('cmp').style.pointerEvents=t==='cmp'?'auto':'none';
  $('cutc').style.cursor=t==='cmp'?'default':'crosshair';
  $('cmp').value=t==='cmp'?50:0;slide();
}
['cmp','erase','restore'].forEach(k=>$('t-'+k).onclick=()=>setTool(k));
function pt(e){const c=$('cutc'),r=c.getBoundingClientRect(),k=c.width/r.width;return{x:(e.clientX-r.left)*k,y:(e.clientY-r.top)*(c.height/r.height),k}}
function dab(x,y,R){
  const c=$('cutc'),g=c.getContext('2d');g.save();g.beginPath();g.arc(x,y,R,0,7);
  if(tool==='erase'){g.globalCompositeOperation='destination-out';g.fill()}
  else{g.clip();g.drawImage(oc,0,0)}
  g.restore();
}
const hist=[];
function snap(){const c=$('cutc');hist.push(c.getContext('2d').getImageData(0,0,c.width,c.height));if(hist.length>10)hist.shift()}
$('undo').onclick=()=>{const s=hist.pop();if(s)$('cutc').getContext('2d').putImageData(s,0,0)};
$('cutc').addEventListener('pointerdown',e=>{if(tool==='cmp'||!cutImg)return;e.target.setPointerCapture(e.pointerId);snap();last=pt(e);dab(last.x,last.y,$('size').value/2*last.k)});
$('cutc').addEventListener('pointermove',e=>{
  if(!last)return;const p=pt(e),R=$('size').value/2*p.k;
  const dx=p.x-last.x,dy=p.y-last.y,n=Math.max(1,Math.ceil(Math.hypot(dx,dy)/(R/2)));
  for(let i=1;i<=n;i++)dab(last.x+dx*i/n,last.y+dy*i/n,R);
  last=p;
});
['pointerup','pointercancel'].forEach(t=>$('cutc').addEventListener(t,()=>{last=null}));
$('reset').onclick=()=>{hist.length=0;if(cutImg){const g=$('cutc').getContext('2d');g.clearRect(0,0,$('cutc').width,$('cutc').height);g.drawImage(cutImg,0,0)}};

function slide(){const v=+$('cmp').value;$('orig').style.clipPath=`inset(0 ${100-v}% 0 0)`;$('bar').style.left=v+'%'}
$('cmp').oninput=slide;
const BGS=['transparent','solid','gradient','blur'];
function css(){const b=$('bgl');b.style.filter=bgMode==='blur'?'blur(16px)':'none';b.style.transform=bgMode==='blur'?'scale(1.08)':'none';b.style.background=bgMode==='blur'?`url(${$('orig').src}) center/cover`:bgMode==='solid'?$('solid').value:bgMode==='gradient'?`linear-gradient(${$('ang').value}deg,${$('g1').value},${$('g2').value})`:'none'}
function setBg(m){
  bgMode=m;BGS.forEach(k=>$('b-'+k).classList.toggle('on',k===m));
  $('p-solid').hidden=m!=='solid';$('p-gradient').hidden=m!=='gradient';css();
}
BGS.forEach(k=>$('b-'+k).onclick=()=>setBg(k));
document.querySelectorAll('[data-c]').forEach(b=>b.onclick=()=>{$('solid').value=b.dataset.c;css()});
document.querySelectorAll('[data-g]').forEach(b=>b.onclick=()=>{const[a,c]=b.dataset.g.split(',');$('g1').value=a;$('g2').value=c;css()});
['solid','g1','g2','ang'].forEach(k=>$(k).addEventListener('input',css));

function render(type){
  const W=$('cutc').width,H=$('cutc').height;
  const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d');
  if(type==='jpeg'){x.fillStyle='#fff';x.fillRect(0,0,W,H)}
  if(bgMode==='solid'){x.fillStyle=$('solid').value;x.fillRect(0,0,W,H)}
  else if(bgMode==='gradient'){
    const a=+$('ang').value*Math.PI/180,cx=W/2,cy=H/2;
    const r=Math.abs(Math.sin(a))*W/2+Math.abs(Math.cos(a))*H/2,dx=Math.sin(a)*r,dy=-Math.cos(a)*r;
    const g=x.createLinearGradient(cx-dx,cy-dy,cx+dx,cy+dy);
    g.addColorStop(0,$('g1').value);g.addColorStop(1,$('g2').value);
    x.fillStyle=g;x.fillRect(0,0,W,H);
  }
  else if(bgMode==='blur'){x.filter='blur(16px)';x.drawImage(oc,-W*.04,-H*.04,W*1.08,H*1.08);x.filter='none'}
  x.drawImage($('cutc'),0,0);
  return c;
}
function save(type){
  render(type).toBlob(b=>{
    const a=document.createElement('a');a.href=URL.createObjectURL(b);
    a.download='background-removed.'+(type==='jpeg'?'jpg':'png');a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  },'image/'+type,.95);
}
$('copy').onclick=async()=>{
  try{
    const b=await new Promise(r=>render('png').toBlob(r,'image/png'));
    await navigator.clipboard.write([new ClipboardItem({'image/png':b})]);
    $('copy').textContent='Copied!';setTimeout(()=>$('copy').textContent='Copy',1500);
  }catch(e){$('err').textContent='Copy is not supported in this browser. Use the download buttons instead.'}
};
$('png').onclick=()=>save('png');$('jpg').onclick=()=>save('jpeg');

// drop or paste an image anywhere on the page
window.addEventListener('dragover',e=>e.preventDefault());
window.addEventListener('drop',e=>{e.preventDefault();handle(e.dataTransfer.files)});
window.addEventListener('paste',e=>{const f=[...(e.clipboardData?.files||[])].find(x=>x.type.startsWith('image/'));if(f)handle([f])});

$('q-fast').onclick=()=>{quality='fast';$('q-fast').classList.add('on');$('q-best').classList.remove('on')};
$('q-best').onclick=()=>{quality='best';$('q-best').classList.add('on');$('q-fast').classList.remove('on')};