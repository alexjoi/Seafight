
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const rooms = new Map();

const FLEET = [4, 3, 3, 2, 2, 2, 1, 1, 1, 1];

app.use(express.static("public"));

function validateShips(ships) {
    if (!Array.isArray(ships) || ships.length !== FLEET.length) {
        return false;
    }

    const sizes = ships.map(ship => ship.size).sort((a, b) => b - a);

    if (JSON.stringify(sizes) !== JSON.stringify(FLEET)) {
        return false;
    }

    const occupied = new Set();

    for (const ship of ships) {
        if (!Array.isArray(ship.cells) || ship.cells.length !== ship.size) {
            return false;
        }

        const cells = ship.cells;

        if (cells.some(cell =>
            !Number.isInteger(cell) || cell < 0 || cell >= 100
        )) {
            return false;
        }

        if (new Set(cells).size !== cells.length) {
            return false;
        }

        const rows = cells.map(cell => Math.floor(cell / 10));
        const cols = cells.map(cell => cell % 10);

        const sameRow = rows.every(row => row === rows[0]);
        const sameCol = cols.every(col => col === cols[0]);

        if (!sameRow && !sameCol) {
            return false;
        }

        const sorted = [...cells].sort((a, b) => a - b);

        for (let i = 1; i < sorted.length; i++) {
            if (sameRow && sorted[i] !== sorted[i - 1] + 1) {
                return false;
            }

            if (sameCol && sorted[i] !== sorted[i - 1] + 10) {
                return false;
            }
        }

        for (const cell of cells) {
            if (occupied.has(cell)) {
                return false;
            }

            occupied.add(cell);
        }
    }

    for (const ship of ships) {
        for (const cell of ship.cells) {
            const row = Math.floor(cell / 10);
            const col = cell % 10;

            for (let dr = -1; dr <= 1; dr++) {
                for (let dc = -1; dc <= 1; dc++) {
                    const nr = row + dr;
                    const nc = col + dc;

                    if (nr < 0 || nr >= 10 || nc < 0 || nc >= 10) {
                        continue;
                    }

                    const neighbor = nr * 10 + nc;

                    if (neighbor !== cell && occupied.has(neighbor)) {
                        if (!ship.cells.includes(neighbor)) {
                            return false;
                        }
                    }
                }
            }
        }
    }

    return true;
}

function findPlayerRoom(playerId) {
    for (const [roomId, room] of rooms) {
        if (room.players.includes(playerId)) {
            return { roomId, room };
        }
    }

    return null;
}

function generateRandomFleet() {
    while (true) {
        const ships = [];
        let failed = false;

        for (const size of FLEET) {
            let placed = false;

            for (let attempt = 0; attempt < 3000; attempt++) {
                const vertical = Math.random() < 0.5;
                const start = Math.floor(Math.random() * 100);
                const row = Math.floor(start / 10);
                const col = start % 10;

                const cells = [];

                for (let i = 0; i < size; i++) {
                    const r = row + (vertical ? i : 0);
                    const c = col + (vertical ? 0 : i);

                    if (r >= 10 || c >= 10) {
                        break;
                    }

                    cells.push(r * 10 + c);
                }

                if (cells.length !== size) {
                    continue;
                }

                const occupied = new Set(
                    ships.flatMap(ship => ship.cells)
                );

                let valid = true;

                for (const cell of cells) {
                    const r = Math.floor(cell / 10);
                    const c = cell % 10;

                    for (let dr = -1; dr <= 1; dr++) {
                        for (let dc = -1; dc <= 1; dc++) {
                            const nr = r + dr;
                            const nc = c + dc;

                            if (
                                nr >= 0 && nr < 10 &&
                                nc >= 0 && nc < 10 &&
                                occupied.has(nr * 10 + nc)
                            ) {
                                valid = false;
                            }
                        }
                    }
                }

                if (valid) {
                    ships.push({ size, cells });
                    placed = true;
                    break;
                }
            }

            if (!placed) {
                failed = true;
                break;
            }
        }

        if (!failed && validateShips(ships)) {
            return ships;
        }
    }
}

function getBotTarget(room) {
    while (room.botTargets.length > 0) {
        const cell = room.botTargets.shift();

        if (!room.botShots.has(cell)) {
            return cell;
        }
    }

    const available = [];

    for (let i = 0; i < 100; i++) {
        if (!room.botShots.has(i)) {
            available.push(i);
        }
    }

    return available[Math.floor(Math.random() * available.length)];
}

function botShoot(roomId, room) {
    if (!room.started || room.finished || room.turn !== "BOT") {
        return;
    }

    const playerId = room.players[0];
    const playerShips = room.setups.get(playerId).ships;
    const cell = getBotTarget(room);

    room.botShots.add(cell);

    const hitShip = playerShips.find(ship => ship.cells.includes(cell));
    let result = "miss";

    if (hitShip) {
        const sunk = hitShip.cells.every(shipCell =>
            room.botShots.has(shipCell)
        );

        result = sunk ? "sunk" : "hit";

        if (!sunk) {
            const row = Math.floor(cell / 10);
            const col = cell % 10;

            const neighbors = [
                row > 0 ? cell - 10 : -1,
                row < 9 ? cell + 10 : -1,
                col > 0 ? cell - 1 : -1,
                col < 9 ? cell + 1 : -1
            ];

            room.botTargets.push(
                ...neighbors.filter(
                    target => target !== -1 && !room.botShots.has(target)
                )
            );
        } else {
            room.botTargets = [];
        }
    }

    io.to(playerId).emit("incoming-shot", {
        cell,
        result: hitShip ? "hit" : "miss"
    });

    const allPlayerCells = playerShips.flatMap(ship => ship.cells);
    const botWon = allPlayerCells.every(shipCell =>
        room.botShots.has(shipCell)
    );

    if (botWon) {
        room.started = false;
        room.finished = true;

        io.to(playerId).emit("game-over", { won: false });
        return;
    }

    if (result === "miss") {
        room.turn = playerId;
    }

    io.to(playerId).emit("turn-update", {
        yourTurn: room.turn === playerId
    });

    if (room.turn === "BOT") {
        setTimeout(() => botShoot(roomId, room), 900);
    }
}

io.on("connection", (socket) => {
    console.log("Player connected:", socket.id);

    socket.on("create-bot-room", (callback) => {
    let roomId;

    do {
        roomId = crypto.randomBytes(3).toString("hex").toUpperCase();
    } while (rooms.has(roomId));

    rooms.set(roomId, {
        players: [socket.id],
        setups: new Map(),
        shots: new Map(),
        rematchRequests: new Set(),
        botShips: generateRandomFleet(),
        botShots: new Set(),
        botTargets: [],
        mode: "bot",
        started: false,
        finished: false,
        turn: null
    });

    socket.join(roomId);

    callback?.({ success: true, roomId });

    console.log("Bot game created:", roomId);
});

    socket.on("create-room", (callback) => {
        let roomId;

        do {
            roomId = crypto.randomBytes(3).toString("hex").toUpperCase();
        } while (rooms.has(roomId));

        rooms.set(roomId, {
            players: [socket.id],
            setups: new Map(),
            shots: new Map(),
            rematchRequests: new Set(),
            started: false,
            finished: false,
            turn: null
        });

        socket.join(roomId);

        callback?.({ success: true, roomId });

        console.log("Room created:", roomId);
    });

    socket.on("join-room", (roomId, callback) => {
        roomId = String(roomId).trim().toUpperCase();

        const room = rooms.get(roomId);

        if (!room) {
            callback?.({ success: false, message: "Комната не найдена" });
            return;
        }

        if (room.players.length >= 2) {
            callback?.({ success: false, message: "Комната уже заполнена" });
            return;
        }

        if (room.players.includes(socket.id)) {
            callback?.({ success: false, message: "Вы уже в комнате" });
            return;
        }

        room.players.push(socket.id);
        socket.join(roomId);

        io.to(roomId).emit("room-update", {
            players: room.players.length
        });

        callback?.({ success: true, roomId });

        console.log("Player joined room:", roomId);
    });

    socket.on("submit-setup", (ships, callback) => {
        const found = findPlayerRoom(socket.id);

        if (!found) {
            callback?.({ success: false, message: "Вы не находитесь в комнате" });
            return;
        }

        const { roomId, room } = found;

if (room.mode !== "bot" && room.players.length !== 2) {
    callback?.({ success: false, message: "Ожидание второго игрока" });
    return;
}

        if (room.started) {
            callback?.({ success: false, message: "Игра уже началась" });
            return;
        }

        if (!validateShips(ships)) {
            callback?.({ success: false, message: "Некорректная расстановка кораблей" });
            return;
        }

        room.setups.set(socket.id, {
            ships: ships.map(ship => ({
                size: ship.size,
                cells: [...ship.cells]
            }))
        });

        callback?.({ success: true });

        io.to(roomId).emit("setup-status", {
            readyPlayers: room.setups.size,
            totalPlayers: 2
        });

        if (
    (room.mode === "bot" && room.setups.size === 1) ||
    (room.mode !== "bot" && room.setups.size === 2)
) {
    room.started = true;
    room.finished = false;
    room.turn = socket.id;
    room.shots = new Map();

    for (const playerId of room.players) {
        room.shots.set(playerId, new Set());

        io.to(playerId).emit("game-start", {
            yourTurn: playerId === room.turn
        });
    }

    if (room.mode === "bot") {
        room.botShots.clear();
        room.botTargets = [];
    }

    console.log("Game started:", roomId);
}
    });

socket.on("shoot", (cell, callback) => {
    const found = findPlayerRoom(socket.id);

    if (!found) {
        callback?.({ success: false, message: "Вы не находитесь в комнате" });
        return;
    }

    const { roomId, room } = found;

    if (!room.started) {
        callback?.({ success: false, message: "Игра не началась" });
        return;
    }

    if (room.turn !== socket.id) {
        callback?.({ success: false, message: "Сейчас не ваш ход" });
        return;
    }

    if (!Number.isInteger(cell) || cell < 0 || cell >= 100) {
        callback?.({ success: false, message: "Некорректная клетка" });
        return;
    }

    const playerShots = room.shots.get(socket.id);

    if (playerShots.has(cell)) {
        callback?.({ success: false, message: "Вы уже стреляли сюда" });
        return;
    }

    playerShots.add(cell);

    const opponentId = room.mode === "bot"
        ? null
        : room.players.find(id => id !== socket.id);

    const opponentShips = room.mode === "bot"
        ? room.botShips
        : room.setups.get(opponentId).ships;

    const hitShip = opponentShips.find(ship => ship.cells.includes(cell));

    let result = "miss";
    let sunkCells = [];

    if (hitShip) {
        const sunk = hitShip.cells.every(shipCell =>
            playerShots.has(shipCell)
        );

        result = sunk ? "sunk" : "hit";

        if (sunk) {
            sunkCells = [...hitShip.cells];
        }
    }

    const allOpponentCells = opponentShips.flatMap(ship => ship.cells);
    const won = allOpponentCells.every(shipCell =>
        playerShots.has(shipCell)
    );

    callback?.({
        success: true,
        cell,
        result,
        sunkCells
    });

    if (room.mode !== "bot") {
        io.to(opponentId).emit("incoming-shot", {
            cell,
            result: hitShip ? "hit" : "miss"
        });
    }

    if (won) {
        room.started = false;
        room.finished = true;

        if (room.mode === "bot") {
            io.to(socket.id).emit("game-over", { won: true });
        } else {
            for (const playerId of room.players) {
                io.to(playerId).emit("game-over", {
                    won: playerId === socket.id
                });
            }
        }

        console.log("Game finished:", roomId);
        return;
    }

    if (result === "miss") {
        room.turn = room.mode === "bot" ? "BOT" : opponentId;
    }

    if (room.mode === "bot") {
        io.to(socket.id).emit("turn-update", {
            yourTurn: room.turn === socket.id
        });

        if (room.turn === "BOT") {
            setTimeout(() => botShoot(roomId, room), 900);
        }

        return;
    }

    for (const playerId of room.players) {
        io.to(playerId).emit("turn-update", {
            yourTurn: playerId === room.turn
        });
    }
});

    
socket.on("request-rematch", (callback) => {
    const found = findPlayerRoom(socket.id);

    if (!found) {
        callback?.({ success: false, message: "Комната не найдена" });
        return;
    }

    const { roomId, room } = found;

    if (!room.finished) {
        callback?.({ success: false, message: "Партия ещё не завершена" });
        return;
    }

    if (room.mode === "bot") {
        room.setups.clear();
        room.shots.clear();
        room.rematchRequests.clear();

        room.botShips = generateRandomFleet();
        room.botShots.clear();
        room.botTargets = [];

        room.started = false;
        room.finished = false;
        room.turn = null;

        callback?.({ success: true });

        io.to(roomId).emit("rematch-ready");

        console.log("Bot rematch started:", roomId);
        return;
    }

    room.rematchRequests.add(socket.id);

    callback?.({ success: true });

    io.to(roomId).emit("rematch-status", {
        readyPlayers: room.rematchRequests.size,
        totalPlayers: 2
    });

    if (room.rematchRequests.size === 2) {
        room.setups.clear();
        room.shots.clear();
        room.rematchRequests.clear();

        room.started = false;
        room.finished = false;
        room.turn = null;

        io.to(roomId).emit("rematch-ready");

        console.log("Rematch started:", roomId);
    }
});


    socket.on("disconnect", () => {
        for (const [roomId, room] of rooms) {
            if (!room.players.includes(socket.id)) {
                continue;
            }

            room.players = room.players.filter(id => id !== socket.id);
            room.setups.delete(socket.id);
            room.shots.delete(socket.id);
            room.rematchRequests.delete(socket.id);

            socket.to(roomId).emit("player-left");

            if (room.players.length === 0) {
                rooms.delete(roomId);
            } else {
                room.started = false;
                room.finished = false;
                room.turn = null;
                room.setups.clear();
                room.shots.clear();
                room.rematchRequests.clear();

                io.to(roomId).emit("room-update", {
                    players: room.players.length
                });
            }
        }

        console.log("Player disconnected:", socket.id);
    });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
