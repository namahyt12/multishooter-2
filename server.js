// ===========================================
// server.js
// Node.js + Express + Socket.io game server
// ===========================================

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Serve all files inside the "public" folder to the browser
app.use(express.static('public'));

// ----------------- GAME SETTINGS -----------------
const MAX_PLAYERS = 5;
const MAP_WIDTH = 800;
const MAP_HEIGHT = 600;
const PLAYER_RADIUS = 20;
const PLAYER_SPEED = 4;
const MAX_HEALTH = 100;
const BULLET_SPEED = 10;
const BULLET_RADIUS = 5;
const BULLET_DAMAGE = 10;
const RESPAWN_TIME = 3000; // milliseconds

// Colors assigned to players in order of joining
const PLAYER_COLORS = ['#e74c3c', '#3498db', '#2ecc71', '#f1c40f', '#9b59b6'];

// ----------------- GAME STATE -----------------
let players = {};   // socket.id -> player object
let bullets = [];   // array of bullet objects
let bulletIdCounter = 0;

// Helper: get a random spawn position on the map
function getRandomSpawnPosition() {
  return {
    x: Math.random() * (MAP_WIDTH - PLAYER_RADIUS * 2) + PLAYER_RADIUS,
    y: Math.random() * (MAP_HEIGHT - PLAYER_RADIUS * 2) + PLAYER_RADIUS
  };
}

// Helper: create a fresh player object
function createPlayer(id, colorIndex) {
  const spawn = getRandomSpawnPosition();
  return {
    id: id,
    x: spawn.x,
    y: spawn.y,
    angle: 0,
    health: MAX_HEALTH,
    score: 0,
    color: PLAYER_COLORS[colorIndex],
    alive: true,
    keys: { w: false, a: false, s: false, d: false }
  };
}

// ----------------- SOCKET.IO CONNECTION -----------------
io.on('connection', (socket) => {
  const currentPlayerCount = Object.keys(players).length;

  // If the server is full, tell the player and disconnect them
  if (currentPlayerCount >= MAX_PLAYERS) {
    socket.emit('serverFull');
    socket.disconnect(true);
    return;
  }

  // Assign a color based on how many players are currently connected
  const colorIndex = currentPlayerCount % PLAYER_COLORS.length;
  players[socket.id] = createPlayer(socket.id, colorIndex);

  console.log(`Player connected: ${socket.id} (${currentPlayerCount + 1}/${MAX_PLAYERS})`);

  // Tell this player their own socket id and the map size
  socket.emit('init', {
    id: socket.id,
    mapWidth: MAP_WIDTH,
    mapHeight: MAP_HEIGHT,
    playerRadius: PLAYER_RADIUS,
    bulletRadius: BULLET_RADIUS,
    maxHealth: MAX_HEALTH
  });

  // ----------------- INPUT FROM CLIENT -----------------

  // Movement keys (WASD)
  socket.on('input', (data) => {
    const player = players[socket.id];
    if (!player) return;

    // data.keys = { w: bool, a: bool, s: bool, d: bool }
    if (data.keys) {
      player.keys = data.keys;
    }

    // data.angle = angle in radians for mouse aiming
    if (typeof data.angle === 'number') {
      player.angle = data.angle;
    }
  });

  // Shooting
  socket.on('shoot', () => {
    const player = players[socket.id];
    if (!player || !player.alive) return;

    // Create a bullet starting at the player's position,
    // travelling in the direction the player is aiming
    bullets.push({
      id: bulletIdCounter++,
      ownerId: socket.id,
      x: player.x + Math.cos(player.angle) * PLAYER_RADIUS,
      y: player.y + Math.sin(player.angle) * PLAYER_RADIUS,
      vx: Math.cos(player.angle) * BULLET_SPEED,
      vy: Math.sin(player.angle) * BULLET_SPEED
    });
  });

  // ----------------- DISCONNECT -----------------
  socket.on('disconnect', () => {
    console.log(`Player disconnected: ${socket.id}`);
    delete players[socket.id];
  });
});

// ----------------- GAME LOOP -----------------
// Runs about 60 times per second
const TICK_RATE = 1000 / 60;

setInterval(() => {
  updatePlayers();
  updateBullets();
  broadcastGameState();
}, TICK_RATE);

// Move players based on their current pressed keys
function updatePlayers() {
  for (const id in players) {
    const player = players[id];
    if (!player.alive) continue;

    let dx = 0;
    let dy = 0;

    if (player.keys.w) dy -= 1;
    if (player.keys.s) dy += 1;
    if (player.keys.a) dx -= 1;
    if (player.keys.d) dx += 1;

    // Normalize so diagonal movement isn't faster
    if (dx !== 0 || dy !== 0) {
      const length = Math.sqrt(dx * dx + dy * dy);
      dx = (dx / length) * PLAYER_SPEED;
      dy = (dy / length) * PLAYER_SPEED;
    }

    player.x += dx;
    player.y += dy;

    // Keep the player inside the map boundaries
    player.x = Math.max(PLAYER_RADIUS, Math.min(MAP_WIDTH - PLAYER_RADIUS, player.x));
    player.y = Math.max(PLAYER_RADIUS, Math.min(MAP_HEIGHT - PLAYER_RADIUS, player.y));
  }
}

// Move bullets, check collisions with players and walls
function updateBullets() {
  const remainingBullets = [];

  for (const bullet of bullets) {
    bullet.x += bullet.vx;
    bullet.y += bullet.vy;

    // Remove bullet if it goes outside the map
    if (
      bullet.x < 0 || bullet.x > MAP_WIDTH ||
      bullet.y < 0 || bullet.y > MAP_HEIGHT
    ) {
      continue; // don't keep this bullet
    }

    // Check collision with each player
    let hitSomeone = false;

    for (const id in players) {
      const player = players[id];

      // A bullet can't hit its own shooter or a dead player
      if (id === bullet.ownerId || !player.alive) continue;

      const distX = bullet.x - player.x;
      const distY = bullet.y - player.y;
      const distance = Math.sqrt(distX * distX + distY * distY);

      if (distance < PLAYER_RADIUS + BULLET_RADIUS) {
        // Hit! Apply damage
        player.health -= BULLET_DAMAGE;
        hitSomeone = true;

        if (player.health <= 0) {
          handlePlayerDeath(player, bullet.ownerId);
        }

        break; // bullet is destroyed, stop checking other players
      }
    }

    if (!hitSomeone) {
      remainingBullets.push(bullet);
    }
  }

  bullets = remainingBullets;
}

// Handle what happens when a player's health reaches 0
function handlePlayerDeath(player, killerId) {
  player.alive = false;
  player.health = 0;

  // Give the killer a point (if they still exist)
  const killer = players[killerId];
  if (killer) {
    killer.score += 1;
  }

  // Respawn the player after RESPAWN_TIME milliseconds
  setTimeout(() => {
    // Make sure the player hasn't disconnected in the meantime
    if (players[player.id]) {
      const spawn = getRandomSpawnPosition();
      players[player.id].x = spawn.x;
      players[player.id].y = spawn.y;
      players[player.id].health = MAX_HEALTH;
      players[player.id].alive = true;
    }
  }, RESPAWN_TIME);
}

// Send the current game state to all connected players
function broadcastGameState() {
  io.emit('gameState', {
    players: players,
    bullets: bullets
  });
}

// ----------------- START SERVER -----------------
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log("Server running on port", PORT);
});