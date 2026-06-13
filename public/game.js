// ===========================================
// game.js
// Client-side game logic
// ===========================================

// ----------------- SETUP -----------------
const socket = io();

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

const healthBarFill = document.getElementById('healthBarFill');
const healthBarText = document.getElementById('healthBarText');
const scoreList = document.getElementById('scoreList');
const serverFullMessage = document.getElementById('serverFullMessage');
const gameContainer = document.getElementById('gameContainer');

// Will be filled in once the server sends the 'init' event
let myId = null;
let mapWidth = 800;
let mapHeight = 600;
let playerRadius = 20;
let bulletRadius = 5;
let maxHealth = 100;

// Latest game state received from the server
let players = {};
let bullets = [];

// Current input state
const keys = { w: false, a: false, s: false, d: false };
let mouseAngle = 0;

// ----------------- SOCKET EVENTS -----------------

// Server sends initial configuration when we connect
socket.on('init', (data) => {
  myId = data.id;
  mapWidth = data.mapWidth;
  mapHeight = data.mapHeight;
  playerRadius = data.playerRadius;
  bulletRadius = data.bulletRadius;
  maxHealth = data.maxHealth;
});

// Server sends the full game state many times per second
socket.on('gameState', (state) => {
  players = state.players;
  bullets = state.bullets;
});

// Server tells us the game is full (5/5 players already connected)
socket.on('serverFull', () => {
  serverFullMessage.classList.remove('hidden');
  gameContainer.querySelector('#gameCanvas').classList.add('hidden');
  healthBarFill.parentElement.classList.add('hidden');
  scoreList.parentElement.classList.add('hidden');
});

// ----------------- INPUT: KEYBOARD (WASD) -----------------

window.addEventListener('keydown', (e) => {
  switch (e.key.toLowerCase()) {
    case 'w': keys.w = true; break;
    case 'a': keys.a = true; break;
    case 's': keys.s = true; break;
    case 'd': keys.d = true; break;
  }
});

window.addEventListener('keyup', (e) => {
  switch (e.key.toLowerCase()) {
    case 'w': keys.w = false; break;
    case 'a': keys.a = false; break;
    case 's': keys.s = false; break;
    case 'd': keys.d = false; break;
  }
});

// ----------------- INPUT: MOUSE AIMING -----------------

canvas.addEventListener('mousemove', (e) => {
  const rect = canvas.getBoundingClientRect();
  const mouseX = e.clientX - rect.left;
  const mouseY = e.clientY - rect.top;

  const myPlayer = players[myId];
  if (myPlayer) {
    const dx = mouseX - myPlayer.x;
    const dy = mouseY - myPlayer.y;
    mouseAngle = Math.atan2(dy, dx);
  }
});

// ----------------- INPUT: SHOOTING (LEFT CLICK) -----------------

canvas.addEventListener('mousedown', (e) => {
  // 0 = left mouse button
  if (e.button === 0) {
    socket.emit('shoot');
  }
});

// ----------------- SEND INPUT TO SERVER -----------------
// Send the current keys + aim angle to the server ~60 times per second
setInterval(() => {
  socket.emit('input', {
    keys: keys,
    angle: mouseAngle
  });
}, 1000 / 60);

// ----------------- RENDERING -----------------

function drawBackground() {
  ctx.fillStyle = '#2c3e50';
  ctx.fillRect(0, 0, mapWidth, mapHeight);

  // Simple grid for visual reference
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.lineWidth = 1;
  const gridSize = 40;

  for (let x = 0; x <= mapWidth; x += gridSize) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, mapHeight);
    ctx.stroke();
  }

  for (let y = 0; y <= mapHeight; y += gridSize) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(mapWidth, y);
    ctx.stroke();
  }
}

function drawPlayers() {
  for (const id in players) {
    const player = players[id];

    // Don't draw dead players (they're respawning)
    if (!player.alive) continue;

    // Body
    ctx.beginPath();
    ctx.arc(player.x, player.y, playerRadius, 0, Math.PI * 2);
    ctx.fillStyle = player.color;
    ctx.fill();

    // Outline (highlight your own player with a white outline)
    ctx.lineWidth = id === myId ? 3 : 1;
    ctx.strokeStyle = id === myId ? '#ffffff' : '#000000';
    ctx.stroke();

    // Direction indicator (gun barrel)
    const gunLength = playerRadius + 12;
    const gunX = player.x + Math.cos(player.angle) * gunLength;
    const gunY = player.y + Math.sin(player.angle) * gunLength;

    ctx.beginPath();
    ctx.moveTo(player.x, player.y);
    ctx.lineTo(gunX, gunY);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Mini health bar above the player
    const barWidth = playerRadius * 2;
    const barHeight = 5;
    const barX = player.x - playerRadius;
    const barY = player.y - playerRadius - 12;
    const healthRatio = Math.max(0, player.health / maxHealth);

    ctx.fillStyle = '#444444';
    ctx.fillRect(barX, barY, barWidth, barHeight);

    ctx.fillStyle = healthRatio > 0.5 ? '#2ecc71' : healthRatio > 0.25 ? '#f1c40f' : '#e74c3c';
    ctx.fillRect(barX, barY, barWidth * healthRatio, barHeight);
  }
}

function drawBullets() {
  ctx.fillStyle = '#ffd700';

  for (const bullet of bullets) {
    ctx.beginPath();
    ctx.arc(bullet.x, bullet.y, bulletRadius, 0, Math.PI * 2);
    ctx.fill();
  }
}

function render() {
  drawBackground();
  drawBullets();
  drawPlayers();

  requestAnimationFrame(render);
}

requestAnimationFrame(render);

// ----------------- HEALTH BAR (OWN PLAYER) -----------------

function updateHealthBar() {
  const myPlayer = players[myId];
  if (!myPlayer) return;

  const healthRatio = Math.max(0, myPlayer.health / maxHealth);
  healthBarFill.style.width = `${healthRatio * 100}%`;
  healthBarText.textContent = `${Math.max(0, myPlayer.health)} / ${maxHealth}`;

  if (healthRatio > 0.5) {
    healthBarFill.style.backgroundColor = '#2ecc71'; // green
  } else if (healthRatio > 0.25) {
    healthBarFill.style.backgroundColor = '#f1c40f'; // yellow
  } else {
    healthBarFill.style.backgroundColor = '#e74c3c'; // red
  }
}

// ----------------- SCOREBOARD -----------------

function updateScoreboard() {
  // Convert players object into an array and sort by score (highest first)
  const playerList = Object.values(players).sort((a, b) => b.score - a.score);

  scoreList.innerHTML = '';

  playerList.forEach((player, index) => {
    const li = document.createElement('li');

    const colorBox = document.createElement('span');
    colorBox.className = 'scoreColorBox';
    colorBox.style.backgroundColor = player.color;

    const label = document.createElement('span');
    const name = player.id === myId ? 'You' : `Player ${index + 1}`;
    label.appendChild(colorBox);
    label.appendChild(document.createTextNode(name));

    const score = document.createElement('span');
    score.textContent = player.score;

    li.appendChild(label);
    li.appendChild(score);
    scoreList.appendChild(li);
  });
}

// ----------------- UI UPDATE LOOP -----------------
// Update the health bar and scoreboard a few times per second
setInterval(() => {
  updateHealthBar();
  updateScoreboard();
}, 1000 / 30);