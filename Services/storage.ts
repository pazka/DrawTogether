import {RoomDTO} from "../DTOs/RoomDTO";

import persist = require('node-persist')
import {On, send} from "./events";
import {migrateMd5ToSha256} from "./persistMigration";
import {persistDir} from "./paths";
import {migrationLog} from "./log";

let ready = false
let initializing: Promise<void> = null
let dir: string = null

// Storage operations run one at a time, in the order they were asked: each one starts when the one before it
// has settled. Nothing runs while the queue is empty (it used to be polled every millisecond, even when idle).
let lastJob: Promise<unknown> = Promise.resolve()

function init(): Promise<void> {
    if (!initializing) {
        initializing = (async () => {
            // PERSIST_DIR unset: node-persist's default (.node-persist/storage under the cwd), as always.
            // expiredInterval 0 (off): no item is ever saved with a TTL, so node-persist's sweep (every 2 minutes it
            // read and parsed every file of the store) could never remove anything.
            const options = await persist.init({...(persistDir ? {dir: persistDir} : {}), expiredInterval: 0})
            dir = options.dir
            // node-persist 4 names files sha256(key) instead of md5(key): copy the 3.x files before
            // the first read, or every existing room would vanish (MIGRATIONS.md)
            migrateMd5ToSha256(options.dir, migrationLog())
            ready = true
        })()
        initializing.catch(() => { initializing = null })
    }
    return initializing
}

async function safeOperation(cb: Function) {
    if (!ready) {
        await init()
    }
    
    lastJob = lastJob.then(() => cb())
}

async function safeSet(id: string, data: any) {
    return new Promise (resolve=>{
        safeOperation(() => persist.setItem(id, data).then(resolve))
    })
}

async function safeGet(id: string) {
    return new Promise (resolve=>{
      safeOperation(() => persist.getItem(id).then(resolve))  
    })
}


async function safeRemove(id: string) {
    return new Promise (resolve=>{
      safeOperation(() => persist.removeItem(id).then(resolve))  
    })
}


export async function storeDir(): Promise<string> {
    await init()
    return dir
}

export async function getRooms() {
    return await safeGet('rooms')
}

export async function saveRooms(roomIds: string[]) {
    return await safeSet('rooms', roomIds)
}

export async function getRoom(id: string) {
    return await safeGet('room-' + id)
}

export async function saveRoom(room: RoomDTO) {
    try {
        return await safeSet('room-' + room.id, room)
    } catch (e) {
        send(On.ERROR, e)
    }
}

export async function removeRoom(id: string) {
    return await safeRemove('room-' + id)
}
