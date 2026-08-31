const ASSETS = [
  {sym:'BTCUSDT',label:'BTC',name:'Bitcoin',cat:'bluechips'}, {sym:'ETHUSDT',label:'ETH',name:'Ethereum',cat:'bluechips'}, {sym:'SOLUSDT',label:'SOL',name:'Solana',cat:'bluechips'}, {sym:'BNBUSDT',label:'BNB',name:'BNB Chain',cat:'bluechips'},
  {sym:'AVAXUSDT',label:'AVAX',name:'Avalanche',cat:'l1l2'}, {sym:'SUIUSDT',label:'SUI',name:'Sui',cat:'l1l2'}, {sym:'NEARUSDT',label:'NEAR',name:'Near',cat:'l1l2'}, {sym:'APTUSDT',label:'APT',name:'Aptos',cat:'l1l2'}, {sym:'ARBUSDT',label:'ARB',name:'Arbitrum',cat:'l1l2'}, {sym:'OPUSDT',label:'OP',name:'Optimism',cat:'l1l2'}, {sym:'POLUSDT',label:'POL',name:'Polygon',cat:'l1l2'},
  {sym:'LINKUSDT',label:'LINK',name:'Chainlink',cat:'defiai'}, {sym:'AAVEUSDT',label:'AAVE',name:'Aave',cat:'defiai'}, {sym:'UNIUSDT',label:'UNI',name:'Uniswap',cat:'defiai'}, {sym:'RENDERUSDT',label:'RENDER',name:'Render',cat:'defiai'}, {sym:'FETUSDT',label:'FET',name:'Artificial Superintelligence Alliance',cat:'defiai'}, {sym:'TAOUSDT',label:'TAO',name:'Bittensor',cat:'defiai'},
  {sym:'PAXGUSDT',label:'GOLD',name:'PAX Gold',cat:'commodities'}, {sym:'DOGEUSDT',label:'DOGE',name:'Dogecoin',cat:'bigtech'}, {sym:'XRPUSDT',label:'XRP',name:'XRP',cat:'bigtech'}, {sym:'ADAUSDT',label:'ADA',name:'Cardano',cat:'bigtech'}, {sym:'DOTUSDT',label:'DOT',name:'Polkadot',cat:'bigtech'}, {sym:'LTCUSDT',label:'LTC',name:'Litecoin',cat:'bigtech'}, {sym:'BCHUSDT',label:'BCH',name:'Bitcoin Cash',cat:'bigtech'}, {sym:'TRXUSDT',label:'TRX',name:'TRON',cat:'bigtech'}, {sym:'ETCUSDT',label:'ETC',name:'Ethereum Classic',cat:'bigtech'}
];
const TIMEFRAMES=[{tf:'1m',label:'1m'},{tf:'5m',label:'5m'},{tf:'15m',label:'15m'},{tf:'1h',label:'1h'},{tf:'4h',label:'4h'},{tf:'1d',label:'1D'}];
const KEY='market-pulse-state-v2';
const state={symbol:'BTCUSDT',tf:'15m',autoRefresh:true,timer:null,currentPrice:0,bidPrice:0,askPrice:0,lastTradePrice:0,quotes:{},ws:null,wsReconnectTimer:null,wsGeneration:0,klines:[],signal:null,paperBalance:10000,positions:[],botHistory:[],marketPrices:{},totalFeesPaid:0,multiBotActive:false,scanning:false};
const $=id=>document.getElementById(id);
const num=(id,fallback)=>{const n=Number.parseFloat($(id).value); return Number.isFinite(n)?n:fallback;};

function loadPersisted(){try{const s=JSON.parse(localStorage.getItem(KEY)||'{}'); Object.assign(state,{paperBalance:10000,positions:[],botHistory:[],totalFeesPaid:0,...s,multiBotActive:false,scanning:false});}catch{}}
function persist(){localStorage.setItem(KEY,JSON.stringify({paperBalance:state.paperBalance,positions:state.positions,botHistory:state.botHistory,totalFeesPaid:state.totalFeesPaid}));}
function logBot(msg){const e=document.createElement('div');e.className='log-entry';e.textContent=`[${new Date().toLocaleTimeString('pl-PL')}] ${msg}`;$('botLog').prepend(e);}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}

async function api(endpoint,params={}){const u=new URL('/api/binance',location.origin);u.searchParams.set('endpoint',endpoint);Object.entries(params).forEach(([k,v])=>u.searchParams.set(k,v));const r=await fetch(u);if(!r.ok)throw new Error(`API ${r.status}`);return r.json();}
async function fetchKlines(symbol,interval,limit=500){return api('klines',{symbol,interval,limit});}
async function fetchTicker(symbol){return api('ticker',{symbol});}
async function fetchTickers(){return api('ticker');}

// Binance Spot real-time best bid/ask. The bookTicker stream pushes every update
// to the top of the order book, without polling.
function startBookTickerWS(){
  if(state.ws){try{state.ws.close();}catch{}}
  if(state.wsReconnectTimer){clearTimeout(state.wsReconnectTimer);state.wsReconnectTimer=null;}
  const generation=++state.wsGeneration;
  const streams=ASSETS.map(a=>`${a.sym.toLowerCase()}@bookTicker`).join('/');
  const url=`wss://stream.binance.com:9443/stream?streams=${streams}`;
  let ws;
  try{ws=new WebSocket(url);}catch(e){scheduleBookTickerReconnect(generation);return;}
  state.ws=ws;
  ws.onopen=()=>{if(generation!==state.wsGeneration)return;setStatus('live','live • Binance WebSocket');};
  ws.onmessage=(event)=>{
    if(generation!==state.wsGeneration)return;
    try{
      const msg=JSON.parse(event.data);
      const d=msg.data||msg;
      if(!d.s)return;
      const bid=Number(d.b), ask=Number(d.a);
      if(!Number.isFinite(bid)||!Number.isFinite(ask))return;
      const q=state.quotes[d.s]||{};
      q.bid=bid; q.ask=ask; q.mid=(bid+ask)/2; q.bidQty=Number(d.B)||0; q.askQty=Number(d.A)||0; q.time=Date.now();
      state.quotes[d.s]=q;
      if(d.s===state.symbol){
        state.bidPrice=bid; state.askPrice=ask; state.currentPrice=q.mid;
        renderLiveQuote();
        checkPositions(); updatePaperUI();
      }
      updateAssetQuote(d.s);
    }catch{}
  };
  ws.onerror=()=>{try{ws.close();}catch{}};
  ws.onclose=()=>{if(generation===state.wsGeneration)scheduleBookTickerReconnect(generation);};
}
function scheduleBookTickerReconnect(generation){
  if(generation!==state.wsGeneration)return;
  if(state.wsReconnectTimer)clearTimeout(state.wsReconnectTimer);
  setStatus('','reconnecting • Binance WebSocket');
  state.wsReconnectTimer=setTimeout(()=>startBookTickerWS(),2000);
}
function renderLiveQuote(){
  const q=state.quotes[state.symbol];
  if(!q)return;
  state.bidPrice=q.bid; state.askPrice=q.ask; state.currentPrice=q.mid;
  if($('curPrice'))$('curPrice').textContent=fmtPrice(q.mid);
  if($('curBid'))$('curBid').textContent=fmtPrice(q.bid);
  if($('curAsk'))$('curAsk').textContent=fmtPrice(q.ask);
  if($('curSpread'))$('curSpread').textContent=fmtPrice(q.ask-q.bid);
}
function updateAssetQuote(symbol){
  const q=state.quotes[symbol];
  const bid=$('bid-'+symbol),ask=$('ask-'+symbol);
  if(bid)bid.textContent=fmtPrice(q.bid);
  if(ask)ask.textContent=fmtPrice(q.ask);
}

function ema(values,period){const out=Array(values.length).fill(null),k=2/(period+1);let prev=null;for(let i=0;i<values.length;i++){if(i===period-1){prev=values.slice(0,period).reduce((a,b)=>a+b,0)/period;out[i]=prev;}else if(i>=period){prev=values[i]*k+prev*(1-k);out[i]=prev;}}return out;}
function rsi(values,period=14){const out=Array(values.length).fill(null);let g=0,l=0,ag=null,al=null;for(let i=1;i<values.length;i++){const d=values[i]-values[i-1],gain=Math.max(d,0),loss=Math.max(-d,0);if(i<=period){g+=gain;l+=loss;if(i===period){ag=g/period;al=l/period;out[i]=al===0?100:100-100/(1+ag/al);}}else{ag=(ag*(period-1)+gain)/period;al=(al*(period-1)+loss)/period;out[i]=al===0?100:100-100/(1+ag/al);}}return out;}
function macd(values){const a=ema(values,12),b=ema(values,26),line=values.map((_,i)=>a[i]!=null&&b[i]!=null?a[i]-b[i]:null);const raw=line.filter(v=>v!=null),sigRaw=ema(raw,9),signal=Array(values.length).fill(null),off=values.length-raw.length;sigRaw.forEach((v,i)=>{if(v!=null)signal[off+i]=v;});return{macdLine:line,signalLine:signal,hist:line.map((v,i)=>v!=null&&signal[i]!=null?v-signal[i]:null)};}
function atr(klines,p=14){const tr=[];for(let i=0;i<klines.length;i++){const h=+klines[i][2],l=+klines[i][3],pc=i?+klines[i-1][4]:l;tr.push(Math.max(h-l,Math.abs(h-pc),Math.abs(l-pc)));}const out=Array(klines.length).fill(null);let sum=0;for(let i=0;i<tr.length;i++){if(i<p){sum+=tr[i];if(i===p-1)out[i]=sum/p;}else out[i]=(out[i-1]*(p-1)+tr[i])/p;}return out;}
function computeSignalAt(i,c,e20,e200,ra,m){if(i<200)return{verdict:'HOLD',cls:'hold',conf:'Minimum 200 świec.'};const p=c[i],rv=ra[i],e=e200[i],ep=e200[Math.max(0,i-5)],ml=m.macdLine[i],sl=m.signalLine[i],mp=m.macdLine[i-1],sp=m.signalLine[i-1];if(!e||rv==null||ml==null||sl==null||mp==null||sp==null)return{verdict:'HOLD',cls:'hold',conf:'Wskaźniki niegotowe.'};const up=p>e&&e>=ep,down=p<e&&e<=ep,cu=mp<=sp&&ml>sl,cd=mp>=sp&&ml<sl;const mode=$('botRsiFilter').value;let rb=true,rs=true;if(mode==='strict'){rb=rv>45&&rv<62;rs=rv<55&&rv>38;}else if(mode==='moderate'){rb=rv>30&&rv<70;rs=rv>30&&rv<70;}if(up&&cu&&rb)return{verdict:'BUY',cls:'buy',conf:`LONG • trend UP • MACD cross • RSI ${rv.toFixed(1)}`};if(down&&cd&&rs)return{verdict:'SELL',cls:'sell',conf:`SHORT • trend DOWN • MACD cross • RSI ${rv.toFixed(1)}`};return{verdict:'HOLD',cls:'hold',conf:`BRAK SYGNAŁU • RSI ${rv.toFixed(1)}`};}

function setupCanvas(c){const ratio=Math.max(1,devicePixelRatio||1),rect=c.getBoundingClientRect(),w=Math.max(10,rect.width),h=Number(c.getAttribute('height'))||100;c.width=Math.floor(w*ratio);c.height=Math.floor(h*ratio);const ctx=c.getContext('2d');ctx.setTransform(ratio,0,0,ratio,0,0);return{ctx,w,h};}
function lineChart(id,arrays,colors){const{ctx,w,h}=setupCanvas($(id));ctx.clearRect(0,0,w,h);const vals=arrays.flat().filter(v=>v!=null&&Number.isFinite(v));if(!vals.length)return;const min=Math.min(...vals),max=Math.max(...vals),range=max-min||1,p=8,x=i=>p+(i/Math.max(1,arrays[0].length-1))*(w-2*p),y=v=>p+(1-(v-min)/range)*(h-2*p);ctx.strokeStyle='#1A212C';for(let g=0;g<4;g++){const gy=p+(h-2*p)*g/3;ctx.beginPath();ctx.moveTo(p,gy);ctx.lineTo(w-p,gy);ctx.stroke();}arrays.forEach((arr,ai)=>{ctx.beginPath();ctx.strokeStyle=colors[ai];ctx.lineWidth=ai===0?1.8:1.25;let started=false;arr.forEach((v,i)=>{if(v==null)return;const px=x(i),py=y(v);if(!started){ctx.moveTo(px,py);started=true;}else ctx.lineTo(px,py);});ctx.stroke();});}
function drawRsi(arr){const{ctx,w,h}=setupCanvas($('rsiCanvas'));ctx.clearRect(0,0,w,h);const p=6,x=i=>p+i/Math.max(1,arr.length-1)*(w-2*p),y=v=>p+(1-v/100)*(h-2*p);ctx.fillStyle='rgba(232,93,93,.06)';ctx.fillRect(p,p,w-2*p,y(70)-p);ctx.fillStyle='rgba(53,196,140,.06)';ctx.fillRect(p,y(30),w-2*p,h-p-y(30));ctx.strokeStyle='#232C38';ctx.setLineDash([3,3]);[30,50,70].forEach(v=>{ctx.beginPath();ctx.moveTo(p,y(v));ctx.lineTo(w-p,y(v));ctx.stroke();});ctx.setLineDash([]);ctx.beginPath();ctx.strokeStyle='#D9A441';ctx.lineWidth=1.5;let s=false;arr.forEach((v,i)=>{if(v==null)return;if(!s){ctx.moveTo(x(i),y(v));s=true;}else ctx.lineTo(x(i),y(v));});ctx.stroke();}
function drawMacd(hist,ml,sl){const{ctx,w,h}=setupCanvas($('macdCanvas'));ctx.clearRect(0,0,w,h);const p=6,all=hist.concat(ml,sl).filter(v=>v!=null),max=Math.max(...all.map(Math.abs),.0001),zero=p+(h-2*p)/2,x=i=>p+i/Math.max(1,hist.length-1)*(w-2*p),y=v=>zero-v/max*((h-2*p)/2);ctx.strokeStyle='#232C38';ctx.beginPath();ctx.moveTo(p,zero);ctx.lineTo(w-p,zero);ctx.stroke();const bw=Math.max(1,(w-2*p)/hist.length*.7);hist.forEach((v,i)=>{if(v==null)return;ctx.fillStyle=v>=0?'rgba(53,196,140,.6)':'rgba(232,93,93,.6)';const yy=y(v);ctx.fillRect(x(i)-bw/2,Math.min(yy,zero),bw,Math.abs(yy-zero));});[[ml,'#E8ECF1'],[sl,'#D9A441']].forEach(([arr,col])=>{ctx.beginPath();ctx.strokeStyle=col;ctx.lineWidth=1.2;let s=false;arr.forEach((v,i)=>{if(v==null)return;if(!s){ctx.moveTo(x(i),y(v));s=true;}else ctx.lineTo(x(i),y(v));});ctx.stroke();});}

function fmtPrice(p){const d=p>=100?2:p>=1?4:6;return Number(p).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});}
function renderSignal(sig){$('verdictText').textContent=sig.verdict==='BUY'?'KUPUJ (LONG)':sig.verdict==='SELL'?'SPRZEDAJ (SHORT)':'CZEKAJ (HOLD)';$('verdictText').className=`verdict ${sig.cls}`;$('confText').textContent=sig.conf;}
function updateBotHistoryUI(){const tb=$('botHistoryRows');if(!state.botHistory.length){tb.innerHTML='<tr><td colspan="5" class="empty-cell">Brak historii</td></tr>';return;}let pnl=0,w=0;tb.innerHTML='';state.botHistory.slice(0,50).forEach(h=>{pnl+=h.netPnl;if(h.netPnl>0)w++;const tr=document.createElement('tr');tr.innerHTML=`<td><b>${esc(h.symbol.replace('USDT',''))}</b></td><td class="${h.type==='LONG'?'bull':'bear'}">${h.type}</td><td>${h.fees.toFixed(2)}$</td><td>${h.slippage.toFixed(2)}$</td><td class="${h.netPnl>=0?'bull':'bear'}"><b>${h.netPnl>=0?'+':''}${h.netPnl.toFixed(2)}$</b></td>`;tb.appendChild(tr);});const wr=state.botHistory.length?w/state.botHistory.length*100:0;$('botStatWinRate').textContent=wr.toFixed(1)+'%';$('botStatTotalPnl').textContent=(pnl>=0?'+':'')+pnl.toFixed(2)+' $';$('botStatTotalPnl').className=`val ${pnl>=0?'bull':'bear'}`;}
function updatePaperUI(){ $('paperBalance').textContent=state.paperBalance.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})+' $';$('posCount').textContent=state.positions.length;$('botStatTotalFees').textContent=state.totalFeesPaid.toFixed(2)+' $';const list=$('positionsList');if(!state.positions.length){list.innerHTML='<div class="empty-note">Brak aktywnych pozycji</div>';return;}list.innerHTML='';state.positions.forEach(pos=>{const p=state.marketPrices[pos.symbol]||pos.entryPrice;const raw=pos.type==='LONG'?(p-pos.entryPrice)*pos.size:(pos.entryPrice-p)*pos.size;const exitFee=p*pos.size*num('feeRate',.05)/100;const est=raw-pos.entryFee-exitFee;const el=document.createElement('div');el.className='pos-item';el.innerHTML=`<div class="pos-header"><span class="${pos.type==='LONG'?'bull':'bear'}">${pos.type} ${esc(pos.symbol)} ${pos.leverage}x ${pos.isAuto?'🤖':''}</span><span class="${est>=0?'bull':'bear'}">${est>=0?'+':''}${est.toFixed(2)}$</span></div><div class="pos-details"><span>Entry ${pos.entryPrice.toFixed(2)} • Akt ${p.toFixed(2)}</span></div><div class="pos-details"><span>SL ${pos.slPrice.toFixed(2)} • TP ${pos.tpPrice.toFixed(2)}</span></div><div class="close-row"><button class="btn-close" data-id="${pos.id}" type="button">Zamknij</button></div>`;list.appendChild(el);});list.querySelectorAll('.btn-close').forEach(b=>b.onclick=()=>closePosition(Number(b.dataset.id)));}

async function sendTelegram(text){const chatId=$('tgChatId').value.trim();if(!chatId)return false;const r=await fetch('/api/telegram',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chatId,text})});if(!r.ok)throw new Error((await r.json().catch(()=>({}))).error||'Telegram error');return true;}
async function testTelegram(){const chat=$('tgChatId').value.trim();if(!chat)return alert('Wpisz Chat ID.');$('tgStatusLabel').textContent='Testowanie…';try{await sendTelegram('<b>⚡ Market Pulse</b>\nPołączenie z Telegramem działa.');$('tgStatusLabel').textContent='Aktywny';$('tgStatusLabel').className='bull';}catch(e){$('tgStatusLabel').textContent=e.message;$('tgStatusLabel').className='bear';}}

function openPositionForSymbol(symbol,type,customPrice=null,customKlines=null,isAuto=false){const margin=isAuto?num('botAlloc',500):num('tradeAmount',1000),lev=Math.max(1,Math.round(num('tradeLeverage',2))),slM=num('tradeSL',2),tpM=num('tradeTP',2.5),fee=num('feeRate',.05)/100,slip=num('slippageRate',.03)/100;if(margin<=0||margin>state.paperBalance)return logBot(`⚠️ Brak salda na ${symbol}`);const base=customPrice||state.marketPrices[symbol]||state.currentPrice;if(!base)return;const entry=type==='LONG'?base*(1+slip):base*(1-slip),vol=margin*lev,qty=vol/entry,entryFee=vol*fee,ka=customKlines||state.klines,a=atr(ka),curAtr=a.at(-1)||entry*.01;const pos={id:Date.now()+Math.floor(Math.random()*1000),symbol,type,margin,leverage:lev,size:qty,entryPrice:entry,slPrice:type==='LONG'?entry-curAtr*slM:entry+curAtr*slM,tpPrice:type==='LONG'?entry+curAtr*tpM:entry-curAtr*tpM,entryFee,isAuto,slippageCost:Math.abs(entry-base)*qty};state.paperBalance-=margin+entryFee;state.totalFeesPaid+=entryFee;state.positions.push(pos);persist();updatePaperUI();logBot(`OTWARTO ${type} ${symbol} @ ${entry.toFixed(2)}$ • fee ${entryFee.toFixed(2)}${isAuto?' • AUTO':''}`);sendTelegram(`<b>🚀 OTWARTO ${type}</b> ${symbol}\nCena: ${entry.toFixed(2)}$\nMargin: ${margin.toFixed(2)}$\nFee: ${entryFee.toFixed(2)}$`).catch(()=>{});}
function closePosition(id){const i=state.positions.findIndex(p=>p.id===id);if(i<0)return;const pos=state.positions[i],raw=state.marketPrices[pos.symbol]||pos.entryPrice,slip=num('slippageRate',.03)/100,fee=num('feeRate',.05)/100,exit=pos.type==='LONG'?raw*(1-slip):raw*(1+slip),exitVol=pos.size*exit,exitFee=exitVol*fee,rawPnl=pos.type==='LONG'?(exit-pos.entryPrice)*pos.size:(pos.entryPrice-exit)*pos.size,net=rawPnl-pos.entryFee-exitFee;state.paperBalance+=pos.margin+net;state.totalFeesPaid+=exitFee;state.positions.splice(i,1);if(pos.isAuto)state.botHistory.unshift({symbol:pos.symbol,type:pos.type,fees:pos.entryFee+exitFee,slippage:pos.slippageCost+Math.abs(exit-raw)*pos.size,netPnl:net});persist();updateBotHistoryUI();updatePaperUI();logBot(`ZAMKNIĘTO ${pos.symbol} • Net PnL ${net.toFixed(2)}$`);sendTelegram(`<b>🏁 ZAMKNIĘTO ${pos.type}</b> ${pos.symbol}\nNet PnL: ${net.toFixed(2)}$`).catch(()=>{});}
function checkPositions(){const ids=[];state.positions.forEach(p=>{const x=state.marketPrices[p.symbol];if(!x)return;if(p.type==='LONG'?(x<=p.slPrice||x>=p.tpPrice):(x>=p.slPrice||x<=p.tpPrice))ids.push(p.id);});ids.forEach(closePosition);}

async function updateMarketPrices(){try{const tickers=await fetchTickers();const wanted=new Set(ASSETS.map(a=>a.sym));(Array.isArray(tickers)?tickers:[]).forEach(t=>{if(wanted.has(t.symbol))state.marketPrices[t.symbol]=+t.lastPrice;});ASSETS.forEach(a=>{const t=(Array.isArray(tickers)?tickers:[]).find(x=>x.symbol===a.sym),el=$('chg-'+a.sym);if(t&&el){const pct=+t.priceChangePercent;el.textContent=(pct>=0?'+':'')+pct.toFixed(2)+'%';el.className=`chg ${pct>=0?'up':'down'}`;}});checkPositions();updatePaperUI();}catch(e){logBot('⚠️ Nie udało się odświeżyć listy aktywów.');}}
async function loadAll(){setStatus('','pobieranie danych…');try{const [klines,t]=await Promise.all([fetchKlines(state.symbol,state.tf,500),fetchTicker(state.symbol)]);state.klines=klines;const c=klines.map(k=>+k[4]),e20=ema(c,20),e200=ema(c,200),ra=rsi(c),m=macd(c),asset=ASSETS.find(a=>a.sym===state.symbol);state.lastTradePrice=+t.lastPrice;state.marketPrices[state.symbol]=state.lastTradePrice;$('curSymName').textContent=`${asset.label} / ${asset.name}`;const q=state.quotes[state.symbol];if(q){state.bidPrice=q.bid;state.askPrice=q.ask;state.currentPrice=q.mid;}else{state.currentPrice=state.lastTradePrice;}renderLiveQuote();const pct=+t.priceChangePercent;$('curChange').textContent=(pct>=0?'▲ +':'▼ ')+pct.toFixed(2)+'% (24h)';$('curChange').className=`change ${pct>=0?'up':'down'}`;lineChart('priceCanvas',[c,e20,e200],['#E8ECF1','#D9A441','#E85D5D']);drawRsi(ra);drawMacd(m.hist,m.macdLine,m.signalLine);$('rsiVal').textContent=ra.at(-1)?.toFixed(1)||'—';$('macdVal').textContent=m.hist.at(-1)==null?'—':(m.hist.at(-1)>=0?'+':'')+m.hist.at(-1).toFixed(4);state.signal=computeSignalAt(c.length-1,c,e20,e200,ra,m);renderSignal(state.signal);setStatus('live','połączono • Binance');}catch(e){console.error(e);setStatus('err','brak danych rynkowych');}await updateMarketPrices();if(state.multiBotActive)runMultiCoinAutoTrader();}
function setStatus(mode,text){$('statusDot').className='dot'+(mode==='live'?' live':mode==='err'?' err':'');$('statusText').textContent=text;}

async function runMultiCoinAutoTrader(){if(!state.multiBotActive||state.scanning)return;state.scanning=true;try{const max=Math.max(1,Math.min(15,Math.round(num('botMaxPos',5)))),mtf=$('botMtfMode').value==='enabled';$('botStatMarkets').textContent=`${ASSETS.length} / ${ASSETS.length}`;for(const a of ASSETS){if(!state.multiBotActive||state.positions.filter(p=>p.isAuto).length>=max)break;if(state.positions.some(p=>p.symbol===a.sym))continue;try{let k15=await fetchKlines(a.sym,mtf?'15m':state.tf,220),c=k15.map(k=>+k[4]),sig;if(mtf){const k1=await fetchKlines(a.sym,'1h',220),c1=k1.map(k=>+k[4]),e1=ema(c1,200).at(-1);sig=computeSignalAt(c.length-1,c,ema(c,20),ema(c,200),rsi(c),macd(c));if(sig.verdict==='BUY'&&c1.at(-1)>e1)openPositionForSymbol(a.sym,'LONG',c.at(-1),k15,true);else if(sig.verdict==='SELL'&&c1.at(-1)<e1)openPositionForSymbol(a.sym,'SHORT',c.at(-1),k15,true);}else{sig=computeSignalAt(c.length-1,c,ema(c,20),ema(c,200),rsi(c),macd(c));if(sig.verdict==='BUY')openPositionForSymbol(a.sym,'LONG',c.at(-1),k15,true);if(sig.verdict==='SELL')openPositionForSymbol(a.sym,'SHORT',c.at(-1),k15,true);}}catch{continue;}}}finally{state.scanning=false;}}

function runBacktest(){if(state.klines.length<220)return $('backtestResults').textContent='Za mało danych.';const c=state.klines.map(k=>+k[4]),e20=ema(c,20),e200=ema(c,200),ra=rsi(c),m=macd(c),aa=atr(state.klines),slM=num('tradeSL',2),tpM=num('tradeTP',2.5),fee=num('feeRate',.05)/100,slip=num('slippageRate',.03)/100;let trades=0,wins=0,net=0,fees=0;for(let i=200;i<c.length-1;i++){const s=computeSignalAt(i,c,e20,e200,ra,m);if(s.verdict==='HOLD')continue;const type=s.verdict==='BUY'?'LONG':'SHORT',entry=type==='LONG'?c[i]*(1+slip):c[i]*(1-slip),a=aa[i]||entry*.01,sl=type==='LONG'?entry-a*slM:entry+a*slM,tp=type==='LONG'?entry+a*tpM:entry-a*tpM;for(let j=i+1;j<c.length;j++){const hi=+state.klines[j][2],lo=+state.klines[j][3];let exit=null;if(type==='LONG'){if(lo<=sl)exit=sl*(1-slip);else if(hi>=tp){exit=tp*(1-slip);wins++;}}else{if(hi>=sl)exit=sl*(1+slip);else if(lo<=tp){exit=tp*(1+slip);wins++;}}if(exit!=null){trades++;const r=type==='LONG'?(exit-entry)/entry:(entry-exit)/entry,fc=fee*2;net+=r-fc;fees+=fc;i=j;break;}}}const wr=trades?wins/trades*100:0;$('backtestResults').innerHTML=`<div><b>Wynik:</b></div><div>Transakcje: <b>${trades}</b></div><div>Win rate: <b class="${wr>=45?'bull':'bear'}">${wr.toFixed(1)}%</b></div><div>Fees: <b class="gold">${(fees*100).toFixed(2)}%</b></div><div>Net PnL: <b class="${net>=0?'bull':'bear'}">${(net*100).toFixed(2)}%</b></div>`;}

function buildLists(){const cats=['bluechips','l1l2','defiai','commodities','bigtech'];cats.forEach(cat=>{const box=$('cat-'+cat);ASSETS.filter(a=>a.cat===cat).forEach(a=>{const b=document.createElement('button');b.className=`sym-btn ${a.sym===state.symbol?'active':''}`;b.id='sym-'+a.sym;b.innerHTML=`<span>${a.label} <small>(${a.name})</small></span><span class="chg" id="chg-${a.sym}">…</span>`;b.onclick=()=>{state.symbol=a.sym;refreshActiveStates();loadAll();};box.appendChild(b);});});const row=$('tfRow');TIMEFRAMES.forEach(t=>{const b=document.createElement('button');b.className=`tf-btn ${t.tf===state.tf?'active':''}`;b.textContent=t.label;b.onclick=()=>{state.tf=t.tf;refreshActiveStates();loadAll();};row.appendChild(b);});}
function refreshActiveStates(){document.querySelectorAll('.sym-btn').forEach(b=>b.classList.toggle('active',b.id==='sym-'+state.symbol));document.querySelectorAll('.tf-btn').forEach((b,i)=>b.classList.toggle('active',TIMEFRAMES[i]?.tf===state.tf));}
function schedule(){if(state.timer)clearInterval(state.timer);if(state.autoRefresh)state.timer=setInterval(loadAll,15000);}

loadPersisted();buildLists();updatePaperUI();updateBotHistoryUI();
$('btnBuy').onclick=()=>openPositionForSymbol(state.symbol,'LONG');$('btnSell').onclick=()=>openPositionForSymbol(state.symbol,'SHORT');$('btnQuickTrade').onclick=()=>state.signal&&state.signal.verdict!=='HOLD'?openPositionForSymbol(state.symbol,state.signal.verdict==='BUY'?'LONG':'SHORT'):alert('Brak sygnału.');$('btnRunBacktest').onclick=runBacktest;$('btnTgTest').onclick=testTelegram;
$('multiBotSwitch').onclick=()=>{state.multiBotActive=!state.multiBotActive;$('multiBotSwitch').classList.toggle('on',state.multiBotActive);$('botStatusBadge').textContent=state.multiBotActive?'STATUS: AKTYWNY':'STATUS: WYŁĄCZONY';$('botStatusBadge').className=state.multiBotActive?'bull':'bear';logBot(state.multiBotActive?'Uruchomiono auto-tradera.':'Zatrzymano auto-tradera.');if(state.multiBotActive)runMultiCoinAutoTrader();};
$('autoToggle').onclick=()=>{state.autoRefresh=!state.autoRefresh;$('autoSwitch').classList.toggle('on',state.autoRefresh);schedule();};
setInterval(()=>$('clock').textContent=new Date().toLocaleTimeString('pl-PL'),1000);window.addEventListener('resize',()=>{clearTimeout(window.__rp);window.__rp=setTimeout(loadAll,250);});
loadAll();schedule();startBookTickerWS();
