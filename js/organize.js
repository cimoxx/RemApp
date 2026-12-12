// Usporiadanie prehľadu: vlastné skupiny zoznamov a archív. Ukladá sa do Prefs (každý má svoje,
// synchronizuje sa medzi jeho zariadeniami; partnerovi sa nič nemení).
import * as store from './store.js';
import { uuid } from './util.js';

const GROUPS = 'listGroups'; // { groups: [{ id, name }], map: { listId: groupId } }
const ARCHIVE = 'archived'; // [listId]

function data() {
  const d = store.getPref(GROUPS, null) || {};
  return { groups: Array.isArray(d.groups) ? d.groups : [], map: d.map && typeof d.map === 'object' ? d.map : {} };
}
const save = d => store.setPref(GROUPS, d);

export const groups = () => data().groups;
export function groupOf(listId) {
  const d = data();
  const gid = d.map[listId];
  return d.groups.some(g => g.id === gid) ? gid : '';
}

export async function createGroup(name) {
  const n = String(name || '').trim().slice(0, 30);
  if (!n) return null;
  const d = data();
  const exists = d.groups.find(g => g.name.toLowerCase() === n.toLowerCase());
  if (exists) return exists.id;
  const g = { id: uuid().slice(0, 8), name: n };
  d.groups.push(g);
  await save(d);
  return g.id;
}

export async function renameGroup(id, name) {
  const n = String(name || '').trim().slice(0, 30);
  const d = data();
  const g = d.groups.find(x => x.id === id);
  if (!g || !n) return;
  g.name = n;
  await save(d);
}

/** Zmaže skupinu; jej zoznamy ostanú, len bez skupiny. */
export async function deleteGroup(id) {
  const d = data();
  d.groups = d.groups.filter(g => g.id !== id);
  for (const k of Object.keys(d.map)) if (d.map[k] === id) delete d.map[k];
  await save(d);
}

export async function setListGroup(listId, gid) {
  const d = data();
  if (gid && d.groups.some(g => g.id === gid)) d.map[listId] = gid;
  else delete d.map[listId];
  await save(d);
}

export const archivedIds = () => {
  const a = store.getPref(ARCHIVE, []);
  return new Set(Array.isArray(a) ? a : []);
};
export const isArchived = listId => archivedIds().has(listId);
export async function setArchived(listId, on) {
  const a = archivedIds();
  if (on) a.add(listId);
  else a.delete(listId);
  // zmazané zoznamy z archívu vypadnú
  await store.setPref(ARCHIVE, [...a].filter(id => store.getList(id)));
}
