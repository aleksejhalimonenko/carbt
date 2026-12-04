import { connectQcar, disconnectQcar } from './bluetooth.js';
import { buildCommand } from './command.js';
import { toHex, fromHex, encryptHex } from './crypto.js';

/* ═══════════ DOM ═══════════ */
const connectBtn    = document.getElementById("connectBtn");
const connectLabel  = document.getElementById("connectLabel");
const connectIcon   = document.getElementById("connectIcon");
const statusDot     = document.getElementById("statusDot");
const statusText    = document.getElementById("statusText");
const batteryBadge  = document.getElementById("batteryBadge");
const batteryDisplay= document.getElementById("batteryDisplay");
const batteryIcon   = document.getElementById("batteryIcon");

const controlDeck   = document.getElementById("controlDeck");
const turboBtn      = document.getElementById("turboBtn");
const turboTitle    = document.getElementById("turboTitle");
const turboState    = document.getElementById("turboState");
const turboIcon     = document.getElementById("turboIcon");
const lightsBtn     = document.getElementById("lightsBtn");
const lightsTitle   = document.getElementById("lightsTitle");
const lightsState   = document.getElementById("lightsState");
const lightsIcon    = document.getElementById("lightsIcon");

const speedSlider   = document.getElementById("speedSlider");
const speedValue    = document.getElementById("speedValue");
const presets       = document.querySelectorAll(".speed-preset");

const joystickBase  = document.getElementById("joystickBase");
const joystickKnob  = document.getElementById("joystickKnob");
const joystickReadout = document.getElementById("joystickReadout");
const joystickLed   = document.getElementById("joystickLed");

/* ═══════════ Состояние ═══════════ */
let server, service, ctrlChar, battChar;
let connected = false;
let sending = false;
let turbo = false;
let lights = false;
let speed = 80;
let dragging = false;

const keys = { forward: false, backward: false, left: false, right: false };

/* ═══════════ Подключение: UI ═══════════ */
function setConnectedState(isConnected) {
    connected = isConnected;

    if (isConnected) {
        statusDot.className = 'inline-block w-2.5 h-2.5 rounded-full bg-success';
        statusText.textContent = 'Подключено';
        batteryBadge.classList.remove('opacity-50');
        connectIcon.textContent = 'bluetooth_connected';
        connectLabel.textContent = 'Отключить';
        connectBtn.className = 'w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-3 rounded-DEFAULT bg-surface-container-high text-on-surface border border-outline-variant font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-surface-container-highest active:scale-95';
        controlDeck.classList.remove('opacity-35', 'pointer-events-none');
        joystickBase.classList.remove('opacity-35', 'pointer-events-none');
    } else {
        statusDot.className = 'inline-block w-2.5 h-2.5 rounded-full bg-outline';
        statusText.textContent = 'Не подключено';
        batteryDisplay.textContent = '--%';
        batteryIcon.textContent = 'battery_unknown';
        batteryIcon.className = 'material-symbols-outlined text-outline text-base';
        batteryBadge.classList.add('opacity-50');
        connectIcon.textContent = 'bluetooth';
        connectLabel.textContent = 'Подключить';
        connectBtn.className = 'w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-3 rounded-DEFAULT bg-primary-container text-on-primary-container font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-secondary-container active:scale-95';
        controlDeck.classList.add('opacity-35', 'pointer-events-none');
        joystickBase.classList.add('opacity-35', 'pointer-events-none');
        resetJoystick();
    }
}

/* ═══════════ Батарея ═══════════ */
function updateBattery(pct) {
    batteryDisplay.textContent = pct + '%';
    let icon = 'battery_full';
    let color = 'text-success';
    if (pct <= 25)      { icon = 'battery_1_bar'; color = 'text-error'; }
    else if (pct <= 50) { icon = 'battery_3_bar'; color = 'text-warning'; }
    else if (pct <= 75) { icon = 'battery_5_bar'; color = 'text-success'; }
    batteryIcon.textContent = icon;
    batteryIcon.className = `material-symbols-outlined ${color} text-base`;
}

/* ═══════════ Турбо ═══════════ */
function toggleTurbo() {
    if (!connected) return;
    turbo = !turbo;

    if (turbo) {
        turboBtn.className = 'h-full rounded-md bg-turbo-on border border-turbo-on p-gutter-md flex flex-col justify-between gap-gutter-sm text-left transition-colors duration-state-change ease-state-change active:scale-95';
        turboTitle.className = 'font-title text-title-md text-on-turbo-on';
        turboState.className = 'font-label text-label-sm text-on-turbo-on';
        turboIcon.className = 'material-symbols-outlined text-on-turbo-on text-xl';
        turboState.textContent = 'Вкл · 100%';
        navigator.vibrate([40, 30, 40]);
    } else {
        turboBtn.className = 'h-full rounded-md bg-surface-container border border-outline-variant p-gutter-md flex flex-col justify-between gap-gutter-sm text-left transition-colors duration-state-change ease-state-change hover:bg-surface-container-high active:scale-95';
        turboTitle.className = 'font-title text-title-md text-on-surface';
        turboState.className = 'font-label text-label-sm text-on-surface-variant';
        turboIcon.className = 'material-symbols-outlined text-on-surface-variant text-xl';
        turboState.textContent = 'Выкл';
        navigator.vibrate(20);
    }
}

/* ═══════════ Свет ═══════════ */
function toggleLights() {
    if (!connected) return;
    lights = !lights;

    if (lights) {
        lightsBtn.className = 'h-full rounded-md bg-lights-on border border-lights-on p-gutter-md flex flex-col justify-between gap-gutter-sm text-left transition-colors duration-state-change ease-state-change active:scale-95';
        lightsTitle.className = 'font-title text-title-md text-on-lights-on';
        lightsState.className = 'font-label text-label-sm text-on-lights-on';
        lightsIcon.className = 'material-symbols-outlined text-on-lights-on text-xl';
        lightsState.textContent = 'Вкл';
        navigator.vibrate(40);
    } else {
        lightsBtn.className = 'h-full rounded-md bg-surface-container border border-outline-variant p-gutter-md flex flex-col justify-between gap-gutter-sm text-left transition-colors duration-state-change ease-state-change hover:bg-surface-container-high active:scale-95';
        lightsTitle.className = 'font-title text-title-md text-on-surface';
        lightsState.className = 'font-label text-label-sm text-on-surface-variant';
        lightsIcon.className = 'material-symbols-outlined text-on-surface-variant text-xl';
        lightsState.textContent = 'Выкл';
        navigator.vibrate(20);
    }
}

/* ═══════════ Скорость ═══════════ */
function updateSpeed(val) {
    speed = parseInt(val, 10);
    speedSlider.value = speed;
    speedValue.textContent = speed + '%';
}

speedSlider.addEventListener('input', () => updateSpeed(speedSlider.value));

presets.forEach(btn => {
    btn.addEventListener('click', () => {
        if (!connected) return;
        updateSpeed(btn.dataset.preset);
        navigator.vibrate(20);
    });
});

/* ═══════════ Отправка команды ═══════════ */
async function sendCommand(forward, backward, left, right, speed, lights) {
    await ctrlChar.writeValue(
        fromHex(encryptHex(toHex(buildCommand(forward, backward, left, right, speed, lights))))
    );
}

/* ═══════════ Джойстик ═══════════ */
function resetJoystick() {
    dragging = false;
    joystickKnob.style.transform = 'translate(0px, 0px)';
    joystickReadout.textContent = 'Стоп · 0%';
    joystickLed.className = 'w-2 h-2 rounded-full bg-outline';
    keys.forward = keys.backward = keys.left = keys.right = false;
}

function applyJoystick(clientX, clientY) {
    const rect = joystickBase.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const maxRadius = rect.width / 2 - joystickKnob.offsetWidth / 2;

    let dx = clientX - centerX;
    let dy = clientY - centerY;
    const dist = Math.hypot(dx, dy);

    if (dist > maxRadius) {
        dx = (dx / dist) * maxRadius;
        dy = (dy / dist) * maxRadius;
    }

    joystickKnob.style.transform = `translate(${dx}px, ${dy}px)`;

    const pct = Math.min(100, Math.round((Math.hypot(dx, dy) / maxRadius) * 100));

    // мёртвая зона 12%
    if (pct < 12) {
        keys.forward = keys.backward = keys.left = keys.right = false;
        joystickReadout.textContent = 'Стоп · 0%';
        joystickLed.className = 'w-2 h-2 rounded-full bg-outline';
        return;
    }

    // нормализованные направления
    keys.forward  = dy < -12;
    keys.backward = dy >  12;
    keys.left     = dx < -12;
    keys.right    = dx >  12;

    // скорость из отклонения (если не турбо — турбо перебьёт в sendCommand)
    if (!turbo) updateSpeed(pct);

    const dirs = [];
    if (keys.forward)  dirs.push('Газ');
    if (keys.backward) dirs.push('Назад');
    if (keys.left)     dirs.push('Влево');
    if (keys.right)    dirs.push('Вправо');

    joystickReadout.textContent = `${dirs.join(' + ') || 'Стоп'} · ${pct}%`;
    joystickLed.className = 'w-2 h-2 rounded-full bg-primary';
}

joystickBase.addEventListener('pointerdown', e => {
    if (!connected) return;
    dragging = true;
    joystickBase.setPointerCapture(e.pointerId);
    applyJoystick(e.clientX, e.clientY);
});

joystickBase.addEventListener('pointermove', e => {
    if (!dragging || !connected) return;
    applyJoystick(e.clientX, e.clientY);
});

joystickBase.addEventListener('pointerup', () => {
    resetJoystick();
    if (!turbo) updateSpeed(80);   // возврат к дефолтной скорости
});
joystickBase.addEventListener('pointercancel', () => {
    resetJoystick();
    if (!turbo) updateSpeed(80);
});

/* ═══════════ Подключение BLE ═══════════ */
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
                    const effectiveSpeed = turbo ? 100 : speed;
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

turboBtn.addEventListener("click", toggleTurbo);
lightsBtn.addEventListener("click", toggleLights);

/* ═══════════ Клавиатура (бонус для десктопа) ═══════════ */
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
    if (key) {
        keys[key] = true;
        // визуальный отклик на джойстике
        const dx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
        const dy = (keys.backward ? 1 : 0) - (keys.forward ? 1 : 0);
        const r = joystickBase.offsetWidth / 2 - joystickKnob.offsetWidth / 2;
        joystickKnob.style.transform = `translate(${dx * r * 0.7}px, ${dy * r * 0.7}px)`;
        joystickLed.className = 'w-2 h-2 rounded-full bg-primary';
        const dirs = [];
        if (keys.forward)  dirs.push('Газ');
        if (keys.backward) dirs.push('Назад');
        if (keys.left)     dirs.push('Влево');
        if (keys.right)    dirs.push('Вправо');
        joystickReadout.textContent = `${dirs.join(' + ')} · ${turbo ? 100 : speed}%`;
    }
});

document.addEventListener('keyup', e => {
    const key = keyMap[e.key];
    if (!key) {
        if (e.key.toUpperCase() === 'T') toggleTurbo();
        return;
    }
    e.preventDefault();
    keys[key] = false;
    if (!keys.forward && !keys.backward && !keys.left && !keys.right) {
        resetJoystick();
    }
});
