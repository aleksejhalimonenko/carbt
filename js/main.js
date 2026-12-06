import { connectQcar, disconnectQcar } from './bluetooth.js';
import { buildCommand } from './command.js';
import { toHex, fromHex, encryptHex } from './crypto.js';

/* ═══ DOM ═══ */
const connectBtn    = document.getElementById("connectBtn");
const connectIcon   = document.getElementById("connectIcon");
const statusBadge   = document.getElementById("statusBadge");
const batteryFill   = document.getElementById("batteryFill");
const batteryText   = document.getElementById("batteryText");

const controlStage  = document.getElementById("controlStage");
const leftBtn       = document.getElementById("leftBtn");
const rightBtn      = document.getElementById("rightBtn");
const forwardBtn    = document.getElementById("forwardBtn");
const backwardBtn   = document.getElementById("backwardBtn");
const stopBtn       = document.getElementById("stopBtn");

const softStartBtn  = document.getElementById("softStartBtn");
const softStartState= document.getElementById("softStartState");
const lightsBtn     = document.getElementById("lightsBtn");
const turboBtn      = document.getElementById("turboBtn");

const speedArc      = document.getElementById("speedArc");
const speedReadout  = document.getElementById("speedReadout");
const actionBadge   = document.getElementById("actionBadge");

/* ═══ Состояние ═══ */
let server, service, ctrlChar, battChar;
let connected = false;
let sending = false;

let turbo = false;
let lights = false;
let softStart = false;

const keys = { forward: false, backward: false, left: false, right: false };

/* ═══ Скорости ═══ */
const BASE_SPEED     = 80;
const TURBO_SPEED    = 100;
const BACKWARD_SPEED = 55;
const MIN_SPEED      = 20;     // порог трогания (0..19 = машина стоит)

let targetSpeed  = 0;          // 0 = стоп, 20+ = движение
let currentSpeed = 0;

/* ═══ Визуализация спидометра ═══ */
const ARC_TOTAL = 405;

function renderSpeed() {
    const kmh = Math.round(Math.abs(currentSpeed));
    speedReadout.textContent = kmh;
    speedArc.style.strokeDashoffset = ARC_TOTAL * (1 - Math.min(1, kmh / 100));
    speedArc.style.stroke = turbo ? '#FF2E4C' : '#00E5FF';
    requestAnimationFrame(renderSpeed);
}
requestAnimationFrame(renderSpeed);

/* ═══ Подключение: UI ═══ */
function setConnectedState(isConnected) {
    connected = isConnected;

    if (isConnected) {
        connectIcon.textContent = 'bluetooth_connected';
        connectBtn.classList.add('text-arc-lime', 'border-arc-lime/60');
        connectBtn.classList.remove('text-arc-cyan', 'border-arc-cyan/60');
        statusBadge.textContent = 'ONLINE';
        statusBadge.className = 'px-4 py-1.5 rounded-xl bg-arc-red text-white font-hud font-extrabold text-sm tracking-widest shadow-lg border border-white/25';
        controlStage.classList.remove('opacity-35', 'pointer-events-none');
        actionBadge.textContent = 'ГОТОВА';
        actionBadge.className = 'mt-2 px-3 py-0.5 rounded-full bg-arc-bg border border-arc-border font-mono text-[10px] text-arc-cyan';
    } else {
        connectIcon.textContent = 'bluetooth';
        connectBtn.classList.remove('text-arc-lime', 'border-arc-lime/60');
        connectBtn.classList.add('text-arc-cyan', 'border-arc-cyan/60');
        statusBadge.textContent = 'OFFLINE';
        statusBadge.className = 'px-4 py-1.5 rounded-xl bg-arc-panel border border-arc-border text-arc-muted font-hud font-extrabold text-sm tracking-widest shadow-lg';
        controlStage.classList.add('opacity-35', 'pointer-events-none');
        actionBadge.textContent = 'ОТКЛЮЧЕНО';
        actionBadge.className = 'mt-2 px-3 py-0.5 rounded-full bg-arc-bg border border-arc-border font-mono text-[10px] text-arc-muted';
        batteryText.textContent = '--%';
        batteryFill.style.width = '0%';
        batteryText.className = 'font-mono font-bold text-xs text-arc-muted tabular-nums';

        keys.forward = keys.backward = keys.left = keys.right = false;
        targetSpeed  = 0;
        currentSpeed = 0;

        // сброс визуального «залипания»
        document.querySelectorAll('.is-pressed').forEach(el => el.classList.remove('is-pressed'));
    }
}

/* ═══ Батарея ═══ */
function updateBattery(pct) {
    batteryText.textContent = pct + '%';
    batteryFill.style.width = pct + '%';
    let color = 'bg-arc-lime';
    let textColor = 'text-arc-lime';
    if (pct <= 25)      { color = 'bg-arc-red';   textColor = 'text-arc-red'; }
    else if (pct <= 50) { color = 'bg-arc-amber'; textColor = 'text-arc-amber'; }
    batteryFill.className = `h-full rounded-sm ${color} transition-all duration-300`;
    batteryText.className = `font-mono font-bold text-xs ${textColor} tabular-nums`;
}

/* ═══ Удержание кнопок с поддержкой мультитача ═══ */
function bindHold(btn, onStart, onEnd) {
    let activePointerId = null;

    const start = (e) => {
        if (!connected) return;
        e.preventDefault();

        // Захватываем указатель за этой кнопкой —
        // это не даст браузеру послать pointercancel при втором касании
        try {
            btn.setPointerCapture(e.pointerId);
        } catch (_) { /* некоторые браузеры могут отказать — не страшно */ }

        activePointerId = e.pointerId;
        btn.classList.add('is-pressed');
        onStart();
    };

    const end = (e) => {
        // Реагируем только на «свой» указатель
        if (activePointerId !== null && e && e.pointerId !== activePointerId) return;
        activePointerId = null;
        btn.classList.remove('is-pressed');
        onEnd();
    };

    btn.addEventListener('pointerdown', start);
    btn.addEventListener('pointerup', end);
    btn.addEventListener('pointercancel', end);
}

/* ═══ Кнопки направления ═══ */
bindHold(forwardBtn, () => {
    keys.forward = true;
    targetSpeed = turbo ? TURBO_SPEED : BASE_SPEED;
    actionBadge.textContent = softStart ? 'ПЛАВНЫЙ ГАЗ' : 'ГАЗ';
}, () => {
    keys.forward = false;
    if (keys.backward) {
        targetSpeed = -BACKWARD_SPEED;
        actionBadge.textContent = 'ЗАДНИЙ ХОД';
    } else {
        targetSpeed = 0;
        actionBadge.textContent = 'ГОТОВА';
    }
});

bindHold(backwardBtn, () => {
    keys.backward = true;
    targetSpeed = -BACKWARD_SPEED;
    actionBadge.textContent = 'ЗАДНИЙ ХОД';
}, () => {
    keys.backward = false;
    if (keys.forward) {
        targetSpeed = turbo ? TURBO_SPEED : BASE_SPEED;
        actionBadge.textContent = 'ГАЗ';
    } else {
        targetSpeed = 0;
        actionBadge.textContent = 'ГОТОВА';
    }
});

bindHold(leftBtn, () => {
    keys.left = true;
    actionBadge.textContent = 'ВЛЕВО';
}, () => {
    keys.left = false;
    if (!keys.forward && !keys.backward) actionBadge.textContent = 'ГОТОВА';
});

bindHold(rightBtn, () => {
    keys.right = true;
    actionBadge.textContent = 'ВПРАВО';
}, () => {
    keys.right = false;
    if (!keys.forward && !keys.backward) actionBadge.textContent = 'ГОТОВА';
});

/* ═══ Кнопка Стоп ═══ */
function stopCar() {
    if (!connected) return;
    keys.forward = keys.backward = keys.left = keys.right = false;
    targetSpeed = 0;
    currentSpeed = 0;
    actionBadge.textContent = 'СТОП';
    actionBadge.className = 'mt-2 px-3 py-0.5 rounded-full bg-arc-bg border border-arc-red font-mono text-[10px] text-arc-red';
    navigator.vibrate([60, 40, 60]);

    // убрать визуальное «залипание» кнопок
    document.querySelectorAll('.is-pressed').forEach(el => el.classList.remove('is-pressed'));
}

stopBtn.addEventListener('click', stopCar);

/* ═══ Тумблеры ═══ */
function toggleTurbo() {
    if (!connected) return;
    turbo = !turbo;

    if (turbo) {
        turboBtn.className = 'flex-1 h-14 rounded-2xl bg-arc-red border-2 border-white text-white flex items-center justify-center gap-1.5 btn-3d-red touch-none';
        if (keys.forward) targetSpeed = TURBO_SPEED;
        navigator.vibrate([40, 30, 40]);
    } else {
        turboBtn.className = 'flex-1 h-14 rounded-2xl bg-arc-panel-hi border-2 border-arc-red text-arc-red flex items-center justify-center gap-1.5 btn-3d-red touch-none';
        if (keys.forward) targetSpeed = BASE_SPEED;
        navigator.vibrate(20);
    }
}

function toggleLights() {
    if (!connected) return;
    lights = !lights;

    if (lights) {
        lightsBtn.className = 'flex-1 h-14 rounded-2xl bg-arc-amber border-2 border-white text-arc-bg flex items-center justify-center gap-1.5 btn-3d touch-none';
        navigator.vibrate(40);
    } else {
        lightsBtn.className = 'flex-1 h-14 rounded-2xl bg-arc-panel-hi border-2 border-arc-amber/70 text-arc-amber flex items-center justify-center gap-1.5 btn-3d touch-none';
        navigator.vibrate(20);
    }
}

function toggleSoftStart() {
    if (!connected) return;
    softStart = !softStart;
    softStartState.textContent = softStart ? 'ВКЛ' : 'ВЫКЛ';
    softStartBtn.className = softStart
        ? 'w-full py-3 px-4 rounded-2xl bg-arc-panel-hi border-2 border-arc-lime text-arc-lime flex items-center justify-between btn-3d touch-none'
        : 'w-full py-3 px-4 rounded-2xl bg-arc-panel border-2 border-arc-border text-arc-muted flex items-center justify-between btn-3d touch-none';
    navigator.vibrate(20);
}

softStartBtn.addEventListener('click', toggleSoftStart);
lightsBtn.addEventListener('click', toggleLights);
turboBtn.addEventListener('click', toggleTurbo);

/* ═══ Отправка ═══ */
async function sendCommand(forward, backward, left, right, speed, lights) {
    await ctrlChar.writeValue(
        fromHex(encryptHex(toHex(buildCommand(forward, backward, left, right, speed, lights))))
    );
}

/* ═══ Главный тикер ═══ */
function startSendLoop() {
    return setInterval(async () => {
        const rate = softStart ? 0.15 : 1.0;
        currentSpeed += (targetSpeed - currentSpeed) * rate;
        if (Math.abs(targetSpeed - currentSpeed) < 0.5) currentSpeed = targetSpeed;

        if (!ctrlChar || sending) return;
        sending = true;
        try {
            const speedToSend = Math.abs(Math.round(currentSpeed));
            await sendCommand(
                keys.forward, keys.backward, keys.left, keys.right,
                speedToSend, lights
            );
        } catch (e) {
            console.error(e);
        } finally {
            sending = false;
        }
    }, 100);
}

let sendInterval = null;

/* ═══ Подключение BLE ═══ */
connectBtn.addEventListener("click", async () => {
    if (!connected) {
        try {
            const result = await connectQcar((pct) => updateBattery(pct));

            await new Promise(r => setTimeout(r, 500));

            server   = result.server;
            service  = result.service;
            ctrlChar = result.ctrlChar;
            battChar = result.battChar;

            server.device.addEventListener('gattserverdisconnected', () => {
                ctrlChar = null;
                server = null;
                setConnectedState(false);
            });

            setConnectedState(true);
            navigator.vibrate([50, 30, 80]);

            if (sendInterval) clearInterval(sendInterval);
            sendInterval = startSendLoop();
        }
        catch (e) {
            setConnectedState(false);
            ctrlChar = null;
            server = null;
            console.error(e);
        }
    } else {
        try {
            if (sendInterval) {
                clearInterval(sendInterval);
                sendInterval = null;
            }
            disconnectQcar(server);
            setConnectedState(false);
            navigator.vibrate(60);
        } catch (e) {
            setConnectedState(true);
            console.error(e);
        }
    }
});

/* ═══ Клавиатура (WASD + стрелки + русская раскладка) ═══ */
const keyMap = {
    'ArrowUp': 'forward', 'ArrowDown': 'backward',
    'ArrowLeft': 'left',  'ArrowRight': 'right',
    'w': 'forward', 'W': 'forward', 'ц': 'forward', 'Ц': 'forward',
    's': 'backward', 'S': 'backward', 'ы': 'backward', 'Ы': 'backward',
    'a': 'left', 'A': 'left', 'ф': 'left', 'Ф': 'left',
    'd': 'right', 'D': 'right', 'в': 'right', 'В': 'right',
};

document.addEventListener('keydown', e => {
    if (e.code === 'Space') { e.preventDefault(); stopCar(); return; }
    if (e.key.toUpperCase() === 'T' || e.key.toUpperCase() === 'Е') {
        e.preventDefault();
        toggleTurbo();
        return;
    }

    const key = keyMap[e.key];
    if (!key) return;
    e.preventDefault();
    if (!connected || keys[key]) return;

    keys[key] = true;
    if (key === 'forward') {
        targetSpeed = turbo ? TURBO_SPEED : BASE_SPEED;
        actionBadge.textContent = softStart ? 'ПЛАВНЫЙ ГАЗ' : 'ГАЗ';
    } else if (key === 'backward') {
        targetSpeed = -BACKWARD_SPEED;
        actionBadge.textContent = 'ЗАДНИЙ ХОД';
    } else if (key === 'left') {
        actionBadge.textContent = 'ВЛЕВО';
    } else if (key === 'right') {
        actionBadge.textContent = 'ВПРАВО';
    }
});

document.addEventListener('keyup', e => {
    const key = keyMap[e.key];
    if (!key) return;
    e.preventDefault();
    if (!keys[key]) return;

    keys[key] = false;
    if (key === 'forward') {
        if (keys.backward) {
            targetSpeed = -BACKWARD_SPEED;
            actionBadge.textContent = 'ЗАДНИЙ ХОД';
        } else {
            targetSpeed = 0;
            actionBadge.textContent = 'ГОТОВА';
        }
    } else if (key === 'backward') {
        if (keys.forward) {
            targetSpeed = turbo ? TURBO_SPEED : BASE_SPEED;
            actionBadge.textContent = 'ГАЗ';
        } else {
            targetSpeed = 0;
            actionBadge.textContent = 'ГОТОВА';
        }
    } else if ((key === 'left' || key === 'right') && !keys.forward && !keys.backward) {
        actionBadge.textContent = 'ГОТОВА';
    }
});

/* ═══ Сброс при потере фокуса окна (чтобы WASD не «залипал») ═══ */
window.addEventListener('blur', () => {
    keys.forward = keys.backward = keys.left = keys.right = false;
    targetSpeed = 0;
    actionBadge.textContent = 'ГОТОВА';
    document.querySelectorAll('.is-pressed').forEach(el => el.classList.remove('is-pressed'));
});
