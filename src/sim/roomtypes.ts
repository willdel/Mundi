import type { Save } from '../core/store.js';
import { isScenario, type WorldDef } from '../core/world.js';
import { extraRooms, isHome, placeOf, roomsOn } from './places.js';
import { roomNow } from './homerooms.js';

// City homes have nested rooms. Home scenarios and housing fixtures use places instead.
export const roomLabels: Record<string,string> = {
    bath: 'Bathroom / shower room', bed: 'Bedroom', living: 'Living room', kitchen: 'Kitchen',
    dining: 'Dining room', gym: 'Gym', laundry: 'Laundry room', pool: 'Pool', outdoor: 'Yard / terrace',
};
type Room = { id: string; name: string; tags?: string[]; bed?: string };
export function roomType(room: Room) {
    if (room.bed || room.id.startsWith('bed:')) return 'bed';
    const tag = room.tags?.find(t => ['bath','bed','kitchen','living','gym'].includes(t));
    if (tag) return tag;
    const text = (room.id + ' ' + room.name).toLowerCase().replace(/[_\d-]+/g, ' ');
    if (/\b(bath(room|house)?|washroom|shower|onsen|restroom)\b/.test(text)) return 'bath';
    if (/\bbedroom\b/.test(text)) return 'bed';
    if (/\b(living|lounge|common)\b/.test(text)) return 'living';
    if (/\b(terrace|veranda|garden|yard|frontyard|backyard)\b/.test(text)) return 'outdoor';
    return text.match(/\b(kitchen|dining|gym|laundry|pool)\b/)?.[1] ?? 'id:' + room.id;
}
export function roomOptions(g: Save, w: WorldDef) {
    const labels = new Map(Object.entries(roomLabels));
    const rooms = [...Object.values(w.homes.kinds), ...w.homes.zones].flatMap(h => h.rooms ?? []);
    const places = isScenario(w) ? [...w.places, ...extraRooms(g)] : w.places.filter(p => p.room);
    for (const r of [...rooms, ...places]) {
        const type = roomType(r);
        if (!labels.has(type)) labels.set(type, r.name);
    }
    return labels;
}
export function currentRoom(g: Save, w: WorldDef): Room | null {
    const loc = g.player.loc;
    if (isHome(loc)) return roomNow(g,w) ?? (isScenario(w) ? { id: loc, name: 'Bedroom', tags: ['bed'] } : null);
    const place = placeOf(g,w,loc);
    return place && (place.room || (isScenario(w) && roomsOn(g,w).includes(loc))) ? place : null;
}
