const socket = io();

const menu = document.getElementById("menu");
const game = document.getElementById("game");
const status = document.getElementById("status");
const roomCode = document.getElementById("roomCode");
const playerCount = document.getElementById("playerCount");

const setup = document.getElementById("setup");
const setupStatus = document.getElementById("setupStatus");
const shipList = document.getElementById("shipList");
const ownBoard = document.getElementById("ownBoard");
const readyButton = document.getElementById("readyButton");

const battle = document.getElementById("battle");
const battleStatus = document.getElementById("battleStatus");
const battleOwnBoard = document.getElementById("battleOwnBoard");
const enemyBoard = document.getElementById("enemyBoard");
const rematchButton = document.getElementById("rematchButton");

let currentRoom = null;
let selectedPlacedShip = null;
let selectedShip = null;
let vertical = false;
let placedShips = [];
let availableShips = [4, 3, 3, 2, 2, 2, 1, 1, 1, 1];

let drag = null;
let preview = null;

let myTurn = false;
let gameFinished = false;
let enemyShots = new Map();
let incomingShots = new Map();
let hits = 0;
let misses = 0;

const battleStats = document.getElementById("battleStats");

function updateBattleStats() {
    const total = hits + misses;
    const accuracy = total > 0 ? Math.round((hits / total) * 100) : 0;

    battleStats.textContent =
        `Попадания: ${hits} | Промахи: ${misses} | Точность: ${accuracy}%`;
}

function showRoom(code) {
    currentRoom = code;
    menu.hidden = true;
    game.hidden = false;
    roomCode.textContent = code;
    history.replaceState(null, "", "?room=" + code);
}

function createRoom() {
    socket.emit("create-room", (response) => {
        if (!response.success) {
            alert("Не удалось создать комнату");
            return;
        }

        showRoom(response.roomId);
        status.textContent = "Ожидание второго игрока...";
    });
}

function joinRoom(code) {
    socket.emit("join-room", code, (response) => {
        if (!response.success) {
            alert(response.message);
            return;
        }

        showRoom(response.roomId);
    });
}

document.getElementById("createRoom").addEventListener("click", createRoom);

document.getElementById("playBot").addEventListener("click", () => {
    socket.emit("create-bot-room", (response) => {
        if (!response.success) {
            alert("Не удалось создать игру с ботом");
            return;
        }

        showRoom(response.roomId);
        playerCount.textContent = "Игроков: 1/1";
        status.textContent = "Игра с ботом. Расставьте корабли.";

        setup.hidden = false;
        renderBoard();
        renderShips();
    });
});

document.getElementById("joinRoom").addEventListener("click", () => {
    const code = prompt("Введите код комнаты");

    if (code) {
        joinRoom(code);
    }
});

document.getElementById("copyLink").addEventListener("click", async () => {
    const link = window.location.origin + "?room=" + currentRoom;

    try {
        await navigator.clipboard.writeText(link);
        status.textContent = "Ссылка скопирована!";
    } catch {
        prompt("Скопируйте ссылку:", link);
    }
});

socket.on("room-update", (data) => {
    playerCount.textContent = `Игроков: ${data.players}/2`;

    if (data.players === 2) {
        status.textContent = "Противник подключился!";
        setup.hidden = false;
        renderBoard();
        renderShips();
    } else {
        status.textContent = "Ожидание второго игрока...";
    }
});

socket.on("player-left", () => {
    status.textContent = "Противник отключился";
    battleStatus.textContent = "Противник покинул игру";
    myTurn = false;
    renderBattleBoards();
});

function isShipVertical(ship) {
    return ship.cells.length > 1 &&
        Math.floor(ship.cells[0] / 10) !== Math.floor(ship.cells[1] / 10);
}

function getCells(anchor, size, direction, offset, ignoreIndex = -1) {
    const anchorRow = Math.floor(anchor / 10);
    const anchorCol = anchor % 10;

    const startRow = anchorRow - (direction ? offset : 0);
    const startCol = anchorCol - (direction ? 0 : offset);

    const cells = [];

    for (let i = 0; i < size; i++) {
        const row = startRow + (direction ? i : 0);
        const col = startCol + (direction ? 0 : i);

        if (row < 0 || row >= 10 || col < 0 || col >= 10) {
            return null;
        }

        cells.push(row * 10 + col);
    }

    const occupied = new Set();

    placedShips.forEach((ship, index) => {
        if (index !== ignoreIndex) {
            ship.cells.forEach(cell => occupied.add(cell));
        }
    });

    for (const index of cells) {
        const row = Math.floor(index / 10);
        const col = index % 10;

        for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
                const nr = row + dr;
                const nc = col + dc;

                if (nr < 0 || nr >= 10 || nc < 0 || nc >= 10) {
                    continue;
                }

                if (occupied.has(nr * 10 + nc)) {
                    return null;
                }
            }
        }
    }

    return cells;
}

function canPlace(start, size, direction, ignoreIndex = -1) {
    return getCells(start, size, direction, 0, ignoreIndex);
}

function renderBoard() {
    ownBoard.innerHTML = "";

    const occupied = new Map();

    placedShips.forEach((ship, index) => {
        ship.cells.forEach(cell => {
            occupied.set(cell, index);
        });
    });

    const previewCells = preview ? preview.cells : [];
    const previewSet = new Set(previewCells);

    for (let i = 0; i < 100; i++) {
        const cell = document.createElement("button");
        cell.className = "cell";
        cell.dataset.index = i;
        cell.type = "button";

        if (occupied.has(i)) {
            const shipIndex = occupied.get(i);

            if (!drag || drag.shipIndex !== shipIndex) {
                cell.classList.add("ship");

                if (shipIndex === selectedPlacedShip) {
                    cell.classList.add("selected");
                }
            }
        }

        if (previewSet.has(i)) {
            cell.classList.add("ghost");

            if (!preview.valid) {
                cell.classList.add("ghost-invalid");
            }
        }

        ownBoard.appendChild(cell);
    }
}

function renderShips() {
    shipList.innerHTML = "";

    const sizes = [...new Set(availableShips)];

    sizes.forEach(size => {
        const count = availableShips.filter(s => s === size).length;

        const button = document.createElement("button");
        button.className = "ship-option";
        button.textContent = `${size} клетки (${count})`;

        if (selectedShip === size) {
            button.classList.add("selected");
        }

        button.addEventListener("click", () => {
            selectedShip = size;
            selectedPlacedShip = null;
            renderBoard();
            renderShips();
            setupStatus.textContent = "Выберите клетку для размещения корабля";
        });

        shipList.appendChild(button);
    });

    if (availableShips.length === 0) {
        selectedShip = null;
        setupStatus.textContent = "Все корабли расставлены!";
    } else if (selectedShip === null || !availableShips.includes(selectedShip)) {
        setupStatus.textContent = "Выберите корабль";
    }

    readyButton.disabled = availableShips.length !== 0;
}

function placeShip(anchor) {
    if (selectedShip === null) {
        return;
    }

    const offset = Math.floor((selectedShip - 1) / 2);
    const cells = getCells(anchor, selectedShip, vertical, offset);

    if (!cells) {
        setupStatus.textContent = "Здесь недостаточно свободного места";
        return;
    }

    placedShips.push({
        size: selectedShip,
        cells
    });

    availableShips.splice(availableShips.indexOf(selectedShip), 1);

    selectedShip = null;
    selectedPlacedShip = null;

    renderBoard();
    renderShips();

    if (availableShips.length > 0) {
        setupStatus.textContent = "Выберите следующий корабль";
    }
}

function moveShip(anchor, offset) {
    if (selectedPlacedShip === null) {
        return false;
    }

    const ship = placedShips[selectedPlacedShip];

    if (!ship) {
        selectedPlacedShip = null;
        return false;
    }

    const cells = getCells(
        anchor,
        ship.size,
        isShipVertical(ship),
        offset,
        selectedPlacedShip
    );

    if (!cells) {
        setupStatus.textContent = "Здесь недостаточно свободного места";
        return false;
    }

    ship.cells = cells;
    selectedPlacedShip = null;

    renderBoard();
    setupStatus.textContent = "Корабль перемещён";

    return true;
}

function getCellIndex(x, y) {
    const element = document.elementFromPoint(x, y);
    const cell = element ? element.closest(".cell") : null;

    if (!cell || !ownBoard.contains(cell)) {
        return null;
    }

    return Number(cell.dataset.index);
}

function updateDragPreview(index) {
    if (!drag || index === null) {
        preview = null;
        renderBoard();
        return;
    }

    const ship = placedShips[drag.shipIndex];

    if (!ship) {
        preview = null;
        return;
    }

    const cells = getCells(
        index,
        ship.size,
        isShipVertical(ship),
        drag.offset,
        drag.shipIndex
    );

    preview = {
        cells: cells || getVisualCells(index, ship.size, isShipVertical(ship), drag.offset),
        valid: cells !== null
    };

    renderBoard();
}

function getVisualCells(anchor, size, direction, offset) {
    const row = Math.floor(anchor / 10);
    const col = anchor % 10;

    const startRow = row - (direction ? offset : 0);
    const startCol = col - (direction ? 0 : offset);

    const cells = [];

    for (let i = 0; i < size; i++) {
        const r = startRow + (direction ? i : 0);
        const c = startCol + (direction ? 0 : i);

        if (r >= 0 && r < 10 && c >= 0 && c < 10) {
            cells.push(r * 10 + c);
        }
    }

    return cells;
}

function handleCellClick(index) {
    const shipIndex = placedShips.findIndex(ship => ship.cells.includes(index));

    if (shipIndex !== -1) {
        selectedPlacedShip = shipIndex;
        selectedShip = null;
        renderBoard();
        renderShips();
        setupStatus.textContent = "Выбран корабль. Нажмите на свободную клетку для перемещения или перетащите его.";
        return;
    }

    if (selectedPlacedShip !== null) {
        const ship = placedShips[selectedPlacedShip];
        const offset = Math.floor((ship.size - 1) / 2);
        moveShip(index, offset);
        return;
    }

    if (selectedShip !== null) {
        placeShip(index);
    }
}

ownBoard.addEventListener("pointerdown", (event) => {
    const cell = event.target.closest(".cell");

    if (!cell) {
        return;
    }

    event.preventDefault();

    const index = Number(cell.dataset.index);
    const shipIndex = placedShips.findIndex(ship => ship.cells.includes(index));

    drag = {
        pointerId: event.pointerId,
        shipIndex,
        startX: event.clientX,
        startY: event.clientY,
        offset: shipIndex !== -1
            ? placedShips[shipIndex].cells.indexOf(index)
            : 0,
        startIndex: index,
        moved: false
    };

    if (shipIndex !== -1) {
        selectedPlacedShip = shipIndex;
        selectedShip = null;
        ownBoard.setPointerCapture(event.pointerId);
    }
});

document.addEventListener("pointermove", (event) => {
    if (!drag || drag.pointerId !== event.pointerId) {
        return;
    }

    const distance = Math.hypot(
        event.clientX - drag.startX,
        event.clientY - drag.startY
    );

    if (drag.shipIndex === -1 || (!drag.moved && distance < 5)) {
        return;
    }

    drag.moved = true;

    const index = getCellIndex(event.clientX, event.clientY);
    updateDragPreview(index);
});

document.addEventListener("pointerup", (event) => {
    if (!drag || drag.pointerId !== event.pointerId) {
        return;
    }

    const currentDrag = drag;
    const index = getCellIndex(event.clientX, event.clientY);

    if (currentDrag.shipIndex !== -1 && currentDrag.moved) {
        if (index !== null) {
            const moved = moveShip(index, currentDrag.offset);

            if (!moved) {
                renderBoard();
            }
        } else {
            renderBoard();
            setupStatus.textContent = "Перемещение отменено";
        }
    } else if (!currentDrag.moved) {
        handleCellClick(currentDrag.startIndex);
    }

    drag = null;
    preview = null;
    renderBoard();
});

document.addEventListener("pointercancel", () => {
    if (!drag) {
        return;
    }

    drag = null;
    preview = null;
    renderBoard();
});

document.getElementById("rotateShip").addEventListener("click", () => {
    if (selectedPlacedShip !== null) {
        const ship = placedShips[selectedPlacedShip];
        const direction = !isShipVertical(ship);
        const centerOffset = Math.floor((ship.size - 1) / 2);
        const centerCell = ship.cells[centerOffset];

        const cells = getCells(
            centerCell,
            ship.size,
            direction,
            centerOffset,
            selectedPlacedShip
        );

        if (!cells) {
            setupStatus.textContent = "Недостаточно места для поворота";
            return;
        }

        ship.cells = cells;
        renderBoard();
        setupStatus.textContent = "Корабль повернут";
        return;
    }

    vertical = !vertical;

    setupStatus.textContent = vertical
        ? "Вертикальное направление размещения"
        : "Горизонтальное направление размещения";
});

document.getElementById("deleteShip").addEventListener("click", () => {
    if (selectedPlacedShip === null) {
        setupStatus.textContent = "Сначала выберите корабль";
        return;
    }

    const ship = placedShips[selectedPlacedShip];

    availableShips.push(ship.size);
    placedShips.splice(selectedPlacedShip, 1);

    selectedPlacedShip = null;
    selectedShip = ship.size;

    readyButton.disabled = true;

    renderBoard();
    renderShips();

    setupStatus.textContent = "Корабль удалён. Выберите место для размещения.";
});

document.getElementById("randomShips").addEventListener("click", () => {
    placedShips = [];
    availableShips = [4, 3, 3, 2, 2, 2, 1, 1, 1, 1];

    selectedShip = null;
    selectedPlacedShip = null;
    preview = null;

    const ships = [...availableShips].sort((a, b) => b - a);

    for (const size of ships) {
        let placed = false;
        let attempts = 0;

        while (!placed && attempts < 3000) {
            const start = Math.floor(Math.random() * 100);
            const direction = Math.random() < 0.5;
            const cells = canPlace(start, size, direction);

            if (cells) {
                placedShips.push({ size, cells });
                availableShips.splice(availableShips.indexOf(size), 1);
                placed = true;
            }

            attempts++;
        }

        if (!placed) {
            placedShips = [];
            availableShips = [4, 3, 3, 2, 2, 2, 1, 1, 1, 1];
            setupStatus.textContent = "Не удалось расставить корабли. Попробуйте ещё раз.";
            renderBoard();
            renderShips();
            return;
        }
    }

    renderBoard();
    renderShips();
    setupStatus.textContent = "Все корабли расставлены!";
});

readyButton.addEventListener("click", () => {
    if (availableShips.length !== 0) {
        return;
    }

    readyButton.disabled = true;
    readyButton.textContent = "Отправка...";
    setupStatus.textContent = "Отправляем расстановку на сервер...";

    const ships = placedShips.map(ship => ({
        size: ship.size,
        cells: [...ship.cells]
    }));

    socket.emit("submit-setup", ships, (response) => {
        if (!response.success) {
            readyButton.disabled = false;
            readyButton.textContent = "Готово";
            setupStatus.textContent = response.message;
            return;
        }

        readyButton.textContent = "Вы готовы";
        setupStatus.textContent = "Расстановка отправлена. Ожидание противника...";
    });
});

function renderBattleBoards() {
    battleOwnBoard.innerHTML = "";
    enemyBoard.innerHTML = "";

    const ownShips = new Set(
        placedShips.flatMap(ship => ship.cells)
    );

    for (let i = 0; i < 100; i++) {
        const ownCell = document.createElement("button");
        ownCell.type = "button";
        ownCell.className = "cell";

        if (ownShips.has(i)) {
            ownCell.classList.add("ship");
        }

        if (incomingShots.has(i)) {
    const result = incomingShots.get(i);

    if (result === "hit") {
        ownCell.classList.add("ship-hit");
    } else {
        ownCell.classList.add("miss");
    }
}

        battleOwnBoard.appendChild(ownCell);

        const enemyCell = document.createElement("button");
        enemyCell.type = "button";
        enemyCell.className = "cell";
        enemyCell.dataset.index = i;

        if (enemyShots.has(i)) {
            const result = enemyShots.get(i);

            if (result === "miss") {
                enemyCell.classList.add("miss");
            } else if (result === "hit") {
                enemyCell.classList.add("hit");
            } else if (result === "sunk") {
                enemyCell.classList.add("sunk");
            }
        } else if (myTurn && !gameFinished) {
            enemyCell.classList.add("target");
        }

        enemyBoard.appendChild(enemyCell);
    }
}

function shoot(cell) {
    if (!myTurn || gameFinished || enemyShots.has(cell)) {
        return;
    }

    myTurn = false;
    battleStatus.textContent = "Выстрел...";
    renderBattleBoards();

    socket.emit("shoot", cell, (response) => {
        if (!response.success) {
            battleStatus.textContent = response.message;
            return;
        }

        if (response.result === "miss") {
    misses++;
}

if (response.result === "hit" || response.result === "sunk") {
    hits++;
}

        if (response.result === "miss") {
            enemyShots.set(cell, "miss");
            battleStatus.textContent = "Промах! Ход противника.";
        }

        if (response.result === "hit") {
            enemyShots.set(cell, "hit");
            battleStatus.textContent = "Попадание! Ваш ход.";
        }

        if (response.result === "sunk") {
            response.sunkCells.forEach(sunkCell => {
                enemyShots.set(sunkCell, "sunk");
            });

            battleStatus.textContent = "Корабль противника потоплен! Ваш ход.";
        }

updateBattleStats();
        renderBattleBoards();
    });
}

enemyBoard.addEventListener("click", (event) => {
    const cell = event.target.closest(".cell");

    if (!cell) {
        return;
    }

    const index = Number(cell.dataset.index);
    shoot(index);
});

socket.on("setup-status", (data) => {
    setupStatus.textContent =
        `Готовы игроки: ${data.readyPlayers}/${data.totalPlayers}`;

    if (data.readyPlayers === 2) {
        setupStatus.textContent = "Оба игрока готовы! Начинаем игру...";
    }
});

socket.on("game-start", (data) => {
    setup.hidden = true;
    battle.hidden = false;

    enemyShots.clear();
    incomingShots.clear();
    hits = 0;
misses = 0;
updateBattleStats();
    gameFinished = false;
    myTurn = data.yourTurn;

    status.textContent = "Игра началась!";

    battleStatus.textContent = myTurn
        ? "Ваш ход! Выберите клетку противника."
        : "Ход противника. Ожидайте.";

    renderBattleBoards();
});

socket.on("incoming-shot", (data) => {
    console.log("Bot shot:", data.cell, data.result);
    incomingShots.set(data.cell, data.result);

    battleStatus.textContent = data.result === "hit"
        ? "Противник попал по вашему кораблю!"
        : "Противник промахнулся! Скоро ваш ход.";

    renderBattleBoards();
});

socket.on("turn-update", (data) => {
    myTurn = data.yourTurn;

    battleStatus.textContent = myTurn
        ? "Ваш ход! Выберите клетку противника."
        : "Ход противника. Ожидайте.";

    renderBattleBoards();
});

socket.on("game-over", (data) => {
    gameFinished = true;
    rematchButton.hidden = false;
rematchButton.disabled = false;
rematchButton.textContent = "Новая игра";
    myTurn = false;

const totalShots = hits + misses;
const accuracy = totalShots > 0
    ? Math.round((hits / totalShots) * 100)
    : 0;

battleStatus.textContent = data.won
    ? "ПОБЕДА! Вы уничтожили весь флот противника!"
    : "ПОРАЖЕНИЕ! Ваш флот уничтожен.";

status.textContent = data.won
    ? "Поздравляем с победой!"
    : "В этот раз победил противник.";

battleStats.textContent =
    `Итоговая статистика: попадания – ${hits}, промахи – ${misses}, точность – ${accuracy}%`;

    renderBattleBoards();
});

const params = new URLSearchParams(window.location.search);
const roomFromUrl = params.get("room");

if (roomFromUrl) {
    joinRoom(roomFromUrl);
}
rematchButton.addEventListener("click", () => {
    rematchButton.disabled = true;
    rematchButton.textContent = "Ожидание противника...";

    socket.emit("request-rematch", (response) => {
        if (!response.success) {
            rematchButton.disabled = false;
            rematchButton.textContent = "Новая игра";
            battleStatus.textContent = response.message;
        }
    });
});

socket.on("rematch-status", (data) => {
    battleStatus.textContent =
        `Повторную игру хотят начать: ${data.readyPlayers}/${data.totalPlayers}`;
});

socket.on("rematch-ready", () => {
    placedShips = [];
    availableShips = [4, 3, 3, 2, 2, 2, 1, 1, 1, 1];

    selectedShip = null;
    selectedPlacedShip = null;
    vertical = false;
    drag = null;
    preview = null;

    enemyShots.clear();
    incomingShots.clear();

    hits = 0;
misses = 0;
updateBattleStats();

    myTurn = false;
    gameFinished = false;

    battle.hidden = true;
    setup.hidden = false;

    readyButton.disabled = true;
    readyButton.textContent = "Готово";

    rematchButton.hidden = true;
    rematchButton.disabled = false;
    rematchButton.textContent = "Новая игра";

    setupStatus.textContent = "Выберите корабль";
    battleStatus.textContent = "Ожидание новой партии...";

    status.textContent = "Новая игра! Расставьте корабли.";

    renderBoard();
    renderShips();
});