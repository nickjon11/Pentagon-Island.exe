// v0.9.0: optional remote game host, supplied as ?server=https://HOST or saved locally.
const serverParam = new URLSearchParams(location.search).get('server');
// Explicit remote address only; do not reuse stale tunnel addresses.
const gameServer = (serverParam || '').replace(/\/$/, '');
const apiUrl = path => gameServer + path;
'use strict';
const $ = id => document.getElementById(id);
let socket = null, currentRoom = null, currentPlayer = null, playerToken = null;
let isSpectator = false;
let latestRoom = null, pingMs = null, pingSent = new Map(), pingCounter = 0;
const getHost = () => latestRoom && latestRoom.host === currentPlayer;
function showScreen(name) {
  const active = name !== 'home-screen';
  document.querySelector('.game-menu').classList.toggle('hidden', !active);
  document.querySelector('.multiplayer-menu').classList.remove('hidden');
  if (!active) { $('game-dropdown').classList.add('hidden'); $('multiplayer-dropdown').classList.add('hidden'); }
  ['home-screen','lobby-screen','game-screen'].forEach(id => $(id).classList.toggle('hidden', id !== name));
}
function showLobby(code, player, token, spectator=false) {
  isSpectator = spectator;
  currentRoom = code; currentPlayer = player; playerToken = token;
  $('lobby-room-code').textContent = code;
  $('game-room-code').textContent = code;
  $('footer-room').textContent = '| ' + code;
  showScreen('lobby-screen'); showConnection('Connecting to multiplayer session...'); connectWebSocket();
}
function connectWebSocket() {
  if (socket) socket.close();
  const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${gameServer ? gameServer.replace(/^http/, "ws") : `${scheme}//${location.host}`}/ws/${encodeURIComponent(currentRoom)}?token=${encodeURIComponent(playerToken)}`);
  socket = ws;
  ws.onopen = () => { console.log('Connected to', currentRoom); $('connection-status').textContent='Synchronizing room...'; sendPing(); };
  ws.onmessage = event => {
    const data = JSON.parse(event.data);
    if (data.type === 'room_update') { updateRoom(data.room); hideConnection(); }
    if (data.type === 'session_ended' || data.type === 'kicked') { const kicked=data.type==='kicked'; returnHome(); showNotice(kicked?'REMOVED FROM ROOM':'SESSION ENDED',kicked?'The host has removed you from this session.':'The host has ended the session.'); }
    if (data.type === 'pong' && pingSent.has(data.id)) {
      pingMs = Math.round(performance.now() - pingSent.get(data.id));
      pingSent.delete(data.id); if (latestRoom) renderPlayers(latestRoom);
    }
  };
  ws.onclose = () => { if (socket !== ws) return; returnHome(); showNotice('CONNECTION LOST','The game server disconnected. If the original hosting application closed, the session cannot continue.'); };
  ws.onerror = error => { hideConnection(); console.error('WebSocket error', error); };
}
function sendPing() {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  const id = ++pingCounter;
  pingSent.set(id, performance.now());
  socket.send(JSON.stringify({type:'ping', id}));
  if (pingSent.size > 10) pingSent.clear();
}
setInterval(sendPing, 3000);
let inviteKey = '', inviteGeneration = 0;
function renderLobbyNetwork(room) {
  const mode=room.network_mode||'worldwide', world=mode==='worldwide';
  $('lobby-server-type').textContent=({offline:'Offline / AI',lan:'Local Wi-Fi / LAN',worldwide:'Worldwide'})[mode]||mode;
  $('lobby-code-label').textContent=world?'':'ROOM CODE: ';
  $('lobby-room-code').textContent=world?'MULTIPLAYER GAME':currentRoom;
  $('game-room-code').textContent=world?'MULTIPLAYER GAME':currentRoom;
  $('footer-room').textContent=world?'| Worldwide':'| '+currentRoom;
  $('lobby-share-hint').textContent=world?'Share the worldwide invitation with other players.':mode==='lan'?'Share the host address and room code.':'Enable multiplayer in Lobby Settings to connect other devices.';
  const key=world?currentRoom+'|'+playerToken:'';
  $('lobby-invite').classList.toggle('hidden',!world);
  if(key===inviteKey)return;
  inviteKey=key; const generation=++inviteGeneration;
  const field=$('lobby-invite-code'),copy=$('lobby-copy-invite'),status=$('lobby-invite-status');
  field.value='';copy.disabled=true;status.textContent='';
  if(!world)return;
  status.textContent='Retrieving invitation…';
  request(`/api/rooms/${currentRoom}/invitation`,{token:playerToken,mode:'worldwide'}).then(d=>{
    if(generation!==inviteGeneration)return;
    field.value=d.invitation;copy.disabled=!field.value;status.textContent='';
  }).catch(e=>{if(generation===inviteGeneration)status.textContent='Invitation unavailable: '+e.message;});
}
$('lobby-copy-invite').onclick=async()=>{
  const field=$('lobby-invite-code'); if(!field.value)return; field.select();
  try {await navigator.clipboard.writeText(field.value); $('lobby-invite-status').textContent='Copied!';}
  catch(e){$('lobby-invite-status').textContent=document.execCommand('copy')?'Copied!':'Press Ctrl+C or Cmd+C to copy.';}
};
function updateRoom(room) {
  latestRoom = room;
  renderLobbyNetwork(room);
  isSpectator = !!room.spectator;
  handlePrivateTrades(room);
  $('player-list').replaceChildren();
  room.players.forEach(player => {
    const entry = document.createElement('div'); entry.className = 'player-entry';
    const name = document.createElement('span'); name.textContent = '● ' + player; entry.append(name);
    if (player === room.host) { const label = document.createElement('span'); label.className='host-label'; label.textContent='[HOST]'; entry.append(label); }
    if ((room.ai_players || []).includes(player)) {
      const select = document.createElement('select');
      select.className = 'ai-difficulty-select';
      select.setAttribute('aria-label', `Difficulty for ${player}`);
      ['Easy','Normal','Hard','Aggressive'].forEach(level => {
        const option = document.createElement('option');
        option.value = level; option.textContent = level;
        select.append(option);
      });
      select.value = (room.ai_difficulties || {})[player] || 'Normal';
      select.disabled = room.started || currentPlayer !== room.host;
      select.onchange = () => perform(select, () => request(
        `/api/rooms/${currentRoom}/ai/difficulty`,
        {token:playerToken, player_name:player, difficulty:select.value}
      ));
      entry.append(select);
    }
    $('player-list').append(entry);
  });
  (room.spectators||[]).forEach(name=>{ const entry=document.createElement('div');entry.className='player-entry';entry.textContent='◉ '+name+' [SPECTATOR]';$('player-list').append(entry); });
  $('start-game').classList.toggle('hidden', currentPlayer !== room.host || room.started);
  $('game-end').classList.toggle('hidden', currentPlayer !== room.host);
  $('start-game').disabled = room.players.length < 2;
  $('lobby-add-ai').disabled = currentPlayer !== room.host || room.started || room.players.length >= 4;
  document.querySelector('.waiting-message').textContent = room.started ? '> GAME STARTED - LOADING BOARD...' : `> ${room.players.length} PLAYER(S) CONNECTED - WAITING...`;
  if (room.started) { showScreen('game-screen'); renderGame(room); }
  else { showScreen('lobby-screen'); }
}
const RESOURCE_LABELS = [['wood','🌲','Wood'],['brick','🧱','Brick'],
  ['wheat','🌾','Wheat'],['wool','🐑','Wool'],['ore','⛰️','Ore']];
function renderInventory(room) {
  const container = $('inventory');
  container.replaceChildren();
  const inventory = room.my_inventory || {};
  if (room.spectator) {
    $('inventory-total').textContent='Spectator view · Player inventories are private';
    return;
  }
  let total = 0;
  for (const [key, icon, name] of RESOURCE_LABELS) {
    const amount = Number(inventory[key] || 0); total += amount;
    const card = document.createElement('div'); card.className = 'inventory-card';
    const picture = document.createElement('span'); picture.textContent = icon;
    const label = document.createElement('small'); label.textContent = name;
    const number = document.createElement('strong'); number.textContent = amount;
    card.append(picture, label, number); container.append(card);
  }
  $('inventory-total').textContent = `Total cards: ${total} · Your cards are private`;
}
function renderPlayers(room) {
  const body = $('game-players'); body.replaceChildren();
  const seven = room.last_roll && room.last_roll.reduce((a,b)=>a+b,0) === 7;
  $('last-column-head').textContent = seven ? 'Cards' : 'Connection';
  room.players.forEach(player => {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    if (player === room.current_player) { const star = document.createElement('span'); star.className='star'; star.textContent='★ '; cell.append(star); }
    const color = document.createElement('span'); color.className='color-square '+room.colors[player]; cell.append(color);
    const name = document.createElement('span'); name.textContent=player+(player===room.host?' (HOST)':''); cell.append(name); row.append(cell);
    for (const val of [room.turns_taken[player], room.victory_points[player]]) { const td=document.createElement('td'); td.textContent=val; row.append(td); }
    const status=document.createElement('td');
    if (seven) status.textContent=room.resource_counts[player] + (room.resource_counts[player]>7?' ⚠':'');
    else { const dot=document.createElement('span'); dot.className=room.connected[player]?'online':'offline'; dot.textContent='● '; status.append(dot); status.append(document.createTextNode((room.ai_players||[]).includes(player)?'AI':room.connected[player]?(player===currentPlayer&&pingMs!==null?`${pingMs} ms`:'Online'):'Offline')); }
    row.append(status); body.append(row);
  });
}
function renderGame(room) {
  renderPlayers(room);
  renderInventory(room);
  renderTerrainBoard(room.board);
  renderRobber(room);
  renderBuildOverlay(room);
  $('current-player').textContent = room.current_player + (room.current_player===room.host?' (HOST)':'');
  $('turn-info').textContent = room.phase === 'setup' ? `Setup ${room.setup_index + 1}/ ${room.players.length * 2}` : `Turn ${room.turn_number}`;
  $('dice-result').textContent = room.last_roll ? room.last_roll.join(' + ') : '⚄ ⚄';
  const myTurn = !isSpectator && room.current_player === currentPlayer;
  $('roll-dice').disabled = room.phase === 'setup' || !myTurn || room.rolled;
  $('end-turn').disabled = room.phase === 'setup' || !myTurn || !room.rolled || room.robber_pending;
  $('longest-road').textContent = room.road_owner ? `${room.road_owner} (${room.road_lengths?.[room.road_owner] || 5} roads, +2 VP)` : 'Not awarded (5+ roads)';
  $('largest-army').textContent = room.army_owner ? `${room.army_owner} (${room.knights_played?.[room.army_owner] || 3} knights, +2 VP)` : 'Not awarded (3+ knights)';
  const canKnight = !isSpectator && room.phase === 'play' && myTurn && room.rolled && !room.robber_pending;
  $('buy-knight').disabled = !canKnight || !['wool','wheat','ore'].every(k => (room.my_inventory?.[k] || 0) >= 1);
  $('play-knight').disabled = !canKnight || room.knight_used || !(room.my_knights?.ready > 0);
  $('play-knight').title = `Ready knights: ${room.my_knights?.ready || 0}; newly recruited: ${room.my_knights?.new || 0}`;
  const log = $('game-log');
  const wasAtBottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 25;
  log.replaceChildren();
  room.log.forEach(item => { const line=document.createElement('div'); const time=document.createElement('time'); time.textContent='['+item.time+']'; line.append(time,document.createTextNode(item.message)); log.append(line); });
  if (wasAtBottom) log.scrollTop=log.scrollHeight;
}
async function request(path, body) {
  const response = await fetch(apiUrl(path), {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if (!response.ok) throw new Error(`Server returned ${response.status}`);
  const data=await response.json(); if (!data.success) throw new Error(data.error||'Request failed'); return data;
}
async function perform(button, fn) {
  button.disabled=true;
  try { await fn(); } catch (error) { showError(error.message); console.error(error); }
  finally { button.disabled=false; }
}
$('create-room').onclick=()=>perform($('create-room'),async()=>{
  const name=$('create-name').value.trim(); if (!name) { $('create-name').focus(); throw new Error('Please enter your player name before creating or joining a room.'); }
  const data=await request('/api/rooms',{player_name:name}); showLobby(data.room_code,data.player_name,data.token);
});
$('spectate-room').onclick=()=>perform($('spectate-room'),async()=>{
  const name=$('join-name').value.trim(),code=$('room-code').value.trim();
  if (!name||!code) { $(name?'room-code':'join-name').focus(); throw new Error(name?'Please enter a room code.':'Please enter your player name before creating or joining a room.'); }
  const data=await request(`/api/rooms/${encodeURIComponent(code)}/spectate`,{player_name:name});
  showLobby(data.room_code,data.player_name,data.token,true);
});
$('join-room').onclick=()=>perform($('join-room'),async()=>{
  const name=$('join-name').value.trim(),code=$('room-code').value.trim();
  if (!name||!code) { $(name?'room-code':'join-name').focus(); throw new Error(name?'Please enter a room code.':'Please enter your player name before creating or joining a room.'); }
  const data=await request(`/api/rooms/${encodeURIComponent(code)}/join`,{player_name:name}); showLobby(data.room_code,data.player_name,data.token);
});
$('start-game').onclick=()=>perform($('start-game'),async()=>{ showConnection('Generating island and starting game...'); try { await request(`/api/rooms/${currentRoom}/start`,{token:playerToken}); } catch(e) { hideConnection(); throw e; } });
$('roll-dice').onclick=()=>perform($('roll-dice'),()=>request(`/api/rooms/${currentRoom}/roll`,{token:playerToken}));
$('buy-knight').onclick=()=>perform($('buy-knight'),()=>request(`/api/rooms/${currentRoom}/knight/buy`,{token:playerToken}));
$('play-knight').onclick=()=>perform($('play-knight'),()=>request(`/api/rooms/${currentRoom}/knight/play`,{token:playerToken}));
$('end-turn').onclick=()=>{
  if ((latestRoom?.private_trades||[]).some(t=>t.status==='pending')) {
    return showNotice('UNABLE TO END TURN','You cannot end your turn while a trade is pending.');
  }
  return perform($('end-turn'),()=>request(`/api/rooms/${currentRoom}/end-turn`,{token:playerToken}));
};
document.querySelectorAll('[data-placeholder]').forEach(button=>button.onclick=()=>showNotice('COMING SOON',button.dataset.placeholder+' is coming in a future update.'));


// v0.3: per-browser display settings (no multiplayer state changes)
function applyTheme(theme) {
  const dark = theme === 'dark';
  document.body.classList.toggle('dark-theme', dark);
  localStorage.setItem('pentagon-theme', dark ? 'dark' : 'light');
}
applyTheme(localStorage.getItem('pentagon-theme') || 'dark');
const viewToggle = $('view-menu-toggle');
const viewDropdown = $('view-dropdown');
viewToggle.addEventListener('click', () => {
  const open = viewDropdown.classList.toggle('hidden') === false;
  viewToggle.setAttribute('aria-expanded', String(open));
});
$('theme-light').addEventListener('click', () => { applyTheme('light'); viewDropdown.classList.add('hidden'); viewToggle.setAttribute('aria-expanded', 'false'); });
$('theme-dark').addEventListener('click', () => { applyTheme('dark'); viewDropdown.classList.add('hidden'); viewToggle.setAttribute('aria-expanded', 'false'); });
document.addEventListener('click', event => {
  if (!event.target.closest('.view-menu')) { viewDropdown.classList.add('hidden'); viewToggle.setAttribute('aria-expanded', 'false'); }
});

// v0.5 construction overlay: coordinates refer to the existing 917 x 760 map.
// These are prototype clickable build sites, not yet the final resource/adjacency rules.
let V = [];
let E = [];
fetch(apiUrl('/api/board-geometry')).then(r=>r.json()).then(g=>{V=g.vertices;E=g.edges;if(latestRoom&&latestRoom.started)renderBuildOverlay(latestRoom);}).catch(console.error);
let buildMode = null;
const overlay = $('build-overlay');
const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key,value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
}
function renderBuildOverlay(room) {
  overlay.replaceChildren();
  if (!V.length || !E.length) return;
  const myTurn = !isSpectator && room.started && room.current_player === currentPlayer;
  const setup = room.phase === 'setup';
  // Setup advances automatically: settlement -> road -> next player.
  if (setup) buildMode = myTurn ? room.setup_step : null;
  if (!myTurn || (!setup && (!room.rolled || room.robber_pending))) buildMode = null;
  const valid = new Set(myTurn && buildMode ? (room.valid_builds?.[buildMode] || []) : []);
  for (let i=0;i<E.length;i++) {
    const [a,b] = E[i], [x1,y1]=V[a], [x2,y2]=V[b], owner=room.roads['e'+i];
    const selectable = buildMode==='road' && valid.has('e'+i);
    const line=svgEl('line',{x1,y1,x2,y2,'class':owner?'built-road':'build-edge'+(selectable?' available':'')});
    if(owner) line.setAttribute('stroke', room.colors[owner] || 'white');
    if(selectable) line.addEventListener('click',()=>placeBuild('road','e'+i));
    overlay.append(line);
  }
  for(let i=0;i<V.length;i++) {
    const [cx,cy]=V[i], owner=room.buildings['v'+i];
    const selectable = (buildMode==='settlement' || buildMode==='city') && valid.has('v'+i);
    const city = room.cities?.includes('v'+i);
    const circle=svgEl('circle',{cx,cy,r:city?16:owner?12:10,'class':owner?'built-settlement':'build-vertex'+(selectable?' available':'')});
    if(owner) circle.setAttribute('fill',room.colors[owner]||'white');
    if(city) circle.setAttribute('stroke-width','5');
    if(selectable) circle.addEventListener('click',()=>placeBuild(buildMode,'v'+i));
    overlay.append(circle);
  }
  $('build-road').disabled=!myTurn || setup || !room.rolled || !(room.valid_builds?.road?.length);
  $('build-settlement').disabled=!myTurn || setup || !room.rolled || !(room.valid_builds?.settlement?.length);
  $('build-city').disabled=!myTurn || setup || !room.rolled || !(room.valid_builds?.city?.length);
  $('build-road').classList.toggle('selected',buildMode==='road');
  $('build-settlement').classList.toggle('selected',buildMode==='settlement');
  $('build-city').classList.toggle('selected',buildMode==='city');
  $('build-hint').textContent = room.robber_pending
    ? (myTurn ? 'ROBBER: Click a highlighted tile to move the robber.' : `Waiting for ${room.current_player} to move the robber.`)
    : setup
    ? (myTurn ? `Setup: click a highlighted ${room.setup_step === 'road' ? 'edge' : 'intersection'} to place your ${room.setup_step}.` : `Setup: waiting for ${room.current_player}.`)
    : !myTurn ? `Waiting for ${room.current_player}'s turn.`
    : !room.rolled ? 'Roll the dice before building.'
    : buildMode ? `Click a highlighted ${buildMode==='road'?'edge':'intersection'} to build.`
    : 'Select Build Road or Settlement to show legal spots.';
}
async function placeBuild(kind, location) {
  try { await request(`/api/rooms/${currentRoom}/build`,{token:playerToken,kind,location}); }
  catch(error) { showError(error.message); }
}
for (const [id,kind] of [['build-road','road'],['build-settlement','settlement'],['build-city','city']]) {
  $(id).onclick=()=>{ if(!latestRoom || latestRoom.phase==='setup')return; buildMode=buildMode===kind?null:kind; renderBuildOverlay(latestRoom); };
}

// v0.6.1: original island base + 19 independently randomized hex textures.
// Board state is owned by the Python server, shared through WebSockets.
const BOARD_R=70;
const TEXTURES=['forest','wheat','pasture','hills','mountain','desert'];
const TERRAIN_TINT={forest:'#27623b',wheat:'#c49b26',pasture:'#5b963e',hills:'#b55d31',mountain:'#6d7682',desert:'#d3b67d'};
function hexCenter(tile) {
  const counts=[3,4,5,4,3];
  return [450+(tile.col-(counts[tile.row]-1)/2)*Math.sqrt(3)*BOARD_R,170+tile.row*1.5*BOARD_R];
}
function hexPoints(cx,cy) {
  return Array.from({length:6},(_,k)=>{const a=(-90+60*k)*Math.PI/180;return [cx+BOARD_R*Math.cos(a),cy+BOARD_R*Math.sin(a)];});
}
function renderTerrainBoard(board) {
  if(!board) return;
  const svg=$('terrain-board');
  if(svg.dataset.seed===String(board.seed))return;
  svg.dataset.seed=String(board.seed);
  svg.replaceChildren();
  const defs=svgEl('defs',{});
  for(const type of TEXTURES) {
    const pattern=svgEl('pattern',{id:'tile-'+type,patternUnits:'userSpaceOnUse',width:180,height:180});
    pattern.append(svgEl('image',{href:'/static/img/terrain-'+type+'.jpg',x:0,y:0,width:180,height:180,preserveAspectRatio:'xMidYMid slice'}));
    defs.append(pattern);
  }
  svg.append(defs);
  svg.append(svgEl('image',{href:'/static/img/island-base.png',x:0,y:0,width:900,height:781,preserveAspectRatio:'none'}));
  for(const tile of board.tiles) {
    const [cx,cy]=hexCenter(tile);
    const points=hexPoints(cx,cy).map(p=>p.join(',')).join(' ');
    // Individual hex shapes: background artwork remains independent.
    const tileGroup=svgEl('g',{'class':'hex-cell'});
    tileGroup.append(svgEl('polygon',{points,fill:TERRAIN_TINT[tile.terrain],opacity:.95}));
    // Image texture clipped exactly to each hexagon (no baked terrain layout).
    const clipId='hex-clip-'+tile.id;
    const clip=svgEl('clipPath',{id:clipId});clip.append(svgEl('polygon',{points}));defs.append(clip);
    tileGroup.append(svgEl('image',{href:'/static/img/terrain-'+tile.terrain+'.jpg',x:cx-BOARD_R*1.05,y:cy-BOARD_R,width:BOARD_R*2.1,height:BOARD_R*2,preserveAspectRatio:'xMidYMid slice','clip-path':'url(#'+clipId+')'}));
    tileGroup.append(svgEl('polygon',{points,'class':'hex-rim'}));
    if(tile.number!==null) {
      tileGroup.append(svgEl('circle',{cx,cy,r:21,'class':'tile-number'}));
      const label=svgEl('text',{x:cx,y:cy+1,'class':'tile-number-text'+([6,8].includes(tile.number)?' hot':'')});label.textContent=tile.number;tileGroup.append(label);
    } // Desert has no number token; robber is rendered separately by renderRobber().
    svg.append(tileGroup);
  }
  // Keep board.seed for synchronization; do not display it on the map.
}


// Server-authoritative robber marker and movement target highlights.
function renderRobber(room) {
  const board = $('terrain-board');
  const previous = board.querySelector('#robber-layer');
  if (previous) previous.remove();
  if (!room.board || !room.robber_tile) return;
  const layer = svgEl('g',{id:'robber-layer'});
  const canMove = room.robber_pending && !isSpectator && room.current_player === currentPlayer;
  for (const tile of room.board.tiles) {
    const [cx,cy] = hexCenter(tile);
    if (canMove && tile.id !== room.robber_tile) {
      const polygon = svgEl('polygon', {points:hexPoints(cx,cy).map(p=>p.join(',')).join(' '),
        fill:'#e8c45c','fill-opacity':'0.14',stroke:'#ffe18a','stroke-width':'4',
        'class':'robber-target'});
      polygon.style.cursor='pointer';
      polygon.addEventListener('click',()=>chooseRobberTile(room,tile.id));
      layer.append(polygon);
    }
    if (tile.id === room.robber_tile) {
      const marker=svgEl('g',{'pointer-events':'none'});
      marker.append(svgEl('circle',{cx:cx+32,cy:cy-30,r:17,fill:'#18151e',stroke:'#f8dc8d','stroke-width':3}));
      const label=svgEl('text',{x:cx+32,y:cy-24,'text-anchor':'middle',fill:'#ffffff','font-size':'20','font-weight':'bold'});
      label.textContent='♟';marker.append(label);layer.append(marker);
    }
  }
  board.append(layer);
}
async function chooseRobberTile(room,tileId) {
  const tile=room.board.tiles.find(t=>t.id===tileId);
  if(!tile) return;
  // The server makes the final decision about which victims are eligible.
  const vertices = room.robber_tile_vertices?.[tileId];
  // Victim selection is requested from the server if multiple opponents qualify.
  let victim=null;
  if (vertices) {
    const names=[...new Set(vertices.map(v=>room.buildings['v'+v]).filter(n=>n && n!==currentPlayer))];
    if(names.length>1) {
      const options=names.filter(n=>(room.resource_counts[n]||0)>0);
      if(options.length>1) {
        const chosen=prompt('Choose a player to rob: '+options.join(', '),options[0]);
        if(chosen===null) return;
        victim=chosen.trim();
      }
    }
  }
  try {await request(`/api/rooms/${currentRoom}/robber/move`,{token:playerToken,tile_id:tileId,victim});}
  catch(e) {showError(e.message);}
}

// v0.6.4: independent draggable Help windows; client-only, no game-state changes.
const helpTopics = {
  intro: {title:'How to Play', html:`<h2>Getting Started</h2><p>Pentagon Island is a multiplayer island strategy game. Build settlements and roads, collect resources, and earn victory points.</p><ol><li>Create a room and share its six-character code.</li><li>Once everyone joins, the host starts the game.</li><li>During setup, place a settlement and its connecting road. Each player does this twice in snake order.</li><li>During normal turns, roll the dice, collect resources, build, then end your turn.</li></ol><p>Only legal construction locations are highlighted for the active player.</p><h2>The Robber</h2><p>The robber starts on the desert. Rolling a 7 produces no resources. Every player holding more than 7 resource cards automatically discards half, rounded down, at random (8 cards means 4 discarded). The active player must move the robber to a different tile and select an eligible adjacent opponent to steal one random resource from, if available. The occupied tile produces nothing until the robber moves again.</p><h2>Knights</h2><p>After rolling and resolving the dice, buy a Knight for 1 wool, 1 wheat and 1 ore. A newly purchased Knight becomes usable on a later turn. Play at most one ready Knight per turn, after resolving the dice. Playing it requires moving the robber and allows the same theft, but does not trigger discards.</p><h2>Largest Army</h2><p>Play at least three Knights and have the highest number played to earn 2 victory points. An existing holder keeps the award on a tie; another player must exceed their count to take it. Buying Knights alone does not count.</p>`},
  building: {title:'Building Rules', html:`<h2>Construction</h2><p><b>Road:</b> 1 Wood + 1 Brick. Connect it to your own road or settlement. Opposing roads may meet at empty intersections, but enemy settlements block extension through their vertices.</p><p><b>Settlement:</b> 1 Wood + 1 Brick + 1 Wheat + 1 Wool. Must connect to your road after setup. No settlement may be placed on a vertex directly adjacent to another settlement or city, regardless of owner.</p><p><b>City:</b> 2 Wheat + 3 Ore. Upgrade one of your own settlements; cities produce double resources and are worth 2 VP total.</p><p>The first two settlements and their connecting roads are free during setup.</p>`},
  resources: {title:'Resources & Trading', html:`<h2>Resources</h2><p>Forest produces Wood; Hills produce Brick; Wheat fields produce Wheat; Pasture produces Wool; Mountains produce Ore. Desert produces nothing.</p><p>When a number is rolled, settlements touching tiles with that number collect 1 resource; cities collect 2. Your Inventory shows your private resource counts.</p><h3>Trading</h3><p><b>Coming soon:</b> player-to-player and bank/port trading are not yet available.</p>`},
  dice: {title:'Dice & Turns', html:`<h2>Taking a Turn</h2><ol><li>When your turn begins, roll two dice.</li><li>Matching terrain tiles produce resources for all eligible players.</li><li>Use your resources to build roads, settlements, or cities.</li><li>Choose End Turn to pass play to the next player.</li></ol><p>Rolling a 7 discards half the cards (rounded down) for players with more than 7, then the active player moves the robber and may steal one random card. The robber blocks production on its tile.</p>`},
  victory: {title:'Victory Points', html:`<h2>Victory Points</h2><p>Players begin with 0 VP before setup.</p><ul><li>Settlement: 1 VP</li><li>City: 2 VP total (replaces the settlement's 1 VP)</li><li>Longest Road: 2 VP when implemented and awarded</li><li>Largest Army: 2 VP when implemented and awarded</li></ul><p>The full victory condition and special-card awards are still being developed. Follow the on-screen score for currently implemented scoring.</p>`},
  controls: {title:'Controls', html:`<h2>Controls</h2><ul><li><b>Create Game:</b> enter a name to host a room.</li><li><b>Join Game:</b> enter your name and room code.</li><li><b>Roll Dice:</b> roll at the start of your normal turn.</li><li><b>Build Road / Settlement / City:</b> select the action, then click a highlighted legal position.</li><li><b>End Turn:</b> hand the turn to the next player.</li><li><b>View:</b> switch between light and dark themes.</li><li><b>Help:</b> open multiple draggable help windows.</li></ul><p>Drag a help window by its title bar. Use its close button to dismiss it.</p>`},
  about: {title:'About Pentagon Island', html:`<h2>PENTAGON ISLAND</h2><p>Multiplayer Strategy Game</p><p><strong>Jonathan Lachman's Project: 2026</strong></p><p>Version 1.0.0.6</p><p>A browser-based multiplayer strategy game inspired by Catan, featuring randomized islands, resource collection, and settlement building.</p>`}
};
const helpToggle = $('help-menu-toggle');
const helpDropdown = $('help-dropdown');
let helpTopZ = 500;
let helpWindowCount = 0;
helpToggle.addEventListener('click', event => {
  event.stopPropagation();
  const isOpen = helpDropdown.classList.toggle('hidden') === false;
  helpToggle.setAttribute('aria-expanded', String(isOpen));
  viewDropdown.classList.add('hidden'); viewToggle.setAttribute('aria-expanded','false');
});
document.querySelectorAll('[data-help]').forEach(button => button.addEventListener('click', () => {
  openHelpWindow(button.dataset.help);
  helpDropdown.classList.add('hidden'); helpToggle.setAttribute('aria-expanded','false');
}));
document.addEventListener('click', event => {
  if (!event.target.closest('.help-menu')) {
    helpDropdown.classList.add('hidden'); helpToggle.setAttribute('aria-expanded','false');
  }
});
function openHelpWindow(topicId) {
  const topic = helpTopics[topicId]; if (!topic) return;
  const layer = $('help-window-layer');
  const win = document.createElement('section');
  win.className = 'help-window'; win.setAttribute('role','dialog');
  win.setAttribute('aria-label',topic.title);
  win.style.zIndex = String(++helpTopZ);
  const offset = (helpWindowCount++ % 7) * 24;
  win.style.left = `${Math.max(8,Math.min(window.innerWidth-340,90+offset))}px`;
  win.style.top = `${Math.max(8,Math.min(window.innerHeight-200,100+offset))}px`;
  win.innerHTML = `<div class="help-titlebar"><strong>▣ ${topic.title.toUpperCase()}</strong><button type="button" class="help-close" aria-label="Close ${topic.title}">×</button></div><div class="help-content">${topic.html}</div><div class="help-status">PENTAGON ISLAND · HELP v1.0.0.6</div>`;
  layer.appendChild(win);
  win.querySelector('.help-close').addEventListener('click',()=>win.remove());
  win.addEventListener('pointerdown',()=>{win.style.zIndex=String(++helpTopZ);});
  const bar = win.querySelector('.help-titlebar');
  bar.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.target.closest('button')) return;
    event.preventDefault();
    const originX = event.clientX, originY = event.clientY;
    const startX = win.offsetLeft, startY = win.offsetTop;
    bar.setPointerCapture(event.pointerId);
    const move = e => {
      const maxX = Math.max(0, window.innerWidth - Math.min(win.offsetWidth,80));
      const maxY = Math.max(0, window.innerHeight - 40);
      win.style.left = `${Math.max(0,Math.min(maxX,startX+e.clientX-originX))}px`;
      win.style.top = `${Math.max(0,Math.min(maxY,startY+e.clientY-originY))}px`;
    };
    const stop = () => {bar.removeEventListener('pointermove',move);bar.removeEventListener('pointerup',stop);bar.removeEventListener('pointercancel',stop);};
    bar.addEventListener('pointermove',move);bar.addEventListener('pointerup',stop);bar.addEventListener('pointercancel',stop);
  });
}

// v1.0.0.6 Game and Multiplayer menus. Server authorizes every state-changing action.
function returnHome() {
  if (socket) { const old=socket;socket=null;old.close(); }
  inviteKey='';inviteGeneration++;
  currentRoom=null;currentPlayer=null;playerToken=null;latestRoom=null;isSpectator=false;
  buildMode=null;pingMs=null;pingSent.clear();
  $('footer-room').textContent='';
  hideConnection();
  document.querySelectorAll('.help-window').forEach(w=>w.remove());
  $('game-end').classList.add('hidden');
  showScreen('home-screen');
}
function showNotice(title, message, afterClose) {
  return new Promise(resolve => {
    const layer=$('dialog-layer');
    $('confirm-title').textContent=title;
    $('confirm-message').textContent=message;
    const buttons=$('confirm-buttons'); buttons.replaceChildren();
    const ok=document.createElement('button'); ok.type='button'; ok.textContent='OK';
    ok.onclick=()=>{layer.classList.add('hidden'); if(afterClose)afterClose(); resolve();};
    buttons.append(ok); layer.classList.remove('hidden'); ok.focus();
  });
}
function showNoticeTimed(title, message, durationMs) {
  const layer = $('dialog-layer');
  showNotice(title, message);
  const titleNode = $('confirm-title');
  setTimeout(() => {
    if (!layer.classList.contains('hidden') && titleNode.textContent === title &&
        $('confirm-message').textContent === message) {
      layer.classList.add('hidden');
    }
  }, durationMs);
}
function showError(message) {
  const msg=String(message||'An unexpected error occurred.');
  let title='ACTION FAILED';
  if(/name required|enter your player name|enter your name/i.test(msg))title='PLAYER NAME REQUIRED';
  else if(/room code/i.test(msg))title='ROOM CODE REQUIRED';
  else if(/spectat/i.test(msg))title='SPECTATOR ERROR';
  else if(/host|permission|unauthorized|forbidden/i.test(msg))title='PERMISSION DENIED';
  else if(/room|join|full|already taken|started/i.test(msg))title='UNABLE TO JOIN ROOM';
  else if(/network|fetch|server|connect/i.test(msg))title='CONNECTION ERROR';
  return showNotice(title,msg);
}
function showConfirm(title,message,choices) {
  return new Promise(resolve=>{
    const layer=$('dialog-layer');
    $('confirm-title').textContent=title;
    $('confirm-message').textContent=message;
    const buttons=$('confirm-buttons');buttons.replaceChildren();
    for (const [label,value] of choices) {
      const b=document.createElement('button');b.type='button';b.textContent=label;
      b.addEventListener('click',()=>{layer.classList.add('hidden');resolve(value);});
      buttons.append(b);
    }
    layer.classList.remove('hidden');
  });
}
async function leaveGame() {
  if (!currentRoom) {returnHome();return;}
  const warning = latestRoom?.started
    ? "Are you sure you want to leave? You can return as a spectator, but you won't be able to rejoin as a player until the next match."
    : "Return to the main menu?";
  if (getHost() && latestRoom?.started) {
    const choice=await showConfirm('RETURN TO MENU?',warning,[['CANCEL','cancel'],['LEAVE GAME','leave'],['END SESSION','end']]);
    if (choice==='end') { await endSession(); return; }
    if (choice!=='leave') return;
  } else {
    const answer=await showConfirm('RETURN TO MENU?',warning,[['CANCEL',false],['LEAVE GAME',true]]);
    if (!answer) return;
  }
  try {await request(`/api/rooms/${currentRoom}/leave`,{token:playerToken});returnHome();}
  catch(e){showError(e.message);}
}
async function endSession() {
  if (!getHost()) return showNotice('PERMISSION DENIED','Only the host can end the session.');
  const yes=await showConfirm('END SESSION','Are you sure? All players and spectators will return to the main menu.',[['No',false],['Yes',true]]);
  if (!yes) return;
  try {await request(`/api/rooms/${currentRoom}/end-session`,{token:playerToken});returnHome();}
  catch(e){showError(e.message);}
}
function setupDropdown(toggleId,menuId,containerClass) {
  const toggle=$(toggleId),menu=$(menuId);
  toggle.addEventListener('click',e=>{
    e.stopPropagation();
    document.querySelectorAll('.view-dropdown,.help-dropdown').forEach(d=>{if(d!==menu)d.classList.add('hidden');});
    menu.classList.toggle('hidden');
  });
  document.addEventListener('click',e=>{if(!e.target.closest('.'+containerClass))menu.classList.add('hidden');});
}
setupDropdown('game-menu-toggle','game-dropdown','game-menu');
setupDropdown('multiplayer-menu-toggle','multiplayer-dropdown','multiplayer-menu');
$('game-leave').onclick=()=>{$('game-dropdown').classList.add('hidden');leaveGame();};
$('game-end').classList.add('hidden');
$('game-end').onclick=()=>{$('game-dropdown').classList.add('hidden');endSession();};
$('app-close').onclick=()=>leaveGame();
function openLobbySettings() {
  if(!latestRoom||!currentRoom)return showNotice('NO ACTIVE ROOM','You must create or join a room before using this feature.');
  const host=getHost();
  const room=latestRoom;
  const win=document.createElement('section');win.className='help-window';win.setAttribute('role','dialog');
  win.style.zIndex=String(++helpTopZ);win.style.left='min(110px, 8vw)';win.style.top='min(120px, 8vh)';
  win.innerHTML='<div class="help-titlebar"><strong>▣ MULTIPLAYER — LOBBY SETTINGS</strong><button class="help-close" type="button">×</button></div><div class="help-content lobby-settings-content"></div><div class="help-status">PENTAGON ISLAND · v1.0.0.6</div>';
  const content=win.querySelector('.help-content');
  const heading=document.createElement('h2');heading.textContent=room.network_mode==='worldwide'?'MULTIPLAYER GAME':'ROOM '+currentRoom;content.append(heading);
  const status=document.createElement('p');status.textContent=host?'Host controls enabled':'Read-only settings';content.append(status);
  const net=document.createElement('div'); content.append(net);
  net.innerHTML='<h3>Network connection</h3><select aria-label="Network mode"><option value="offline">Offline / AI</option><option value="lan">Local Wi-Fi / LAN</option><option value="worldwide">Worldwide multiplayer</option></select><button type="button">Apply network mode</button><p></p>';
  const mode=net.querySelector('select'), apply=net.querySelector('button'), info=net.querySelector('p');
  mode.value=room.network_mode||'worldwide';
  mode.disabled=apply.disabled=!host||room.started||!networkConfig.desktop;
  if(mode.value==='worldwide' && host && networkConfig.desktop){
    info.textContent='Retrieving worldwide invitation…';
    request(`/api/rooms/${currentRoom}/invitation`,{token:playerToken,mode:'worldwide'}).then(d=>{
      info.textContent='Share this worldwide invitation (not the six-character room code):';
      const field=document.createElement('input');field.readOnly=true;field.value=d.invitation;field.style.width='100%';net.append(field);
      const copy=document.createElement('button');copy.textContent='Copy Invitation Code';net.append(copy);
      copy.onclick=async()=>{field.select();try{await navigator.clipboard.writeText(field.value);copy.textContent='Copied!';}catch(e){if(document.execCommand('copy'))copy.textContent='Copied!';else info.textContent='Press Ctrl+C or Cmd+C to copy the selected invitation.';}};
    }).catch(e=>info.textContent=e.message);
  }
  if(mode.value==='lan') fetch('/api/lan-address').then(r=>r.json()).then(d=>info.textContent='Share '+d.address+' and room '+currentRoom);
  apply.onclick=()=>perform(apply,async()=>{
    await request(`/api/rooms/${currentRoom}/network`,{token:playerToken,mode:mode.value}); inviteKey=''; if(latestRoom)renderLobbyNetwork(latestRoom); win.remove(); openLobbySettings();
  });
  const players=document.createElement('h3');players.textContent='Players & Spectators';content.append(players);
  for(const name of [...room.players,...(room.spectators||[])]) {
    const row=document.createElement('div');row.className='settings-member';
    const label=document.createElement('span');label.textContent=name+(name===room.host?' [HOST]':(room.spectators||[]).includes(name)?' [SPECTATOR]':'');row.append(label);
    if(host && name!==room.host && !(room.ai_players||[]).includes(name)) {
      const kick=document.createElement('button');kick.type='button';kick.textContent='Kick';
      kick.onclick=async()=>{
        const yes=await showConfirm('KICK MEMBER',`Remove ${name} from the room?`,[['No',false],['Yes',true]]);
        if(!yes)return;
        try{await request(`/api/rooms/${currentRoom}/kick`,{token:playerToken,player_name:name});win.remove();}
        catch(e){showError(e.message);}
      };row.append(kick);
    }
    content.append(row);
  }
  const aiHeading=document.createElement('h3');aiHeading.textContent='AI Opponents · v0.6.9.1';content.append(aiHeading);
  const aiInfo=document.createElement('p');aiInfo.textContent='Easy AI · '+(room.ai_players||[]).length+' computer player(s). Maximum four players total. Add or remove AI before starting.';content.append(aiInfo);
  if(host && !room.started) {
    const add=document.createElement('button');add.type='button';add.textContent='+ Add AI Opponent';add.disabled=room.players.length>=4;
    add.onclick=async()=>{try{await request(`/api/rooms/${currentRoom}/ai/add`,{token:playerToken});win.remove();openLobbySettings();}catch(e){showError(e.message);}};
    content.append(add);
    for(const ai of room.ai_players||[]) {
      const remove=document.createElement('button');remove.type='button';remove.textContent='Remove '+ai;
      remove.onclick=async()=>{try{await request(`/api/rooms/${currentRoom}/ai/remove`,{token:playerToken,player_name:ai});win.remove();openLobbySettings();}catch(e){showError(e.message);}};
      content.append(remove);
    }
  }
  const board=document.createElement('h3');board.textContent='Board Settings';content.append(board);
  const reset=document.createElement('button');reset.textContent='Reset Board';reset.disabled=!host;
  reset.onclick=async()=>{
    const yes=await showConfirm('RESET BOARD','Reset the board and scores for everyone? Players and spectators stay connected.',[['No',false],['Yes',true]]);
    if(!yes)return;
    try{showConnection('Resetting and synchronizing island...');await request(`/api/rooms/${currentRoom}/reset`,{token:playerToken});win.remove();}catch(e){hideConnection();showError(e.message);}
  };content.append(reset);
  const expansion=document.createElement('p');expansion.textContent='5–6 Player Expansion: Coming later';content.append(expansion);
  $('help-window-layer').append(win);
  win.querySelector('.help-close').onclick=()=>win.remove();
  win.addEventListener('pointerdown',()=>win.style.zIndex=String(++helpTopZ));
  const bar=win.querySelector('.help-titlebar');
  bar.addEventListener('pointerdown',e=>{
    if(e.button!==0||e.target.closest('button'))return;
    const sx=e.clientX,sy=e.clientY,l=win.offsetLeft,t=win.offsetTop;
    bar.setPointerCapture(e.pointerId);
    const move=ev=>{win.style.left=Math.max(0,l+ev.clientX-sx)+'px';win.style.top=Math.max(0,t+ev.clientY-sy)+'px';};
    const stop=()=>{bar.removeEventListener('pointermove',move);bar.removeEventListener('pointerup',stop);bar.removeEventListener('pointercancel',stop);};
    bar.addEventListener('pointermove',move);bar.addEventListener('pointerup',stop);bar.addEventListener('pointercancel',stop);
  });
}
$('lobby-settings-open').onclick=()=>{$('multiplayer-dropdown').classList.add('hidden');openLobbySettings();};

// v0.6.7: Connection status uses the supplied animated globe asset.
function showConnection(message) {
  $('connection-status').textContent = message;
  $('connection-layer').classList.remove('hidden');
}
function hideConnection() { $('connection-layer').classList.add('hidden'); }

// v0.7.0: Server-validated private player-to-player trading.
const tradeQuantities = {offer:{},request:{}};
let lastTradeNotification = '';
let counteringTrade = null;
function handlePrivateTrades(room) {
  const pending = (room.private_trades||[]).find(t=>t.status==='pending' && t.recipient===currentPlayer);
  if (pending && lastTradeNotification !== pending.id + ':' + pending.sender + ':' + pending.recipient) {
    lastTradeNotification = pending.id + ':' + pending.sender + ':' + pending.recipient;
    const describe = hand => Object.entries(hand).filter(([,v])=>v>0).map(([k,v])=>`${v} ${k}`).join(', ');
    const message = `${pending.sender} offers: ${describe(pending.offer)}.\nThey request: ${describe(pending.request)}.`;
    (async()=>{
      const choices = pending.countered
        ? [['REJECT','reject'],['ACCEPT','accept']]
        : [['REJECT','reject'],['COUNTEROFFER','counter'],['ACCEPT','accept']];
      const decision = await showConfirm(pending.countered ? 'COUNTEROFFER' : 'PRIVATE TRADE',message,choices);
      if (decision === 'counter') {
        counteringTrade = pending.id;
        resetTrade();
        // Counteroffer quantities are from the countering player's perspective.
        $('trade-layer').classList.remove('hidden');
        return;
      }
      try { await request(`/api/rooms/${currentRoom}/trade/respond`,
        {token:playerToken,trade_id:pending.id,accept:decision==='accept'}); }
      catch(e) { showError(e.message); }
    })();
  }
}
function renderTradeRows(kind, holder) {
  holder.replaceChildren();
  for (const [key,icon,name] of RESOURCE_LABELS) {
    const line=document.createElement('div');line.className='trade-resource';
    const label=document.createElement('span');label.textContent=`${icon} ${name}`;
    const minus=document.createElement('button');minus.type='button';minus.textContent='−';
    const amount=document.createElement('output');amount.textContent=tradeQuantities[kind][key]||0;
    const plus=document.createElement('button');plus.type='button';plus.textContent='+';
    const update=()=>{
      const n=tradeQuantities[kind][key]||0;
      amount.textContent=n;minus.disabled=n===0;
      plus.disabled=n>=99 || (kind==='offer' && n>=Number(latestRoom?.my_inventory?.[key]||0));
    };
    minus.onclick=()=>{tradeQuantities[kind][key]--;update()};
    plus.onclick=()=>{tradeQuantities[kind][key]=(tradeQuantities[kind][key]||0)+1;update()};
    line.append(label,minus,amount,plus);holder.append(line);update();
  }
}
function openTradeWindow() {
  const room=latestRoom;
  if (!room?.started || room.phase==='setup' || room.current_player!==currentPlayer || !room.rolled || isSpectator) {
    showNotice('TRADING UNAVAILABLE','You can trade after rolling on your normal turn.');return;
  }
  const selector=$('trade-recipient');selector.replaceChildren();selector.disabled=false;
  room.players.filter(name=>name!==currentPlayer && !(room.departed||[]).includes(name)).forEach(name=>{
    const option=document.createElement('option');option.value=name;option.textContent=(room.ai_players||[]).includes(name)?`${name} (AI)`:name;selector.append(option);
  });
  if (!selector.options.length){showNotice('NO OPPONENTS','There are no available trade partners.');return;}
  resetTrade();$('trade-layer').classList.remove('hidden');
}
function resetTrade(){tradeQuantities.offer={};tradeQuantities.request={};renderTradeRows('offer',$('trade-offers'));renderTradeRows('request',$('trade-requests'));}
$('trade-open').onclick=openTradeWindow;
$('trade-close').onclick=()=>{
  $('trade-layer').classList.add('hidden');
  counteringTrade=null;
};
$('trade-reset').onclick=resetTrade;
$('trade-submit').onclick=()=>perform($('trade-submit'),async()=>{
  if (counteringTrade) {
    await request(`/api/rooms/${currentRoom}/trade/counter`,
      {token:playerToken,trade_id:counteringTrade,offer:tradeQuantities.offer,request:tradeQuantities.request});
    counteringTrade = null;
    $('trade-layer').classList.add('hidden');
    return;
  }
  const tradeResult = await request(`/api/rooms/${currentRoom}/trade/propose`,{token:playerToken,recipient:$('trade-recipient').value,offer:tradeQuantities.offer,request:tradeQuantities.request});
  const ai = (latestRoom?.ai_players || []).includes($('trade-recipient').value);
  $('trade-layer').classList.add('hidden');
  if (ai) {
    if (tradeResult.ai_outcome === 'accepted') showNoticeTimed('TRADE ACCEPTED','The AI accepted your trade.',2000);
    else if (tradeResult.ai_outcome === 'rejected') showNoticeTimed('TRADE REJECTED','The AI rejected your offer.',2000);
    // Counteroffers appear through the private trade response dialog.
  } else showNoticeTimed('TRADE SENT','Your proposal was delivered privately.',2000);
});

$('lobby-add-ai').onclick=()=>perform($('lobby-add-ai'),()=>request(`/api/rooms/${currentRoom}/ai/add`,{token:playerToken}));
$('lobby-manage').onclick=()=>openLobbySettings();


let networkConfig={desktop:false,public:false,online_url:''};
const networkReady=fetch('/api/network-config').then(r=>r.json()).then(d=>networkConfig=d);
let connectionPreference=null;
try { connectionPreference=JSON.parse(localStorage.getItem('pentagon-network')); } catch(e) {}
function connectionDialog(){
  return new Promise(resolve=>{
    const win=document.createElement('section');win.className='help-window network-dialog';win.style.zIndex=String(++helpTopZ);
    win.innerHTML='<div class="help-titlebar"><strong>▣ NETWORK CONNECTION</strong><button class="help-close">×</button></div><div class="help-content"><h2>Connect to a game</h2><label>Connection type</label><select><option value="worldwide">Worldwide multiplayer</option><option value="lan">Local Wi-Fi / LAN</option></select><div class="network-address"><label>Host network address</label><input placeholder="http://192.168.1.5:12345"></div><p class="network-hint"></p><label><input type="checkbox" checked> Remember preference</label><p><button class="connect">Connect</button> <button class="cancel">Cancel</button></p></div><div class="help-status">PENTAGON ISLAND · NETWORK v1.0.0.6</div>';
    const select=win.querySelector('select'), address=win.querySelector('.network-address input');
    select.value=connectionPreference?.mode||'worldwide';address.value=connectionPreference?.address||'';
    const update=()=>{win.querySelector('.network-address').hidden=select.value!=='lan';win.querySelector('.network-hint').textContent=select.value==='lan'?'Enter the address shared by your host.':'Paste the worldwide invitation code from your host.';};select.onchange=update;update();
    const finish=v=>{win.remove();resolve(v);};win.querySelector('.help-close').onclick=win.querySelector('.cancel').onclick=()=>finish(null);
    win.querySelector('.connect').onclick=()=>{const v={mode:select.value,address:address.value.trim()};connectionPreference=v;if(win.querySelector('[type=checkbox]').checked)localStorage.setItem('pentagon-network',JSON.stringify(v));else localStorage.removeItem('pentagon-network');finish(v);};
    $('help-window-layer').append(win);
  });
}
$('network-preferences').onclick=()=>connectionDialog();
let joiningFromRedirect=false;
async function joinNetwork(spectate){
  await networkReady;
  const name=$('join-name').value.trim();let code=$('room-code').value.trim();
  if(!name)throw new Error('Enter your player name.');
  if(networkConfig.desktop && !joiningFromRedirect && code.startsWith('PI1-')){
    try{const payload=code.slice(4);if(!/^[A-Za-z0-9_-]{1,160}$/.test(payload))throw new Error();const decoded=atob(payload.replace(/-/g,'+').replace(/_/g,'/'));const m=/^([A-Z0-9]{6}):([a-z0-9-]{1,63})$/.exec(decoded);if(!m)throw new Error();location.href='https://'+m[2]+'.trycloudflare.com/#'+new URLSearchParams({join:name,code:m[1],spectate:spectate?'1':'0'});return;}catch(e){throw new Error('Invalid worldwide invitation code.');}
  }
  if(! /^[A-Z0-9]{6}$/.test(code))throw new Error('Enter your name and the exact six-character room code.');
  if(networkConfig.desktop && !joiningFromRedirect){
    const pref=connectionPreference||await connectionDialog();if(!pref)return;
    let target=pref.address;
    if(pref.mode==='worldwide')throw new Error('Paste the longer PI1- worldwide invitation code, or choose Local Wi-Fi in Network Preferences.');
    if(!target)throw new Error('No worldwide server configured, or LAN address missing.');
    const u=new URL(target);if(u.username||u.password||u.search||u.hash||u.pathname!=='/'||(pref.mode==='worldwide'?u.protocol!=='https:':u.protocol!=='http:'))throw new Error('Invalid host address.');
    location.href=u.origin+'/#'+new URLSearchParams({join:name,code,spectate:spectate?'1':'0'});return;
  }
  const data=await request(`/api/rooms/${code}/${spectate?'spectate':'join'}`,{player_name:name});showLobby(data.room_code,data.player_name,data.token,spectate);
}
$('join-room').onclick=()=>perform($('join-room'),()=>joinNetwork(false));
$('spectate-room').onclick=()=>perform($('spectate-room'),()=>joinNetwork(true));
networkReady.then(async()=>{
  const args=new URLSearchParams(location.hash.slice(1));if(!args.has('join')&&!args.has('create'))return;
  history.replaceState(null,'',location.pathname+location.search);
  if(args.has('create')){$('create-name').value=args.get('create');$('create-room').click();}
  else {joiningFromRedirect=true;$('join-name').value=args.get('join');$('room-code').value=args.get('code');await perform($('join-room'),()=>joinNetwork(args.get('spectate')==='1'));joiningFromRedirect=false;}
}).catch(e=>showError(e.message));
