const STORAGE_KEY = "universal_heat_control_state_v1";

const state = {
  haUrl: "",
  haToken: "",
  rooms: [],
  selectedRoomId: null,
  logs: []
};

const scheduleTitles = {
  morning: "Утро 22°C",
  day: "День 20°C",
  night: "Ночь 18°C"
};

function tgApp() {
  return window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (typeof parsed.haUrl === "string") state.haUrl = parsed.haUrl;
    if (typeof parsed.haToken === "string") state.haToken = parsed.haToken;
    if (Array.isArray(parsed.rooms)) state.rooms = parsed.rooms;
    if (typeof parsed.selectedRoomId === "string" || parsed.selectedRoomId === null) state.selectedRoomId = parsed.selectedRoomId;
    if (Array.isArray(parsed.logs)) state.logs = parsed.logs;
  } catch (e) {
    console.warn("Не удалось загрузить сохранённое состояние", e);
  }
}

function addLog(text) {
  const now = new Date();
  const t = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")}`;
  state.logs.unshift({ time: t, text });
  state.logs = state.logs.slice(0, 20);
  saveState();
  renderLogs();
}

function genId() {
  return "room_" + Date.now() + "_" + Math.floor(Math.random() * 10000);
}

function currentRoom() {
  return state.rooms.find(r => r.id === state.selectedRoomId) || null;
}

function showError(elId, text) {
  const el = document.getElementById(elId);
  el.textContent = text;
  el.classList.remove("hidden");
}

function hideError(elId) {
  const el = document.getElementById(elId);
  el.classList.add("hidden");
  el.style.background = "";
  el.style.borderColor = "";
  el.style.color = "";
}

function validateHaUrl(value) {
  const trimmed = value.trim();
  if (!trimmed) return "Укажи URL Home Assistant.";
  if (!(trimmed.startsWith("http://") || trimmed.startsWith("https://"))) return "URL Home Assistant должен начинаться с http:// или https://";
  return "";
}

function validateToken(value) {
  if (!value.trim()) return "Укажи Long-Lived Access Token.";
  if (value.trim().length < 10) return "Токен выглядит слишком коротким.";
  return "";
}

function validateEntityId(value, optional = false) {
  const trimmed = value.trim();
  if (!trimmed && optional) return "";
  if (!trimmed) return "Укажи climate entity ID.";
  if (!trimmed.includes(".")) return "Entity ID должен выглядеть как climate.living_room";
  return "";
}

async function apiPost(path, payload) {
  const response = await fetch(path, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify(payload)
  });
  const data = await response.json();
  if (!data.ok) {
    throw new Error(data.detail || data.error || "Ошибка запроса");
  }
  return data;
}

async function testConnection() {
  hideError("setupError");
  const haUrl = document.getElementById("haUrl").value.trim();
  const haToken = document.getElementById("haToken").value.trim();

  const err = validateHaUrl(haUrl) || validateToken(haToken);
  if (err) {
    showError("setupError", err);
    return;
  }

  try {
    await apiPost("/api/ha/test", {ha_url: haUrl, ha_token: haToken});
    addLog("Проверка связи с Home Assistant выполнена успешно");
    showError("setupError", "Подключение успешно. API Home Assistant отвечает.");
    const box = document.getElementById("setupError");
    box.style.background = "rgba(68,226,129,.16)";
    box.style.borderColor = "rgba(68,226,129,.26)";
    box.style.color = "#e4ffef";
  } catch (e) {
    showError("setupError", e.message);
  }
}

function saveConnection() {
  hideError("setupError");
  const haUrl = document.getElementById("haUrl").value.trim();
  const haToken = document.getElementById("haToken").value.trim();

  const err = validateHaUrl(haUrl) || validateToken(haToken);
  if (err) {
    showError("setupError", err);
    return;
  }
  if (!state.rooms.length) {
    showError("setupError", "Добавь хотя бы одну комнату.");
    return;
  }

  state.haUrl = haUrl;
  state.haToken = haToken;
  saveState();
  addLog("Параметры Home Assistant сохранены");
  openDashboard();
  refreshCurrentRoom();
}

function addRoom() {
  hideError("roomError");

  const name = document.getElementById("roomName").value.trim();
  const climateEntity = document.getElementById("roomClimateEntity").value.trim();
  const humidityEntity = document.getElementById("roomHumidityEntity").value.trim();
  const batteryEntity = document.getElementById("roomBatteryEntity").value.trim();
  const signalEntity = document.getElementById("roomSignalEntity").value.trim();
  const valveEntity = document.getElementById("roomValveEntity").value.trim();

  if (name.length < 2) {
    showError("roomError", "Название комнаты слишком короткое.");
    return;
  }

  const err = validateEntityId(climateEntity)
    || validateEntityId(humidityEntity, true)
    || validateEntityId(batteryEntity, true)
    || validateEntityId(signalEntity, true)
    || validateEntityId(valveEntity, true);

  if (err) {
    showError("roomError", err);
    return;
  }

  const room = {
    id: genId(),
    name,
    climate_entity: climateEntity,
    humidity_entity: humidityEntity,
    battery_entity: batteryEntity,
    signal_entity: signalEntity,
    valve_entity: valveEntity,
    data: null
  };

  state.rooms.push(room);
  if (!state.selectedRoomId) state.selectedRoomId = room.id;
  saveState();
  addLog(`Добавлена комната: ${name}`);

  ["roomName", "roomClimateEntity", "roomHumidityEntity", "roomBatteryEntity", "roomSignalEntity", "roomValveEntity"]
    .forEach(id => document.getElementById(id).value = "");

  renderSetupRooms();
  renderRoomList();
}

function removeRoom(roomId) {
  const room = state.rooms.find(r => r.id === roomId);
  if (!room) return;

  state.rooms = state.rooms.filter(r => r.id !== roomId);
  if (state.selectedRoomId === roomId) {
    state.selectedRoomId = state.rooms.length ? state.rooms[0].id : null;
  }

  saveState();
  addLog(`Удалена комната: ${room.name}`);
  renderSetupRooms();
  renderRoomList();
  renderAll();
}

function selectRoom(roomId) {
  state.selectedRoomId = roomId;
  const room = currentRoom();
  saveState();
  if (room) addLog(`Выбрана зона управления: ${room.name}`);
  renderAll();
  refreshCurrentRoom();
}

function openDashboard() {
  document.getElementById("setup-screen").classList.add("hidden");
  document.getElementById("dashboard-screen").classList.remove("hidden");
  renderAll();
}

function openSetup() {
  document.getElementById("dashboard-screen").classList.add("hidden");
  document.getElementById("setup-screen").classList.remove("hidden");
  document.getElementById("haUrl").value = state.haUrl;
  document.getElementById("haToken").value = state.haToken;
  renderSetupRooms();
}

function renderSetupRooms() {
  const wrap = document.getElementById("setupRoomList");
  wrap.innerHTML = "";

  if (!state.rooms.length) {
    wrap.innerHTML = `<div class="log-item"><span class="log-time">—</span><span class="log-text">Комнаты ещё не добавлены</span></div>`;
    return;
  }

  state.rooms.forEach(room => {
    const card = document.createElement("div");
    card.className = "room-card-wrap";
    card.innerHTML = `
      <button class="room-btn">
        <span class="room-name">${room.name}</span>
        <span class="room-meta">Climate: ${room.climate_entity}</span>
        <span class="room-link">${room.humidity_entity || ""} ${room.battery_entity || ""}</span>
      </button>
    `;
    const del = document.createElement("button");
    del.className = "room-delete-btn";
    del.textContent = "Удалить";
    del.onclick = () => removeRoom(room.id);
    card.appendChild(del);
    wrap.appendChild(card);
  });
}

function renderRoomList() {
  const wrap = document.getElementById("roomList");
  wrap.innerHTML = "";

  if (!state.rooms.length) {
    wrap.innerHTML = `<div class="log-item"><span class="log-time">—</span><span class="log-text">Комнаты ещё не добавлены</span></div>`;
    return;
  }

  state.rooms.forEach(room => {
    const card = document.createElement("div");
    card.className = "room-card-wrap";

    const btn = document.createElement("button");
    btn.className = "room-btn" + (room.id === state.selectedRoomId ? " active" : "");
    const data = room.data || {};
    btn.innerHTML = `
      <span class="room-name">${room.name}</span>
      <span class="room-meta">${data.currentTemp ?? "—"}°C / цель ${data.targetTemp ?? "—"}°C · ${data.mode ?? "—"}</span>
      <span class="room-link">${room.climate_entity}</span>
    `;
    btn.onclick = () => selectRoom(room.id);

    const del = document.createElement("button");
    del.className = "room-delete-btn";
    del.textContent = "Удалить";
    del.onclick = () => removeRoom(room.id);

    card.appendChild(btn);
    card.appendChild(del);
    wrap.appendChild(card);
  });
}

function renderLogs() {
  const wrap = document.getElementById("logList");
  wrap.innerHTML = "";

  if (!state.logs.length) {
    wrap.innerHTML = `<div class="log-item"><span class="log-time">—</span><span class="log-text">Журнал пока пуст</span></div>`;
    return;
  }

  state.logs.forEach(item => {
    const el = document.createElement("div");
    el.className = "log-item";
    el.innerHTML = `<span class="log-time">${item.time}</span><span class="log-text">${item.text}</span>`;
    wrap.appendChild(el);
  });
}

function renderModeButtons() {
  const room = currentRoom();
  const active = room && room.data ? room.data.mode : "";
  document.querySelectorAll(".mode-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.mode === active);
  });
}

function renderPresetButtons() {
  const room = currentRoom();
  const target = room && room.data ? Math.round(Number(room.data.targetTemp || 0)) : null;
  document.querySelectorAll(".preset-btn").forEach(btn => {
    btn.classList.toggle("active", Number(btn.dataset.preset) === target);
  });
}

function renderTopPanel() {
  const room = currentRoom();
  document.getElementById("haUrlBox").textContent = state.haUrl || "—";
  const empty = document.getElementById("emptyRoomState");
  const main = document.getElementById("mainRoomPanel");

  if (!room) {
    document.getElementById("roomTitle").textContent = "Комната не выбрана";
    empty.classList.remove("hidden");
    main.classList.add("hidden");
    return;
  }

  empty.classList.add("hidden");
  main.classList.remove("hidden");

  const data = room.data || {};
  document.getElementById("roomTitle").textContent = room.name;
  document.getElementById("currentTemp").textContent = data.currentTemp != null ? `${data.currentTemp}°C` : "—";
  document.getElementById("targetTemp").textContent = data.targetTemp != null ? `${data.targetTemp}°C` : "—";
  document.getElementById("modeValue").textContent = data.mode || "—";
  document.getElementById("humidityValue").textContent = data.humidity != null ? `${data.humidity}` : "—";
  document.getElementById("batteryValue").textContent = data.battery != null ? `${data.battery}` : "—";

  const miscParts = [];
  if (data.signal != null) miscParts.push(`LQI ${data.signal}`);
  if (data.valve != null) miscParts.push(`Valve ${data.valve}`);
  document.getElementById("miscValue").textContent = miscParts.length ? miscParts.join(" / ") : "—";

  document.getElementById("statusChip").textContent = data.mode ? "Связь активна" : "Требуется обновление";
}

function renderAll() {
  renderSetupRooms();
  renderRoomList();
  renderLogs();
  renderModeButtons();
  renderPresetButtons();
  renderTopPanel();
}

async function refreshCurrentRoom() {
  const room = currentRoom();
  if (!room || !state.haUrl || !state.haToken) return;

  try {
    const response = await apiPost("/api/ha/room_state", {
      ha_url: state.haUrl,
      ha_token: state.haToken,
      room
    });
    room.data = response.room;
    saveState();
    renderAll();
  } catch (e) {
    addLog(`Ошибка обновления ${room.name}: ${e.message}`);
    renderAll();
  }
}

async function setTemperature(temp) {
  const room = currentRoom();
  if (!room) return;

  try {
    await apiPost("/api/ha/set_temperature", {
      ha_url: state.haUrl,
      ha_token: state.haToken,
      entity_id: room.climate_entity,
      temperature: temp,
      hvac_mode: room.data?.mode && room.data.mode !== "off" ? room.data.mode : undefined
    });
    addLog(`${room.name}: целевая температура установлена на ${temp.toFixed(1)}°C`);
    await refreshCurrentRoom();
  } catch (e) {
    addLog(`Ошибка установки температуры: ${e.message}`);
  }
}

async function setHvacMode(mode) {
  const room = currentRoom();
  if (!room) return;

  try {
    await apiPost("/api/ha/set_hvac_mode", {
      ha_url: state.haUrl,
      ha_token: state.haToken,
      entity_id: room.climate_entity,
      hvac_mode: mode
    });
    addLog(`${room.name}: режим изменён на ${mode}`);
    await refreshCurrentRoom();
  } catch (e) {
    addLog(`Ошибка смены режима: ${e.message}`);
  }
}

async function applySchedule(key) {
  const room = currentRoom();
  if (!room) return;
  const temp = key === "morning" ? 22 : key === "day" ? 20 : 18;
  addLog(`${room.name}: применён сценарий «${scheduleTitles[key]}»`);
  await setTemperature(temp);
}

function sendToChat() {
  const tg = tgApp();
  const room = currentRoom();

  const payload = {
    room: room ? room.name : "не выбрана",
    climateEntity: room ? room.climate_entity : "—",
    targetTemp: room?.data?.targetTemp != null ? room.data.targetTemp + "°C" : "—",
    mode: room?.data?.mode || "—",
    haUrl: state.haUrl || "—"
  };

  if (tg && typeof tg.sendData === "function") {
    tg.sendData(JSON.stringify(payload));
  } else {
    alert("Открой приложение из Telegram, чтобы отправлять данные в чат.");
  }
}

function bindEvents() {
  document.getElementById("testConnectionBtn").onclick = testConnection;
  document.getElementById("saveConnectionBtn").onclick = saveConnection;
  document.getElementById("addRoomBtn").onclick = addRoom;
  document.getElementById("backToSetupBtn").onclick = openSetup;
  document.getElementById("refreshBtn").onclick = refreshCurrentRoom;
  document.getElementById("sendToChatBtn").onclick = sendToChat;

  document.querySelectorAll("[data-temp-action]").forEach(btn => {
    btn.onclick = () => {
      const room = currentRoom();
      if (!room || !room.data) return;
      const next = Number(room.data.targetTemp || 20) + Number(btn.dataset.tempAction);
      setTemperature(next);
    };
  });

  document.querySelectorAll("[data-preset]").forEach(btn => {
    btn.onclick = () => setTemperature(Number(btn.dataset.preset));
  });

  document.querySelectorAll("[data-mode]").forEach(btn => {
    btn.onclick = () => setHvacMode(btn.dataset.mode);
  });

  document.querySelectorAll("[data-schedule]").forEach(btn => {
    btn.onclick = () => applySchedule(btn.dataset.schedule);
  });

  const tg = tgApp();
  if (tg) {
    tg.ready();
    tg.expand();
    if (tg.MainButton) {
      tg.MainButton.setText("Отправить в чат");
      tg.MainButton.show();
      tg.MainButton.onClick(sendToChat);
    }
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  loadState();
  bindEvents();

  document.getElementById("haUrl").value = state.haUrl;
  document.getElementById("haToken").value = state.haToken;

  if (state.haUrl && state.haToken && state.rooms.length) {
    openDashboard();
    await refreshCurrentRoom();
  } else {
    openSetup();
  }

  renderAll();
});