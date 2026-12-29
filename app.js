'use strict';
const $=id=>document.getElementById(id);
const frameData=[
{name:'Black Lily', crop:[140,51,389,918],slots:[[208,139,260,210],[208,362,260,209],[208,583,260,219]],ink:'#fff4e8',paper:'#272322',overlays:[[[436,319],[508,334],[494,423],[427,416]],[[140,594],[175,605],[201,641],[212,683],[245,679],[267,707],[275,727],[310,721],[335,741],[329,774],[312,805],[335,840],[322,858],[288,851],[272,875],[279,914],[276,969],[140,969]]]},
{name:'Swan Letter',crop:[570,18,401,958],slots:[[635,178,276,202],[635,392,276,198],[635,602,276,203]],ink:'#292522',paper:'#eee0ce',overlays:[[[835,144],[963,185],[948,220],[834,191]],[[774,817],[804,780],[825,757],[841,755],[861,732],[881,730],[900,745],[930,704],[968,687],[958,750],[970,778],[970,975],[723,975]]]},
{name:'Love Post',crop:[1009,51,400,922],slots:[[1063,167,226,198],[1063,375,226,203],[1063,591,226,205]],ink:'#fff1dc',paper:'#681f23',overlays:[[[1276,90],[1391,96],[1380,261],[1263,249]],[[1190,184],[1289,203],[1289,232],[1190,234]]]}
];
const photos=[null,null,null], shots=[null,null,null];
const tones=[
 ['Original','none','สีเดิมตามธรรมชาติ'],
 ['B & W','grayscale(1) contrast(1.12)','ขาวดำแบบคลาสสิก'],
 ['Warm','sepia(.20) saturate(1.12) hue-rotate(-9deg) brightness(1.04)','โทนอุ่นอมทอง'],
 ['Cool','sepia(.08) hue-rotate(12deg) saturate(.82) brightness(1.04)','โทนเย็นอมฟ้า'],
 ['Soft','contrast(.85) brightness(1.12) saturate(.8)','โทนสว่างนุ่มละมุน'],
 ['Vivid','saturate(1.45) contrast(1.12)','สีสด คมชัด'],
 ['Vintage','sepia(.35) contrast(.88) saturate(.72)','ฟิล์มวินเทจสีหม่น'],
 ['Sepia','sepia(.85)','สีน้ำตาลย้อนยุค'],
 ['Film','contrast(1.18) saturate(.78) brightness(.97)','โทนฟิล์มคอนทราสต์สูง']
];let currentTone=0, activeCapture=null, movieShots=[]; let frameIndex=0,filter='none',stream=null,busy=false,session=0,assetReady=false,printToken=0,recording=false,printing=false;
const asset=new Image();asset.src='frames.png';let printStrip=null;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function nextSlot(){return photos.findIndex(p=>!p)}
function setStatus(t){$('captureHint').textContent=t}
// Check actual rendering, since an unsupported filter can silently do nothing.
function supportsPhotoFilter(){
 const ctx=document.createElement('canvas').getContext('2d');
 if(!('filter' in ctx))return false;
 ctx.fillStyle='red';
 ctx.filter='grayscale(1)';
 ctx.fillRect(0,0,1,1);
 const [r,g,b]=ctx.getImageData(0,0,1,1).data;
 return r>0 && r===g && g===b;
}
const nativePhotoFilter=supportsPhotoFilter();

// Compose the CSS color operations once per preset into an RGB transform.
function toneMatrix(value){
 const steps=Array.from(value.matchAll(/([a-z-]+)\(([^)]+)\)/g),([,op,v])=>[op,parseFloat(v)]);
 function transform(r,g,b){
  for(const [op,t] of steps){
   if(op==='brightness'){r*=t;g*=t;b*=t}
   else if(op==='contrast'){
    const bias=127.5*(1-t);
    r=r*t+bias;g=g*t+bias;b=b*t+bias;
   }else if(op==='sepia'){
    [r,g,b]=[
     r*(1-t)+t*(.393*r+.769*g+.189*b),
     g*(1-t)+t*(.349*r+.686*g+.168*b),
     b*(1-t)+t*(.272*r+.534*g+.131*b)
    ];
   }else if(op==='hue-rotate'){
    const angle=t*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
    const y=.213*r+.715*g+.072*b;
    [r,g,b]=[y+c*(r-y)+s*(b-y),y+c*(g-y)+s*(.143*r+.14*g-.283*b),y+c*(b-y)+s*(y-r)];
   }else if(op==='grayscale'||op==='saturate'){
    const y=op==='grayscale'?.2126*r+.7152*g+.0722*b:.213*r+.715*g+.072*b;
    const k=op==='grayscale'?1-t:t;
    r=y+k*(r-y);g=y+k*(g-y);b=y+k*(b-y);
   }
  }
  return [r,g,b];
 }
 const bias=transform(0,0,0);
 const column=rgb=>transform(...rgb).map((v,i)=>v-bias[i]);
 return [column([1,0,0]),column([0,1,0]),column([0,0,1]),bias];
}
const toneMatrices=new Map(tones.map(([,value])=>[value,toneMatrix(value)]));
function applyTone(data,value){
 const [red,green,blue,bias]=toneMatrices.get(value);
 for(let i=0;i<data.length;i+=4){
  const r=data[i],g=data[i+1],b=data[i+2];
  for(let j=0;j<3;j++)data[i+j]=r*red[j]+g*green[j]+b*blue[j]+bias[j];
 }
}
function drawPhoto(ctx,img,rect,flt){
 const [x,y,w,h]=rect;
 const scale=Math.max(w/img.width,h/img.height);
 const sw=w/scale,sh=h/scale;
 const crop=[(img.width-sw)/2,(img.height-sh)/2,sw,sh];
 if(nativePhotoFilter||flt==='none'){
  ctx.save();
  ctx.filter=flt;
  ctx.drawImage(img,...crop,x,y,w,h);
  ctx.restore();
  return;
 }
 // Process only the visible crop at output resolution, leaving the frame untouched.
 const tile=document.createElement('canvas');
 const transform=ctx.getTransform();
 tile.width=Math.ceil(w*transform.a);
 tile.height=Math.ceil(h*transform.d);
 const tmp=tile.getContext('2d');
 tmp.drawImage(img,...crop,0,0,tile.width,tile.height);
 const pixels=tmp.getImageData(0,0,tile.width,tile.height);
 applyTone(pixels.data,flt);
 tmp.putImageData(pixels,0,0);
 ctx.drawImage(tile,x,y,w,h);
 tile.width=tile.height=0;
}
function drawFrame(canvas,index,withPhotos=true,scale=2){
 if(!assetReady)return;
 const f=frameData[index], [x,y,w,h]=f.crop;canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
 const ctx=canvas.getContext('2d');ctx.scale(scale,scale);ctx.translate(-x,-y);
 ctx.drawImage(asset,x,y,w,h,x,y,w,h);
 if(withPhotos) f.slots.forEach((r,i)=>{if(photos[i])drawPhoto(ctx,photos[i],r,filter);else{ctx.save();ctx.fillStyle='#816952';ctx.globalAlpha=.48;ctx.font='italic 26px Georgia';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('Photo '+(i+1),r[0]+r[2]/2,r[1]+r[3]/2);ctx.restore()}});
 if(withPhotos){for(const poly of f.overlays){ctx.save();ctx.beginPath();poly.forEach(([px,py],i)=>i?ctx.lineTo(px,py):ctx.moveTo(px,py));ctx.closePath();ctx.clip();ctx.drawImage(asset,0,0);ctx.restore()}}
 if(withPhotos&&$('note').value.trim()){ctx.fillStyle=f.paper;ctx.fillRect(x+26,y+h-43,w-52,27);ctx.fillStyle=f.ink;ctx.font='italic 20px Georgia';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText($('note').value.trim(),x+w/2,y+h-29,w-64)}
}
function render(){const count=photos.filter(Boolean).length;$('countLabel').textContent=count+' / 3 PHOTOS';$('photos').replaceChildren();
 photos.forEach((p,i)=>{const d=document.createElement('div');d.className='photo-slot';if(p){const img=new Image();img.src=p.src;img.style.filter=filter;img.alt='รูป '+(i+1);d.append(img);const b=document.createElement('button');b.textContent='×';b.setAttribute('aria-label','ลบรูป '+(i+1));b.disabled=busy;b.onclick=()=>{photos[i]=null;shots[i]=null;render();setStatus('เลือกรูปใหม่แทนช่องที่ว่างได้เลย')};d.append(b)}else d.textContent='0'+(i+1);$('photos').append(d)});
 $('printBtn').disabled=count!==3||busy||!assetReady;$('shotBtn').disabled=busy||count===3;$('uploadBtn').disabled=busy;$('cameraBtn').disabled=busy;
 $('designHint').textContent=count===3?'พร้อมพิมพ์รูปและวิดีโอแล้ว':'เลือกรูปให้ครบ 3 รูปเพื่อพิมพ์';
 $('step1').classList.toggle('active',count!==3);$('step2').classList.toggle('active',count===3);
 $('camera').style.filter=filter;$('uploadedView').style.filter=filter;const example=photos.find(Boolean);for(const swatch of $('filters').querySelectorAll('.swatch'))swatch.style.backgroundImage=example?'url('+example.src+')':'';drawFrame($('preview'),frameIndex,true,1.5)
}
function setupFrames(){frameData.forEach((f,i)=>{const b=document.createElement('button');b.className='frame'+(i===0?' selected':'');b.title=f.name;b.setAttribute('aria-pressed',String(i===0));const c=document.createElement('canvas');drawFrame(c,i,false,.5);b.append(c,document.createTextNode(f.name));b.onclick=()=>{frameIndex=i;for(const el of $('frames').children){el.classList.toggle('selected',el===b);el.setAttribute('aria-pressed',String(el===b))}render()};$('frames').append(b)})}
asset.onload=()=>{assetReady=true;setupFrames();render()};asset.onerror=()=>{setStatus('โหลดเฟรมไม่สำเร็จ กรุณารีเฟรชหน้า')};if(asset.complete&&asset.naturalWidth){asset.onload=null;assetReady=true;setupFrames()}
function stopCamera(){cancelShotCapture();if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}$('camera').srcObject=null;$('shotBtn').hidden=true;$('cameraBtn').textContent='เปิดกล้อง'}
function openCurtain(){$('curtain').classList.add('open');$('welcome').classList.add('hide')}
$('cameraBtn').onclick=async()=>{if(stream){stopCamera();$('curtain').classList.remove('open');$('welcome').classList.remove('hide');return}try{if(!navigator.mediaDevices?.getUserMedia)throw Error();const thisSession=session;const s=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:1280},height:{ideal:960}},audio:false});if(thisSession!==session){s.getTracks().forEach(t=>t.stop());return}stream=s;$('camera').srcObject=s;await $('camera').play();$('uploadedView').style.display='none';openCurtain();$('cameraBtn').textContent='ปิดกล้อง';$('shotBtn').hidden=false;setStatus('พร้อมแล้ว! กดถ่ายรูปเพื่อเริ่มบันทึกคลิปและนับถอยหลัง');render()}catch(e){stopCamera();setStatus('ไม่สามารถเปิดกล้องได้ กรุณาอนุญาตกล้อง หรืออัปโหลดรูปแทน')}};
async function fromData(src){const img=new Image();img.src=src;await img.decode();return img}
// Store real camera frames only during the timed shot, never while the camera is idle.
// A fixed, small resolution and bounded 3.35 second capture keeps session memory low.
function beginShotCapture(slot){
 const v=$('camera'),c=document.createElement('canvas');c.width=480;c.height=360;
 const ctx=c.getContext('2d'),start=performance.now();const clip={slot,frames:[],start,duration:0,timer:null};
 function capture(){if(activeCapture!==clip)return;const elapsed=performance.now()-start;if(elapsed>4000)return;if(v.videoWidth&&v.readyState>=2){ctx.save();ctx.translate(c.width,0);ctx.scale(-1,1);const scale=Math.max(c.width/v.videoWidth,c.height/v.videoHeight);ctx.drawImage(v,(c.width-v.videoWidth*scale)/2,(c.height-v.videoHeight*scale)/2,v.videoWidth*scale,v.videoHeight*scale);ctx.restore();const img=new Image();img.src=c.toDataURL('image/jpeg',.72);clip.frames.push({at:elapsed,img})}$('recTime').textContent='00:0'+Math.min(4,Math.floor(elapsed/1000))}
 activeCapture=clip;$('recIndicator').hidden=false;capture();clip.timer=setInterval(capture,55);return clip
}
function cancelShotCapture(){if(activeCapture){clearInterval(activeCapture.timer);activeCapture=null}$('recIndicator').hidden=true}
function finishShotCapture(clip){if(activeCapture!==clip)return null;clip.duration=Math.min(4000,performance.now()-clip.start);cancelShotCapture();return clip.frames.length?clip:null}
$('shotBtn').onclick=async()=>{if(!stream||busy||nextSlot()<0)return;busy=true;render();const id=session,slot=nextSlot();const clip=beginShotCapture(slot);try{for(let n=3;n>0;n--){$('countdown').textContent=n;await sleep(1000);if(id!==session)return}const v=$('camera');if(!v.videoWidth)throw Error();const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;const ctx=c.getContext('2d');ctx.translate(c.width,0);ctx.scale(-1,1);ctx.drawImage(v,0,0);$('countdown').textContent='';$('flash').classList.remove('on');void $('flash').offsetWidth;$('flash').classList.add('on');const img=await fromData(c.toDataURL('image/jpeg',.94));await sleep(280);if(id!==session)return;shots[slot]=finishShotCapture(clip);photos[slot]=img;setStatus(nextSlot()<0?'ครบ 3 รูปแล้ว! คลิปการถ่ายรูปจะรวมในวิดีโอ':'ถ่ายรูปต่อไปได้เลย')}catch(e){setStatus('ถ่ายรูปไม่สำเร็จ ลองอีกครั้ง')}finally{if(activeCapture===clip)cancelShotCapture();if(id===session){busy=false;$('countdown').textContent='';render()}}}
$('uploadBtn').onclick=()=>{if(nextSlot()<0){setStatus('รูปครบแล้ว ลบรูปที่ต้องการเปลี่ยนก่อน');return}$('files').click()};
$('files').onchange=async e=>{const id=session;busy=true;render();let last=null;for(const file of e.target.files){const i=nextSlot();if(i<0||id!==session)break;const url=URL.createObjectURL(file);try{const image=await fromData(url);if(id!==session)break;const c=document.createElement('canvas');const sc=Math.min(1,1600/Math.max(image.width,image.height));c.width=Math.round(image.width*sc);c.height=Math.round(image.height*sc);c.getContext('2d').drawImage(image,0,0,c.width,c.height);const img=await fromData(c.toDataURL('image/jpeg',.94));if(id!==session)break;photos[i]=last=img;shots[i]=null}catch{}finally{URL.revokeObjectURL(url)}}
 if(id===session){busy=false;if(last){stopCamera();openCurtain();$('uploadedView').style.backgroundImage='url('+last.src+')';$('uploadedView').style.display='block';setStatus(nextSlot()<0?'ครบ 3 รูปแล้ว! เลือกเฟรมที่คุณชอบ':'อัปโหลดรูปสำเร็จ เลือกรูปเพิ่มได้')}else setStatus('ไม่พบรูปที่ใช้งานได้ กรุณาเลือกไฟล์ภาพอีกครั้ง');render()}e.target.value=''};
function setupTones(){tones.forEach(([name,value,desc],i)=>{const b=document.createElement('button');b.type='button';b.className=i===0?'selected':'';b.setAttribute('aria-pressed',String(i===0));b.title=desc;const swatch=document.createElement('span');swatch.className='swatch';swatch.style.filter=value;swatch.setAttribute('aria-hidden','true');b.append(swatch,document.createTextNode(name));b.onclick=()=>{currentTone=i;filter=value;$('toneHint').textContent=desc;for(const el of $('filters').children){el.classList.toggle('selected',el===b);el.setAttribute('aria-pressed',String(el===b))}render()};$('filters').append(b)})}
setupTones();$('note').oninput=render;
$('restart').onclick=()=>{session++;busy=false;photos.fill(null);shots.fill(null);movieShots=[];stopCamera();$('uploadedView').style.display='none';$('curtain').classList.remove('open');$('welcome').classList.remove('hide');$('countdown').textContent='';$('note').value='';setStatus('ถ่ายรูปหรือเลือกรูปจากเครื่องให้ครบ 3 รูป');render()};
function rounded(ctx,x,y,w,h,r){ctx.beginPath();ctx.roundRect(x,y,w,h,r)}
function renderPrinter(progress){const c=$('movieCanvas'),g=c.getContext('2d'),W=c.width,H=c.height;g.clearRect(0,0,W,H);
 const bg=g.createLinearGradient(0,0,W,H);bg.addColorStop(0,'#e9d6b8');bg.addColorStop(.55,'#faf0dc');bg.addColorStop(1,'#d4bd9c');g.fillStyle=bg;g.fillRect(0,0,W,H);
 g.fillStyle='#6e252c';g.textAlign='center';g.font='italic 49px Georgia';g.fillText('A Box of Memories',W/2,92);g.font='20px Georgia';g.fillText('✦    MEMORIES EXPRESS    ✦',W/2,133);
 const slotY=245,stripH=870,stripW=stripH*printStrip.width/printStrip.height,stripX=(W-stripW)/2;
 // paper emerges below a brass printer slot, clipped until it passes the opening.
 g.save();g.beginPath();g.rect(65,slotY,W-130,H-slotY-72);g.clip();const p=Math.max(0,Math.min(1,progress));const y=slotY-stripH+stripH*p;g.shadowColor='#4a251a66';g.shadowBlur=18;g.shadowOffsetY=8;g.drawImage(printStrip,stripX,y,stripW,stripH);g.restore();
 const metal=g.createLinearGradient(0,148,0,slotY+30);metal.addColorStop(0,'#eccb91');metal.addColorStop(.25,'#987143');metal.addColorStop(.5,'#d7b67d');metal.addColorStop(1,'#705027');g.fillStyle=metal;rounded(g,55,159,W-110,106,16);g.fill();g.strokeStyle='#634122';g.lineWidth=4;g.stroke();
 g.fillStyle='#3b2720';rounded(g,83,slotY-12,W-166,26,8);g.fill();g.strokeStyle='#f2d59f';g.lineWidth=3;g.stroke();g.fillStyle='#452c1b';g.font='20px Georgia';g.fillText('PHOTO  ·  BOOTH',W/2,203);g.fillStyle='#462d22';for(const x of [72,W-72]){g.beginPath();g.arc(x,177,5,0,Math.PI*2);g.fill()}
 g.fillStyle='#75443c';g.font='italic 24px Georgia';g.fillText('Little moments, forever yours.',W/2,H-40);
}
function renderShooting(clip,elapsed){
 const c=$('movieCanvas'),g=c.getContext('2d'),W=c.width,H=c.height;
 const bg=g.createLinearGradient(0,0,W,H);bg.addColorStop(0,'#f1e2c8');bg.addColorStop(1,'#d4bd9c');g.fillStyle=bg;g.fillRect(0,0,W,H);
 g.fillStyle='#6e252c';g.textAlign='center';g.font='italic 49px Georgia';g.fillText('A Box of Memories',W/2,110);g.font='21px Georgia';g.fillText('✦    PHOTO BOOTH    ✦',W/2,154);
 g.fillStyle='#64232d';rounded(g,38,220,644,760,26);g.fill();g.strokeStyle='#b49a65';g.lineWidth=4;g.stroke();g.fillStyle='#f5d8a4';g.font='30px Georgia';g.fillText('PHOTOMATON',W/2,290);
 g.fillStyle='#21181b';rounded(g,65,330,590,555,8);g.fill();let frame=null;for(const f of clip.frames){if(f.at<=elapsed&&f.img.complete&&f.img.naturalWidth)frame=f;else if(f.at>elapsed)break}
 if(!frame)frame=clip.frames.find(f=>f.img.complete&&f.img.naturalWidth);if(frame)drawPhoto(g,frame.img,[77,342,566,531],filter);
 g.fillStyle='#ffffff';g.textAlign='center';if(elapsed<3000){g.save();g.shadowColor='#0008';g.shadowBlur=12;g.font='bold 132px Georgia';g.fillText(String(Math.max(1,3-Math.floor(elapsed/1000))),W/2,640);g.restore()}else if(elapsed<3120){g.fillStyle='rgba(255,255,255,.75)';g.fillRect(77,342,566,531)}
 g.fillStyle='#f4d7a3';g.font='20px Georgia';g.fillText('PHOTO '+(clip.slot+1)+' / 3',W/2,930);g.fillStyle='#6e252c';g.font='italic 34px Georgia';g.fillText('Little moments, forever yours.',W/2,1070);g.font='18px Arial';g.fillText('A little behind the scenes',W/2,1120)
}
function togglePrintControls(disabled){$('saveImage').disabled=disabled;$('saveVideo').disabled=disabled;$('replay').disabled=disabled}
function animatePrint(record=false,full=false){const id=++printToken;printing=true;togglePrintControls(true);$('printTitle').textContent='Developing your memories…';$('printStatus').textContent=record?'กำลังสร้างไฟล์วิดีโอ…':'กำลังพิมพ์รูปของคุณ…';let rec=null,trackStream=null,chunks=[];
 const scenes=(record||full)?movieShots.filter(Boolean):[];const shootingDuration=scenes.reduce((sum,clip)=>sum+clip.duration,0);if(scenes.length)renderShooting(scenes[0],0);else renderPrinter(0);
 if(record){try{if(!window.MediaRecorder||!$('movieCanvas').captureStream)throw Error();trackStream=$('movieCanvas').captureStream(30);const mime=['video/mp4','video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(m=>MediaRecorder.isTypeSupported(m));rec=mime?new MediaRecorder(trackStream,{mimeType:mime}):new MediaRecorder(trackStream);rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};rec.onerror=()=>{$('printStatus').textContent='สร้างวิดีโอไม่สำเร็จ กรุณาลองใหม่'};rec.onstop=()=>{trackStream.getTracks().forEach(t=>t.stop());recording=false;if(id!==printToken)return;if(chunks.length){const type=rec.mimeType||'video/webm';download(new Blob(chunks,{type}),'a-box-of-memories.'+(type.includes('mp4')?'mp4':'webm'));$('printStatus').textContent='วิดีโอพร้อมบันทึกแล้ว'}else $('printStatus').textContent='ไม่สามารถสร้างไฟล์วิดีโอได้';togglePrintControls(false)};recording=true;rec.start()}catch(e){trackStream?.getTracks().forEach(t=>t.stop());recording=false;printing=false;togglePrintControls(false);$('printStatus').textContent='เบราว์เซอร์นี้ไม่รองรับการบันทึกวิดีโอ ลองใช้ Chrome';return}}
 const start=performance.now();const length=shootingDuration+(record?6500:4900);function tick(now){if(id!==printToken){if(rec?.state==='recording')rec.stop();return}const elapsed=now-start;if(elapsed<shootingDuration){let local=elapsed;for(const clip of scenes){if(local<clip.duration){renderShooting(clip,local);break}local-=clip.duration}}else renderPrinter(Math.max(0,Math.min(1,(elapsed-shootingDuration-450)/4100)));if(elapsed<length){requestAnimationFrame(tick)}else{printing=false;$('printTitle').textContent='Your memories are ready ♡';$('printStatus').textContent='เก็บความทรงจำนี้ไว้ได้เลย';if(rec?.state==='recording')rec.stop();else togglePrintControls(false)}}requestAnimationFrame(tick)}
$('printBtn').onclick=()=>{if(photos.some(p=>!p))return;printStrip=document.createElement('canvas');drawFrame(printStrip,frameIndex,true,2);movieShots=shots.slice();stopCamera();$('step3').classList.add('active');$('printDialog').showModal();animatePrint(false,true)};
function closePrint(){printToken++;printing=false;recording=false;$('printDialog').close();$('step3').classList.remove('active');render()}
$('closePrint').onclick=closePrint;$('printDialog').addEventListener('cancel',e=>{e.preventDefault();closePrint()});
function download(blob,name){const a=document.createElement('a');const url=URL.createObjectURL(blob);a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
$('saveImage').onclick=()=>printStrip.toBlob(b=>{if(b)download(b,'a-box-of-memories.png')},'image/png');
$('saveVideo').onclick=()=>{if(!recording&&!printing)animatePrint(true)};
$('replay').onclick=()=>{if(!printing&&!recording)animatePrint(false,true)};
render();
