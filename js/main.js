import { connectQcar, disconnectQcar } from './bluetooth.js';
import { buildCommand } from './command.js';
import { toHex, fromHex, encryptHex } from './crypto.js';

const connectBtn = document.getElementById("connect");
const turboBtn = document.getElementById("turbo");
const lightsBtn = document.getElementById("lights");   // ← новая строка
const controls = document.getElementById("controls");
const batteryContainer = document.getElementById("batteryContainer");
const batteryDisplay = document.getElementById("batteryDisplay");
const batteryFill = document.getElementById("batteryFill");

function setConnectedState(isConnected) {
    connected = isConnected;
    connectBtn.textContent = isConnected ? "Одключить" : "Подкл";
    controls.classList.toggle("disabled", !isConnected);
    turboBtn.classList.toggle("disabled", !isConnected);
    lightsBtn.classList.toggle("disabled", !isConnected);   // свет
    batteryContainer.style.display = isConnected ? "flex" : "none";
}

const vibration = {
    press:      40,
    release:    20,
    turbo:      [40, 30, 40],
    connect:    [50, 30, 80],
    disconnect: 60,
};
let server;
let service;

let ctrlChar;
let battChar;

let sending = false;

let connected = false;

const keys = {
    forward: false,
    backward: false,
    left: false,
    right: false
};
let turbo = false;
let lights = false;   // свет

const keyMap = {
    'ArrowUp': 'forward',
    'ArrowDown': 'backward',
    'ArrowLeft': 'left',
    'ArrowRight': 'right',
    'w': 'forward',
    's': 'backward',
    'a': 'left',
    'd': 'right'
};

function pressKey(key, el) {
    if (!connected) return;
    keys[key] = true;
    el.classList.add('active');
    navigator.vibrate(vibration.press);
}

function releaseKey(key, el) {
    keys[key] = false;
    el.classList.remove('active');
    navigator.vibrate(vibration.release);
}

document.querySelectorAll('#controls button').forEach(btn => {
    const key = btn.dataset.key;
    btn.addEventListener('mousedown', () => pressKey(key, btn));
    btn.addEventListener('mouseup', () => releaseKey(key, btn));
    btn.addEventListener('touchstart', e => { e.preventDefault(); pressKey(key, btn); });
    btn.addEventListener('touchend', () => releaseKey(key, btn));
    btn.addEventListener("mouseleave", () => { if (!keys[key]) return; releaseKey(key, btn); });
});

async function sendCommand(forward, backward, left, right, turbo, lights) {
    await ctrlChar.writeValue(fromHex(encryptHex(toHex(buildCommand(forward, backward, left, right, turbo, lights)))));
}

function toggleTurbo() {
    if (!connected) return;
    turbo = !turbo;
    turboBtn.textContent = turbo ? "Турбо вкл" : "Турбо выкл";
    turboBtn.classList.toggle("turbo-on", turbo);
    navigator.vibrate(vibration.turbo);
}

function toggleLights() {
    if (!connected) return;
    lights = !lights;
    lightsBtn.textContent = lights ? "Подсветка вкл" : "Подсветка выкл";
    lightsBtn.classList.toggle("turbo-on", lights);   // подсветка кнопки (можно свой класс)
}

connectBtn.addEventListener("click", async () => {
    if(connected == false) {
        try {
            const result = await connectQcar((batteryPct) => {
                batteryDisplay.textContent = batteryPct + "%";
                batteryFill.style.width = batteryPct + "%";
                batteryFill.style.background = batteryPct > 60 ? "#16a34a" : batteryPct > 25 ? "#ca8a04" : "#dc2626";
            });

            // wait 500ms before starting to send
            await new Promise(resolve => setTimeout(resolve, 500));

            server = result.server;
            service = result.service;
            ctrlChar = result.ctrlChar;
            battChar = result.battChar;

            server.device.addEventListener('gattserverdisconnected', () => {
                ctrlChar = null;
                server = null;
                setConnectedState(false);
            });
            setConnectedState(true);
            navigator.vibrate(vibration.connect);

            setInterval(async () => {
                if (!ctrlChar || sending) return;
                sending = true;
                await sendCommand(keys.forward, keys.backward, keys.left, keys.right, turbo, lights);
                sending = false;
            }, 100);
        }
        catch(e) {
            setConnectedState(false);
            ctrlChar = null;
            server = null;
            console.error(e);
        }
    }
    else {
        try {
            disconnectQcar(server);
            setConnectedState(false);
            navigator.vibrate(vibration.disconnect);
        }
        catch(e) {
            setConnectedState(true);
            console.error(e);
        }
    }
});

document.addEventListener('keydown', e => {
    e.preventDefault();
    const key = keyMap[e.key];
    if (!key) return;
    const btn = document.querySelector(`[data-key="${key}"]`);
    pressKey(key, btn);
});

document.addEventListener('keyup', e => {
    e.preventDefault();
    const key = keyMap[e.key];
    if (!key) {
        if(e.key.toUpperCase() == "T") {
            toggleTurbo();
        }
        return
    }
    const btn = document.querySelector(`[data-key="${key}"]`);
    releaseKey(key, btn);
});

turboBtn.addEventListener("click", toggleTurbo);
lightsBtn.addEventListener("click", toggleLights);
