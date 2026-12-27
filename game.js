(() => {
  const canvas = document.getElementById('scene');
  const ctx = canvas.getContext('2d', { alpha: false });
  const shell = document.getElementById('gameShell');
  const $ = (id) => document.getElementById(id);
  const ui = { speed: $('speed'), distance: $('distance'), altitude: $('altitude'), rpm: $('rpm'), needle: $('needle'), toast: $('toast'), start: $('startScreen'), pause: $('pauseScreen'), crash: $('crashScreen'), hint: $('roadHint') };
  const state = { running:false, paused:false, crashed:false, speed:0, distance:0, lane:0, steer:0, steerVisual:0, world:0, time:0, warning:0, toastAt:0, braking:false };
  const keys = new Set();
  let W=0,H=0,DPR=1,last=0,toastTimer=0;
  const maxView=1850;

  function resize(){
    const r=canvas.getBoundingClientRect();DPR=Math.min(2,window.devicePixelRatio||1);W=r.width;H=r.height;
    canvas.width=Math.round(W*DPR);canvas.height=Math.round(H*DPR);ctx.setTransform(DPR,0,0,DPR,0,0);
  }
  window.addEventListener('resize',resize,{passive:true});resize();
  function lerp(a,b,t){return a+(b-a)*t}
  function clamp(v,a,b){return Math.max(a,Math.min(b,v))}
  function hash(n){let x=Math.sin(n*127.1+311.7)*43758.5453;return x-Math.floor(x)}
  function roadShift(d){
    const f=x=>Math.sin((state.world+x)*.00115)*.78+Math.sin((state.world+x)*.00047+1.8)*.55;
    return(f(d)-f(0))*W*.18;
  }
  function project(d){
    const p=clamp(1-d/maxView,0,1),q=Math.pow(p,1.35),y=H*.345+q*(H*.59),width=5+q*W*.48,c=W*.5+roadShift(d)-state.lane*width*.48;
    return{p,q,y,width,c};
  }
  function poly(points,fill,stroke=null,line=1){ctx.beginPath();ctx.moveTo(points[0][0],points[0][1]);for(let i=1;i<points.length;i++)ctx.lineTo(points[i][0],points[i][1]);ctx.closePath();ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=line;ctx.stroke()}}
  function sky(){
    const g=ctx.createLinearGradient(0,0,0,H*.57);g.addColorStop(0,'#83aab2');g.addColorStop(.52,'#b8c5bb');g.addColorStop(1,'#e0cba6');ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
    const sunX=W*.75,sunY=H*.2,sunR=Math.min(W,H)*.047;let glow=ctx.createRadialGradient(sunX,sunY,sunR*.1,sunX,sunY,sunR*4.4);glow.addColorStop(0,'rgba(255,235,185,.46)');glow.addColorStop(1,'rgba(255,235,185,0)');ctx.fillStyle=glow;ctx.fillRect(sunX-sunR*5,sunY-sunR*5,sunR*10,sunR*10);ctx.fillStyle='rgba(255,240,204,.76)';ctx.beginPath();ctx.arc(sunX,sunY,sunR*.65,0,Math.PI*2);ctx.fill();
    for(let i=0;i<5;i++){const x=((i*.27*W-state.time*2)%(W*1.3)+W*1.3)%(W*1.3)-W*.1,y=H*(.12+(i%3)*.07),a=.10+(i%2)*.035;ctx.fillStyle=`rgba(255,255,255,${a})`;ctx.beginPath();ctx.ellipse(x,y,W*.075,H*.009,0,0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.ellipse(x+W*.025,y-H*.005,W*.045,H*.012,0,0,Math.PI*2);ctx.fill()}
  }
  function mountainLayer(seed,base,amp,color,snow){
    ctx.beginPath();ctx.moveTo(0,H*.35);const step=Math.max(22,W/22);
    for(let x=0;x<=W+step;x+=step){const n=x/step+seed,y=base-(.25+hash(Math.floor(n))*1.15)*amp;ctx.lineTo(x,y);if(hash(Math.floor(n)+44)>.62){ctx.lineTo(x-step*.36,y+amp*.36);ctx.lineTo(x+step*.29,y+amp*.30)}}
    ctx.lineTo(W,H*.5);ctx.lineTo(0,H*.5);ctx.closePath();ctx.fillStyle=color;ctx.fill();
    if(snow){ctx.globalAlpha=.42;ctx.fillStyle='#f0eee0';for(let x=0;x<W;x+=step){const n=Math.floor(x/step+seed);if(hash(n+91)>.72){const y=base-(.25+hash(n)*1.15)*amp;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+step*.13,y+amp*.2);ctx.lineTo(x-step*.10,y+amp*.17);ctx.closePath();ctx.fill()}}ctx.globalAlpha=1}
  }
  function landscape(){
    mountainLayer(3,H*.39,H*.19,'#9baca4',true);mountainLayer(17,H*.405,H*.14,'#738e82',false);mountainLayer(31,H*.435,H*.105,'#526e60',false);
    const g=ctx.createLinearGradient(0,H*.4,0,H);g.addColorStop(0,'#758d6e');g.addColorStop(.45,'#4d6c4e');g.addColorStop(1,'#354d3d');ctx.fillStyle=g;ctx.fillRect(0,H*.40,W,H*.6);
    const haze=ctx.createLinearGradient(0,H*.32,0,H*.59);haze.addColorStop(0,'rgba(229,219,192,0)');haze.addColorStop(.78,'rgba(220,213,185,.34)');haze.addColorStop(1,'rgba(220,213,185,0)');ctx.fillStyle=haze;ctx.fillRect(0,H*.3,W,H*.3);
  }
  function groundAndRoad(){
    const step=32;let prev=null;
    for(let d=maxView;d>=0;d-=step){const p=project(d);if(!prev){prev=p;continue}const a=prev,b=p,alt=hash(Math.floor((state.world+d)/step));
      poly([[0,a.y],[W,a.y],[W,b.y],[0,b.y]],alt>.52?'#4b684d':'#4e6d50');
      const shoulderA=a.width*1.16,shoulderB=b.width*1.16;
      poly([[a.c-a.width*.5,a.y],[a.c-a.width*.5-shoulderA*.16,a.y],[b.c-b.width*.5-shoulderB*.16,b.y],[b.c-b.width*.5,b.y]],'#b2a581');
      poly([[a.c+a.width*.5,a.y],[a.c+a.width*.5+shoulderA*.16,a.y],[b.c+b.width*.5+shoulderB*.16,b.y],[b.c+b.width*.5,b.y]],'#b4a581');
      const shade=(Math.floor((state.world+d)/step)%2===0)?'#585b56':'#60615b';poly([[a.c-a.width*.5,a.y],[a.c+a.width*.5,a.y],[b.c+b.width*.5,b.y],[b.c-b.width*.5,b.y]],shade);
      const edgeA=Math.max(1.1,a.p*3.2),edgeB=Math.max(.7,b.p*3.2);
      poly([[a.c-a.width*.465,a.y],[a.c-a.width*.465+edgeA,a.y],[b.c-b.width*.465+edgeB,b.y],[b.c-b.width*.465,b.y]],'#d8cfb0');poly([[a.c+a.width*.465-edgeA,a.y],[a.c+a.width*.465,a.y],[b.c+b.width*.465,b.y],[b.c+b.width*.465-edgeB,b.y]],'#d8cfb0');
      if((state.world+d)%105<43){const wA=Math.max(.8,a.p*5),wB=Math.max(.5,b.p*5);poly([[a.c-wA*.5,a.y],[a.c+wA*.5,a.y],[b.c+wB*.5,b.y],[b.c-wB*.5,b.y]],'#dfd6b7')}
      if(Math.floor((state.world+d)/70)%3===0){const sw=Math.max(1,a.p*4);poly([[a.c-a.width*.5-sw,a.y],[a.c-a.width*.5,a.y],[b.c-b.width*.5,b.y],[b.c-b.width*.5-sw*.55,b.y]],'#a69772')}
      prev=p;
    }
  }
  function pine(x,y,size,tone=0){
    if(size<1.1)return;const trunk=size*.13;ctx.fillStyle='#463b2d';ctx.fillRect(x-trunk/2,y-size*.29,trunk,size*.31);const colors=tone?['#334b3d','#294338','#3e5844']:['#365444','#2f493c','#46624a'];
    for(let i=0;i<4;i++){const yy=y-size*(.24+i*.18),half=size*(.35-i*.055);ctx.beginPath();ctx.moveTo(x,yy-size*.4);ctx.lineTo(x+half,yy+size*.1);ctx.lineTo(x-half,yy+size*.1);ctx.closePath();ctx.fillStyle=colors[(i+tone)%colors.length];ctx.fill();ctx.strokeStyle='rgba(196,205,172,.09)';ctx.lineWidth=Math.max(.4,size*.009);ctx.stroke()}
  }
  function treeAt(side,d,id){
    const p=project(d),r=hash(id),scale=(.09+p.p*.9)*(H/700),size=(23+r*26)*scale,x=p.c+side*p.width*(.62+r*.54);
    if(r>.72){ctx.fillStyle='#817d6a';ctx.beginPath();ctx.ellipse(x+size*.2,p.y-size*.06,size*.18,size*.075,-.2,0,Math.PI*2);ctx.fill()}pine(x,p.y,size,Math.floor(r*3));
  }
  function guardrails(){
    for(let d=maxView;d>70;d-=50){const p=project(d),q=project(d-50);if(p.p<.11)continue;const h1=Math.max(1,p.p*12),h2=Math.max(1,q.p*12),w1=Math.max(1,p.p*3),w2=Math.max(1,q.p*3);
      for(const side of [-1,1]){const x1=p.c+side*p.width*.64,x2=q.c+side*q.width*.64;poly([[x1-w1,p.y-h1],[x1+w1,p.y-h1],[x2+w2,q.y-h2],[x2-w2,q.y-h2]],'#bdc0ad');ctx.strokeStyle='rgba(238,232,210,.8)';ctx.lineWidth=Math.max(.6,p.p*1.4);ctx.beginPath();ctx.moveTo(x1,p.y-h1);ctx.lineTo(x2,q.y-h2);ctx.stroke();if(Math.floor((state.world+d)/130)%2===0){ctx.strokeStyle='#49534c';ctx.lineWidth=Math.max(1,p.p*3);ctx.beginPath();ctx.moveTo(x1,p.y-h1);ctx.lineTo(x1,p.y+2);ctx.stroke()}}
    }
  }
  function roadside(){
    const objs=[],first=Math.floor(state.world/95);
    for(let i=first;i<first+Math.ceil(maxView/95)+2;i++){const d=i*95-state.world;if(d<40||d>maxView)continue;const r=hash(i+10);if(r>.17)objs.push({side:-1,d,id:i*2});if(hash(i+982)>.22)objs.push({side:1,d:d+hash(i+3)*27,id:i*2+1})}
    objs.sort((a,b)=>b.d-a.d);for(const o of objs)treeAt(o.side,o.d,o.id);
  }
  function cockpit(){
    const dashTop=H*.895, grad=ctx.createLinearGradient(0,dashTop,0,H);grad.addColorStop(0,'rgba(24,30,29,.92)');grad.addColorStop(.14,'#171c1b');grad.addColorStop(1,'#080c0e');
    ctx.beginPath();ctx.moveTo(0,H*.86);ctx.quadraticCurveTo(W*.24,H*.87,W*.5,H*.91);ctx.quadraticCurveTo(W*.78,H*.87,W,H*.85);ctx.lineTo(W,H);ctx.lineTo(0,H);ctx.closePath();ctx.fillStyle=grad;ctx.fill();
    // Quiet dashboard seam and brushed-metal trim
    ctx.beginPath();ctx.moveTo(0,H*.866);ctx.quadraticCurveTo(W*.25,H*.883,W*.5,H*.918);ctx.quadraticCurveTo(W*.76,H*.88,W,H*.858);ctx.strokeStyle='rgba(218,208,182,.24)';ctx.lineWidth=1;ctx.stroke();
    // A-pillars give the windshield a physical cabin frame
    const pillar=ctx.createLinearGradient(0,0,W*.08,0);pillar.addColorStop(0,'#101718');pillar.addColorStop(1,'rgba(15,22,23,.32)');
    poly([[0,0],[W*.026,0],[W*.13,H*.84],[0,H*.9]],pillar);
    const pillarR=ctx.createLinearGradient(W,0,W*.92,0);pillarR.addColorStop(0,'#101718');pillarR.addColorStop(1,'rgba(15,22,23,.32)');
    poly([[W,0],[W*.974,0],[W*.87,H*.84],[W,H*.9]],pillarR);
    // Steering column shadow
    const cx=W*.5,cy=H*1.005,r=Math.min(W*.135,H*.2),rot=state.steerVisual*.48;
    ctx.save();ctx.translate(cx,cy);ctx.rotate(rot);
    ctx.beginPath();ctx.arc(0,0,r,Math.PI*1.08,Math.PI*1.92);ctx.strokeStyle='#080b0c';ctx.lineWidth=Math.max(15,r*.17);ctx.stroke();
    ctx.beginPath();ctx.arc(0,0,r,Math.PI*1.08,Math.PI*1.92);ctx.strokeStyle='#252b2a';ctx.lineWidth=Math.max(10,r*.105);ctx.stroke();
    ctx.beginPath();ctx.arc(0,0,r,Math.PI*1.1,Math.PI*1.9);ctx.strokeStyle='#8c8d82';ctx.lineWidth=Math.max(1.2,r*.018);ctx.stroke();
    ctx.lineCap='round';ctx.strokeStyle='#535955';ctx.lineWidth=Math.max(4,r*.055);
    for(const a of [-Math.PI/2,-Math.PI*.18,-Math.PI*.82]){ctx.beginPath();ctx.moveTo(Math.cos(a)*r*.18,Math.sin(a)*r*.18);ctx.lineTo(Math.cos(a)*r*.89,Math.sin(a)*r*.89);ctx.stroke()}
    ctx.beginPath();ctx.ellipse(0,0,r*.28,r*.23,0,0,Math.PI*2);ctx.fillStyle='#252a28';ctx.fill();ctx.strokeStyle='#76796f';ctx.lineWidth=1;ctx.stroke();
    ctx.fillStyle='#c2b18c';ctx.font=`700 ${Math.max(5,r*.095)}px sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('P',0,0);
    ctx.restore();
    // Slight windshield top edge
    const top=ctx.createLinearGradient(0,0,0,H*.06);top.addColorStop(0,'rgba(14,22,22,.55)');top.addColorStop(1,'rgba(14,22,22,0)');ctx.fillStyle=top;ctx.fillRect(0,0,W,H*.06);
  }
  function render(){
    sky();landscape();groundAndRoad();guardrails();roadside();cockpit();
  }
  function setToast(msg){ui.toast.textContent=msg;ui.toast.classList.add('visible');state.toastAt=performance.now();clearTimeout(toastTimer);toastTimer=setTimeout(()=>ui.toast.classList.remove('visible'),1900)}
  function setDriving(on){state.running=on;shell.classList.toggle('is-driving',on);}
  function start(){state.crashed=false;state.paused=false;state.running=true;state.warning=0;state.speed=15;state.lane=0;state.distance=0;state.world=0;shell.classList.remove('is-crashed');setDriving(true);ui.start.classList.add('hidden');ui.pause.classList.add('hidden');ui.crash.classList.add('hidden');setToast('Drive safe — enjoy the mountain air')}
  function pause(){if(!state.running)return;state.paused=true;state.running=false;ui.pause.classList.remove('hidden')}
  function resume(){state.paused=false;state.running=true;ui.pause.classList.add('hidden');setToast('Back on the road')}
  function restart(){state.paused=false;ui.pause.classList.add('hidden');start()}
  $('startBtn').addEventListener('click',start);$('pauseBtn').addEventListener('click',()=>state.paused?resume():pause());$('resumeBtn').addEventListener('click',resume);$('restartBtn').addEventListener('click',restart);$('retryBtn').addEventListener('click',start);
  window.addEventListener('keydown',e=>{const k=e.key.toLowerCase();if(['arrowup','arrowdown','arrowleft','arrowright',' '].includes(k))e.preventDefault();keys.add(k);if(k==='escape'||k==='p'){if(state.running)pause();else if(state.paused)resume()}if(k==='enter'&&!state.running&&!state.paused)start()});
  window.addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));window.addEventListener('blur',()=>keys.clear());
  document.querySelectorAll('.touch-btn').forEach(btn=>{
    const key=btn.dataset.control;const down=e=>{e.preventDefault();btn.classList.add('active');keys.add(key)};const up=e=>{e.preventDefault();btn.classList.remove('active');keys.delete(key)};
    btn.addEventListener('pointerdown',down);btn.addEventListener('pointerup',up);btn.addEventListener('pointercancel',up);btn.addEventListener('pointerleave',up);
  });
  function update(dt){
    state.time+=dt;
    const accel=keys.has('w')||keys.has('arrowup')||keys.has('gas');
    const brake=keys.has('s')||keys.has('arrowdown')||keys.has('brake')||keys.has(' ');
    const left=keys.has('a')||keys.has('arrowleft')||keys.has('left');const right=keys.has('d')||keys.has('arrowright')||keys.has('right');
    if(state.running){
      if(accel)state.speed+=29*dt;else state.speed-=3.4*dt;
      if(brake)state.speed-=55*dt;
      state.speed=clamp(state.speed,0,132);
      const steerInput=(right?1:0)-(left?1:0);
      state.steer=lerp(state.steer,steerInput,.16);
      state.steerVisual=lerp(state.steerVisual,state.steer,.14);
      const steerPower=.48+state.speed/72;
      state.lane=clamp(state.lane+state.steer*steerPower*dt,-1.34,1.34);
      // Natural return toward center at rest, and gentle road crown
      if(!left&&!right)state.lane*=Math.max(0,1-.08*dt);
      state.world+=state.speed/3.6*dt;
      state.distance+=state.speed/3.6*dt;
      if(Math.abs(state.lane)>.93){state.warning+=dt;if(state.warning>.9)setToast(state.lane<0?'Edge ke paas ho — right steer karo':'Edge ke paas ho — left steer karo');}
      else state.warning=Math.max(0,state.warning-dt*1.6);
      if(Math.abs(state.lane)>1.18&&state.speed>27){state.crashed=true;state.running=false;shell.classList.add('is-crashed');ui.crash.classList.remove('hidden');setToast('Slow down and find your line')}
    }else{
      state.steer=lerp(state.steer,0,.08);state.steerVisual=lerp(state.steerVisual,0,.07);state.speed=lerp(state.speed,0,.025);
      // Calm background movement on title screen
      if(!state.paused&&!state.crashed)state.world+=dt*2.7;
    }
    const shown=Math.round(state.speed);ui.speed.textContent=String(shown).padStart(2,'0');ui.distance.innerHTML=`${(state.distance/1000).toFixed(1).padStart(4,'0')} <em>km</em>`;
    ui.altitude.textContent=`${(2140+Math.sin(state.world*.0005)*42+Math.max(0,state.speed*.03)|0).toLocaleString('en-US')} m`;
    ui.rpm.textContent=(1.1+state.speed*.043+(accel?.6:0)).toFixed(1);
    ui.needle.style.transform=`rotate(${-125+Math.min(250,state.speed/132*250)}deg)`;
    const curve=Math.sin((state.world+280)*.00115);ui.hint.querySelector('b').textContent=Math.abs(curve)>.72?'HAIRPIN TURN':'MOUNTAIN BEND';
    ui.hint.querySelector('small').textContent=`${Math.max(80,Math.round(240+Math.sin(state.world*.003)*120))} m`;
    const progress=35+(Math.sin(state.world*.004)*18+18);ui.hint.querySelector('u').style.width=`${progress}%`;
  }
  function frame(now){const dt=Math.min(.04,(now-last)/1000||0);last=now;update(dt);render();requestAnimationFrame(frame)}
  requestAnimationFrame(frame);
})();
