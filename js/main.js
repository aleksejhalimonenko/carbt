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
let softStart = true;

const keys = { forward: false, backward: false, left: false, right: false };

// виртуальный спидометр (0..100) — это targetSpeed
let targetSpeed = 0;
let currentSpeed = 0;

const BASE_SPEED = 80;          // базовая скорость (совпадает с прежним слайдером 80%)
const TURBO_SPEED = 100;
const BACKWARD_SPEED = 55;

/* ═══ Спидометр ═══ */
const ARC_TOTAL = 405;

function tickSpeed() {
    const rate = softStart ? 0.08 : 0.45;   // плавный vs резкий
    currentSpeed += (targetSpeed - currentSpeed) * rate;
    if (Math.abs(targetSpeed - currentSpeed) < 0.3) currentSpeed = targetSpeed;

    const kmh = Math.round(Math.abs(currentSpeed));
    speedReadout.textContent = kmh;
    speedArc.style.strokeDashoffset = ARC_TOTAL * (1 - Math.min(1, kmh / 100));
    speedArc.style.stroke = turbo ? '#FF2E4C' : '#00E5FF';

    requestAnimationFrame(tickSpeed);
}
requestAnimationFrame(tickSpeed);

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

        // сброс управления
        keys.forward = keys.backward = keys.left = keys.right = false;
        targetSpeed = 0;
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

/* ═══ Кнопки: удержание ═══ */
function bindHold(btn, onStart, onEnd) {
    const start = (e) => {
        if (e) e.preventDefault();
        if (!connected) return;
        btn.classList.add('is-pressed');
        onStart();
    };
    const end = () => {
        btn.classList.remove('is-pressed');
        onEnd();
    };
    btn.addEventListener('pointerdown', start);
    btn.addEventListener('pointerup', end);
    btn.addEventListener('pointerleave', end);
    btn.addEventListener('pointercancel', end);
}

bindHold(forwardBtn, () => {
    keys.forward = true;
    targetSpeed = turbo ? TURBO_SPEED : BASE_SPEED;
    actionBadge.textContent = softStart ? 'ПЛАВНЫЙ ГАЗ' : 'РЕЗКИЙ ГАЗ';
}, () => {
    keys.forward = false;
    targetSpeed = keys.backward ? -BACKWARD_SPEED : 0;
    actionBadge.textContent = keys.backward ? 'ЗАДНИЙ ХОД' : 'ГОТОВА';
});

bindHold(backwardBtn, () => {
    keys.backward = true;
    targetSpeed = -BACKWARD_SPEED;
    actionBadge.textContent = 'ЗАДНИЙ ХОД';
}, () => {
    keys.backward = false;
    targetSpeed = keys.forward ? (turbo ? TURBO_SPEED : BASE_SPEED) : 0;
    actionBadge.textContent = keys.forward ? 'ГАЗ' : 'ГОТОВА';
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

/* ═══ Тумблеры ═══ */
function toggleTurbo() {
    if (!connected) return;
    turbo = !turbo;

    if (turbo) {
        turboBtn.className = 'flex-1 h-14 rounded-2xl bg-arc-red border-2 border-white text-white flex items-center justify-center gap-1.5 btn-3d-red';
        if (keys.forward) targetSpeed = TURBO_SPEED;
        navigator.vibrate([40, 30, 40]);
    } else {
        turboBtn.className = 'flex-1 h-14 rounded-2xl bg-arc-panel-hi border-2 border-arc-red text-arc-red flex items-center justify-center gap-1.5 btn-3d-red';
        if (keys.forward) targetSpeed = BASE_SPEED;
        navigator.vibrate(20);
    }
}

function toggleLights() {
    if (!connected) return;
    lights = !lights;

    if (lights) {
        lightsBtn.className = 'flex-1 h-14 rounded-2xl bg-arc-amber border-2 border-white text-arc-bg flex items-center justify-center gap-1.5 btn-3d';
        navigator.vibrate(40);
    } else {
        lightsBtn.className = 'flex-1 h-14 rounded-2xl bg-arc-panel-hi border-2 border-arc-amber/70 text-arc-amber flex items-center justify-center gap-1.5 btn-3d';
        navigator.vibrate(20);
    }
}

function toggleSoftStart() {
    if (!connected) return;
    softStart = !softStart;
    softStartState.textContent = softStart ? 'ВКЛ' : 'ВЫКЛ';
    softStartBtn.className = softStart
        ? 'w-full py-3 px-4 rounded-2xl bg-arc-panel-hi border-2 border-arc-lime text-arc-lime flex items-center justify-between btn-3d'
        : 'w-full py-3 px-4 rounded-2xl bg-arc-panel border-2 border-arc-border text-arc-muted flex items-center justify-between btn-3d';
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

            setInterval(async () => {
                if (!ctrlChar || sending) return;
                sending = true;
                try {
                    // используем currentSpeed (виртуальный спидометр), а не targetSpeed
                    // — так плавный старт реально плавный
                    const effectiveSpeed = Math.abs(Math.round(currentSpeed));
                    await sendCommand(
                        keys.forward, keys.backward, keys.left, keys.right,
                        effectiveSpeed, lights
                    );
                } catch (e) {
                    console.error(e);
                } finally {
                    sending = false;
                }
            }, 100);
        }
        catch (e) {
            setConnectedState(false);
            ctrlChar = null;
            server = null;
            console.error(e);
        }
    } else {
        try {
            disconnectQcar(server);
            setConnectedState(false);
            navigator.vibrate(60);
        } catch (e) {
            setConnectedState(true);
            console.error(e);
        }
    }
});

/* ═══ Клавиатура (бонус для десктопа) ═══ */
const keyMap = {
    'ArrowUp': 'forward', 'ArrowDown': 'backward',
    'ArrowLeft': 'left',  'ArrowRight': 'right',
    'w': 'forward', 's': 'backward', 'a': 'left', 'd': 'right'
};

document.addEventListener('keydown', e => {
    const key = keyMap[e.key];
    if (!key && e.key.toUpperCase() !== 'T') return;
    e.preventDefault();
    if (!connected) return;
    if (key && !keys[key]) {
        keys[key] = true;
        if (key === 'forward') {
            targetSpeed = turbo ? TURBO_SPEED : BASE_SPEED;
            actionBadge.textContent = 'ГАЗ';
        } else if (key === 'backward') {
            targetSpeed = -BACKWARD_SPEED;
            actionBadge.textContent = 'ЗАДНИЙ ХОД';
        }
    }
});

document.addEventListener('keyup', e => {
    const key = keyMap[e.key];
    if (!key) {
        if (e.key.toUpperCase() === 'T') toggleTurbo();
        return;
    }
    e.preventDefault();
    if (keys[key]) {
        keys[key] = false;
        if (!keys.forward && !keys.backward) {
            targetSpeed = 0;
            actionBadge.textContent = 'ГОТОВА';
        }
    }
});
