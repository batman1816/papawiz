/**
 * PapaWiz upload door.
 * Lets Claude put past papers into ONE folder of this Drive, and nothing else: it cannot open, change or delete
 * anything here. The key is not in this file, only its fingerprint, so the file itself is no secret.
 * To close the door: Deploy > Manage deployments > Archive. Or delete this project.
 */
const FOLDER = '18dpWoMX350ft1f790Y77xB-Isk7wpXAZ'; // "PapaWiz (temporary)"
const KEY = 'bbde0aec8e24818da732cffb90f358e96860b0f9bf2f98a92e320f04b7ef20f2';

/** Press Run once: Google asks if this script may use your Drive. */
function start() {
  const s = info_();
  Logger.log('The door works. Drive space used: ' + Math.round(s.used / 1e8) / 10 + ' GB of ' + Math.round(s.limit / 1e8) / 10 + ' GB.');
}

function doPost(e) {
  let out;
  try {
    const q = JSON.parse(e.postData.contents);
    if (hash_(String(q.key)) !== KEY) throw new Error('wrong key');
    if (q.op === 'put') out = put_(q.files);
    else if (q.op === 'folders') out = folders_(q.paths);
    else if (q.op === 'list') out = list_(q.folder);
    else out = info_();
  } catch (err) {
    out = { error: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService.createTextOutput('papawiz upload door');
}

function info_() {
  return { ok: true, used: DriveApp.getStorageUsed(), limit: DriveApp.getStorageLimit(), folder: DriveApp.getFolderById(FOLDER).getName() };
}

/** ["Cambridge IGCSE/Physics (0625)/2023"] -> { path: folder id }, made below the PapaWiz folder when missing. One at a time. */
function folders_(paths) {
  const lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    const ids = {};
    paths.forEach(function (path) {
      let here = DriveApp.getFolderById(FOLDER);
      path.split('/').filter(String).forEach(function (name) {
        const there = here.getFoldersByName(name);
        here = there.hasNext() ? there.next() : here.createFolder(name);
      });
      ids[path] = here.getId();
      CacheService.getScriptCache().put('in' + here.getId(), '1', 21600);
    });
    return { ids: ids };
  } finally {
    lock.releaseLock();
  }
}

/** [{ folder, name, type, data (base64) }] -> [{ name, id, size }] */
function put_(files) {
  return {
    files: files.map(function (f) {
      const folder = inside_(f.folder || FOLDER);
      const file = folder.createFile(Utilities.newBlob(Utilities.base64Decode(f.data), f.type || 'application/pdf', f.name));
      return { name: f.name, id: file.getId(), size: file.getSize() };
    }),
  };
}

/** What is in one of our folders: to check an upload, nothing else can be listed. */
function list_(id) {
  const all = inside_(id || FOLDER).getFiles();
  const files = [];
  while (all.hasNext()) {
    const f = all.next();
    files.push({ name: f.getName(), id: f.getId(), size: f.getSize() });
  }
  return { files: files };
}

/** The folder, only if it is the PapaWiz folder or below it. */
function inside_(id) {
  const cache = CacheService.getScriptCache();
  const folder = DriveApp.getFolderById(id);
  if (id === FOLDER || cache.get('in' + id)) return folder;
  let up = folder;
  for (let i = 0; i < 12; i++) {
    const parents = up.getParents();
    if (!parents.hasNext()) break;
    up = parents.next();
    if (up.getId() === FOLDER) {
      cache.put('in' + id, '1', 21600);
      return folder;
    }
  }
  throw new Error('that folder is not ours');
}

function hash_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
