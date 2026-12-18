// Child process of test/storage.test.js: loads the committed Services/storage.js (PERSIST_DIR from the env) and
// prints one line "RESULT <json>". Modes "order" and "timers" then exit; mode "idle" never calls process.exit, it
// checks the process ends by itself.
// Node built-ins only.
'use strict'

const path = require('node:path')

const mode = process.argv[2]
const intervals = []
const setInterval0 = global.setInterval
global.setInterval = function (fn, ms, ...rest) {
    intervals.push(Number(ms))
    return setInterval0.call(this, fn, ms, ...rest)
}

const persist = require(require.resolve('node-persist', {paths: [path.join(__dirname, '..')]}))
const storage = require(path.join(__dirname, '..', 'Services', 'storage.js'))
const print = r => process.stdout.write('RESULT ' + JSON.stringify(r) + '\n')

async function order() {
    await storage.storeDir()
    // slow, uneven node-persist: a queue that let two operations overlap would show it
    let running = 0, maxRunning = 0
    for (const name of ['setItem', 'getItem']) {
        const real = persist[name]
        persist[name] = async (...a) => {
            running++
            maxRunning = Math.max(maxRunning, running)
            await new Promise(r => setTimeout(r, 1 + Math.floor(Math.random() * 15)))
            try { return await real(...a) } finally { running-- }
        }
    }
    storage.saveRooms(['a'])
    const first = storage.getRooms()
    storage.saveRooms(['b'])
    const second = storage.getRooms()
    for (let v = 0; v < 20; v++) storage.saveRoom({id: 'x', v})
    const room = storage.getRoom('x')
    print({first: await first, second: await second, room: await room, maxRunning})
    process.exit(0)
}

async function timers() {
    await storage.saveRooms(['t'])
    await storage.getRooms()
    print({intervals})
    process.exit(0)
}

async function idle() {
    await storage.saveRooms(['idle'])
    print({rooms: await storage.getRooms()})
}

({order, timers, idle})[mode]().catch(e => { console.error(e); process.exitCode = 1 })
