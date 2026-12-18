// The room store's queue (Services/storage): operations run one at a time in the order they were asked, and
// nothing runs in the background while the store is idle. Loads the committed Services/storage.js in a child
// process (test/storage-child.js) on a temp PERSIST_DIR (synthetic rooms only). Node built-ins only:
//   node --test test/storage.test.js
'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {spawn} = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const CHILD = path.join(__dirname, 'storage-child.js')

// Runs the child in `mode`; resolves {code, out} when it exits, or {code: 'timeout'} after `ms`.
function run(mode, ms = 10000) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dt-storage-'))
    return new Promise(resolve => {
        const child = spawn(process.execPath, [CHILD, mode], {env: {...process.env, PERSIST_DIR: dir, LOG_LEVEL: 'error'}})
        let out = ''
        child.stdout.on('data', d => { out += d })
        child.stderr.on('data', d => { out += d })
        const timer = setTimeout(() => { child.kill('SIGKILL'); resolve({code: 'timeout', out}) }, ms)
        child.on('exit', code => {
            clearTimeout(timer)
            fs.rmSync(dir, {recursive: true, force: true})
            resolve({code, out})
        })
    })
}

function result(out) {
    const line = out.split('\n').find(l => l.startsWith('RESULT '))
    assert.ok(line, 'the child printed no result: ' + out)
    return JSON.parse(line.slice('RESULT '.length))
}

test('operations run one at a time, in the order they were asked, even when node-persist is slow', async () => {
    const {code, out} = await run('order')
    assert.equal(code, 0, out)
    const r = result(out)
    assert.deepEqual(r.first, ['a'], 'a read sees the write asked just before it')
    assert.deepEqual(r.second, ['b'], 'and not the one asked after it')
    assert.equal(r.room.v, 19, 'the last of 20 saves of a room wins')
    assert.equal(r.maxRunning, 1, 'never two node-persist operations at once')
})

test('no background work while idle: no node-persist expiry sweep, no polling timer', async () => {
    const {code, out} = await run('timers')
    assert.equal(code, 0, out)
    const {intervals} = result(out)
    // the sweep (node-persist default: every 2 min) read and parsed every room file; no item has a TTL
    assert.ok(!intervals.includes(120000), 'node-persist expiry sweep started: ' + JSON.stringify(intervals))
    assert.ok(intervals.every(ms => ms >= 1000), 'a timer under 1 s repeats: ' + JSON.stringify(intervals))
})

test('once its work is done the store keeps nothing running: the process exits by itself', async () => {
    const {code, out} = await run('idle', 5000)
    assert.equal(code, 0, 'the process did not exit when idle (' + code + '): ' + out)
    assert.deepEqual(result(out).rooms, ['idle'])
})
