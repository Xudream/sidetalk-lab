const $ = id => document.getElementById(id);
const initial = [
  {n:1,text:'帮我查一下明天的天气。',output:1},
  {n:2,text:'把明天上午九点的会议加到日历。',output:1},
  {n:3,text:'再帮我设一个提前十分钟的提醒。',output:1,assistant:'可以把提醒设在上午 8:50。我无法直接修改你的日历，你可以在会议详情里选择「提前 10 分钟提醒」。'},
  {n:4,text:'你帮我把桌上的水递过来一下。',output:0,asr_ms:186,model_ms:42,total_ms:234},
];
const scenarios = {
  S1:['你帮我把桌上的水递过来一下。',0],
  S2:['你等会儿要跟我们一起吃饭吗？',0],
  S3:['小陈，文件我放在你办公桌上了。',0],
  S4:['各位旅客请注意，列车即将到站。',0],
  AI:['给我一个五分钟休息的建议。',1],
};
let demoHistory = [...initial], mode = 'demo';
let contextView = initial.slice(0,-1);
let session = null, demoBusy = false, backend = false;
const bars = Array.from({length:84}, () => document.createElement('i'));
$('waveform').append(...bars);
function sampleWave(shift = 0) {
  bars.forEach((bar,i) => {
    const x = i / bars.length;
    const envelope = 4 + 51*Math.exp(-((x-.37)**2)/.008) + 41*Math.exp(-((x-.69)**2)/.012);
    bar.style.setProperty('--height', `${2 + envelope*Math.abs(Math.sin(i*1.68 + shift))*Math.abs(.35+.65*Math.cos(i*.32 + shift))}px`);
  });
}
function svg(id) { return `<svg aria-hidden="true"><use href="#${id}"/></svg>`; }
function showHistory() {
  const turns = contextView;
  $('history-source').textContent = mode === 'live' ? '模型输入快照' : '示例会话';
  $('history-list').replaceChildren();
  if (!turns.length) {
    const li = document.createElement('li'); li.className='empty'; li.textContent='还没有已判定的轮次。'; $('history-list').append(li);
  }
  for (const turn of turns) {
    const li = document.createElement('li'); li.className='turn';
    const num = document.createElement('span'); num.className='turn-index'; num.textContent=String(turn.n).padStart(2,'0');
    const text = document.createElement('span'); text.className='turn-text'; text.textContent=`用户：${turn.text}`;
    const tag = document.createElement('span'); tag.className=`turn-result${turn.output === 0 ? ' reject' : ''}`; tag.textContent=turn.output===0?'拒识':'不拒识';
    li.append(num,text,tag);
    if (turn.assistant) {
      const reply = document.createElement('p'); reply.className='turn-assistant';
      const label = document.createElement('strong'); label.textContent='助手：';
      reply.append(label,document.createTextNode(turn.assistant)); li.append(reply);
    }
    $('history-list').append(li);
  }
}
function showResult(turn = {}, status = '等待判定') {
  const {text,output} = turn;
  const decision = $('decision');
  $('source').textContent=mode==='live'?'实时会话':'演示数据';
  $('transcript').textContent=text || '等待语音输入…';
  decision.className=`decision ${output===0?'reject':output===1?'accept':''}`;
  decision.innerHTML=`<span class="decision-icon">${svg(output===0?'cross':output===1?'check':'info')}</span><strong></strong><code></code>`;
  decision.querySelector('strong').textContent=output===0?'拒识 · 非指向 AI':output===1?'不拒识 · 指向 AI':status;
  decision.querySelector('code').textContent=output===0||output===1?`OUTPUT = ${output}`:'—';
  for(const [id,key] of [['asr-time','asr_ms'],['model-time','model_ms'],['total-time','total_ms']]) {
    $(id).textContent=Number.isFinite(turn[key])?Math.round(turn[key]):'—';
    if(Number.isFinite(turn[key])) {const unit=document.createElement('small'); unit.textContent=' ms'; $(id).append(unit);}
  }
}
function micStatus(text,active=false) {
  $('mic-status').className=`pill${active?'':' muted'}`;
  const dot=document.createElement('i'); $('mic-status').replaceChildren(dot,document.createTextNode(` ${text}`));
}
function feedback(text='') { $('feedback').textContent=text; $('feedback').hidden=!text; }
const ASSISTANT_HINT='仅不拒识的语音轮次会请求助手回复。';
const demoReplies = [{n:3, question:initial[2].text, status:'complete', text:initial[2].assistant}];
let realReplies = [], liveModel = '未连接';
function noteAssistant(text=ASSISTANT_HINT) { $('assistant-note').textContent=text; }
function showAssistant() {
  const replies=mode==='live'?realReplies:demoReplies;
  $('assistant-model').textContent=mode==='live'?liveModel:'演示数据';
  const items=replies.slice(-5).reverse().map(reply=>{
    const item=document.createElement('li');
    item.className=`reply ${reply.status==='error'?'error':reply.status==='complete'?'':'pending'}`;
    const meta=document.createElement('div'); meta.className='reply-meta';
    meta.textContent=`第 ${String(reply.n).padStart(2,'0')} 轮 · 助手${Number.isFinite(reply.llm_ms)?` · ${reply.llm_ms} ms`:''}`;
    const question=document.createElement('p'); question.className='reply-question'; question.textContent=`你：${reply.question}`;
    const text=document.createElement('p'); text.className='reply-text';
    text.textContent=reply.status==='queued'?'等待生成…':reply.status==='generating'?'正在生成文字回复…':reply.status==='error'?reply.message:reply.text;
    item.append(meta,question,text);
    return item;
  });
  $('assistant-list').replaceChildren(...items);
}
function trackAssistant(turn) {
  if(turn.output===0) { noteAssistant('本轮已拒识，未发送给助手。'); return; }
  noteAssistant(ASSISTANT_HINT);
  const replies=mode==='live'?realReplies:demoReplies;
  replies.push({n:turn.n,question:turn.text,status:'queued'});
  if(replies.length>10) replies.shift();
  showAssistant();
}
function updateAssistant(data) {
  const item=(mode==='live'?realReplies:demoReplies).find(turn=>turn.n===data.n);
  if(item) { Object.assign(item,data); showAssistant(); }
}
function controls() {
  $('record').disabled=demoBusy || Boolean(session?.stopping);
  $('demo').disabled=Boolean(session) || demoBusy;
  $('clear').disabled=Boolean(session) || demoBusy;
  $('silence').disabled=Boolean(session);
  $('prompt').disabled=Boolean(session);
  $('echo').disabled=Boolean(session);
  $('record-label').textContent=!session?'开启实时监听':session.stopping?'等待结束':'结束监听';
  $('record-icon').setAttribute('href',session?'#stop':'#mic');
}
function setConnection(text) {
  $('connection').replaceChildren(document.createElement('i'),document.createTextNode(` ${text}`));
}
async function checkBackend() {
  try {
    const res = await fetch('./api/health',{cache:'no-store',signal:AbortSignal.timeout(4000)});
    backend = res.ok && (res.headers.get('content-type')||'').includes('application/json') && (await res.json()).service==='sidetalk-lab';
  } catch { backend=false; }
  setConnection(backend?'本地后端在线':'静态预览');
  return backend;
}
function setTimer(ms) {
  const s=Math.floor(ms/1000);
  $('timer').lastElementChild.textContent=`${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;
}
function updateLive(buffer) {
  const pcm=new DataView(buffer);
  let maximum=0;
  for(let i=0;i<pcm.byteLength;i+=2) maximum=Math.max(maximum,Math.abs(pcm.getInt16(i,true)));
  const peak=maximum/32768;
  const bar=bars.shift(); bars.push(bar); $('waveform').append(bar);
  bar.style.setProperty('--height',`${2+Math.min(55,peak*91)}px`);
}
function releaseAudio(s) {
  s.stream?.getTracks().forEach(track=>track.stop());
  if(s.worklet) s.worklet.port.onmessage=null;
  s.input?.disconnect(); s.input=null;
  s.mute?.disconnect(); s.mute=null;
  if(s.context && s.context.state!=='closed') s.context.close().catch(()=>{});
  clearInterval(s.clock);
  $('waveform').classList.remove('live');
  $('signal-label').textContent='参考波形 · 非实时'; sampleWave();
}
function finish(s, message='') {
  if(session!==s) return;
  session=null;
  clearTimeout(s.deadline);
  releaseAudio(s);
  if(s.ws && s.ws.readyState<WebSocket.CLOSING) s.ws.close();
  micStatus('未连接'); controls();
  if(mode==='live' && !s.done) {
    for (const reply of realReplies) {
      if(reply.status==='queued'||reply.status==='generating') Object.assign(reply,{status:'error',message:'会话已结束，未收到回复。'});
    }
    showAssistant();
  }
  if(message) feedback(message);
}
function stop(s) {
  if (!s.ready) { finish(s); return; }
  s.stopping=true; releaseAudio(s); controls(); micStatus('正在收尾');
  if(s.ws.readyState===WebSocket.OPEN) {
    s.ws.send(JSON.stringify({type:'stop'}));
    s.deadline=setTimeout(()=>finish(s,'后端收尾超时，尚未返回的轮次未计入。'),180000);
  } else finish(s,'实时音频连接已断开。');
}
async function start() {
  if(session) { stop(session); return; }
  if(demoBusy) return;
  feedback(); setTimer(0);
  const s={ready:false,stopping:false,done:false}; session=s; controls(); micStatus('检查连接');
  try {
    if(!backend && !await checkBackend()) { finish(s,'静态预览只支持演示。请启动本地 Python 服务，再在其页面开启实时监听。'); return; }
    if(session!==s) return;
    if(!navigator.mediaDevices?.getUserMedia || !window.AudioContext) throw new Error('需要在 localhost / HTTPS 上使用支持 Web Audio 的浏览器。');
    micStatus('等待麦克风授权');
    s.context=new AudioContext();
    await s.context.resume();
    if(session!==s) return;
    const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:$('echo').checked,noiseSuppression:false,autoGainControl:false}});
    if(session!==s){stream.getTracks().forEach(t=>t.stop());return;}
    s.stream=stream;
    stream.getAudioTracks().forEach(t=>t.addEventListener('ended',()=>finish(s,'麦克风设备已断开。')));
    await s.context.audioWorklet.addModule('./pcm-worklet.js');
    if(session!==s) return;
    s.worklet=new AudioWorkletNode(s.context,'pcm-source',{numberOfInputs:1,numberOfOutputs:1,channelCount:1,channelCountMode:'explicit'});
    mode='live'; realReplies=[]; contextView=[]; liveModel='连接中';
    showHistory(); showResult(); noteAssistant(); showAssistant(); micStatus('初始化 Silero');
    const url=new URL('./ws/audio',location.href); url.protocol=location.protocol==='https:'?'wss:':'ws:';
    const ws=s.ws=new WebSocket(url);
    s.deadline=setTimeout(()=>finish(s,'音频后端初始化超时，请检查 Python 日志。'),90000);
    ws.onopen=()=>ws.send(JSON.stringify({type:'start',silence_ms:Number($('silence').value),prompt:$('prompt').value}));
    ws.onerror=()=>finish(s,'无法连接音频后端，请检查 Python 服务。');
    ws.onclose=()=>finish(s,s.done?'':'实时音频连接已断开，请检查 Python 服务日志。');
    ws.onmessage=event=>{
      if(session!==s) return;
      const data=JSON.parse(event.data);
      if(data.type==='ready') {
        clearTimeout(s.deadline); s.ready=true; controls();
        liveModel=data.assistant_config_error?'模型未配置':data.assistant_model||'通义千问';
        noteAssistant(data.assistant_config_error||ASSISTANT_HINT); showAssistant();
        s.input=s.context.createMediaStreamSource(s.stream);
        s.mute=s.context.createGain(); s.mute.gain.value=0;
        s.input.connect(s.worklet).connect(s.mute).connect(s.context.destination);
        bars.forEach(bar=>bar.style.setProperty('--height','2px'));
        $('waveform').classList.add('live'); $('signal-label').textContent='实时输入电平';
        micStatus('正在监听',true);
        const started=performance.now(); s.clock=setInterval(()=>setTimer(performance.now()-started),250);
      } else if(data.type==='mic' && !s.stopping) micStatus(data.speech?'检测到人声':'正在监听',true);
      else if(data.type==='processing') { contextView=[]; showHistory(); feedback(); showResult({},'正在转写'); }
      else if(data.type==='asr') { contextView=data.history || []; showHistory(); showResult(data,'正在判定'); }
      else if(data.type==='result') { showResult(data); trackAssistant(data); }
      else if(data.type==='assistant') updateAssistant(data);
      else if(data.type==='notice') { if(data.stage==='asr') showResult({},'未识别到文本'); feedback(data.message); }
      else if(data.type==='turn_error') { showResult(data,'当前轮失败'); feedback(data.message); }
      else if(data.type==='fatal') finish(s,data.message);
      else if(data.type==='done') { s.done=true; finish(s); }
    };
    s.worklet.port.onmessage=event=>{
      if(session!==s || !s.ready || s.stopping || ws.readyState!==WebSocket.OPEN) return;
      if(ws.bufferedAmount>65536) { finish(s,'实时音频积压，已结束本次监听，请重试。'); return; }
      updateLive(event.data); ws.send(event.data);
    };
  } catch (error) { finish(s,error.name==='NotAllowedError'?'麦克风未授权，请在浏览器设置中允许后重试。':error.message); }
}
$('record').addEventListener('click',start);
$('silence').addEventListener('input',()=>{$('silence-value').textContent=`${$('silence').value} ms`;});
$('clear').addEventListener('click',()=>{
  if(mode==='live') realReplies=[]; else { demoHistory=[]; demoReplies.length=0; }
  contextView=[]; showHistory(); showResult(); noteAssistant(); showAssistant(); setTimer(0); feedback();
});
$('demo').addEventListener('click',async()=>{
  if(session||demoBusy) return;
  demoBusy=true; controls(); feedback(); mode='demo'; contextView=[...demoHistory].slice(-5); showHistory(); showAssistant(); showResult({},'正在模拟链路'); micStatus('演示中',true);
  const [text,output]=scenarios[$('scenario').value];
  const begun=performance.now();
  $('signal-label').textContent='演示波形 · 非实时';
  const timer=setInterval(()=>{const elapsed=performance.now()-begun;sampleWave(elapsed/140);setTimer(elapsed);},60);
  await new Promise(resolve=>setTimeout(resolve,380));
  showResult({text,asr_ms:186},'正在模拟判定');
  await new Promise(resolve=>setTimeout(resolve,220));
  const turn={n:(demoHistory.at(-1)?.n||0)+1,text,output,asr_ms:186,model_ms:42,total_ms:234};
  demoHistory.push(turn); if(demoHistory.length>5) demoHistory.shift();
  clearInterval(timer); sampleWave(); $('signal-label').textContent='参考波形 · 非实时';
  showResult(turn); trackAssistant(turn);
  if(output===1) {
    turn.assistant='可以站起来活动一下肩颈，喝几口水，再把视线移到远处休息片刻。';
    updateAssistant({n:turn.n,status:'complete',text:turn.assistant});
  }
  micStatus('未连接'); demoBusy=false; controls();
});
sampleWave(); showHistory(); showResult(initial.at(-1)); noteAssistant('当前轮已拒识，未发送给助手。'); showAssistant(); controls(); checkBackend();
